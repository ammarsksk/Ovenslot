import { contactField } from './records.js';
import { randomUUID } from 'node:crypto';
import { formatTime, money, timeOn } from './kitchen.js';
import { refundText } from './refunds.js';

const main = ['home', 'Main menu'];
const hours = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
const days = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
const dateLabel = date => days.format(timeOn(date, '12:00'));
const pickupLabel = time => formatTime(time) + ' IST';
const clip = (value, max) => Array.from(String(value)).slice(0, max).join('');
const kindName = kind => kind === 'priority' ? 'Priority' : 'Standard';
const statusName = status => ({
    confirmed: 'Confirmed', baking: 'Baking', ready: 'Ready for pickup', collected: 'Collected', cancelled: 'Cancelled', 'no-show': 'Pickup missed',
})[status] || 'Order update';

function pageOf(rows, rawPage, action, controls = []) {
    const pageSize = 6;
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
    return { state: { ...data, key, actions: rows.map(r => r[0]), prompt: message }, message, text: header + '\n' + body };
}

const summaryOfOrder = order => order.items.map(item => item.quantity + ' x ' + item.name).join('\n');
const reasons = {
    ingredient: 'Menu or ingredient question', pickup: 'Pickup or location question',
    booking: 'Help with a booking', other: 'Request a callback',
};

