import { contactField } from './records.js';
import { randomUUID } from 'node:crypto';
import { formatTime, money, timeOn } from './kitchen.js';
import { refundText } from './refunds.js';

const main = ['home', 'Main menu'];
const days = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
const dateLabel = date => days.format(timeOn(date, '12:00'));
const pickupLabel = order => order.date ? dateLabel(order.date) : formatTime(order.pickupAt);
const clip = (value, max) => Array.from(String(value)).slice(0, max).join('');
const kindName = kind => kind === 'priority' ? 'Priority' : 'Standard';
const statusName = status => ({
    confirmed: 'Confirmed', baking: 'Baking', ready: 'Ready for pickup', collected: 'Collected', cancelled: 'Cancelled', 'no-show': 'Pickup missed',
})[status] || 'Order update';

function pageOf(rows, rawPage, action, controls = []) {
    const pageSize = Math.min(6, 8 - controls.length);
    const page = Math.max(0, Math.min(Number(rawPage) || 0, Math.ceil(rows.length / pageSize) - 1));
    return [
        ...rows.slice(page * pageSize, (page + 1) * pageSize),
        ...(page > 0 ? [[action + ':' + (page - 1), 'Previous page']] : []),
        ...((page + 1) * pageSize < rows.length ? [[action + ':' + (page + 1), 'More options']] : []),
        ...controls,
    ];
}

function screen(title, summary, next, rows, data = {}) {
    const key = randomUUID().slice(0, 8);
    const header = clip(title, 60);
    const instruction = 'Next: ' + next;
    const body = [clip(summary, 938 - instruction.length), instruction].filter(Boolean).join('\n\n');
    const choiceId = action => 'ovenslot:' + key + ':' + action;
    const message = rows.length <= 3 ? { kind: 'buttons', header, body,
        buttons: rows.map(([id, label]) => ({ id: choiceId(id), title: clip(label, 20) })),
    } : { kind: 'list', header, body, button: 'Choose an option', sections: [{ title: 'Available actions',
        rows: rows.map(([id, label, description]) => ({ id: choiceId(id), title: clip(label, 24),
            ...(description && { description: clip(description, 72) }),
        })),
    }] };
    return { state: { ...data, daily: true, key, actions: rows.map(r => r[0]), prompt: message }, message, text: header + '\n' + body };
}

const summaryOfOrder = order => order.items.map(item => item.quantity + ' x ' + item.name).join('\n');
const reasons = {
    ingredient: 'Menu or ingredient question', pickup: 'Pickup or location question',
    booking: 'Help with a booking', other: 'Request a callback',
};

