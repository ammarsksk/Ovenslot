import { describePickup, pickupTimestamp, products } from './booking.js';

const catalog = Object.entries(products);
const quantityPrompt = product => {
    const item = products[product];
    return `How many? Reply with a number from 1 to ${item.max} (${item.unit} units).`;
};
const pickupPrompt = 'Send your pickup deadline in IST as YYYY-MM-DD HH:MM (24-hour time).';

function formatOrder(order) {
    return `${order.id} · ${order.quantity} × ${products[order.product].name} · ${describePickup(order.pickupAt)}`;
}

export async function converse({ job, state = {}, booking, config, now = Date.now() }) {
    const raw = job.text.trim();
    const command = raw.toLowerCase();
    const prefixNote = config.mode === 'shared' ? '\nStart each reply with OVENSLOT, for example OVENSLOT 1.' : '';
    const demoNote = config.bookingUrl ? '' : 'OvenSlot demo • Sample orders only\n';
    const reply = (nextState, text) => ({ state: nextState, text: demoNote + text + prefixNote });
    const menu = () => reply({ step: 'product' }, 'OvenSlot bakery\n1. 1 kg plum cake\n2. Butter cookies (by the tray)\nReply 1 or 2 to start. Send ORDERS to change or cancel an order.');
    const { product, quantity, order } = state;
    const identity = {
        customerId: job.sender, requestId: job.id,
        ...(order && { orderId: order.id, orderVersion: order.version }),
    };
    const run = (action, input = {}) => booking(action, { ...identity, ...input });
    const showOptions = async (pickupAt, lead = '') => {
        const { options } = await run('options', { product, quantity, pickupAt });
        const available = options.map((option, index) => `${index + 1}. ${describePickup(option.pickupAt)}`);
        const opening = options.some(option => option.pickupAt <= pickupAt)
            ? 'Available pickup times' : 'Your requested deadline is unavailable.';
        const note = order ? 'Send DATE to try another deadline. Your current booking stays in place.'
            : 'Send DATE for another deadline, or WAITLIST to join for your original deadline.';
        return reply({ ...state, step: 'options', pickupAt, options },
            [lead, opening, ...available, note].filter(Boolean).join('\n'));
    };

    if (['menu', 'hi', 'hello', 'ovenslot', 'start'].includes(command)) return menu();
    if (['orders', 'change order', 'cancel order'].includes(command)) {
        const { orders } = await run('orders');
        if (!orders.length) return reply({}, 'You have no confirmed orders. Send MENU to start.');
        return reply({ step: 'select-order', orders }, [
            'Choose an order to change or cancel.',
            ...orders.map((item, index) => `${index + 1}. ${formatOrder(item)}`),
        ].join('\n'));
    }

    switch (state.step) {
    case 'product': {
        const choice = /^[12]$/.test(command) ? catalog[Number(command) - 1][0] : '';
        return choice ? reply({ step: 'quantity', product: choice }, quantityPrompt(choice)) : menu();
    }
    case 'select-order': {
        const index = /^[1-5]$/.test(command) ? Number(command) - 1 : -1;
        const selected = state.orders[index];
        if (!selected) return reply(state, 'Choose a listed order number or send ORDERS to see your orders again.');
        return reply({ step: 'manage', order: selected, product: selected.product },
            `${formatOrder(selected)}\nSend CHANGE to enter a new quantity and pickup deadline, or CANCEL to review cancellation.`);
    }
    case 'manage':
        if (command === 'change') return reply({ ...state, step: 'quantity' }, quantityPrompt(product));
        if (command === 'cancel') return reply({ ...state, step: 'confirm-cancel' }, `Cancel ${order.id}? Reply CONFIRM to cancel or ORDERS to go back.`);
        return reply(state, 'Send CHANGE or CANCEL.');
    case 'quantity': {
        const count = /^\d+$/.test(command) ? Number(command) : 0;
        if (!count || count > products[product].max) return reply(state, quantityPrompt(product));
        return reply({ ...state, step: 'pickup', quantity: count }, pickupPrompt);
    }
    case 'pickup': {
        const pickupAt = pickupTimestamp(raw);
        if (!Number.isFinite(pickupAt) || pickupAt <= now) return reply(state, `Choose a future date and time. ${pickupPrompt}`);
        return showOptions(pickupAt);
    }
    case 'options': {
        if (command === 'date') return reply({ ...state, step: 'pickup' }, pickupPrompt);
        if (command === 'waitlist' && !order) {
            const result = await run('waitlist', { product, quantity, pickupAt: state.pickupAt });
            return result.result === 'waitlisted'
                ? reply({}, `Waitlist request recorded for ${describePickup(state.pickupAt)}. Send MENU to start again.`)
                : reply({ ...state, step: 'pickup' }, `That deadline has passed. ${pickupPrompt}`);
        }
        const option = /^[1-3]$/.test(command) ? state.options[Number(command) - 1] : undefined;
        if (!option) return reply(state, 'Choose a listed pickup number or send DATE to try another deadline.');
        return reply({ ...state, step: 'confirm', option },
            `${quantity} × ${products[product].name}, pickup ${describePickup(option.pickupAt)}. Reply CONFIRM to check and ${order ? 'change' : 'book'} it, or DATE to pick again.`);
    }
    case 'confirm': {
        if (command === 'date') return reply({ ...state, step: 'pickup' }, pickupPrompt);
        if (command !== 'confirm') return reply(state, 'Send CONFIRM or DATE.');
        const result = await run(order ? 'change' : 'confirm', {
            product, quantity, optionId: state.option.id, pickupAt: state.option.pickupAt,
        });
        if (result.result === 'unavailable') {
            const lead = order ? 'That slot is no longer available. Your current booking is still confirmed.' : 'That slot is no longer available.';
            if (state.pickupAt <= now) return reply({ ...state, step: 'pickup' }, `${lead} ${pickupPrompt}`);
            return showOptions(state.pickupAt, lead);
        }
        if (result.result === 'stale_order') return reply({}, 'That order changed or production has started. Send ORDERS to review.');
        if (result.result !== (order ? 'changed' : 'confirmed')) throw new Error('Unexpected booking confirmation response.');
        return reply({}, `${order ? 'Order updated' : 'Order confirmed'}\n${formatOrder(result.order)}\nSend ORDERS to manage your bookings.`);
    }
    case 'confirm-cancel': {
        if (command !== 'confirm') return reply(state, 'Send CONFIRM to cancel or ORDERS to go back.');
        const result = await run('cancel');
        if (result.result === 'cancelled') return reply({}, `Order ${order.id} cancelled. Send MENU to start again.`);
        if (result.result === 'stale_order') return reply({}, 'That order changed or production has started. Send ORDERS to review.');
        throw new Error('Unexpected booking cancellation response.');
    }
    default:
        return menu();
    }
}