export async function customerMessage({ job, state = {}, booking, now = Date.now() }) {
    const customerId = job.address?.to || job.sender;
    const api = (action, data = {}) => booking(action, { ...data, customerId, address: job.address, requestId: job.id });
    const { products, bakery } = await api('catalog');
    const productFor = id => products.find(product => product.id === id);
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
        return screen('Step 1 of 6 | Choose items', [note, text].filter(Boolean).join('\n\n'),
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
        return screen('Step 1 of 6 | Choose quantity',
            product.name + '\n' + money(product.price) + ' per ' + product.unit +
            (existing ? '\nIn your basket: ' + existing.quantity : ''), 'Select how many you want.',
            pageOf(choices, page, 'quantity', [
                ...(existing ? [['remove:' + product.id, 'Remove item']] : []), ['cart', 'Back to basket'],
            ]), { draft, product: product.id });
    }

    function cart(value, note = '') {
        if (!value.items.length) return productsMenu(value, 0, note);
        const rows = value.items.map(item => item.quantity + ' x ' + (productFor(item.product)?.name || item.product));
        return screen('Step 1 of 6 | Your basket', [note, rows.join('\n')].filter(Boolean).join('\n\n'),
            'Choose pickup to continue, or update your items.',
            [['types', 'Choose pickup'], ['catalog:0', 'Add an item'], ['edit-items:0', 'Edit items'], backFor(value)], { draft: value });
    }

    function editItems(page = 0, value = draft, note = '') {
        return screen('Step 1 of 6 | Edit items', [note, value.items.map(item => item.quantity + ' x ' +
            (productFor(item.product)?.name || item.product)).join('\n')].filter(Boolean).join('\n\n'),
            'Select an item to change its quantity or remove it.',
            pageOf(value.items.map(item => ['edit:' + item.product, productFor(item.product)?.short || item.product,
                'Quantity ' + item.quantity]), page, 'edit-items', [['cart', 'Back to basket'], backFor(value)]), { draft: value });
    }

    function types(note = '', value = draft) {
        if (value.items.some(item => !productFor(item.product) || item.quantity > productFor(item.product).maximum)) {
            return cart(value, 'The menu changed. Edit your basket before choosing a pickup.');
        }
        return screen('Step 2 of 6 | Pickup type', [note,
            'Standard pickup: Choose from regular slots at the menu price.\n\nPriority pickup: See slots with reserved capacity. Adds ' + money(bakery.priorityFee) +
            ' per order.\n\nEarliest pickup: See the first available time for each option, with both totals. You choose which one to book.',
        ].filter(Boolean).join('\n\n'), 'Choose Standard, Priority, or Earliest pickup.',
        [['days:standard:0', 'Standard pickup'], ['days:priority:0', 'Priority pickup'], ['earliest', 'Earliest pickup'],
            ['cart', 'Back to basket'], backFor(value)], { draft: value });
    }

    async function dates(kind, page = 0, waitlist = false, note = '') {
        const { days: open } = await api('browse', { ...draft, kind, waitlist });
        const route = (waitlist ? 'wait-days:' : 'days:') + kind;
        if (!open.length) return screen('Step 3 of 6 | No pickups', [note,
            'There are no ' + kindName(kind).toLowerCase() + ' openings for these items in the published schedule.',
        ].filter(Boolean).join('\n\n'), 'Try another pickup type, edit your basket, or go back.',
        [['types', 'Pickup types'], ['cart', 'Edit basket'], ...(!waitlist && !activeOrder ? [['wait-days:' + kind + ':0', 'Check waitlist days']] : []), orderBack], { draft });
        const rows = open.map(date => [waitlist ? 'wait-review:' + kind + ':' + date : 'times:' + kind + ':' + date + ':0', dateLabel(date)]);
        return screen(waitlist ? 'Waitlist | Choose a day' : 'Step 3 of 6 | Choose a day',
            [note, kindName(kind) + (waitlist ? ' waitlist' : ' pickup') + '. Dates use India time.'].filter(Boolean).join('\n\n'),
            waitlist ? 'Choose the day you would like to wait for.' : 'Choose a day to see available times.',
            pageOf(rows, page, route, [['types', 'Pickup types'], orderBack]), { draft });
    }

    async function times(kind, date, page = 0, note = '') {
        const { times: available } = await api('browse', { ...draft, date, kind });
        if (!available.length) return dates(kind, 0, false, note || 'Those times filled or the schedule changed.');
        return screen('Step 4 of 6 | Choose a time', [note, dateLabel(date) + ' | ' + kindName(kind) + ' pickup\nEach time below is when you can come to collect your order. Times are in India Standard Time (IST).'].filter(Boolean).join('\n\n'),
            'Choose a time, then check your name and address.',
            pageOf(available.map(time => ['quote:' + kind + ':' + time, hours.format(time) + ' IST']), page,
                'times:' + kind + ':' + date, [['days:' + kind + ':0', 'Change day'], orderBack]), { draft });
    }

    async function earliest() {
        const { earliest: options } = await api('browse', { ...draft, earliest: true });
        if (!options.length) return dates('standard');
        const standard = options.find(option => option.kind === 'standard');
        const priority = options.find(option => option.kind === 'priority');
        let label = 'Choose either pickup. A priority fee applies only if you confirm a Priority booking.';
        if (priority && (!standard || priority.pickupAt < standard.pickupAt)) {
            label = 'The soonest pickup is Priority at ' + pickupLabel(priority.pickupAt) + '. The ' + money(priority.total) +
                ' total includes the priority fee.' + (standard ? '\n\nThe first Standard pickup is ' + pickupLabel(standard.pickupAt) +
                    ' for ' + money(standard.total) + '.' : '\n\nThere are no Standard slots for this basket right now.');
        } else if (standard) {
            label = 'The soonest pickup is already available at the Standard price: ' + pickupLabel(standard.pickupAt) +
                ' for ' + money(standard.total) + '.';
        }
        return screen('Steps 3 and 4 | Earliest pickups', label, 'Choose a pickup to review the date, time, and total.',
            [...options.map(option => ['quote:' + option.kind + ':' + option.pickupAt, 'Earliest ' + kindName(option.kind),
                pickupLabel(option.pickupAt) + ' | ' + money(option.total)]), ['types', 'Pickup types'], orderBack], { draft });
    }

    async function review(kind, pickupAt) {
        const { options } = await api('quote', { ...draft, kind, pickupAt });
        if (!options[0]) return dates(kind, 0, false, 'That pickup just changed. Choose from the current availability.');
        return checkout(draft, options[0]);
    }

    function ask(field, value, quote, offerId, error = '') {
        const name = field === 'name';
        const controls = [
            ...(!name ? [['edit-name', 'Change name']] : []),
            ...(value.name && value.customerAddress ? [['review', 'Back to review']] : []),
            ...(offerId ? [['decline-wait:' + offerId, 'Decline offer']] : [['types', 'Change pickup']]),
            backFor(value),
        ];
        const details = name ? 'The baker needs your name and address for this order. You will collect it at the bakery.' :
            'Name: ' + value.name + '\nPlease include your building or street, area and city. This is a pickup order.';
        return screen('Step 5 of 6 | ' + (name ? 'Your name' : 'Your address'),
            [error, details, 'Pickup: ' + pickupLabel(quote.pickupAt)].filter(Boolean).join('\n\n'),
            name ? 'Type your full name in one message.' : 'Type your address in one message.',
            controls, { draft: value, quote, offerId, contactField: field });
    }

    function checkout(value, quote, offerId) {
        if (!contactField('name', value.name)) return ask('name', value, quote, offerId);
        if (!contactField('customerAddress', value.customerAddress)) return ask('customerAddress', value, quote, offerId);
        const changing = Boolean(value.orderId);
        const info = [value.name, 'Your address: ' + value.customerAddress,
            'Collect at the bakery: ' + pickupLabel(quote.pickupAt),
            kindName(quote.kind) + (quote.kind === 'priority' ? ' | Priority fee: ' + money(quote.fee) : ''),
            'Total: ' + money(quote.total) + ' • Pay at pickup',
            changing ? 'Your current booking stays in place until you confirm this change.' : '',
        ].filter(Boolean).join('\n');
        const items = quote.lines.map(item => item.quantity + ' x ' + clip(item.name, 26)).join('\n');
        const controls = changing ? [['confirm', 'Confirm change']] : offerId ? [['confirm', 'Confirm pickup']] :
            [['confirm-updates', 'Confirm with updates'], ['confirm', 'Confirm only']];
        return screen('Step 6 of 6 | Review and confirm', items + '\n\n' + info,
            changing || offerId ? 'Check your details, then confirm or go back.' :
                'Choose Confirm with updates for WhatsApp alerts or Confirm only to book without opting in.',
            [...controls, ['edit-name', 'Change name'], ['edit-address', 'Change address'],
                ...(offerId ? [['decline-wait:' + offerId, 'Decline offer']] : [['types', 'Change pickup'], ['cart', 'Edit basket']]),
                backFor(value)], { draft: value, quote, offerId });
    }

    async function orders(page = 0, note = '') {
        const { orders: records } = await api('orders');
        const rows = records.map(order => ['order:' + order.id, order.id,
            statusName(order.status) + ' | ' + pickupLabel(order.pickupAt)]);
        return screen('My orders | Choose an order', [note, records.length ?
            'This list shows your latest bookings.' : 'There are no orders on this WhatsApp account yet.'].filter(Boolean).join('\n\n'),
            records.length ? 'Select a booking to see its current status or make changes.' : 'Start a booking or go back to the main menu.',
            pageOf(rows, page, 'orders', [['updates', 'Pickup updates'], records.length ? main : ['start', 'Book a pickup']]));
    }

    async function manage(id, note = '') {
        const { orders: records, bakery: related } = await api('orders');
        const order = records.find(record => record.id === id);
        if (!order) return orders(0, 'That booking is unavailable on this WhatsApp account.');
        const details = [note, 'Status: ' + statusName(order.status), summaryOfOrder(order), 'Pickup: ' + pickupLabel(order.pickupAt),
            'Booking: ' + kindName(order.kind) + '\nTotal: ' + money(order.total)];
        if (order.status === 'cancelled') details.push(refundText(order.refund));
        else details.push(related.address ? 'Bakery pickup address: ' + related.address : 'Pickup address: Choose Get help to ask the bakery.', related.pickupNote);
        const rows = [];
        if (order.atRisk) {
            details.push(order.proposal?.pickupAt ? 'Proposed pickup: ' + pickupLabel(order.proposal.pickupAt) +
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
        return screen('Cancel booking | Review', id + '\nPickup: ' + pickupLabel(order.pickupAt) +
            '\nCancelling releases your oven capacity.', 'Confirm cancellation or keep your booking.',
            [['cancel-confirm', 'Confirm cancellation'], ['order:' + id, 'Keep booking']],
            { cancellation: { orderId: id, orderVersion: order.version } });
    }

    async function updateSettings(note = '') {
        const { updates } = await api('orders');
        return screen('Pickup updates | Preferences', [note, 'WhatsApp pickup updates are ' + (updates ? 'on' : 'off') +
            '. They include reminders, ready notices and proposed changes.'].filter(Boolean).join('\n\n'),
            'Choose whether to receive updates.', [[updates ? 'updates-off' : 'updates-on', updates ? 'Turn off updates' : 'Turn on updates'],
                ['orders', 'My orders'], main]);
    }

    function waitReview(kind, date) {
        return screen('Waitlist | Review request', dateLabel(date) + '\nBooking type: ' + kindName(kind) +
            '\nYou will receive an offer if an eligible spot opens. Joining enables pickup updates.',
            'Join the waitlist or go back. Accept the offer later to book.',
            [['wait-confirm', 'Join waitlist'], ['types', 'Pickup types'], orderBack],
            { draft, wait: { kind, date, pickupAt: timeOn(date, bakery.pickupClose) } });
    }

    function help() {
        return screen('Help | Choose a topic', bakery.support ? 'Bakery contact: ' + bakery.support : 'You can send a request to the baker.',
            'Choose the topic that best fits your request.', [
                ...Object.entries(reasons).map(([id, title]) => ['support:' + id, title]), main,
            ]);
    }

    async function action(verb, a, b, c) {
        switch (verb) {
        case 'home': return home();
        case 'start': return productsMenu({ items: [] });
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
            screen('Step 1 of 6 | Menu change', 'That item is no longer offered.', 'Remove it to update your basket.',
                [['remove:' + a, 'Remove item'], ['cart', 'Back to basket']], { draft });
        case 'remove': return cart({ ...draft, items: draft.items.filter(item => item.product !== a) });
        case 'types': return types();
        case 'days': return dates(a, b);
        case 'wait-days': return dates(a, b, true);
        case 'times': return times(a, b, c);
        case 'earliest': return earliest();
        case 'quote': return review(a, Number(b));
        case 'edit-name': return ask('name', draft, state.quote, state.offerId);
        case 'edit-address': return ask('customerAddress', draft, state.quote, state.offerId);
        case 'review': return checkout(draft, state.quote, state.offerId);
        case 'confirm':
        case 'confirm-updates': {
            const { quote, offerId } = state;
            // Old review buttons must also go through the details step.
            if (!contactField('name', draft.name) || !contactField('customerAddress', draft.customerAddress))
                return checkout(draft, quote, offerId);
            const result = await api(offerId ? 'waitlist-confirm' : activeOrder ? 'change' : 'confirm', {
                optionId: quote.id, orderId: quote.orderId, orderVersion: quote.orderVersion, id: offerId,
                name: draft.name, customerAddress: draft.customerAddress,
            });
            if (offerId) return result.order ? manage(result.order.id, 'Your waitlist pickup is confirmed.') :
                home('That offer expired or changed. Check your latest offer or start a new booking.');
            if (result.result === 'unavailable') return dates(quote.kind, 0, false, 'That pickup or price changed. Choose again to review the latest total.');
            if (!result.order) return orders(0, 'That booking changed. Open it again to see its current status.');
            if (verb === 'confirm-updates') await api('updates', { enabled: true });
            return manage(result.order.id, activeOrder ? 'Your change is confirmed.' : 'Your order is confirmed.');
        }
        case 'orders': return orders(a);
        case 'order': return manage(a);
        case 'change': return change(a, false);
        case 'change-items': return change(a, true);
        case 'cancel': return cancelReview(a);
        case 'cancel-confirm': {
            const result = await api('cancel', state.cancellation);
            return manage(state.cancellation.orderId, result.result === 'cancelled' ?
                'Your order was cancelled.' : 'The order changed or baking has started.');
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
            if (result.result !== 'waitlisted') return dates(state.wait.kind, 0, true, 'That waitlist date has passed.');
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
