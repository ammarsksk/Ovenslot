import { decorate, village } from './art.js';
decorate(document);
const scene = village(document.getElementById('village'), document.getElementById('motion'));
const $ = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, letter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[letter]);
const ist = 'Asia/Kolkata';
const clock = new Intl.DateTimeFormat('en-IN', { timeZone: ist, hour: 'numeric', minute: '2-digit' });
const fullTime = new Intl.DateTimeFormat('en-IN', { timeZone: ist, dateStyle: 'medium', timeStyle: 'short' });
const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ist, year: 'numeric', month: '2-digit', day: '2-digit' });
const inputTime = new Intl.DateTimeFormat('en-GB', { timeZone: ist, hour: '2-digit', minute: '2-digit' });
const price = paise => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format((paise || 0) / 100);
const date = $('date');
const content = $('content');
const dialog = $('dialog');
const state = { tab: 'board', search: '', filter: 'active', past: false };
const callback = location.origin + '/dashboard';
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

async function login() {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const nonce = crypto.randomUUID();
    sessionStorage.setItem('oven-oauth', JSON.stringify({ verifier, nonce }));
    const params = new URLSearchParams({ response_type: 'code', client_id: state.config.clientId,
        redirect_uri: callback, scope: 'openid email', code_challenge_method: 'S256', code_challenge: challenge, state: nonce });
    location.assign(state.config.authOrigin + '/oauth2/authorize?' + params);
}

async function exchange(params) {
    const { verifier, nonce } = JSON.parse(sessionStorage.getItem('oven-oauth') || '{}');
    sessionStorage.removeItem('oven-oauth');
    history.replaceState({}, '', '/dashboard');
    if (!nonce || nonce !== params.get('state')) throw new Error('The sign-in session expired. Please sign in again.');
    const response = await fetch(state.config.authOrigin + '/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: state.config.clientId,
            redirect_uri: callback, code: params.get('code'), code_verifier: verifier }),
    });
    if (!response.ok) throw new Error('Could not complete sign-in. Please try again.');
    const token = await response.json();
    sessionStorage.setItem('oven-token', token.id_token);
}

async function api(action, data = {}) {
    const response = await fetch('/api/baker', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('oven-token') || '') },
        body: JSON.stringify({ action, date: date.value, requestId: crypto.randomUUID(), ...data }),
    });
    if (response.status === 401 || response.status === 403) {
        sessionStorage.removeItem('oven-token');
        const message = response.status === 401 ? 'Your session expired. Please sign in again.' : 'Please sign in with a baker account.';
        signIn(message);
        throw new Error(message);
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not complete the request.');
    return result;
}

function signIn(message = '') {
    if (dialog.open) dialog.close();
    document.body.classList.add('entry');
    clearInterval(state.poll);
    state.snapshot = null;
    state.data = null;
    Object.assign(state, { tab: 'board', search: '', filter: 'active', past: false });
    state.latest = null;
    state.loading = false;
    $('alert').hidden = $('feedback').hidden = true;
    $('connection').classList.remove('online');
    content.replaceChildren();
    $('credentials').hidden = !state.config?.userPoolId;
    if (!state.config) $('login').textContent = 'Retry connection';
    $('workspace').hidden = true;
    $('logout').hidden = true;
    $('signin').hidden = false;
    $('connection').textContent = 'Baker access';
    $('auth-error').textContent = message;
}

const button = (title, action, id = '', className = 'small') =>
    '<button class="' + className + '" type="button" data-action="' + action + '" data-id="' + escape(id) + '">' +
    (className === 'primary' ? '<span aria-hidden="true">+</span>' : '') + escape(title) + '</button>';
const panel = (title, label, body, action = '') => '<section class="panel"><div class="panel-header"><div><h2>' +
    escape(title) + '</h2>' + (label ? '<p>' + escape(label) + '</p>' : '') + '</div>' + action + '</div>' + body + '</section>';
const empty = message => '<p class="empty">' + escape(message) + '</p>';
const chip = (label, style = '') => '<span class="chip ' + style + '">' + escape(label) + '</span>';
const items = lines => (lines || []).map(item => item.quantity + ' × ' + (item.name || product(item.product)?.name || item.product)).join(', ');
const product = id => state.data.products.find(item => item.id === id);
const statusLabel = value => ({ 'no-show': 'No-show', baking: 'Baking', collected: 'Collected', ready: 'Ready', confirmed: 'Confirmed', cancelled: 'Cancelled' })[value] || value;

const sprite = key => '<span data-sprite="' + key + '" aria-hidden="true"></span>';
const productIcon = item => {
    const name = [item?.name, item?.id, item?.product].join(' ');
    return sprite(/cookie|biscuit/i.test(name) ? 'cookie' : /cake|plum/i.test(name) ? 'cake' : 'gift');
};
const itemList = lines => (lines || []).map(item => '<span class="item">' + productIcon(item) +
    escape(items([item])) + '</span>').join('');
const progress = (value, total, label) => '<progress max="' + Math.max(total, 1) + '" value="' + value +
    '" aria-label="' + escape(label) + '"></progress>';