export async function customerMessage({ job, state = {}, booking, geocode, now = Date.now() }) {
    // Discard pre-upgrade time menus and quotes, never replay their choices.
    if (!state.daily) state = {};
    const customerId = job.address?.to || job.sender;
    // Empty when the WhatsApp name has emoji or digits, so the customer types it instead.
    const profileName = contactField('name', job.profileName);
    const api = (action, data = {}) => booking(action, { ...data, customerId, address: job.address, requestId: job.id });
    const { products, bakery } = await api('catalog');
    const productFor = id => products.find(product => product.id === id);
    // Shown while building the basket. The priority fee is added later at review.
    const itemsTotal = items => items.every(item => productFor(item.product))
        ? 'Items total: ' + money(items.reduce((sum, item) => sum + item.quantity * productFor(item.product).price, 0)) : '';
    const draft = state.draft || { items: [] };
    const activeOrder = draft.orderId;
    const backFor = value => value.orderId ? ['order:' + value.orderId, 'Keep current order'] : main;
    const orderBack = backFor(draft);
    const pause = () => screen('Booking availability', 'The bakery has paused new bookings. You can still check an existing order.',
        'Open My orders or go back to the main menu.', [['orders', 'My orders'], main]);
    const home = (summary = '') => screen(bakery.name + ' | Main menu', summary || 'Choose what you want to do with OvenSlot.',
        'Start a booking, check an order, or get help.', [['start', 'Book a pickup'], ['orders', 'My orders'], ['help', 'Get help']]);

    function productsMenu(value, page = 0, note = '') {
        if (!bakery.open && !value.orderId) return pause();
        const choices = products.map(product => ['product:' + product.id, product.short, money(product.price) + ' per ' + product.unit]);
        const text = choices.length ? 'Choose a product to add.' : 'The bakery has no items on the menu right now.';
        return screen('Step 1 of 5 | Choose items', [note, text].filter(Boolean).join('\n\n'),
            choices.length ? 'Select an item, or return to your basket.' : 'Go back or ask the baker for help.',
            pageOf(choices, page, 'catalog', value.items.length ? [['cart', 'View basket'], backFor(value)] : [['help', 'Get help'], backFor(value)]),
            { draft: value });
    }

    function quantity(product, page = 0) {
        if (!product) return productsMenu(draft, 0, 'That item is no longer available.');
        const existing = draft.items.find(item => item.product === product.id);
        const choices = Array.from({ length: product.maximum }, (_, index) => {
            const count = index + 1;
            return ['qty:' + count, String(count), money(count * product.price) + ' total'];
        });
        return screen('Step 1 of 5 | Choose quantity',
            product.name + '\n' + money(product.price) + ' per ' + product.unit +
            (existing ? '\nIn your basket: ' + existing.quantity : ''), 'Select how many you want.',
            pageOf(choices, page, 'quantity', [
                ...(existing ? [['remove:' + product.id, 'Remove item']] : []), ['cart', 'Back to basket'],
            ]), { draft, product: product.id });
    }

    function cart(value, note = '') {
        if (!value.items.length) return productsMenu(value, 0, note);
        const rows = value.items.map(item => item.quantity + ' x ' + (productFor(item.product)?.name || item.product));
        return screen('Step 1 of 5 | Your basket', [note, [...rows, itemsTotal(value.items)].filter(Boolean).join('\n')].filter(Boolean).join('\n\n'),
            'Choose a booking type to continue, or update your items.',
            [['types', 'Booking type'], ['catalog:0', 'Add an item'], ['edit-items:0', 'Edit items'], backFor(value)], { draft: value });
    }

    function editItems(page = 0, value = draft, note = '') {
        return screen('Step 1 of 5 | Edit items', [note, [...value.items.map(item => item.quantity + ' x ' +
            (productFor(item.product)?.name || item.product)), itemsTotal(value.items)].filter(Boolean).join('\n')].filter(Boolean).join('\n\n'),
            'Select an item to change its quantity or remove it.',
            pageOf(value.items.map(item => ['edit:' + item.product, productFor(item.product)?.short || item.product,
                'Quantity ' + item.quantity]), page, 'edit-items', [['cart', 'Back to basket'], backFor(value)]), { draft: value });
    }

    function types(note = '', value = draft) {
        if (value.items.some(item => !productFor(item.product) || item.quantity > productFor(item.product).maximum)) {
            return cart(value, 'The menu changed. Edit your basket before choosing a pickup.');
        }
        return screen('Step 2 of 5 | Booking type', [note,
            'Standard • Menu price. Orders are made in the order received.\n\nPriority • Adds ' + money(bakery.priorityFee) +
            ' per order. Goes ahead of waiting standard orders. Baking already underway continues.\n\nBoth use the same daily limit. Collect after the bakery marks your order ready.',
        ].filter(Boolean).join('\n\n'), 'Choose a booking type to see pickup days.',
        [['days:standard:0', 'Standard'], ['days:priority:0', 'Priority'], ['cart', 'Back to basket'], backFor(value)], { draft: value });
    }

    async function dates(kind, page = 0, waitlist = false, note = '') {
        if (!bakery.open) return pause();
        const { days } = await api('browse', { ...draft, kind });
        const full = days.filter(row => row.full);
        const choices = waitlist ? full : days.filter(row => !row.full);
        const controls = [['types', 'Booking types'], orderBack];
        const rows = choices.map(({ date }) => [(waitlist ? 'wait-review:' : 'quote:') + kind + ':' + date, dateLabel(date)]);
        if (!waitlist && !activeOrder && full.length) {
            // WhatsApp has no disabled list rows. Full dates are information only.
            controls.unshift(['wait-days:' + kind + ':0', 'Join a waitlist']);
        }
        const list = pageOf(rows, page, (waitlist ? 'wait-days:' : 'days:') + kind, controls);
        const booked = !waitlist && full.length ? full.slice(0, 8).map(row => dateLabel(row.date) + ' (Booked out)').join('\n') +
            (full.length > 8 ? '\n+' + (full.length - 8) + ' more booked out' : '') : '';
        const prompt = choices.length ? (waitlist ? 'Choose a full day to wait for. This does not book an order.' :
            'Choose an available day, then check your name and address.') :
            full.length && !activeOrder ? 'Join a waitlist or return to the menu.' : 'Go back and check again later.';
        return screen(waitlist ? 'Waitlist | Choose a day' : 'Step 3 of 5 | Pickup day',
            [note, kindName(kind) + (waitlist ? ' waitlist' : ' pickup') + ' • India dates',
                !choices.length && (waitlist ? 'No full days to wait for.' : 'No days are open for new orders right now.'), booked]
                .filter(Boolean).join('\n\n'), prompt, list, { draft });
    }

    async function review(kind, date) {
        const { options } = await api('quote', { ...draft, kind, date });
        if (!options[0]) return dates(kind, 0, false, 'Availability changed. Check the latest days below.');
        return checkout(draft, options[0]);
    }

    function ask(field, value, quote, offerId, error = '') {
        const name = field === 'name';
        const rest = [
            ...(value.name && value.customerAddress ? [['review', 'Back to review']] : []),
            ...(offerId ? [['decline-wait:' + offerId, 'Decline offer']] : [['types', 'Change pickup']]),
            backFor(value),
        ];
        // WhatsApp shows at most three reply buttons. Anything more would hide the shortcuts in a list.
        const controls = name ? (profileName ? [['use-profile-name', 'Use my WhatsApp name'], ['more', 'More options']] : rest) :
            [['share-location', 'Use my location'], ['edit-name', 'Change name'], ['more', 'More options']];
        const details = name ? 'The baker needs your name and address for this order. You will collect it at the bakery.' +
            (profileName ? '\n\nYour WhatsApp name: ' + profileName : '') :
            'Name: ' + value.name + '\nPlease include your building or street, area and city. This is a pickup order.';
        return screen('Step 4 of 5 | ' + (name ? 'Your name' : 'Your address'),
            [error, details, 'Pickup: ' + pickupLabel(quote)].filter(Boolean).join('\n\n'),
            name ? 'Type your full name in one message' + (profileName ? ', or tap Use my WhatsApp name.' : '.') :
                'Type your address in one message, or tap Use my location to share it from WhatsApp.',
            controls, { draft: value, quote, offerId, contactField: field });
    }

    function moreOptions() {
        const field = state.contactField;
        const { quote, offerId } = state;
        const rows = [
            [field === 'name' ? 'edit-name' : 'edit-address', field === 'name' ? 'Back to name' : 'Back to address'],
            ...(draft.name && draft.customerAddress ? [['review', 'Back to review']] : []),
            ...(offerId ? [['decline-wait:' + offerId, 'Decline offer']] : [['types', 'Change pickup']]),
            backFor(draft),
        ];
        return screen('Step 4 of 5 | More options', 'Choose what to do, or type your ' + (field === 'name' ? 'name' : 'address') + ' now.',
            'Pick an option, or type your answer.', rows, { draft, quote, offerId, contactField: field });
    }

    function roomStep(found, error = '') {
        return screen('Step 4 of 5 | Flat or room', [error, 'Nearest address: ' + found].filter(Boolean).join('\n\n'),
            'Type your flat, room or hostel in one message, for example H2 Room 204.',
            [['use-found', 'Use as is'], ['edit-address', 'Type full address']],
            { draft, quote: state.quote, offerId: state.offerId, contactField: 'room', found });
    }

    function checkout(value, quote, offerId) {
        if (!contactField('name', value.name)) return ask('name', value, quote, offerId);
        if (!contactField('customerAddress', value.customerAddress)) return ask('customerAddress', value, quote, offerId);
        const changing = Boolean(value.orderId);
        const info = [value.name, 'Your address: ' + value.customerAddress,
            'Pickup day: ' + pickupLabel(quote),
            kindName(quote.kind) + (quote.kind === 'priority' ? ' | Priority fee: ' + money(quote.fee) : ''),
            'Total: ' + money(quote.total) + ' • Pay at pickup',
            changing ? 'Your current booking stays in place until you confirm this change.' : '',
        ].filter(Boolean).join('\n');
        const items = quote.lines.map(item => item.quantity + ' x ' + clip(item.name, 26)).join('\n');
        const controls = changing ? [['confirm', 'Confirm change']] : offerId ? [['confirm', 'Confirm pickup']] :
            [['confirm-updates', 'Confirm & notify']];
        return screen('Step 5 of 5 | Review and confirm', items + '\n\n' + info,
            changing || offerId ? 'Check your details, then confirm or go back.' :
                'Confirm to receive WhatsApp order updates, including when to collect. You can turn them off in My orders.',
            [...controls, ['edit-name', 'Change name'], ['edit-address', 'Change address'],
                ...(offerId ? [['decline-wait:' + offerId, 'Decline offer']] : [['types', 'Change pickup'], ['cart', 'Edit basket']]),
                backFor(value)], { draft: value, quote, offerId });
    }

    async function orders(page = 0, note = '') {
        const { orders: records } = await api('orders');
        const rows = records.map(order => ['order:' + order.id, order.id,
            statusName(order.status) + ' | ' + pickupLabel(order)]);
        return screen('My orders | Choose an order', [note, records.length ?
            'This list shows your latest bookings.' : 'There are no orders on this WhatsApp account yet.'].filter(Boolean).join('\n\n'),
            records.length ? 'Select a booking to see its current status or make changes.' : 'Start a booking or go back to the main menu.',
            pageOf(rows, page, 'orders', [['updates', 'Pickup updates'], records.length ? main : ['start', 'Book a pickup']]));
    }

    async function manage(id, note = '') {
        const { orders: records, bakery: related } = await api('orders');
        const order = records.find(record => record.id === id);
        if (!order) return orders(0, 'That booking is unavailable on this WhatsApp account.');
        const details = [note, 'Status: ' + statusName(order.status), summaryOfOrder(order), 'Pickup: ' + pickupLabel(order),
            'Booking: ' + kindName(order.kind) + '\nTotal: ' + money(order.total)];
        if (order.status === 'cancelled') details.push(refundText(order.refund));
        else details.push(related.address ? 'Bakery pickup address: ' + related.address : 'Pickup address: Choose Get help to ask the bakery.', related.pickupNote);
        const rows = [];
        if (order.atRisk) {
            details.push(order.proposal?.pickupAt ? 'Proposed pickup: ' + pickupLabel(order.proposal) +
                (order.proposal.declined ? '\nYou declined this change. The baker can see your response.' : '') :
                'The baker needs to arrange a new pickup time.');
            if (order.proposal?.pickupAt > now && !order.proposal.declined) rows.push(
                ['accept-delay:' + id + ':' + order.proposal.id, 'Accept new pickup'],
                ['decline-delay:' + id + ':' + order.proposal.id, 'Decline new pickup']);
        }
        if (order.editable) rows.push(['change:' + id, 'Change pickup'], ['change-items:' + id, 'Change items'], ['cancel:' + id, 'Cancel booking']);
        rows.push(['order:' + id, 'Refresh status'], ['orders', 'All my orders'], ['help', 'Get help'], main);
        return screen('Order status | ' + id, details.filter(Boolean).join('\n\n'),
            order.atRisk && order.proposal?.pickupAt > now && !order.proposal.declined
                ? 'Accept or decline the revised pickup.'
                : 'Refresh to check the latest status, or choose an order action.', rows);
    }

    async function change(id, edit) {
        const { orders: records } = await api('orders');
        const order = records.find(record => record.id === id);
        if (!order?.editable) return manage(id, 'This booking can no longer be changed here.');
        const next = { orderId: id, name: order.name, customerAddress: order.customerAddress, items: order.items.map(({ product, quantity }) => ({ product, quantity })) };
        return edit ? editItems(0, next, 'Your current booking stays in place until you confirm a change.') :
            types('Your current booking stays in place until you confirm a change.', next);
    }

    async function cancelReview(id) {
        const { orders: records } = await api('orders');
        const order = records.find(record => record.id === id);
        if (!order?.editable) return manage(id, 'This booking can no longer be cancelled here.');
        return screen('Cancel booking | Review', id + '\n\n' + summaryOfOrder(order) + '\n\nPickup: ' + pickupLabel(order) +
            '\nTotal: ' + money(order.total), 'Confirm cancellation or keep your booking.',
            [['cancel-confirm', 'Confirm cancellation'], ['order:' + id, 'Keep booking']],
            { cancellation: { orderId: id, orderVersion: order.version } });
    }

    async function updateSettings(note = '') {
        const { updates } = await api('orders');
        return screen('Pickup updates | Preferences', [note, 'WhatsApp pickup updates are ' + (updates ? 'on' : 'off') +
            '. They include status and ready notices.'].filter(Boolean).join('\n\n'),
            'Choose whether to receive updates.', [[updates ? 'updates-off' : 'updates-on', updates ? 'Turn off updates' : 'Turn on updates'],
                ['orders', 'My orders'], main]);
    }

    function waitReview(kind, date) {
        return screen('Waitlist | Review request', dateLabel(date) + '\nBooking type: ' + kindName(kind) +
            '\nYou will receive an offer if an eligible spot opens. Joining enables pickup updates.',
            'Join the waitlist or go back. Accept the offer later to book.',
            [['wait-confirm', 'Join waitlist'], ['types', 'Pickup types'], orderBack],
            { draft, wait: { kind, date } });
    }

    function help() {
        return screen('Help | Choose a topic', bakery.support ? 'Bakery contact: ' + bakery.support : 'You can send a request to the baker.',
            'Choose the topic that best fits your request.', [
                ...Object.entries(reasons).map(([id, title]) => ['support:' + id, title]), main,
            ]);
    }

    async function action(verb, a, b) {
        switch (verb) {
        case 'home': return home();
        case 'start': {
            if (!bakery.open) return pause();
            const { days } = await api('browse');
            if (!days.length) return screen('No open days', 'The bakery has no open pickup days.',
                'Check again later or contact the bakery.', [['start', 'Check again'], ['help', 'Get help'], main]);
            if (days.every(row => row.full)) return screen('All days booked out',
                days.slice(0, 8).map(row => dateLabel(row.date) + ' (Booked out)').join('\n'),
                'Build a basket for the waitlist or check back later.',
                [['wait-start', 'Waitlist basket'], ['start', 'Check again'], main]);
            return productsMenu({ items: [] });
        }
        case 'wait-start': return productsMenu({ items: [] }, 0, 'Choose items to check for an opening or join a waitlist.');
        case 'catalog': return productsMenu(draft, a);
        case 'product': return draft.items.length >= 8 && !draft.items.some(item => item.product === a)
            ? cart(draft, 'You can include up to eight different items.') : quantity(productFor(a));
        case 'quantity': return quantity(productFor(state.product), a);
        case 'qty': {
            const product = productFor(state.product);
            if (!product || Number(a) > product.maximum) return cart(draft, 'This quantity is no longer available.');
            const items = [...draft.items.filter(item => item.product !== product.id), { product: product.id, quantity: Number(a) }];
            return cart({ ...draft, items });
        }
        case 'cart': return cart(draft);
        case 'edit-items': return editItems(a);
        case 'edit': return productFor(a) ? quantity(productFor(a)) :
            screen('Step 1 of 5 | Menu change', 'That item is no longer offered.', 'Remove it to update your basket.',
                [['remove:' + a, 'Remove item'], ['cart', 'Back to basket']], { draft });
        case 'remove': return cart({ ...draft, items: draft.items.filter(item => item.product !== a) });
        case 'types': return types();
        case 'days': return dates(a, b);
        case 'wait-days': return dates(a, b, true);
        case 'quote': return review(a, b);
        case 'edit-name': return ask('name', draft, state.quote, state.offerId);
        case 'edit-address': return ask('customerAddress', draft, state.quote, state.offerId);
        case 'review': return checkout(draft, state.quote, state.offerId);
        case 'more': return state.contactField ? moreOptions() : home();
        case 'use-profile-name': {
            const name = contactField('name', job.profileName);
            if (!name) return ask('name', draft, state.quote, state.offerId, 'We could not use your WhatsApp name. Please type it.');
            return checkout({ ...draft, name }, state.quote, state.offerId);
        }
        case 'share-location': {
            const body = 'Tap Send location. We will suggest an address and show it to you first. The location itself is not saved. Or just type your address.';
            return { state, message: { kind: 'location_request', body }, text: body };
        }
        case 'use-found': {
            const customerAddress = contactField('customerAddress', state.found);
            return customerAddress ? checkout({ ...draft, customerAddress }, state.quote, state.offerId)
                : ask('customerAddress', draft, state.quote, state.offerId);
        }
        case 'add-room': return state.found ? roomStep(state.found) : ask('customerAddress', draft, state.quote, state.offerId);
        case 'confirm':
        case 'confirm-updates': {
            const { quote, offerId } = state;
            // Old review buttons must also go through the details step.
            if (!contactField('name', draft.name) || !contactField('customerAddress', draft.customerAddress))
                return checkout(draft, quote, offerId);
            const result = await api(offerId ? 'waitlist-confirm' : activeOrder ? 'change' : 'confirm', {
                optionId: quote.id, orderId: quote.orderId, orderVersion: quote.orderVersion, id: offerId,
                name: draft.name, customerAddress: draft.customerAddress, enableUpdates: verb === 'confirm-updates',
            });
            if (offerId) return result.order ? manage(result.order.id, 'Your waitlist pickup is confirmed.') :
                home('That offer expired or changed. Check your latest offer or start a new booking.');
            if (result.result === 'unavailable') return dates(quote.kind, 0, false, 'That pickup or price changed. Choose again to review the latest total.');
            if (!result.order) return orders(0, 'That booking changed. Open it again to see its current status.');
            return manage(result.order.id, activeOrder ? 'Your change is confirmed.' : 'Your order is confirmed. Wait for our ready message before collecting.');
        }
        case 'orders': return orders(a);
        case 'order': return manage(a);
        case 'change': return change(a, false);
        case 'change-items': return change(a, true);
        case 'cancel': return cancelReview(a);
        case 'cancel-confirm': {
            const { orderId } = state.cancellation;
            const result = await api('cancel', state.cancellation);
            if (result.result !== 'cancelled') return manage(orderId, 'The order changed or baking has started.');
            return screen('Order cancelled', orderId + '\n\n' + refundText(result.order.refund),
                'Check your orders or return to the main menu.', [['orders', 'My orders'], main]);
        }
        case 'accept-delay':
        case 'decline-delay': {
            const outcome = await api('resolve-delay', { orderId: a, proposalId: b, accept: verb === 'accept-delay' });
            return manage(a, ({
                declined: 'The baker can see that you declined. Your scheduled pickup is unchanged.',
                changed: 'Your revised pickup is confirmed.',
            })[outcome.result] || 'This pickup proposal was updated.');
        }
        case 'wait-review': return waitReview(a, b);
        case 'wait-confirm': {
            const result = await api('waitlist', { ...draft, ...state.wait });
            if (result.result !== 'waitlisted') return dates(state.wait.kind, 0, false, 'That date is no longer full. Check availability again.');
            await api('updates', { enabled: true });
            return screen('Waitlist | Request saved', 'Waitlist reference: ' + result.id + '\nPickup updates are on.',
                'Wait for an opening or use the main menu.', [['orders', 'My orders'], main]);
        }
        case 'accept-wait': {
            const { quote } = await api('waitlist-offer', { id: a });
            if (!quote) return home('This waitlist offer expired or is unavailable.');
            const items = quote.lines.map(({ product, quantity }) => ({ product, quantity }));
            return checkout({ items }, quote, a);
        }
        case 'decline-wait': {
            const result = await api('waitlist-decline', { id: a });
            return home(result.result === 'declined' ? 'Waitlist offer declined.' : 'This offer is no longer available.');
        }
        case 'updates': return updateSettings();
        case 'updates-on':
        case 'updates-off':
            await api('updates', { enabled: verb === 'updates-on' });
            return updateSettings('Your preference was saved.');
        case 'help': return help();
        case 'support': {
            const result = await api('support', { reason: reasons[a] });
            return screen('Help | Request sent', 'Topic: ' + reasons[a] + '\nReference: ' + result.id,
                'Wait for the bakery to respond, or return to an order.', [['orders', 'My orders'], main]);
        }
        default: return home();
        }
    }

    if (job.kind === 'choice' && typeof job.text === 'string') {
        const [, key, ...parts] = job.text.split(':');
        if (job.text.startsWith('ovenslot:')) {
            const external = new Set(['home', 'accept-delay', 'decline-delay', 'accept-wait', 'decline-wait', 'order', 'orders', 'help']);
            if (key === 'notice' && external.has(parts[0])) return action(...parts);
            if (key === state.key && state.actions?.includes(parts.join(':'))) return action(...parts);
            // Pickups sent before the menu update still resolve through the customer's own order.
            if (['accept-delay', 'decline-delay', 'accept-wait', 'decline-wait'].includes(key)) return action(key, ...parts);
        }
    }
    if (job.kind === 'location' && state.contactField === 'customerAddress') {
        const found = contactField('customerAddress', await geocode?.(job.location.latitude, job.location.longitude));
        if (!found) return ask('customerAddress', draft, state.quote, state.offerId,
            'We could not turn that location into an address. Please type it instead.');
        return screen('Step 4 of 5 | Confirm address', 'Nearest address we found:\n' + found +
            '\n\nThis may not be exact. Add your flat or room if it is missing.',
            'Use this address, add a flat or room, or type your own.',
            [['use-found', 'Use this address'], ['add-room', 'Add flat or room'], ['edit-address', 'Type instead']],
            { draft, quote: state.quote, offerId: state.offerId, contactField: 'customerAddress', found });
    }
    if (state.contactField === 'room') {
        const full = contactField('customerAddress', job.kind ? '' : job.text + ', ' + state.found);
        return full ? checkout({ ...draft, customerAddress: full }, state.quote, state.offerId)
            : roomStep(state.found, 'Please send a short flat or room, such as H2 Room 204.');
    }
    if (state.contactField) {
        const field = state.contactField;
        const value = !job.kind || job.kind === 'text' ? contactField(field, job.text) : '';
        if (!value) return ask(field, draft, state.quote, state.offerId, field === 'name'
            ? 'Please send a name using letters, up to 80 characters.'
            : 'Please send a complete address in 8 to 240 characters.');
        return checkout({ ...draft, [field]: value }, state.quote, state.offerId);
    }
    if (!state.prompt) return home();
    const body = 'Choose one of the options below to continue.\n\n' + state.prompt.body;
    return { state, message: { ...state.prompt, body: clip(body, 1024) }, text: clip(body, 1024) };
}
