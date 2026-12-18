import { describePickup, indiaDate, pickupTimestamp, products } from './booking.js';

const day = 24 * 60 * 60_000;
const catalog = Object.entries(products);
const actionId = value => `ovenslot:${value}`;

const buttonMessage = (body, choices, header) => ({
    kind: 'buttons', body, header,
    buttons: choices.map(([id, title]) => ({ id: actionId(id), title })),
});
const listMessage = (body, button, section, rows, header) => ({
    kind: 'list', body, button, header,
    sections: [{ title: section, rows: rows.map(row => ({ ...row, id: actionId(row.id) })) }],
});

function plainText(message) {
    const parts = [message.header, message.body].filter(Boolean);
    if (message.kind === 'buttons') {
        parts.push(...message.buttons.map((button, index) => `${index + 1}. ${button.title}`));
    }
    if (message.kind === 'list') {
        for (const section of message.sections) {
            parts.push(...section.rows.map((row, index) =>
                `${index + 1}. ${row.title}${row.description ? ` — ${row.description}` : ''}`));
        }
    }
    return parts.join('\n');
}

function shortPickup(timestamp) {
    return new Intl.DateTimeFormat('en-IN', {
        day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
        timeZone: 'Asia/Kolkata',
    }).format(timestamp).replace(/\b(am|pm)\b/gi, value => value.toUpperCase());
}

function shortProduct(product) {
    return product === 'plum-cake' ? 'Plum cake' : 'Cookies';
}

function formatOrder(order) {
    return `${order.id} · ${order.quantity} × ${products[order.product].name} · ${describePickup(order.pickupAt)}`;
}

function cleanCommand(value) {
    const command = value.trim().toLowerCase();
    return command.startsWith('ovenslot:') ? command.slice('ovenslot:'.length) : command;
}

