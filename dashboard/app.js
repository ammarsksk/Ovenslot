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
const state = { tab: 'board' };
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
    if (response.status === 401) {
        sessionStorage.removeItem('oven-token');
        signIn('Your session expired. Please sign in again.');
        throw new Error('Your session expired.');
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not complete the request.');
    return result;
}

function signIn(message = '') {
    if (dialog.open) dialog.close();
    $('workspace').hidden = true;
    $('logout').hidden = true;
    $('signin').hidden = false;
    $('connection').textContent = 'Baker access';
    $('auth-error').textContent = message;
}

const button = (title, action, id = '', className = 'small') =>
    '<button class="' + className + '" type="button" data-action="' + action + '" data-id="' + escape(id) + '">' + escape(title) + '</button>';
const panel = (title, label, body, action = '') => '<section class="panel"><div class="panel-header"><div><h2>' +
    escape(title) + '</h2>' + (label ? '<p>' + escape(label) + '</p>' : '') + '</div>' + action + '</div>' + body + '</section>';
const empty = message => '<p class="empty">' + escape(message) + '</p>';
const chip = (label, style = '') => '<span class="chip ' + style + '">' + escape(label) + '</span>';
const items = lines => (lines || []).map(item => item.quantity + ' × ' + (item.name || product(item.product)?.name || item.product)).join(', ');
const product = id => state.data.products.find(item => item.id === id);
const statusLabel = value => ({ 'no-show': 'No-show', baking: 'Baking', collected: 'Collected', ready: 'Ready', confirmed: 'Confirmed', cancelled: 'Cancelled' })[value] || value;

function board({ batches, orders, waitlist, help }) {
    const metrics = [['Pickups booked', orders.filter(x => x.status !== 'cancelled').length], ['Ready to collect', orders.filter(x => x.status === 'ready').length],
        ['Priority pickups', orders.filter(x => x.kind === 'priority' && x.status !== 'cancelled').length], ['Pickup changes needed', orders.filter(x => x.atRisk).length]];
    const rows = orders.map(order => '<tr><td>' + escape(order.id) + '<span class="sub">' + escape(order.name || (order.contact ? '+' + order.contact : '')) +
        '</span></td><td>' + escape(items(order.items)) + '<span class="sub">' + price(order.total) + '</span></td><td>' +
        clock.format(order.pickupAt) + (order.atRisk ? '<span class="sub">' + chip('Pickup delay', 'risk') + '</span>' : '') +
        '</td><td>' + chip(order.kind === 'priority' ? 'Priority' : 'Standard', order.kind === 'priority' ? 'priority' : '') +
        '</td><td>' + chip(statusLabel(order.status), ['ready', 'collected'].includes(order.status) ? 'ok' : '') +
        '</td><td>' + button('Manage', 'order', order.id) + '</td></tr>').join('');
    const table = '<div class="table-wrap"><table><thead><tr><th>Order</th><th>Items</th><th>Pickup</th><th>Booking</th><th>Status</th><th>Action</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    const schedule = batches.map(batch => '<article class="card-row"><div class="card-title"><div><strong>' + escape(product(batch.product)?.name || batch.product) +
        '</strong><span class="sub">Oven ' + batch.oven + ' · ' + clock.format(batch.startAt) + ' to ' + clock.format(batch.ovenUntil) +
        ' · Ready ' + clock.format(batch.readyAt) + '</span></div>' + chip(batch.closed ? 'Closed' : !batch.available ? 'Outside oven hours' : batch.used + ' / ' + batch.capacity + ' booked', batch.closed ? '' : batch.available ? 'ok' : 'risk') +
        '</div><span class="sub">' + batch.priorityReserve + (batch.priorityReserve === 1 ? ' space' : ' spaces') + ' reserved for priority before release</span>' +
        (!batch.closed && batch.startAt > Date.now() ? '<div class="actions">' + (!batch.used ? button('Edit', 'batch', batch.id) : '') + (batch.available ? button('Delay', 'delay', batch.id) : '') + '</div>' : '') +
        '</article>').join('');
    return '<div class="metrics">' + metrics.map(([label, value]) => '<div class="metric"><span>' + label + '</span><strong>' + value + '</strong></div>').join('') +
        '</div><div class="columns">' + panel('Pickup orders', 'Bookings from WhatsApp and the dashboard.', rows ? table : empty('No pickups scheduled.'), button('Add phone order', 'manual', '', 'primary')) +
        '<div class="stack">' + panel('Oven batches', 'Times shown in India Standard Time.', schedule || empty('No batches scheduled.'), button('Add batch', 'batch', '', 'small')) +
        panel('Customer requests', '', '<p class="muted">' + waitlist.length + ' waiting for a slot · ' + help.length + ' asking for help</p>', button('View requests', 'requests')) + '</div></div>';
}