const bookingBadge = kind => kind === 'priority'
    ? '<span class="chip kind priority">' + sprite('star') + 'Priority</span>'
    : chip('Standard', 'kind standard');
const finished = order => ['cancelled', 'collected', 'no-show'].includes(order.status);
const matches = (order, filter) => ({
    priority: order.kind === 'priority', standard: order.kind !== 'priority',
    active: !finished(order), ready: order.status === 'ready', closed: finished(order),
    attention: order.atRisk && !finished(order) || order.refund?.status === 'pending', all: true,
})[filter];
const filters = { active: 'Active', ready: 'Ready', priority: 'Priority', standard: 'Standard', attention: 'Needs attention', closed: 'Closed', all: 'All orders' };

function filterOrders() {
    if (!$('order-search')) return;
    const query = state.search.toLowerCase().trim();
    let count = 0;
    const rows = content.querySelectorAll('article.order');
    state.data.orders.forEach((order, index) => {
        const text = [order.id, order.name, order.contact, items(order.items)].join(' ').toLowerCase();
        rows[index].hidden = !matches(order, state.filter) || !text.includes(query);
        if (!rows[index].hidden) count++;
    });
    $('order-headings').hidden = count === 0;
    $('no-results').hidden = count > 0;
    $('no-results').textContent = query ? 'No matching orders on this date.' : state.filter === 'active' ?
        'No active pickups. Choose Closed to see past orders.' : 'No orders in this group.';
}

function board({ batches, orders, setup }) {
    const booked = orders.filter(x => x.status !== 'cancelled');
    const collected = booked.filter(x => x.status === 'collected').length;
    const rows = orders.map(order => '<article class="order"><div><strong>' +
        escape(order.name || (order.contact ? '+' + order.contact : 'Customer')) + '</strong><span class="sub">' +
        escape(order.id) + '</span></div><div class="products">' + itemList(order.items) +
        '<span class="sub">' + price(order.total) + '</span></div><div><strong>' + clock.format(order.pickupAt) +
        '</strong>' + '<span class="sub">' + bookingBadge(order.kind) + '</span>' +
        '</div><div>' + chip(statusLabel(order.status), ['ready', 'collected'].includes(order.status) ? 'ok' :
            order.status === 'cancelled' || order.status === 'no-show' ? 'risk' : order.status === 'baking' ? 'baking' : '') +
        (order.atRisk && !finished(order) ? chip(order.proposal?.declined ? 'Time declined' : 'Pickup delay', 'risk') : '') +
        (order.refund?.status === 'pending' ? chip('Refund pending', 'risk') : '') +
        '</div>' + button(finished(order) ? 'Details' : 'Manage', 'order', order.id) + '</article>').join('');
    const list = '<div class="order headings" id="order-headings" aria-hidden="true"><span>Customer</span><span>Items</span><span>Pickup (IST)</span><span>Status</span></div>' +
        rows + '<p id="no-results" class="empty" hidden></p>';
    const tools = '<div class="order-tools"><select id="group" aria-label="Filter orders">' +
        Object.entries(filters).map(([key, label]) => '<option value="' + key + '"' + (key === state.filter ? ' selected' : '') +
            '>' + label + ' (' + orders.filter(o => matches(o, key)).length + ')</option>').join('') +
        '</select><input type="search" id="order-search" autocomplete="off" aria-label="Search orders" placeholder="Name, phone, order ID or item" value="' + escape(state.search) + '"></div>';
    const goal = booked.length ? '<div class="goal' + (collected === booked.length ? ' complete' : '') + '">' +
        sprite('star') + '<strong>' + collected + ' of ' + booked.length + ' collected</strong>' +
        progress(collected, booked.length, 'Orders collected') + '</div>' : '';
    const unplanned = !batches.some(b => !b.closed && b.available);
    const blank = '<div class="nothing">' + sprite('cookie') + '<h3>No pickups scheduled</h3>' +
        (unplanned ? '<p>Schedule a batch to offer pickup times for this date.</p>' + button('Plan batches', 'batches') :
            '<p>New orders for this date will appear here.</p>') + '</div>';
    const attention = orders.filter(order => matches(order, 'attention')).length;
    return '<div class="stack">' + (!setup.bookingOpen ? '<div class="alert card-title">New bookings are paused.' +
        button('Review bookings', 'availability') + '</div>' : '') +
        panel('Pickup orders', '', rows ? (attention ? '<div class="attention">' + button('Needs attention (' + attention + ')', 'attention') + '</div>' : '') + tools + list + goal : blank, button('Add phone order', 'manual', '', 'primary')) + '</div>';
}