export async function converse({ job, state = {}, booking, config, now = Date.now() }) {
    const raw = job.text.trim();
    const command = cleanCommand(raw);
    const prefixNote = config.mode === 'shared'
        ? '\n\nIf buttons are unavailable, begin typed replies with OVENSLOT.' : '';
    const demo = !config.bookingUrl;
    const defaultFooter = demo
        ? 'Demo mode · Sample bookings only'
        : 'OvenSlot · Capacity checked before confirmation';
    const reply = (nextState, message) => {
        const decorated = { ...message, footer: message.footer || defaultFooter };
        const demoNote = demo ? 'OvenSlot demo · Sample orders only\n' : '';
        return {
            state: nextState, message: decorated,
            text: demoNote + plainText(decorated) + prefixNote,
        };
    };
    const menu = () => reply({ step: 'product' }, buttonMessage(
        'Hi! I’m OvenSlot 👋\n\nI help our bakery offer pickup times the kitchen can genuinely meet. What would you like today?',
        [
            ['product:plum-cake', 'Order plum cake'],
            ['product:butter-cookies', 'Order cookies'],
            ['orders', 'My orders'],
        ],
        '🎄 OvenSlot Bakery',
    ));
    const help = () => reply({ step: 'product' }, buttonMessage(
        'You can place an order, check an existing booking, change its quantity or pickup time, or cancel before production starts.\n\nTap an option below, or type MENU anytime.',
        [
            ['product:plum-cake', 'Order plum cake'],
            ['product:butter-cookies', 'Order cookies'],
            ['orders', 'My orders'],
        ],
        'How OvenSlot helps',
    ));
    const quantityQuestion = productName => {
        const item = products[productName];
        const rows = Array.from({ length: item.max }, (_, index) => {
            const amount = index + 1;
            const unit = amount === 1 ? item.unit : `${item.unit}s`;
            return {
                id: `qty:${amount}`, title: `${amount} ${unit}`,
                description: `${amount} × ${item.name}`,
            };
        });
        return listMessage(
            `Great choice — ${item.name}. How many would you like?`,
            'Choose quantity', 'Available quantity', rows, 'Choose your quantity',
        );
    };
    const pickupQuestion = (lead = '') => {
        const tomorrow = indiaDate(now + day);
        const keep = state.order
            ? '\n\nYour current booking stays confirmed until you approve a replacement.' : '';
        return buttonMessage(
            [lead, 'When should your order be ready for pickup?',
                'Choose a quick option for tomorrow, or enter another date and time.', keep]
                .filter(Boolean).join('\n\n'),
            [
                [`pickup:${tomorrow}_13:00`, 'Tomorrow, 1 PM'],
                [`pickup:${tomorrow}_15:00`, 'Tomorrow, 3 PM'],
                ['type-date', 'Type date & time'],
            ],
            'Pickup deadline',
        );
    };
    const pickupEntry = (lead = '') => buttonMessage(
        [lead, 'Type your pickup deadline in this format:',
            `YYYY-MM-DD HH:MM\nExample: ${indiaDate(now + day)} 13:00`]
            .filter(Boolean).join('\n\n'),
        [['menu', 'Main menu']],
        'Enter pickup time',
    );
    const { product, quantity, order } = state;
    const identity = {
        customerId: job.sender, requestId: job.id,
        ...(order && { orderId: order.id, orderVersion: order.version }),
    };
    const run = (action, input = {}) => booking(action, { ...identity, ...input });
    const showOrders = async () => {
        const { orders } = await run('orders');
        if (!orders.length) {
            return reply({ step: 'product' }, buttonMessage(
                'You have no confirmed orders yet. Let’s find something delicious for you.',
                [
                    ['product:plum-cake', 'Order plum cake'],
                    ['product:butter-cookies', 'Order cookies'],
                    ['menu', 'Main menu'],
                ],
                'My orders',
            ));
        }
        return reply({ step: 'select-order', orders }, listMessage(
            'Here are your active orders. Choose one to change or cancel.',
            'View my orders', 'Confirmed orders', orders.map((item, index) => ({
                id: `order:${index}`,
                title: `${item.id} · ${shortProduct(item.product)}`,
                description: `${item.quantity} × ${products[item.product].name} · ${shortPickup(item.pickupAt)}`,
            })),
            'My orders',
        ));
    };
    const showOptions = async (pickupAt, lead = '') => {
        const { options } = await run('options', { product, quantity, pickupAt });
        const exact = options.some(option => option.pickupAt <= pickupAt);
        if (!options.length) {
            const choices = order
                ? [['date', 'Try another time'], ['orders', 'Keep my order'], ['menu', 'Main menu']]
                : [['waitlist', 'Join waitlist'], ['date', 'Try another time'], ['menu', 'Main menu']];
            return reply({ ...state, step: 'options', pickupAt, options }, buttonMessage(
                [lead, 'I’m sorry — the kitchen cannot safely promise that deadline.',
                    order ? 'Your existing booking is still confirmed.' : 'Would you like to join the waitlist or try another time?']
                    .filter(Boolean).join('\n\n'),
                choices,
                'No safe slot available',
            ));
        }
        const opening = exact
            ? 'Good news — we can have your order ready on time. Choose a pickup slot:'
            : 'That exact deadline is full, but these are the closest safe pickup times:';
        const note = order
            ? 'Your current booking remains safe until you confirm the change.'
            : exact ? 'We will recheck kitchen capacity when you confirm.'
                : 'You can type WAITLIST for your original deadline.';
        return reply({ ...state, step: 'options', pickupAt, options }, buttonMessage(
            [lead, opening, note].filter(Boolean).join('\n\n'),
            options.map((option, index) => [`slot:${index}`, shortPickup(option.pickupAt)]),
            'Available pickup times',
        ));
    };

    if (['menu', 'hi', 'hello', 'hey', 'ovenslot', 'start'].includes(command)) return menu();
    if (command === 'help') return help();
    if (['orders', 'change order', 'cancel order'].includes(command)) return showOrders();

    switch (state.step) {
    case 'product': {
        let choice = command.startsWith('product:') ? command.slice('product:'.length) : '';
        if (/^[12]$/.test(command)) choice = catalog[Number(command) - 1][0];
        if (['plum cake', 'cake'].includes(command)) choice = 'plum-cake';
        if (['cookies', 'butter cookies'].includes(command)) choice = 'butter-cookies';
        return Object.hasOwn(products, choice)
            ? reply({ step: 'quantity', product: choice }, quantityQuestion(choice)) : menu();
    }
    case 'select-order': {
        const index = command.startsWith('order:') ? Number(command.slice('order:'.length))
            : /^[1-5]$/.test(command) ? Number(command) - 1 : -1;
        const selected = state.orders[index];
        if (!selected) {
            return reply(state, buttonMessage(
                'Please choose one of the orders in the list.',
                [['orders', 'Show my orders'], ['menu', 'Main menu']],
                'Choose an order',
            ));
        }
        return reply({ step: 'manage', order: selected, product: selected.product }, buttonMessage(
            `${formatOrder(selected)}\n\nWhat would you like to do?`,
            [['change', 'Change order'], ['cancel', 'Cancel order'], ['orders', 'Back to orders']],
            'Manage order',
        ));
    }
    case 'manage':
        if (command === 'change') {
            return reply({ ...state, step: 'quantity' }, quantityQuestion(product));
        }
        if (command === 'cancel') {
            return reply({ ...state, step: 'confirm-cancel' }, buttonMessage(
                `Cancel ${order.id}?\n\nThis releases the reserved kitchen capacity for another customer.`,
                [['cancel-confirm', 'Yes, cancel'], ['orders', 'Keep my order'], ['menu', 'Main menu']],
                'Confirm cancellation',
            ));
        }
        return reply(state, buttonMessage(
            'Choose whether you want to change or cancel this order.',
            [['change', 'Change order'], ['cancel', 'Cancel order'], ['orders', 'Back to orders']],
            'Manage order',
        ));
    case 'quantity': {
        const count = command.startsWith('qty:') ? Number(command.slice('qty:'.length))
            : /^\d+$/.test(command) ? Number(command) : 0;
        if (!Number.isInteger(count) || count < 1 || count > products[product].max) {
            return reply(state, quantityQuestion(product));
        }
        const nextState = { ...state, step: 'pickup', quantity: count };
        return reply(nextState, pickupQuestion());
    }
    case 'pickup': {
        if (command === 'type-date') return reply(state, pickupEntry());
        const entered = command.startsWith('pickup:')
            ? command.slice('pickup:'.length).replace('_', ' ') : raw;
        const pickupAt = pickupTimestamp(entered);
        if (!Number.isFinite(pickupAt) || pickupAt <= now) {
            return reply(state, pickupEntry('I couldn’t use that time. Please choose a future pickup deadline.'));
        }
        return showOptions(pickupAt);
    }
    case 'options': {
        if (command === 'date') return reply({ ...state, step: 'pickup' }, pickupQuestion());
        if (command === 'waitlist' && !order) {
            const result = await run('waitlist', { product, quantity, pickupAt: state.pickupAt });
            return result.result === 'waitlisted'
                ? reply({ step: 'product' }, buttonMessage(
                    `You’re on the waitlist for ${shortPickup(state.pickupAt)}.\n\nWe’ll only create an order after capacity is released and a booking is confirmed.`,
                    [['product:plum-cake', 'Order plum cake'], ['product:butter-cookies', 'Order cookies'], ['menu', 'Main menu']],
                    'Waitlist request saved',
                ))
                : reply({ ...state, step: 'pickup' }, pickupQuestion('That deadline has already passed.'));
        }
        const index = command.startsWith('slot:') ? Number(command.slice('slot:'.length))
            : /^[1-3]$/.test(command) ? Number(command) - 1 : -1;
        const option = state.options[index];
        if (!option) {
            return reply(state, buttonMessage(
                'Please choose one of the available pickup buttons.',
                state.options.map((item, itemIndex) => [`slot:${itemIndex}`, shortPickup(item.pickupAt)]),
                'Choose a pickup time',
            ));
        }
        return reply({ ...state, step: 'confirm', option }, buttonMessage(
            `Please check your ${order ? 'change' : 'order'}:\n\n` +
            `• ${quantity} × ${products[product].name}\n` +
            `• Pickup: ${shortPickup(option.pickupAt)}\n\n` +
            `Nothing changes until you tap “${order ? 'Confirm change' : 'Confirm order'}”.`,
            [
                ['confirm', order ? 'Confirm change' : 'Confirm order'],
                ['date', 'Change pickup'],
                ['menu', 'Main menu'],
            ],
            order ? 'Review your change' : 'Review your order',
        ));
    }
    case 'confirm': {
        if (command === 'date') return reply({ ...state, step: 'pickup' }, pickupQuestion());
        if (command !== 'confirm') {
            return reply(state, buttonMessage(
                'Please confirm the order or choose a different pickup time.',
                [['confirm', order ? 'Confirm change' : 'Confirm order'], ['date', 'Change pickup'], ['menu', 'Main menu']],
                order ? 'Review your change' : 'Review your order',
            ));
        }
        const result = await run(order ? 'change' : 'confirm', {
            product, quantity, optionId: state.option.id, pickupAt: state.option.pickupAt,
        });
        if (result.result === 'unavailable') {
            const lead = order
                ? 'Someone just took that capacity. Your current booking is still confirmed.'
                : 'That slot is no longer available — someone just took the capacity before your confirmation.';
            if (state.pickupAt <= now) {
                return reply({ ...state, step: 'pickup' }, pickupQuestion(lead));
            }
            return showOptions(state.pickupAt, lead);
        }
        if (result.result === 'stale_order') {
            return reply({ step: 'product' }, buttonMessage(
                'That order changed or production has already started. Please refresh your orders before trying again.',
                [['orders', 'Show my orders'], ['menu', 'Main menu']],
                'Order needs a refresh',
            ));
        }
        if (result.result !== (order ? 'changed' : 'confirmed')) {
            throw new Error('Unexpected booking confirmation response.');
        }
        return reply({ step: 'product' }, buttonMessage(
            `${order ? 'Order updated' : 'Order confirmed'} ✅\n\n${formatOrder(result.order)}\n\nWe’ve reserved the kitchen capacity for you.`,
            [['orders', 'View my orders'], ['product:plum-cake', 'Order plum cake'], ['product:butter-cookies', 'Order cookies']],
            order ? 'Your order is updated' : 'Thank you for your order!',
        ));
    }
    case 'confirm-cancel': {
        if (command === 'orders') return showOrders();
        if (!['confirm', 'cancel-confirm'].includes(command)) {
            return reply(state, buttonMessage(
                `Would you like to cancel ${order.id}?`,
                [['cancel-confirm', 'Yes, cancel'], ['orders', 'Keep my order'], ['menu', 'Main menu']],
                'Confirm cancellation',
            ));
        }
        const result = await run('cancel');
        if (result.result === 'cancelled') {
            return reply({ step: 'product' }, buttonMessage(
                `Order ${order.id} has been cancelled. The reserved kitchen capacity is now available again.`,
                [['product:plum-cake', 'Order plum cake'], ['product:butter-cookies', 'Order cookies'], ['orders', 'My orders']],
                'Order cancelled',
            ));
        }
        if (result.result === 'stale_order') {
            return reply({ step: 'product' }, buttonMessage(
                'That order changed or production has already started. Please refresh your orders.',
                [['orders', 'Show my orders'], ['menu', 'Main menu']],
                'Order needs a refresh',
            ));
        }
        throw new Error('Unexpected booking cancellation response.');
    }
    default:
        return menu();
    }
}
