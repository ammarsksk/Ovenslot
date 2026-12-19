
import { Conflict } from './store.js';
import { day, defaultKitchen, initialProducts, int, localDay, minute, timeOn } from './kitchen.js';
import { dayKey, dayOpen, orderDate, published, release } from './days.js';
import { addressFor, audit, bad, clean, customerDetails, customerKey, displayOrder, epoch, hash, indexKey, notice, orderKey,
    put, quoteKey, terminal, transaction, uid, verify, waitKey } from './records.js';


export function bakeryService(store, clock = Date.now) {
    const settings = async () => (await store.get('SETTINGS')) ?? { ...defaultKitchen };
    async function catalog() {
        const entries = new Map(initialProducts.map(product => [product.id, product]));
        for (const item of await store.list('PRODUCT#')) entries.set(item.id, item);
        return [...entries.values()];
    }
    function cart(lines, products) {
        if (!Array.isArray(lines) || !lines.length || lines.length > 8) throw bad('Choose one to eight products.');
        const merged = new Map();
        for (const line of lines) {
            const product = products.find(item => item.id === line.product && item.available);
            if (!product) throw bad('One of those products is currently unavailable.');
            const count = int(line.quantity, 1, product.maximum) + (merged.get(product.id)?.quantity ?? 0);
            const quantity = int(count, 1, product.maximum);
            merged.set(product.id, { product: product.id, name: product.name, quantity, unitPrice: product.price, version: product.v || 0 });
        }
        return [...merged.values()];
    }
    const owned = async (id, customer) => {
        const order = id && await store.get(orderKey(id));
        return order?.customerId === customer ? order : undefined;
    };

    const editable = (order, now) => order?.status === 'confirmed' && orderDate(order) >= localDay(now);
    async function browse(input, customer, now) {
        const [setup, records, old] = await Promise.all([settings(), store.list('DAY#'), owned(input.orderId, customer)]);
        if (!setup.bookingOpen || (input.orderId && !editable(old, now))) return { days: [] };
        return { days: records.filter(row => published(row) && dayOpen(row.date, setup, now))
            .sort((a, b) => a.date.localeCompare(b.date))
            .map(row => ({ date: row.date, full: row.used >= row.limit && !(old && orderDate(old) === row.date) })) };
    }

    async function candidates(input, customer, now) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return [];
        const { date } = input;
        const [setup, products, record, old] = await Promise.all([
            settings(), catalog(), store.get(dayKey(date)), owned(input.orderId, customer),
        ]);
        if (!setup.bookingOpen || !published(record) || !dayOpen(date, setup, now) ||
            (input.orderId && !editable(old, now)) || (record.used >= record.limit && !(old && orderDate(old) === date))) return [];
        const lines = cart(input.items, products);
        const kind = input.kind === 'priority' ? 'priority' : 'standard';
        const fee = kind === 'priority' ? setup.priorityFee : 0;
        return [{
            date, id: uid(), customerId: customer, lines, kind, fee,
            total: lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) + fee,
            expiresAt: epoch(now + 10 * minute), settingsVersion: setup.v || 0,
            ...(old && { orderId: old.id, orderVersion: old.v }),
        }];
    }

    async function saveOrder(input, customer, now, prior) {
        const invalid = { result: 'unavailable' };
        const quote = await store.get(quoteKey(input.optionId));
        if (!quote?.date || quote.used || quote.customerId !== customer || quote.expiresAt <= epoch(now) ||
            (prior ? quote.orderId !== prior.id || quote.orderVersion !== prior.v : quote.orderId)) return invalid;
        if (prior && !editable(prior, now)) return invalid;
        const { date } = quote;
        const key = dayKey(date);
        const [setup, products, record] = await Promise.all([settings(), catalog(), store.get(key)]);
        const sameDay = prior && orderDate(prior) === date;
        if (!setup.bookingOpen || (setup.v || 0) !== quote.settingsVersion || !published(record) ||
            !dayOpen(date, setup, now) || (!sameDay && record.used >= record.limit) ||
            quote.lines.some(line => {
                const product = products.find(x => x.id === line.product);
                return !product?.available || (product.v || 0) !== line.version;
            })) return invalid;
        const details = input.source === 'manual' ? {
            name: clean(input.name, 80), customerAddress: clean(input.customerAddress, 240),
        } : customerDetails({ name: input.name ?? prior?.name, customerAddress: input.customerAddress ?? prior?.customerAddress });
        // One atomic counter for WhatsApp, phone, both priorities and the waitlist.
        const keepPosition = sameDay && prior.kind === quote.kind && prior.sequence;
        const sequence = keepPosition || (record.lastSequence || 0) + 1;
        const changes = [put(key, { ...record, used: record.used + (sameDay ? 0 : 1),
            lastSequence: Math.max(sequence, record.lastSequence || 0) }, record)];
        if (prior && !sameDay) changes.push(await release(store, orderDate(prior)));
        if (input.enableUpdates === true) {
            const consentKey = 'CONSENT#' + hash(customer);
            changes.push(put(consentKey, { enabled: true, updatedAt: now }, await store.get(consentKey)));
        }
        const order = {
            id: prior?.id ?? 'OS-' + uid(), customerId: customer,
            address: addressFor(input.address) || prior?.address, ...details,
            origin: input.source === 'manual' ? 'manual' : prior?.origin || 'whatsapp',
            kind: quote.kind, fee: quote.fee, total: quote.total, items: quote.lines,
            date, sequence, status: 'confirmed',
            createdAt: prior?.createdAt ?? now, updatedAt: now, expiresAt: epoch(timeOn(date, '00:00') + 120 * day),
        };
        return {
            result: prior ? 'changed' : 'confirmed', order: displayOrder({ ...order, v: (prior?.v ?? 0) + 1 }),
            writes: [
                ...changes, put(orderKey(order.id), order, prior),
                put(indexKey(order), { id: order.id, expiresAt: order.expiresAt }, prior ? await store.get(indexKey(order)) : undefined),
                verify('SETTINGS', setup.v ? setup : undefined),
                ...quote.lines.map(item => verify('PRODUCT#' + item.product, products.find(product => product.id === item.product && product.v))),
                put(quoteKey(quote.id), { ...quote, expiresAt: epoch(now), used: true }, quote),
                audit(prior ? 'order.changed' : 'order.confirmed', input.actor || 'customer', now, order.id),
                ...[input.source === 'manual' && !prior &&
                    notice('status', order, now, { orderStatus: 'confirmed' })].filter(Boolean),
            ],
        };
    }

    async function cancel(order, now, actor, refund) {
        const releases = order.status === 'confirmed';
        if (terminal.has(order.status) || actor === 'customer' && !editable(order, now)) {
            return { result: { result: 'stale_order' }, writes: [] };
        }
        const cancelled = { ...order, status: 'cancelled', capacitySpent: !releases, atRisk: false, proposal: undefined, updatedAt: now,
            ...(refund && { refund }) };
        return {
            result: { result: 'cancelled', order: displayOrder({ ...cancelled, v: order.v + 1 }) },
            writes: [
                ...(releases ? [await release(store, orderDate(order))] : []),
                put(orderKey(order.id), cancelled, order), audit('order.cancelled', actor, now, order.id),
                ...[actor !== 'customer' && notice('cancelled', cancelled, now, { refund: cancelled.refund })].filter(Boolean),
            ],
        };
    }

    async function booking(action, input) {
        const customer = input.customerId;
        if (typeof customer !== 'string' || !customer.length || customer.length > 128) throw bad('Customer identity is missing.');
        const now = clock();
        if (action === 'catalog') {
            const [setup, products] = await Promise.all([settings(), catalog()]);
            return { products: products.filter(product => product.available), bakery: {
                name: setup.name, open: setup.bookingOpen, horizon: setup.horizon, priorityFee: setup.priorityFee,
                pickupClose: setup.pickupClose, support: setup.support,
            } };
        }
        if (action === 'orders') {
            const [index, setup, consent] = await Promise.all([store.list(customerKey(customer) + '#'), settings(),
                store.get('CONSENT#' + hash(customer))]);
            const orders = await Promise.all(index.map(item => owned(item.id, customer)));
            return { orders: orders.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10)
                .map(order => ({ ...displayOrder(order), editable: editable(order, now) })), updates: Boolean(consent?.enabled),
                bakery: { address: setup.address, pickupNote: setup.pickupNote, support: setup.support } };
        }
        if (action === 'waitlist-offer') {
            const entry = await store.get(waitKey(input.id));
            if (entry?.customerId !== customer || entry.state !== 'offered' || entry.offerExpires <= epoch(now)) return {};
            const quote = await store.get(quoteKey(entry.quote));
            if (!quote?.date || quote.used || quote.customerId !== customer || quote.expiresAt <= epoch(now)) return {};
            const { id, date, lines, fee, total, kind } = quote;
            return { quote: { id, date, lines, fee, total, kind } };
        }
        if (action === 'browse') return browse(input, customer, now);
        if (action === 'options' || action === 'quote') {
            const options = await candidates(input, customer, now);
            if (options.length) await store.commit(options.map(option => put(quoteKey(option.id), option)));
            return { options: options.map(({ customerId, ...option }) => option) };
        }
        return transaction(store, 'customer:' + customer + ':' + action, input.requestId, clock, async () => {
            const outcome = result => ({ result: { result }, writes: [] });
            if (action === 'confirm' || action === 'change') {
                const old = action === 'change' ? await owned(input.orderId, customer) : undefined;
                if (action === 'change' && (!old || old.v !== input.orderVersion || old.status !== 'confirmed')) return outcome('stale_order');
                const { writes = [], ...result } = await saveOrder(input, customer, now, old);
                return { writes, result };
            }
            if (action === 'cancel') {
                const order = await owned(input.orderId, customer);
                return order?.v === input.orderVersion ? cancel(order, now, 'customer') : outcome('stale_order');
            }
            return otherAction(action, input, customer, now, outcome);
        });
    }

    async function otherAction(action, input, customer, now, outcome) {
        if (action === 'updates') {
            const id = 'CONSENT#' + hash(customer);
            const old = await store.get(id);
            return { result: { result: input.enabled ? 'subscribed' : 'unsubscribed' },
                writes: [put(id, { enabled: input.enabled === true, updatedAt: now }, old)] };
        }
        if (action === 'support') {
            const id = uid();
            return { result: { result: 'queued', id }, writes: [
                put('HELP#' + id, { id, customerId: customer, address: addressFor(input.address),
                    reason: clean(input.reason, 280), status: 'open', at: now, expiresAt: epoch(now + 30 * day) }),
            ] };
        }
        if (action === 'waitlist') {
            const { days } = await browse(input, customer, now);
            if (!days.some(row => row.full && row.date === input.date)) return outcome('unavailable');
            const items = cart(input.items, await catalog());
            const id = hash(customer + ':' + input.date + ':' + input.kind + ':' +
                items.map(item => item.product + ':' + item.quantity).sort().join(',')).slice(0, 18);
            const old = await store.get(waitKey(id));
            if (old && ['waiting', 'offered'].includes(old.state)) {
                return { result: { result: 'waitlisted', id }, writes: [] };
            }
            return { result: { result: 'waitlisted', id }, writes: [put(waitKey(id), {
                id, items, customerId: customer, address: addressFor(input.address),
                kind: input.kind === 'priority' ? 'priority' : 'standard', state: 'waiting', at: now, date: input.date, expiresAt: epoch(timeOn(input.date, '00:00') + day),
            }, old)] };
        }
        if (action === 'waitlist-confirm' || action === 'waitlist-decline') {
            const entry = await store.get(waitKey(input.id));
            if (entry?.customerId !== customer || entry.state !== 'offered') return outcome('unavailable');
            if (action === 'waitlist-decline') return { result: { result: 'declined' },
                writes: [put(waitKey(entry.id), { ...entry, state: 'declined' }, entry)] };
            if (entry.quote !== input.optionId || entry.offerExpires <= epoch(now)) return outcome('unavailable');
            const { writes = [], ...result } = await saveOrder(input, customer, now);
            const state = result.result === 'confirmed' ? 'booked' : 'waiting';
            return { result, writes: [...writes, put(waitKey(entry.id), { ...entry, state, quote: undefined }, entry)] };
        }
        if (action === 'resolve-delay') {
            const order = await owned(input.orderId, customer);
            if (!order?.proposal?.pickupAt || order.proposal.id !== input.proposalId || order.proposal.pickupAt <= now ||
                ['cancelled', 'collected', 'no-show'].includes(order.status)) return outcome('stale_order');
            if (!input.accept) return { result: { result: 'declined' }, writes: [
                put(orderKey(order.id), { ...order, proposal: { ...order.proposal, declined: true } }, order),
                audit('delay.declined', 'customer', now, order.id),
            ] };
            const revised = { ...order, pickupAt: order.proposal.pickupAt, updatedAt: now, proposal: undefined, atRisk: false };
            return { result: { result: 'changed', order: displayOrder({ ...revised, v: order.v + 1 }) }, writes: [
                put(orderKey(order.id), revised, order), audit('delay.accepted', 'customer', now, order.id),

            ] };
        }
        throw bad('Unknown booking action.');
    }

    async function offerWaitlist(now = clock()) {
        const waiting = (await store.list('WAIT#')).filter(entry => entry.date >= localDay(now) &&
            (entry.state === 'waiting' || entry.state === 'offered' && entry.offerExpires <= epoch(now)))
            .sort((a, b) => a.at - b.at);
        if (!waiting.length) return false;
        const openDates = new Set((await browse({}, '', now)).days.filter(d => !d.full).map(d => d.date));
        for (const entry of waiting.filter(entry => openDates.has(entry.date)).slice(0, 25)) {
            if (!entry.address || (entry.offerCount || 0) >= 3 || entry.offeredAt && now - entry.offeredAt < 30 * minute ||
                !(await store.get('CONSENT#' + hash(entry.customerId)))?.enabled) continue;
            let option;
            try { [option] = await candidates(entry, entry.customerId, now); }
            catch (error) { if (error.status === 400) continue; throw error; }
            if (!option) continue;
            try {
                const guardId = 'OFFERLOCK#' + option.date;
                const guard = await store.get(guardId);
                if (guard?.expiresAt > epoch(now)) continue;
                await store.commit([
                    put(guardId, { expiresAt: option.expiresAt }, guard),
                    put(quoteKey(option.id), option), put(waitKey(entry.id), {
                        ...entry, state: 'offered', quote: option.id, offeredAt: now, offerExpires: option.expiresAt,
                        offerCount: (entry.offerCount || 0) + 1,
                    }, entry),
                    notice('waitlist', entry, now, { offerId: entry.id, total: option.total, offerExpires: option.expiresAt }),
                ]);
                return true;
            } catch (error) { if (!(error instanceof Conflict)) throw error; }
        }
        return false;
    }

    return { booking, settings, catalog, cancel, offerWaitlist };
}