function schedule({ batches, setup }) {
    const reservation = batch => {
        if (batch.closed || !batch.available) return '';
        if (batch.started) return batch.finished ? 'Finished' : 'In progress';
        if (!batch.priorityReserve) return 'Shared capacity';
        if (batch.priorityHeld) {
            const label = batch.priorityReserve === batch.capacity ? 'Priority only' : batch.priorityHeld + ' held for priority';
            return label + ' until ' + clock.format(batch.reserveUntil);
        }
        return batch.priorityUsed >= batch.priorityReserve ? 'Priority reserve used' : 'Reserve released';
    };
    const rows = group => group.map(batch => {
        const canEdit = !batch.closed && !batch.started;
        const info = batch.closed ? 'Closed' : !batch.available ? 'Outside oven hours' : batch.used + ' / ' + batch.capacity + ' booked';
        return '<article class="card-row bake"><div class="item">' + productIcon(product(batch.product)) + '<div><strong>' +
            escape(product(batch.product)?.name || batch.product) + '</strong><span class="sub">Oven ' + batch.oven +
            ' · ' + clock.format(batch.startAt) + ' – ' + clock.format(batch.ovenUntil) + '</span></div></div>' +
            '<div>Ready ' + clock.format(batch.readyAt) +
            '<span class="sub reserve">' + reservation(batch) + '</span>' +
            '</div><div>' + chip(info, batch.closed ? '' : batch.available ? 'ok' : 'risk') +
            (batch.closed || !batch.available ? '' : progress(batch.used, batch.capacity, 'Batch bookings')) + '</div>' +
            '<div class="allocation"><span>Standard ' + (batch.used - batch.priorityUsed) + '</span>' +
            '<span class="' + (batch.priorityUsed ? 'priority' : '') + '">Priority ' + batch.priorityUsed + '</span></div>' +
            '<div class="actions">' + (canEdit ? (!batch.used ? button('Edit', 'batch', batch.id) : '') +
                (batch.available ? button('Delay', 'delay', batch.id) : '') : '') + '</div></article>';
    }).join('');
    const upcoming = batches.filter(b => !b.closed && !b.finished);
    const past = batches.filter(b => b.closed || b.finished);
    return '<div class="stack">' + panel('Oven schedule', setup.open + ' – ' + setup.close + ' IST',
        rows(upcoming) || empty(past.length ? 'No more batches scheduled.' : 'Add a batch to make pickup times available.'),
        button('Add batch', 'batch', '', 'primary')) + (past.length ?
            '<details class="panel" id="past-batches"' + (state.past ? ' open' : '') + '><summary>Finished and closed batches (' +
            past.length + ')</summary>' + rows(past) + '</details>' : '') + '</div>';
}

function kitchen({ setup, products }) {
    const productsHtml = products.map(item => '<article class="card-row card-title recipe">' + productIcon(item) +
        '<div><strong>' + escape(item.name) + '</strong><span class="sub">' + price(item.price) + ' per ' + escape(item.unit) +
        ' · ' + item.capacity + ' per batch</span>' + (!item.available ? chip('Hidden') : '') +
        '</div>' + button('Edit', 'product', item.id) + '</article>').join('');
    const setting = (title, summary, action) => '<div class="card-row card-title"><div><strong>' + title + '</strong>' +
        '<span class="sub">' + escape(summary) + '</span></div>' + button('Edit', action) + '</div>';
    return '<div class="columns split">' +
        panel('Menu', '', productsHtml || empty('Add your first product.'), button('Add product', 'product', '', 'primary')) +
        panel('Bakery settings', '',
            setting('Bookings', setup.bookingOpen ? 'Accepting orders' : 'Paused', 'availability') +
            setting('Ovens and hours', (setup.ovenCount || 1) + ' oven' + (setup.ovenCount > 1 ? 's' : '') + ' · ' +
                setup.open + ' – ' + setup.close + ' IST', 'hours') +
            setting('Pickup location', setup.address || 'Add a pickup address', 'location') +
            setting('Priority pickup', price(setup.priorityFee) + ' per order · Release ' + setup.priorityRelease + ' min before baking', 'priority')) + '</div>';
}

function requests({ help, waitlist, noticeIssues }) {
    const tickets = help.map(ticket => '<article class="card-row card-title"><div><strong>' + escape(ticket.reason) +
        '</strong><span class="sub">' + (ticket.contact ? '+' + escape(ticket.contact) + ' · ' : '') +
        fullTime.format(ticket.at) + '</span></div>' + button('Reply', 'help', ticket.id) + '</article>').join('');
    const waiting = waitlist.map(item => '<article class="card-row card-title"><div><strong>' + itemList(item.items) +
        '</strong><span class="sub">' + fullTime.format(item.pickupAt) + ' · ' + bookingBadge(item.kind) + '</span></div>' + chip(item.state) + '</article>').join('');
    return '<div class="stack">' + (noticeIssues ? '<p class="alert">' + noticeIssues +
        ' WhatsApp update' + (noticeIssues === 1 ? ' has' : 's have') + ' delivery issues.</p>' : '') +
        '<div class="columns split">' + panel('Customer support', '', tickets || empty('No open requests.')) +
        panel('Pickup waitlist', waiting ? 'Offers are sent automatically when space opens up.' : '', waiting || empty('Nobody is waiting.')) +
        '</div></div>';
}