function kitchen({ setup, products }) {
    const productsHtml = products.map(item => '<article class="card-row card-title"><div><strong>' + escape(item.name) + '</strong><span class="sub">' +
        price(item.price) + ' per ' + escape(item.unit) + ' · Batch capacity ' + item.capacity + ' · ' + (item.available ? 'Available' : 'Hidden') +
        '</span></div>' + button('Edit', 'product', item.id) + '</article>').join('');
    return '<div class="columns">' + panel('Menu and capacity', '', productsHtml, button('Add product', 'product', '', 'primary')) +
        panel('Booking settings', '', '<p>' + chip(setup.bookingOpen ? 'Accepting bookings' : 'Bookings paused', setup.bookingOpen ? 'ok' : 'risk') + '</p><p class="muted">' +
            escape(setup.name) + '<br>Ovens ' + (setup.ovenCount || 1) + '<br>Pickup hours ' + escape(setup.pickupOpen) + '–' + escape(setup.pickupClose) + '<br>Priority fee ' + price(setup.priorityFee) +
            '<br>Protected spaces release ' + setup.priorityRelease + ' minutes before baking</p>', button('Edit settings', 'settings')) + '</div>';
}

function requests({ help, waitlist, audit, noticeIssues }) {
    const tickets = help.map(ticket => '<article class="card-row card-title"><div><strong>' + escape(ticket.reason) +
        '</strong><span class="sub">+' + escape(ticket.contact) + ' · ' + fullTime.format(ticket.at) + '</span></div>' + button('Reply', 'help', ticket.id) + '</article>').join('');
    const waiting = waitlist.map(item => '<article class="card-row card-title"><div><strong>' + escape(items(item.items)) +
        '</strong><span class="sub">' + fullTime.format(item.pickupAt) + ' · ' + escape(item.kind) + '</span></div>' + chip(item.state) + '</article>').join('');
    return '<div class="columns"><div class="stack">' + panel('Customer support', '', tickets || empty('No open requests.')) +
        panel('Pickup waitlist', 'Offers are sent automatically when capacity becomes available.', waiting || empty('Nobody is waiting.')) +
        '</div><div class="stack">' + panel('WhatsApp delivery', '', '<p class="muted">' + noticeIssues + ' notifications with delivery issues</p>') +
        panel('Recent activity', '', audit.length ? '<ul class="activity">' + audit.map(x =>
            '<li><strong>' + escape(x.kind.replaceAll('.', ' ')) + '</strong> · ' + fullTime.format(x.at) + '</li>').join('') + '</ul>' : empty('No recent activity.')) +
        '</div></div>';
}

function render() {
    if (!state.data) return;
    $('bakery-name').textContent = state.data.setup.name;
    $('day-label').textContent = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: ist }).format(new Date(date.value + 'T12:00:00+05:30'));
    for (const tab of document.querySelectorAll('[data-tab]')) {
        if (tab.dataset.tab === state.tab) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
    }
    content.innerHTML = { board, kitchen, requests }[state.tab](state.data);
    content.setAttribute('aria-busy', 'false');
}

