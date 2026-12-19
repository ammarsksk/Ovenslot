
import { Conflict } from './store.js';
import { available, day, defaultKitchen, initialProducts, int, localDay, minute, openDay, pickupRange, roundPickup, timeOn, workingBatch } from './kitchen.js';
import { addressFor, audit, bad, clean, customerDetails, customerKey, displayOrder, epoch, hash, indexKey, notice, orderKey,
    put, quoteKey, terminal, transaction, uid, verify, waitKey } from './records.js';

const orderByTime = (a, b) => a.readyAt - b.readyAt || a.startAt - b.startAt;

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
    const editable = (order, batches, now) => order?.status === 'confirmed' &&
        order.allocations.every(part => batches.some(batch => batch.key === part.key && batch.startAt > now));
    const reminder = (order, now) => {
        const due = order.pickupAt - 120 * minute;
        return due > now ? notice('reminder', order, now, { due }) : undefined;
    };

    function allocate(lines, batches, at, kind, setup, now, old) {
        const result = [];
        for (const line of lines) {
            let remaining = line.quantity;
            for (const batch of batches.filter(b => b.product === line.product && b.readyAt <= at).sort(orderByTime)) {
                const previous = old?.allocations.find(part => part.key === batch.key)?.units ?? 0;
                const units = Math.min(remaining, available(batch, kind, setup, now, previous, old?.kind === 'priority' ? previous : 0));
                if (!units) continue;
                result.push({ key: batch.key, units, readyAt: batch.readyAt, product: line.product });
                remaining -= units;
                if (!remaining) break;
            }
            if (remaining) return null;
        }
        return result;
    }

    async function candidates(input, customer, now) {
        const [setup, products, all] = await Promise.all([settings(), catalog(), store.list('BATCH#')]);
        const lines = cart(input.items, products);
        const kind = input.kind === 'priority' ? 'priority' : 'standard';
        const old = input.orderId ? await owned(input.orderId, customer) : undefined;
        if ((input.orderId && !editable(old, all, now)) || (!setup.bookingOpen && !old)) return [];
        const wanted = Number.isFinite(input.pickupAt) ? input.pickupAt : null;
        const startDate = localDay(Math.max(now, wanted ?? now));
        const min = roundPickup(Math.max(now + setup.minimumLead * minute, input.notBefore || 0));
        const stop = localDay(now + setup.horizon * day);
        const days = [...new Set(all.map(batch => batch.date))]
            .filter(date => date >= startDate && date <= stop && openDay(date, setup)).sort();
        const found = [];
        for (const date of days) {
            const batches = all.filter(batch => batch.date === date && !batch.closed && workingBatch(batch, setup));
            const [opens, closes] = pickupRange(date, setup);
            const at = [...new Set([
                ...(wanted !== null && localDay(wanted) === date && !input.earliest && (!input.deadline || input.notBefore) ? [wanted] : []),
                ...batches.map(batch => roundPickup(Math.max(batch.readyAt, opens, min,
                    wanted !== null && !input.earliest && !input.deadline ? wanted : 0))),
            ])].filter(time => time >= Math.max(opens, min) && time <= closes).sort((a, b) => a - b);
            for (const pickupAt of at) {
                const allocations = allocate(lines, batches, pickupAt, kind, setup, now, old);
                if (!allocations) continue;
                found.push({ pickupAt, allocations });
                if (found.length === 3 || input.earliest) break;
            }
            if (found.length === 3) break;
        }
        const fee = kind === 'priority' ? setup.priorityFee : 0;
        return found.map(option => ({
            ...option, id: uid(), customerId: customer, lines, kind, fee,
            total: lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) + fee,
            expiresAt: epoch(now + 10 * minute), settingsVersion: setup.v || 0,
            ...(old && { orderId: old.id, orderVersion: old.v }),
        }));
    }

    async function browse(input, customer, now) {
        const [setup, products, all, old] = await Promise.all([
            settings(), catalog(), store.list('BATCH#'), owned(input.orderId, customer),
        ]);
        const none = { days: [], times: [], earliest: [] };
        if (input.orderId ? !editable(old, all, now) : !setup.bookingOpen) return none;
        const lines = cart(input.items, products);
        const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
        const kind = input.kind === 'priority' ? 'priority' : 'standard';
        const firstDay = localDay(now);
        const lastDay = localDay(now + setup.horizon * day);
        const groups = new Map();
        for (const batch of all) {
            if (batch.closed || batch.startAt <= now || !workingBatch(batch, setup) || batch.date < firstDay || batch.date > lastDay || !openDay(batch.date, setup)) continue;
            if (!groups.has(batch.date)) groups.set(batch.date, []);
            groups.get(batch.date).push(batch);
        }

        const liveDays = [...groups.keys()].sort();
        const min = roundPickup(now + setup.minimumLead * minute);
        const canBook = (date, at, type) => Boolean(allocate(lines, groups.get(date), at, type, setup, now, old));
        const hasMenu = date => lines.every(line => groups.get(date).some(batch => batch.product === line.product));
        const availableDates = liveDays.filter(date => {
            const [, closes] = pickupRange(date, setup);
            return closes >= min && (input.waitlist ? hasMenu(date) : canBook(date, closes, kind));
        });
        const listTimes = (date, type) => {
            if (!groups.has(date)) return [];
            const [opens, closes] = pickupRange(date, setup);
            const times = [];
            for (let at = roundPickup(Math.max(opens, min)); at <= closes; at += 15 * minute) {
                if (canBook(date, at, type)) times.push(at);
            }
            return times;
        };
        const choices = input.earliest ? ['standard', 'priority'].map(type => {
            const date = liveDays.find(value => {
                const [, closes] = pickupRange(value, setup);
                return closes >= min && canBook(value, closes, type);
            });
            if (!date) return null;
            const pickupAt = listTimes(date, type)[0];
            return pickupAt && { pickupAt, kind: type, total: subtotal + (type === 'priority' ? setup.priorityFee : 0) };
        }).filter(Boolean) : [];
        return { days: availableDates, times: input.date ? listTimes(input.date, kind) : [], earliest: choices };
    }

    async function saveOrder(input, customer, now, prior) {
        const invalid = { result: 'unavailable' };
        const quote = await store.get(quoteKey(input.optionId));
        if (!quote || quote.used || quote.customerId !== customer || quote.expiresAt <= epoch(now) ||
            (prior ? quote.orderId !== prior.id || quote.orderVersion !== prior.v : quote.orderId)) return invalid;
        const [setup, products] = await Promise.all([settings(), catalog()]);
        const date = localDay(quote.pickupAt);
        const [opens, closes] = pickupRange(date, setup);
        if ((!setup.bookingOpen && !prior) || (setup.v || 0) !== quote.settingsVersion ||
            !openDay(date, setup) || quote.pickupAt < Math.max(opens, now + setup.minimumLead * minute) ||
            quote.pickupAt > closes || quote.lines.some(line => {
                const product = products.find(x => x.id === line.product);
                return !product?.available || (product.v || 0) !== line.version;
            })) return invalid;
        const details = input.source === 'manual' ? {
            name: clean(input.name, 80), customerAddress: clean(input.customerAddress, 240),
        } : customerDetails({ name: input.name ?? prior?.name, customerAddress: input.customerAddress ?? prior?.customerAddress });
        const keys = [...new Set([...quote.allocations, ...(prior?.allocations || [])].map(entry => entry.key))];
        const batches = await Promise.all(keys.map(key => store.get(key)));
        if (batches.some(batch => !batch || batch.closed || batch.startAt <= now)) return invalid;
        const changes = [];
        for (const batch of batches) {
            const old = prior?.allocations.find(item => item.key === batch.key)?.units ?? 0;
            const units = quote.allocations.find(item => item.key === batch.key)?.units ?? 0;
            if (units && (!workingBatch(batch, setup) || batch.readyAt > quote.pickupAt ||
                available(batch, quote.kind, setup, now, old, prior?.kind === 'priority' ? old : 0) < units)) return invalid;
            const priorityUsed = batch.priorityUsed - (prior?.kind === 'priority' ? old : 0) + (quote.kind === 'priority' ? units : 0);
            changes.push(put(batch.key, { ...batch, used: batch.used + units - old, priorityUsed }, batch));
        }
        const order = {
            id: prior?.id ?? 'OS-' + uid(), customerId: customer,
            address: addressFor(input.address) || prior?.address, ...details,
            origin: input.source === 'manual' ? 'manual' : prior?.origin || 'whatsapp',
            kind: quote.kind, fee: quote.fee, total: quote.total, items: quote.lines,
            allocations: quote.allocations, pickupAt: quote.pickupAt, status: 'confirmed',
            createdAt: prior?.createdAt ?? now, updatedAt: now, expiresAt: epoch(now + 120 * day),
        };
        return {
            result: prior ? 'changed' : 'confirmed', order: displayOrder({ ...order, v: (prior?.v ?? 0) + 1 }),
            writes: [
                ...changes, put(orderKey(order.id), order, prior),
                ...(!prior ? [put(indexKey(order), { id: order.id, expiresAt: order.expiresAt })] : []),
                verify('SETTINGS', setup.v ? setup : undefined),
                ...quote.lines.map(item => verify('PRODUCT#' + item.product, products.find(product => product.id === item.product && product.v))),
                put(quoteKey(quote.id), { ...quote, expiresAt: epoch(now), used: true }, quote),
                audit(prior ? 'order.changed' : 'order.confirmed', input.actor || 'customer', now, order.id),
                ...[reminder(order, now), input.source === 'manual' && !prior &&
                    notice('status', order, now, { orderStatus: 'confirmed' })].filter(Boolean),
            ],
        };
    }

    async function cancel(order, now, actor, refund) {
        const batches = await Promise.all(order.allocations.map(allocation => store.get(allocation.key)));
        const releases = editable(order, batches.filter(Boolean), now);
        if (terminal.has(order.status) || actor === 'customer' && !releases) {
            return { result: { result: 'stale_order' }, writes: [] };
        }
        const cancelled = { ...order, status: 'cancelled', atRisk: false, proposal: undefined, updatedAt: now,
            ...(refund && { refund }) };
        return {
            result: { result: 'cancelled', order: displayOrder({ ...cancelled, v: order.v + 1 }) },
            writes: [
                ...(releases ? batches : []).map(batch => {
                    const units = order.allocations.find(item => item.key === batch.key).units;
                    return put(batch.key, { ...batch, used: batch.used - units,
                        priorityUsed: batch.priorityUsed - (order.kind === 'priority' ? units : 0) }, batch);
                }),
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
            const [index, setup, consent, batches] = await Promise.all([store.list(customerKey(customer) + '#'), settings(),
                store.get('CONSENT#' + hash(customer)), store.list('BATCH#')]);
            const orders = await Promise.all(index.map(item => owned(item.id, customer)));
            return { orders: orders.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10)
                .map(order => ({ ...displayOrder(order), editable: editable(order, batches, now) })), updates: Boolean(consent?.enabled),
                bakery: { address: setup.address, pickupNote: setup.pickupNote, support: setup.support } };
        }
        if (action === 'waitlist-offer') {
            const entry = await store.get(waitKey(input.id));
            if (entry?.customerId !== customer || entry.state !== 'offered' || entry.offerExpires <= epoch(now)) return {};
            const quote = await store.get(quoteKey(entry.quote));
            if (!quote || quote.used || quote.customerId !== customer || quote.expiresAt <= epoch(now)) return {};
            const { id, pickupAt, lines, fee, total, kind } = quote;
            return { quote: { id, pickupAt, lines, fee, total, kind } };
        }
        if (action === 'browse') return browse(input, customer, now);
        if (action === 'options' || action === 'quote') {
            const candidatesForPickup = await candidates(input, customer, now);
            const options = action === 'quote' ? candidatesForPickup.filter(option => option.pickupAt === input.pickupAt) : candidatesForPickup;
            if (options.length) await store.commit(options.map(option => put(quoteKey(option.id), option)));
            return { options: options.map(({ allocations, customerId, ...option }) => option) };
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
            if (!Number.isFinite(input.pickupAt) || input.pickupAt <= now) return outcome('unavailable');
            const items = cart(input.items, await catalog());
            const id = hash(customer + ':' + input.pickupAt + ':' +
                items.map(item => item.product + ':' + item.quantity).sort().join(',')).slice(0, 18);
            const old = await store.get(waitKey(id));
            if (old && ['waiting', 'offered'].includes(old.state)) {
                return { result: { result: 'waitlisted', id }, writes: [] };
            }
            return { result: { result: 'waitlisted', id }, writes: [put(waitKey(id), {
                id, items, customerId: customer, address: addressFor(input.address), pickupAt: input.pickupAt,
                kind: input.kind === 'priority' ? 'priority' : 'standard', state: 'waiting', at: now, date: input.date, expiresAt: epoch(input.pickupAt + day),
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
                ...[reminder(revised, now)].filter(Boolean),
            ] };
        }
        throw bad('Unknown booking action.');
    }

    async function offerWaitlist(now = clock()) {
        const waiting = (await store.list('WAIT#')).filter(entry => entry.pickupAt > now &&
            (entry.state === 'waiting' || entry.state === 'offered' && entry.offerExpires <= epoch(now)))
            .sort((a, b) => a.at - b.at);
        for (const entry of waiting.slice(0, 25)) {
            if (!entry.address || (entry.offerCount || 0) >= 3 || entry.offeredAt && now - entry.offeredAt < 30 * minute ||
                !(await store.get('CONSENT#' + hash(entry.customerId)))?.enabled) continue;
            let choices;
            try { choices = await candidates({ ...entry, earliest: Boolean(entry.date),
                pickupAt: entry.date ? timeOn(entry.date, '00:00') : entry.pickupAt }, entry.customerId, now); }
            catch (error) { if (error.status === 400) continue; throw error; }
            const option = choices.find(choice => choice.pickupAt <= entry.pickupAt && (!entry.date || localDay(choice.pickupAt) === entry.date));
            if (!option) continue;
            try {
                const guardId = 'OFFERLOCK#' + option.allocations.map(allocation => allocation.key).sort().join('~');
                const guard = await store.get(guardId);
                if (guard?.expiresAt > epoch(now)) continue;
                await store.commit([
                    put(guardId, { expiresAt: option.expiresAt }, guard),
                    put(quoteKey(option.id), option), put(waitKey(entry.id), {
                        ...entry, state: 'offered', quote: option.id, offeredAt: now, offerExpires: option.expiresAt,
                        offerCount: (entry.offerCount || 0) + 1,
                    }, entry),
                    notice('waitlist', { ...entry, pickupAt: option.pickupAt }, now, { offerId: entry.id, total: option.total, offerExpires: option.expiresAt }),
                ]);
                return true;
            } catch (error) { if (!(error instanceof Conflict)) throw error; }
        }
        return false;
    }

    return { booking, settings, catalog, cancel, offerWaitlist };
}