function render() {
    if (!state.data) return;
    const title = { board: 'Orders', batches: 'Batches', kitchen: 'Kitchen', requests: 'Requests' }[state.tab];
    const dated = ['board', 'batches'].includes(state.tab);
    $('day-label').hidden = $('date-controls').hidden = !dated;
    $('today').hidden = date.value === dateFormat.format(Date.now());
    $('pending').hidden = !state.data.help.length;
    $('pending').textContent = String(state.data.help.length);
    document.querySelector('.intro h1').textContent = title;
    $('bakery-name').textContent = state.data.setup.name;
    $('day-label').textContent = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: ist }).format(new Date(date.value + 'T12:00:00+05:30'));
    for (const tab of document.querySelectorAll('[data-tab]')) {
        if (tab.dataset.tab === state.tab) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
    }
    const focused = content.contains(document.activeElement) && document.activeElement.id;
    const cursor = focused === 'order-search' ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    content.innerHTML = { board, batches: schedule, kitchen, requests }[state.tab](state.data);
    filterOrders();
    if ($('past-batches')) $('past-batches').ontoggle = event => { state.past = event.target.open; };
    if (focused && $(focused)) {
        $(focused).focus({ preventScroll: true });
        if (cursor) $(focused).setSelectionRange(...cursor);
    }
    decorate(content);
    content.inert = false;
    content.setAttribute('aria-busy', 'false');
}

async function refresh(force = false) {
    if (($('workspace').hidden || dialog.open || state.loading || document.hidden) && !force) return;
    const forDate = date.value;
    const request = state.latest = Symbol();
    state.loading = true;
    try {
        const data = await api('dashboard');
        if (forDate !== date.value || request !== state.latest || $('workspace').hidden) return;
        const snapshot = JSON.stringify([forDate, data]);
        if (snapshot !== state.snapshot || content.inert) {
            const focused = content.contains(document.activeElement) ? document.activeElement.dataset : {};
            const { action, id } = focused;
            state.snapshot = snapshot;
            state.data = data;
            render();
            if (action) [...content.querySelectorAll('[data-action]')]
                .find(button => button.dataset.action === action && button.dataset.id === id)?.focus({ preventScroll: true });
        }
        $('connection').classList.add('online');
        $('connection').textContent = state.config.demo ? 'Local preview' : 'Live';
        $('alert').hidden = true;
    } catch (error) {
        if (request !== state.latest || $('workspace').hidden) return;
        $('connection').classList.remove('online');
        $('connection').textContent = 'Offline';
        $('alert').textContent = error.message;
        $('alert').hidden = false;
    } finally {
        if (state.latest === request) state.loading = false;
    }
}

const field = (label, key, value = '', type = 'text', extra = '') =>
    '<label class="field">' + escape(label) + '<input name="' + key + '" type="' + type + '" value="' + escape(value) + '" ' + extra + '></label>';
const check = (label, key, value) => '<label class="check wide"><input type="checkbox" name="' + key + '" ' + (value ? 'checked' : '') + '>' + escape(label) + '</label>';
const select = (label, key, list, value) => '<label class="field">' + escape(label) + '<select name="' + key + '">' + list.map(([id, text]) =>
    '<option value="' + escape(id) + '" ' + (value === id ? ' selected' : '') + '>' + escape(text) + '</option>').join('') + '</select></label>';
const textarea = (label, key, value = '') => '<label class="field wide">' + escape(label) + '<textarea name="' + key + '">' + escape(value) + '</textarea></label>';
const productChoices = () => state.data.products.filter(x => x.available).map(x => [x.id, x.name]);
const numeric = (data, fields) => Object.fromEntries(fields.map(key => [key, Number(data[key])]));
const split = text => text.split(/[\n,]+/).map(x => x.trim()).filter(Boolean);

function form(title, fields, label, submit, extraButton = '') {
    $('dialog-title').textContent = title;
    $('dialog-title').tabIndex = -1;
    $('dialog-alert').textContent = '';
    $('dialog-content').innerHTML = '<form class="form">' + fields + '<div class="form-footer wide">' + extraButton +
        '<button class="primary" type="submit">' + escape(label) + '</button></div></form>';
    const element = $('dialog-content').querySelector('form');
    element.addEventListener('invalid', event => {
        const details = event.target.closest('details');
        if (details) details.open = true;
    }, true);
    const refund = element.elements.refundStatus;
    if (refund) {
        refund.onchange = () => {
            element.querySelector('.refund-fields').hidden = refund.value === 'none';
            element.elements.expected.closest('label').hidden = refund.value !== 'pending';
            element.elements.reference.closest('label').hidden = refund.value !== 'sent';
            element.elements.reference.required = refund.value === 'sent';
            for (const input of element.querySelectorAll('.refund-fields input, .refund-fields select'))
                input.disabled = Boolean(input.closest('[hidden]'));
        };
        refund.onchange();
    }
    element.onsubmit = async event => {
        event.preventDefault();
        await perform(element, () => submit(Object.fromEntries(new FormData(element))));
    };
    decorate(dialog);
    if (!dialog.open) dialog.showModal();
    $('dialog-title').focus();
    dialog.scrollTop = 0;
}