async function refresh(force = false) {
    if (($('workspace').hidden || dialog.open) && !force) return;
    const forDate = date.value;
    try {
        const data = await api('dashboard');
        if (forDate !== date.value) return;
        const snapshot = JSON.stringify([forDate, data]);
        if (snapshot !== state.snapshot) {
            const focused = content.contains(document.activeElement) ? document.activeElement.dataset : {};
            const { action, id } = focused;
            state.snapshot = snapshot;
            state.data = data;
            render();
            if (action) [...content.querySelectorAll('[data-action]')]
                .find(button => button.dataset.action === action && button.dataset.id === id)?.focus({ preventScroll: true });
        }
        $('connection').textContent = state.config.demo ? 'Local preview' : 'Live';
        $('alert').hidden = true;
    } catch (error) {
        $('connection').textContent = 'Connection issue';
        $('alert').textContent = error.message;
        $('alert').hidden = false;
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
    $('dialog-alert').textContent = '';
    $('dialog-content').innerHTML = '<form class="form">' + fields + '<div class="form-footer wide">' + extraButton +
        '<button class="primary" type="submit">' + escape(label) + '</button></div></form>';
    const element = $('dialog-content').querySelector('form');
    element.onsubmit = async event => {
        event.preventDefault();
        await perform(element, () => submit(Object.fromEntries(new FormData(element))));
    };
    if (!dialog.open) dialog.showModal();
}

async function perform(element, run) {
    const controls = [...element.querySelectorAll('button')];
    controls.forEach(x => x.disabled = true);
    $('dialog-alert').textContent = '';
    try {
        const finished = await run();
        if (finished === false) return;
        dialog.close();
        await refresh(true);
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
        field('Refund amount (INR)', 'amount', (refund.amount ?? order.total) / 100, 'number', 'min="0" step="0.01"') +
        select('Refund method', 'method', ['UPI', 'Card', 'Bank transfer', 'Cash', 'Other'].map(method => [method, method]), refund.method) +
        field('Expected send date (optional)', 'expected', refund.expected || '', 'date') +
        field('Refund reference (required when sent)', 'reference', refund.reference || '', 'text', 'maxlength="40"') +
        '<p class="form-note wide">Record the actual refund here after arranging it separately. The app sends the customer these details.</p>';
}

const refundInput = x => ({ status: x.refundStatus, amount: Math.round(Number(x.amount) * 100), method: x.method,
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
            '<p class="form-note wide">Leave capacity blank to use the product default.</p>', 'Save batch',
            x => api('batch', { ...x, id, oven: Number(x.oven), capacity: x.capacity ? Number(x.capacity) : undefined, priorityReserve: Number(x.priorityReserve) }),
            batch ? button('Close batch', 'close-batch', id, 'danger') : '');
    } else if (action === 'close-batch') {
        form('Close this batch?', '<p class="form-note wide">Customers will stop seeing this batch in available pickup slots.</p>',
            'Close batch', () => api('batch', { id, close: true }));
    } else if (action === 'order') {
        const choices = { confirmed: [['baking', 'Start baking'], ['cancelled', 'Cancel booking']],
            baking: [['ready', 'Mark ready for pickup'], ['cancelled', 'Cancel booking']],
            ready: [['collected', 'Mark collected'], ['no-show', 'Mark no-show'], ['cancelled', 'Cancel booking']] };
        const options = choices[order.status] || [];
        const details = '<p class="form-note wide">' + escape(items(order.items)) + ' · ' + price(order.total) + '<br>Pickup ' +
            fullTime.format(order.pickupAt) + ' · ' + escape(statusLabel(order.status)) +
            (order.proposal ? '<br>Revised pickup offered for ' + fullTime.format(order.proposal.pickupAt) : '') +
            (order.refund?.status && order.refund.status !== 'none' ? '<br>Refund ' + escape(order.refund.status) + ' · ' + price(order.refund.amount) : '') + '</p>';
        form('Order ' + id, details + (options.length ? select('Next step', 'status', options) : ''), options.length ? 'Continue' : 'Done', x => {
            if (x.status === 'cancelled') {
                form('Cancel ' + id + '?', '<p class="form-note wide">Cancellation releases capacity from batches that have not started.</p>' +
                    refundFields(order), 'Cancel booking', async fields => {
                    const result = await api('status', { id, status: x.status, version: order.version, refund: refundInput(fields) });
                    if (result.result === 'stale_order') throw new Error('This order has already been closed.');
                });
                return false;
            }
            return x.status ? api('status', { id, status: x.status, version: order.version }) : undefined;
        }, order.status === 'cancelled' ? button('Update refund', 'refund', id) : '');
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
    } else if (action === 'settings') {
        form('Booking settings', field('Bakery name', 'name', setup.name, 'text', 'required') + field('Support details', 'support', setup.support) +
            field('Number of ovens', 'ovenCount', setup.ovenCount || 1, 'number', 'min="1" max="12" required') +
            field('Oven opens', 'open', setup.open, 'time', 'required') + field('Oven closes', 'close', setup.close, 'time', 'required') +
            field('Pickups start', 'pickupOpen', setup.pickupOpen, 'time', 'required') + field('Pickups end', 'pickupClose', setup.pickupClose, 'time', 'required') +
            field('Minimum lead time (minutes)', 'minimumLead', setup.minimumLead, 'number', 'min="0" max="1440" required') +
            field('Booking horizon (days)', 'horizon', setup.horizon, 'number', 'min="1" max="60" required') +
            field('Priority surcharge (₹)', 'priorityFee', setup.priorityFee / 100, 'number', 'step="0.01" min="0" max="1000" required') +
            field('Release priority reserve (minutes before baking)', 'priorityRelease', setup.priorityRelease, 'number', 'min="0" max="1440" required') +
            textarea('Pickup address', 'address', setup.address) + textarea('Pickup instructions', 'pickupNote', setup.pickupNote) +
            textarea('Closed dates (YYYY-MM-DD, one per line)', 'closedDates', setup.closedDates.join('\n')) +
            check('Accept customer bookings', 'bookingOpen', setup.bookingOpen), 'Save settings', x => api('settings', { ...x,
                ...numeric(x, ['minimumLead', 'horizon', 'priorityRelease', 'ovenCount']), priorityFee: Math.round(Number(x.priorityFee) * 100),
                bookingOpen: x.bookingOpen === 'on', closedDates: split(x.closedDates),
            }));
    } else if (action === 'product') {
        const p = product(id) || { available: true, aliases: [], price: 0, bake: 30, cool: 15, pack: 5, turnaround: 5, capacity: 6, maximum: 6 };
        const fields = [['Batch capacity', 'capacity', 100], ['Max per order', 'maximum', 30], ['Bake minutes', 'bake', 720],
            ['Cool minutes', 'cool', 720], ['Pack minutes', 'pack', 360], ['Turnaround minutes', 'turnaround', 240]];
        form(id ? 'Edit product' : 'Add product', (!id ? field('Product ID', 'id', '', 'text', 'required pattern="[a-z][a-z0-9-]{1,30}"') : '') +
            field('Product name', 'name', p.name, 'text', 'required maxlength="55"') + field('Short name', 'short', p.short, 'text', 'required maxlength="22"') +
            field('Order unit', 'unit', p.unit, 'text', 'required maxlength="22"') + field('Unit price (₹)', 'price', p.price / 100, 'number', 'required min="0" step="0.01"') +
            fields.map(([label, key, max]) => field(label, key, p[key], 'number', 'required min="' + (['capacity', 'maximum', 'bake'].includes(key) ? 1 : 0) + '" max="' + max + '"')).join('') +
            textarea('Other names customers use (one per line)', 'aliases', p.aliases.join('\n')) +
            check('Show this product in WhatsApp', 'available', p.available), 'Save product', x => api('product', { ...x, id: id || x.id,
                ...numeric(x, fields.map(field => field[1])), price: Math.round(Number(x.price) * 100), aliases: split(x.aliases), available: x.available === 'on',
            }));
    } else if (action === 'help') {
        const ticket = data.help.find(x => x.id === id);
        form('Reply to customer', '<p class="form-note wide">' + escape(ticket.reason) + '</p>' +
            textarea('WhatsApp response (leave blank to close only)', 'text'), 'Resolve request', x => api('help-reply', { id, ...x }));
    } else if (action === 'manual') {
        form('Add a phone order', field('WhatsApp number with country code', 'phone', '', 'tel', 'required') +
            field('Customer name', 'name') + select('Product', 'product', productChoices()) +
            field('Quantity', 'quantity', 1, 'number', 'min="1" max="30" required') +
            field('Preferred pickup time', 'time', '', 'time', 'required') +
            select('Booking', 'kind', [['standard', 'Standard'], ['priority', 'Priority']]), 'Check availability', async x => {
                const details = { phone: x.phone, name: x.name, kind: x.kind, pickupAt: new Date(date.value + 'T' + x.time + ':00+05:30').getTime(),
                    items: [{ product: x.product, quantity: Number(x.quantity) }] };
                const { options } = await api('manual-options', details);
                if (!options.length) throw new Error('There is no capacity for those items at that time.');
                form('Confirm phone order', select('Available pickup and total', 'optionId', options.map(o =>
                    [o.id, fullTime.format(o.pickupAt) + ' · ' + price(o.total)])), 'Confirm booking', async ({ optionId }) => {
                    const result = await api('manual-confirm', { ...details, optionId });
                    if (result.result !== 'confirmed') throw new Error('That slot just filled. Check availability again.');
                });
                return false;
            });
    }
}

function setTab(tab) {
    state.tab = tab;
    render();
}

document.addEventListener('click', event => {
    const actionButton = event.target.closest('[data-action]');
    const tab = event.target.closest('[data-tab]');
    if (tab) setTab(tab.dataset.tab);
    if (!actionButton) return;
    if (actionButton.dataset.action === 'requests') setTab('requests');
    else modal(actionButton.dataset.action, actionButton.dataset.id);
});
$('close-dialog').onclick = () => dialog.close();
$('refresh').onclick = () => refresh(true);
date.onchange = () => {
    if (!date.value) date.value = dateFormat.format(Date.now());
    content.setAttribute('aria-busy', 'true');
    refresh(true);
};
$('login').onclick = () => login().catch(error => signIn(error.message));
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
    $('workspace').hidden = false;
    $('logout').hidden = Boolean(state.config.demo);
    date.value = state.config.demo && /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : dateFormat.format(Date.now());
    await refresh(true);
    setInterval(refresh, 5000);
}
boot().catch(error => signIn(error.message));