async function perform(element, run) {
    const controls = [...element.querySelectorAll('button')];
    controls.forEach(x => x.disabled = true);
    $('dialog-alert').textContent = '';
    try {
        const finished = await run();
        if (finished === false) return;
        const label = element.querySelector('[type=submit]').textContent;
        dialog.close();
        await refresh(true);
        if (label !== 'Done' && !$('workspace').hidden && $('alert').hidden) {
            clearTimeout(state.feedback);
            $('feedback').textContent = 'Changes saved';
            $('feedback').hidden = false;
            state.feedback = setTimeout(() => { $('feedback').hidden = true; }, 2100);
        }
    } catch (error) {
        $('dialog-alert').textContent = error.message;
    } finally {
        controls.forEach(x => x.disabled = false);
    }
}

function refundFields(order) {
    const refund = order.refund || {};
    return select('Refund status', 'refundStatus', [['none', 'Pay at pickup / no payment recorded'], ['pending', 'Refund pending'],
        ['sent', 'Refund sent']], refund.status || 'none') +
        '<div class="wide refund-fields">' + field('Refund amount (INR)', 'amount', (refund.amount ?? order.total) / 100, 'number', 'min="0" step="0.01"') +
        select('Refund method', 'method', ['UPI', 'Card', 'Bank transfer', 'Cash', 'Other'].map(method => [method, method]), refund.method) +
        field('Expected send date (optional)', 'expected', refund.expected || '', 'date') +
        field('Refund reference (required when sent)', 'reference', refund.reference || '', 'text', 'maxlength="40"') +
        '<p class="form-note wide">Record the actual refund here after arranging it separately. The app sends the customer these details.</p></div>';
}

const refundInput = x => ({ status: x.refundStatus, amount: Math.round(Number(x.amount || 0) * 100), method: x.method,
    expected: x.refundStatus === 'pending' ? x.expected : '', reference: x.reference });

function modal(action, id) {
    const data = state.data;
    const setup = data.setup;
    const batch = data.batches.find(x => x.id === id);
    const order = data.orders.find(x => x.id === id);
    if (action === 'batch') {
        form(batch ? 'Edit oven batch' : 'Add oven batch',
            select('Product', 'product', productChoices(), batch?.product) +
            select('Oven', 'oven', Array.from({ length: setup.ovenCount || 1 }, (_, i) => [String(i + 1), 'Oven ' + (i + 1)]), String(batch?.oven || 1)) +
            field('Oven start', 'start', batch ? inputTime.format(batch.startAt) : '', 'time', 'required') +
            field('Capacity', 'capacity', batch?.capacity ?? '', 'number', 'min="1" max="100"') +
            field('Spaces reserved for priority', 'priorityReserve', batch?.priorityReserve ?? 0, 'number', 'min="0" max="100" required') +
            '<p class="form-note wide" id="reserve-guide"></p>', 'Save batch',
            x => api('batch', { ...x, id, oven: Number(x.oven), capacity: x.capacity ? Number(x.capacity) : undefined, priorityReserve: Number(x.priorityReserve) }),
            batch ? button('Close batch', 'close-batch', id, 'danger') : '');
        const fields = dialog.querySelector('form').elements;
        const describeReserve = () => {
            const max = product(fields.product.value)?.capacity || 0;
            fields.capacity.max = max;
            fields.capacity.placeholder = 'Default ' + max;
            const total = Number(fields.capacity.value || max);
            fields.priorityReserve.max = total;
            const held = Number(fields.priorityReserve.value);
            const summary = held > total ? 'Reserve up to ' + total + ' spaces.' : held === 0 ?
                'Standard and Priority share all ' + total + ' spaces.' : held === total ?
                    'All ' + total + ' spaces are priority only until release.' :
                    (total - held) + ' shared spaces and ' + held + ' reserved for priority.';
            $('reserve-guide').textContent = summary + (held && held <= total ?
                (setup.priorityRelease ? ' Any unused reserve opens to everyone ' + setup.priorityRelease +
                    ' minutes before baking.' : ' The reserve stays protected until baking begins.') : '');
        };
        fields.product.form.oninput = describeReserve;
        describeReserve();
    } else if (action === 'close-batch') {
        form('Close this batch?', '<p class="form-note wide">Customers will stop seeing this batch in available pickup slots.</p>',
            'Close batch', () => api('batch', { id, close: true }));
    } else if (action === 'customer-details') {
        form('Edit customer details', field('Customer name', 'name', order.name, 'text', 'maxlength="80" required') +
            '<label class="field wide">Customer address<textarea name="customerAddress" maxlength="240" required>' +
            escape(order.customerAddress) + '</textarea></label>', 'Save details',
            x => api('customer-details', { id, version: order.version, ...x }), button('Back', 'order', id));
    } else if (action === 'order') {
        const next = { confirmed: ['baking', 'Start baking'], baking: ['ready', 'Mark ready'], ready: ['collected', 'Mark collected'] }[order.status];
        const customer = '<div class="wide contact"><div class="card-title"><div><strong>' + escape(order.name || 'Name unavailable') +
            '</strong>' + (order.contact ? '<span class="sub">+' + escape(order.contact) + '</span>' : '') + '</div>' +
            (next ? button('Edit details', 'customer-details', id) : '') + '</div><span class="sub">Customer address</span>' +
            '<p>' + escape(order.customerAddress || 'Not provided') + '</p></div>';
        const details = '<div class="form-note wide">' + itemList(order.items) + '<strong>Total ' + price(order.total) + '</strong>' +
            '<p>Pickup ' + fullTime.format(order.pickupAt) + ' IST · ' + escape(statusLabel(order.status)) +
            '</p><div class="booking-line">' + bookingBadge(order.kind) +
            (order.fee ? 'Includes ' + price(order.fee) + ' priority fee' : '') + '</div>' +
            (order.proposal ? '<p>' + (order.proposal.declined ? 'Customer declined ' : 'Offered ') +
                fullTime.format(order.proposal.pickupAt) + '</p>' : '') +
            (order.refund?.status && order.refund.status !== 'none' ? '<p>Refund ' + escape(order.refund.status) + ' · ' +
                price(order.refund.amount) + '</p>' : '') + '</div>';
        const actions = next ? button('Cancel order', 'cancel-order', id, 'quiet') +
            (order.status === 'ready' ? button('No-show', 'missed', id) : '') :
            order.status === 'cancelled' ? button('Update refund', 'refund', id) : '';
        form('Order ' + id, customer + details, next ? next[1] : 'Done',
            () => next ? api('status', { id, status: next[0], version: order.version }) : undefined, actions);
    } else if (action === 'missed') {
        form('Mark as no-show?', '<p class="wide">This closes the order and records a missed pickup.</p>',
            'Mark no-show', () => api('status', { id, status: 'no-show', version: order.version }), button('Back', 'order', id));
    } else if (action === 'cancel-order') {
        form('Cancel ' + id + '?', '<p class="form-note wide">Cancellation releases capacity from batches that have not started.</p>' +
            refundFields(order), 'Cancel booking', async fields => {
            const result = await api('status', { id, status: 'cancelled', version: order.version, refund: refundInput(fields) });
            if (result.result === 'stale_order') throw new Error('This order has already been closed.');
        }, button('Back', 'order', id));
    } else if (action === 'refund') {
        form('Refund for ' + id, refundFields(order), 'Save refund update', x => api('refund', { id, version: order.version, refund: refundInput(x) }));
    } else if (action === 'delay') {
        form('Preview a delay', field('Delay in minutes', 'minutes', 30, 'number', 'min="1" max="360" required') +
            select('Reason shown to customer', 'reason', [['kitchen', 'Kitchen running late'], ['priority', 'Priority batch affected schedule'],
                ['equipment', 'Equipment delay'], ['other', 'Pickup adjustment']]), 'Preview', async x => {
            const preview = await api('preview-delay', { id, minutes: Number(x.minutes), reason: x.reason });
            const summary = preview.shifted.length + ' batches move. ' + preview.customers.filter(y => y.atRisk).length + ' pickups need changes.';
            const changes = preview.customers.filter(y => y.atRisk).map(y => '<li>' + escape(y.id) + ' · ' +
                (y.proposedAt ? 'Offer ' + fullTime.format(y.proposedAt) : 'Contact customer for a new pickup') + '</li>').join('');
            form('Apply the oven delay?', '<p class="form-note wide">' + summary + '</p>' + (changes ? '<ul class="wide">' + changes + '</ul>' : ''),
                'Apply delay', () => api('delay', { id, minutes: Number(x.minutes), reason: x.reason, previewToken: preview.previewToken }));
            return false;
        });
    } else if (action === 'availability') {
        form('Bookings', check('Accept new bookings', 'bookingOpen', setup.bookingOpen) +
            field('Minimum notice (minutes)', 'minimumLead', setup.minimumLead, 'number', 'min="0" max="1440" required') +
            field('Book ahead (days)', 'horizon', setup.horizon, 'number', 'min="1" max="60" required') +
            '<div class="wide"><label class="field">Add a closed date<input type="date" id="closed-date"></label>' +
            '<div id="closures"></div></div>',
            'Save bookings', x => api('settings', { ...numeric(x, ['minimumLead', 'horizon']),
                bookingOpen: x.bookingOpen === 'on', closedDates: [...closures] }));
        const closures = new Set(setup.closedDates);
        const showClosures = () => {
            $('closures').innerHTML = [...closures].sort().map(day => '<button type="button" class="small" data-remove="' +
                escape(day) + '" aria-label="Reopen ' + escape(day) + '">' + escape(day) + ' ×</button>').join('');
        };
        $('closed-date').onchange = event => {
            if (!event.target.value) return;
            closures.add(event.target.value);
            event.target.value = '';
            showClosures();
        };
        $('closures').onclick = event => {
            if (closures.delete(event.target.dataset.remove)) showClosures();
        };
        showClosures();
    } else if (action === 'hours') {
        form('Ovens and hours', field('Number of ovens', 'ovenCount', setup.ovenCount || 1, 'number', 'min="1" max="12" required') +
            '<h3 class="wide">Baking hours (IST)</h3>' +
            field('Oven opens', 'open', setup.open, 'time', 'required') + field('Oven closes', 'close', setup.close, 'time', 'required') +
            '<h3 class="wide">Pickup hours (IST)</h3>' +
            field('Pickups start', 'pickupOpen', setup.pickupOpen, 'time', 'required') + field('Pickups end', 'pickupClose', setup.pickupClose, 'time', 'required'),
            'Save hours', x => api('settings', { ...x, ovenCount: Number(x.ovenCount) }));
    } else if (action === 'location') {
        form('Bakery and pickup', field('Bakery name', 'name', setup.name, 'text', 'required maxlength="300"') +
            field('Support details', 'support', setup.support, 'text', 'maxlength="300"') +
            textarea('Bakery pickup address', 'address', setup.address) + textarea('Pickup instructions', 'pickupNote', setup.pickupNote),
            'Save pickup details', x => api('settings', x));
    } else if (action === 'priority') {
        form('Priority pickup', field('Extra fee per order (₹)', 'priorityFee', setup.priorityFee / 100, 'number', 'step="0.01" min="0" max="1000" required') +
            field('Release before baking (minutes)', 'priorityRelease', setup.priorityRelease, 'number', 'min="0" max="1440" required') +
            '<p class="form-note wide">Set reserved spaces on each batch. Any unused spaces open to standard bookings this many minutes before baking.</p>',
            'Save priority', x => api('settings', { priorityFee: Math.round(Number(x.priorityFee) * 100), priorityRelease: Number(x.priorityRelease) }));
    } else if (action === 'product') {
        const p = product(id) || { available: true, aliases: [], price: 0, bake: 30, cool: 15, pack: 5, turnaround: 5, capacity: 6, maximum: 6 };
        const fields = [['Batch capacity', 'capacity', 100], ['Max per order', 'maximum', 30], ['Bake minutes', 'bake', 720],
            ['Cool minutes', 'cool', 720], ['Pack minutes', 'pack', 360], ['Turnaround minutes', 'turnaround', 240]];
        form(id ? 'Edit product' : 'Add product', field('Product name', 'name', p.name, 'text', 'required maxlength="55"') + field('Short name', 'short', p.short, 'text', 'required maxlength="22"') +
            field('Order unit', 'unit', p.unit, 'text', 'required maxlength="22"') + field('Unit price (₹)', 'price', p.price / 100, 'number', 'required min="0" step="0.01"') +
            check('Show this product in WhatsApp', 'available', p.available) +
            '<details class="wide"><summary>Capacity and preparation times</summary><div class="form">' +
            fields.map(([label, key, max]) => field(label, key, p[key], 'number', 'required min="' + (['capacity', 'maximum', 'bake'].includes(key) ? 1 : 0) + '" max="' + max + '"')).join('') +
            textarea('Other names customers use (one per line)', 'aliases', (p.aliases || []).join('\n')) +
            '</div></details>', 'Save product', x => api('product', { ...x, id: id || 'item-' + crypto.randomUUID().slice(0, 12),
                ...numeric(x, fields.map(field => field[1])), price: Math.round(Number(x.price) * 100), aliases: split(x.aliases), available: x.available === 'on',
            }));
    } else if (action === 'help') {
        const ticket = data.help.find(x => x.id === id);
        form('Reply to customer', '<p class="form-note wide">' + escape(ticket.reason) + '</p>' +
            textarea('WhatsApp response (leave blank to close only)', 'text'), 'Resolve request', x => api('help-reply', { id, ...x }));
    } else if (action === 'manual') {
        form('Add a phone order', field('WhatsApp number with country code', 'phone', '', 'tel', 'required') +
            field('Customer name', 'name', '', 'text', 'maxlength="80"') +
            field('Customer address (optional)', 'customerAddress', '', 'text', 'maxlength="240"') + select('Product', 'product', productChoices()) +
            field('Quantity', 'quantity', 1, 'number', 'min="1" max="30" required') +
            field('Preferred pickup time', 'time', '', 'time', 'required') +
            select('Booking', 'kind', [['standard', 'Standard'], ['priority', 'Priority (+' + price(setup.priorityFee) + ')']]), 'Check availability', async x => {
                const details = { phone: x.phone, name: x.name, customerAddress: x.customerAddress, kind: x.kind, pickupAt: new Date(date.value + 'T' + x.time + ':00+05:30').getTime(),
                    items: [{ product: x.product, quantity: Number(x.quantity) }] };
                const { options } = await api('manual-options', details);
                if (!options.length) throw new Error('There is no capacity for those items at that time.');
                form('Confirm phone order', '<div class="wide">' + bookingBadge(x.kind) + '</div>' + select('Available pickup and total', 'optionId', options.map(o =>
                    [o.id, fullTime.format(o.pickupAt) + ' · ' + price(o.total)])), 'Confirm booking', async ({ optionId }) => {
                    const result = await api('manual-confirm', { ...details, optionId });
                    if (result.result !== 'confirmed') throw new Error('That slot just filled. Check availability again.');
                    date.value = dateFormat.format(result.order.pickupAt);
                    Object.assign(state, { filter: 'active', search: '' });
                });
                return false;
            });
    }
}

function setTab(tab) {
    if (content.inert && state.loading) return;
    state.tab = tab;
    render();
}

document.addEventListener('click', event => {
    const actionButton = event.target.closest('[data-action]');
    const tab = event.target.closest('[data-tab]');
    if (tab) setTab(tab.dataset.tab);
    if (!actionButton) return;
    if (actionButton.dataset.action === 'attention') {
        $('group').value = state.filter = 'attention';
        $('order-search').value = state.search = '';
        filterOrders();
        return;
    }
    if (actionButton.dataset.action === 'batches') setTab('batches');
    else modal(actionButton.dataset.action, actionButton.dataset.id);
});
$('close-dialog').onclick = () => dialog.close();
$('refresh').onclick = () => refresh(true);
content.addEventListener('input', event => {
    if (event.target.id !== 'order-search') return;
    state.search = event.target.value;
    filterOrders();
});
content.addEventListener('change', event => {
    if (event.target.id !== 'group') return;
    state.filter = event.target.value;
    filterOrders();
});
$('today').onclick = () => { date.value = dateFormat.format(Date.now()); date.onchange(); };
date.onchange = () => {
    Object.assign(state, { search: '', filter: 'active', past: false });
    if (!date.value) date.value = dateFormat.format(Date.now());
    content.inert = true;
    content.setAttribute('aria-busy', 'true');
    refresh(true);
};
$('login').onclick = () => !state.config ? location.reload() : login().catch(error => signIn(error.message));
$('logout').onclick = () => {
    sessionStorage.removeItem('oven-token');
    location.assign(state.config.authOrigin + '/logout?' + new URLSearchParams({ client_id: state.config.clientId, logout_uri: callback }));
};

async function boot() {
    state.config = await fetch('/dashboard/config.json').then(response => response.json());
    const params = new URLSearchParams(location.search);
    if (params.has('error')) {
        history.replaceState({}, '', '/dashboard');
        throw new Error('The sign-in request could not be completed.');
    }
    if (params.has('code')) await exchange(params);
    if (!state.config.demo && !sessionStorage.getItem('oven-token')) return signIn();
    await showBoard(params, params.has('code'));
}

async function showBoard(params, entering = false) {
    const reveal = () => {
        $('signin').hidden = true;
        $('logout').hidden = Boolean(state.config.demo);
        document.body.classList.remove('entry');
        if (entering) window.scrollTo(0, 0);
    };
    // Prepare the first real board behind the sign-in screen. A rejected
    // session returns to signIn() without ever starting the camera move.
    $('workspace').hidden = false;
    if (!entering) reveal();
    date.value = state.config.demo && /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : dateFormat.format(Date.now());
    await refresh(true);
    if ($('workspace').hidden) return;
    if (entering) {
        await scene.enter(reveal);
        const heading = document.querySelector('.intro h1');
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
    }
    clearInterval(state.poll);
    state.poll = setInterval(refresh, 5000);
}
for (const [key, offset] of [['prev', -1], ['next', 1]]) {
    $(key).onclick = () => {
        date.valueAsNumber += offset * 86400000;
        date.onchange();
    };
}
$('reveal').onclick = () => {
    const show = $('password').type === 'password';
    $('password').type = show ? 'text' : 'password';
    $('reveal').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
};
$('credentials').onsubmit = async event => {
    event.preventDefault();
    if ($('enter').disabled) return;
    $('enter').disabled = $('login').disabled = true;
    $('credentials').setAttribute('aria-busy', 'true');
    $('enter').textContent = 'Signing in…';
    $('auth-error').textContent = '';
    try {
        const { CognitoAuth } = await import('./cognito.js');
        // Keep the SDK session in memory only. The dashboard retains just the ID token for this tab.
        const storage = new Map();
        const auth = new CognitoAuth(state.config, {
            async getItem(key) { return storage.get(key) ?? null; },
            async setItem(key, value) { storage.set(key, value); },
            async removeItem(key) { storage.delete(key); },
        }, false);
        const result = await auth.signIn({ username: $('email').value.trim(), password: $('password').value });
        if (!result.isSignedIn) return await login();
        const { tokens } = await auth.fetchAuthSession();
        sessionStorage.setItem('oven-token', tokens.idToken.toString());
        storage.clear();
        $('enter').textContent = 'Opening bakery…';
        $('password').type = 'password';
        $('reveal').setAttribute('aria-label', 'Show password');
        document.activeElement?.blur();
        history.replaceState({}, '', '/dashboard');
        await showBoard(new URLSearchParams(), true);
        if ($('signin').hidden) $('credentials').reset();
    } catch (error) {
        $('password').value = '';
        $('auth-error').textContent = ['NotAuthorizedException', 'UserNotFoundException'].includes(error.name)
            ? 'Check your email and password and try again.' : 'Sign-in failed. Try again or use AWS sign-in below.';
    } finally {
        $('enter').disabled = $('login').disabled = false;
        $('credentials').removeAttribute('aria-busy');
        $('password').value = '';
        $('enter').innerHTML = 'Sign in <span aria-hidden="true">➜</span>';
    }
};

boot().catch(error => signIn(error.message));
