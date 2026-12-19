
import { Conflict } from './store.js';
import { readRefund } from './refunds.js';
import { dateValue, day, defaultKitchen, initialProducts, int, localDay, timeOn } from './kitchen.js';
import { counts, dayKey, dayOpen, orderDate, productionPlan, published } from './days.js';
import { audit, bad, clean, customerDetails, displayOrder, epoch, notice, orderKey, put, terminal, transaction } from './records.js';

export function bakerService(store, service, clock = Date.now) {
    async function dashboard(date) {
        const [setup, products, records, orders, waitlist, help, notices] = await Promise.all([
            service.settings(), service.catalog(), store.list('DAY#'), store.list('ORDER#'),
            store.list('WAIT#'), store.list('HELP#'), store.list('NOTICE#'),
        ]);
        const now = clock();
        const selected = orders.filter(order => orderDate(order) === date);
        function describe(row) {
            const used = row.used ?? selected.filter(counts).length;
            const limit = row.limit ?? 0;
            const full = published(row) && used >= limit;
            const open = setup.bookingOpen && published(row) && dayOpen(row.date, setup, now);
            return { date: row.date, used, limit, full, open, version: row.v || 0,
                label: !limit ? 'Unpublished' : !setup.bookingOpen ? 'Paused' : !dayOpen(row.date, setup, now) ?
                    'Closed' : full ? 'Booked out' : (limit - used) + ' left' };
        }
        return { setup, products, capacity: describe(records.find(row => row.date === date) || { date }),
            days: records.filter(row => row.date >= localDay(now) && published(row))
                .sort((a, b) => a.date.localeCompare(b.date)).map(describe),
            orders: productionPlan(selected, date, setup, products, now).map(order => ({
                ...displayOrder(order), contact: order.address?.to,
            })),
            waitlist: waitlist.filter(item => item.date >= localDay(now) &&
                (item.state === 'waiting' || item.state === 'offered' && item.offerExpires * 1000 > now))
                .map(({ id, items, date, state, kind }) => ({ id, items, date, state, kind })),
            help: help.filter(item => item.status === 'open').map(({ id, reason, at, address }) => ({ id, reason, at, contact: address?.to })),
            noticeIssues: notices.filter(item => ['failed', 'unknown', 'undelivered', 'awaiting-template'].includes(item.state)).length,
        };
    }

    async function updateSettings(input, actor, now) {
        const old = await store.get('SETTINGS');
        const value = { ...defaultKitchen, ...old };
        for (const field of ['open', 'close', 'pickupOpen', 'pickupClose']) {
            if (input[field] === undefined) continue;
            if (!Number.isFinite(timeOn('2031-01-01', input[field]))) throw bad('Enter times in HH:MM format.');
            value[field] = input[field];
        }
        if (value.open >= value.close || value.pickupOpen >= value.pickupClose) throw bad('Opening time must precede closing time.');
        for (const [field, range] of Object.entries({ minimumLead: [0, 1440], horizon: [1, 60],
            priorityFee: [0, 100000], ovenCount: [1, 12] })) {
            if (input[field] !== undefined) value[field] = int(input[field], ...range);
        }
        if (input.closedDates !== undefined) {
            if (!Array.isArray(input.closedDates)) throw bad('Closed dates must be a list of dates.');
            value.closedDates = [...new Set(input.closedDates.map(dateValue))];
        }
        for (const field of ['name', 'address', 'pickupNote', 'support']) {
            if (input[field] !== undefined) value[field] = clean(input[field], 300);
        }
        if (!value.name) throw bad('Enter the bakery name.');
        if (input.bookingOpen !== undefined) value.bookingOpen = input.bookingOpen === true;
        const changes = [put('SETTINGS', value, old), audit('kitchen.updated', actor, now)];
        return changes;
    }

    async function updateProduct(input, actor, now) {
        if (!/^[a-z][a-z0-9-]{1,30}$/.test(input.id || '')) throw bad('Use a product ID with lowercase letters, digits or hyphens.');
        const key = 'PRODUCT#' + input.id;
        const old = await store.get(key);
        const value = { ...initialProducts.find(product => product.id === input.id), ...old, id: input.id };
        for (const field of ['name', 'short', 'unit']) {
            if (input[field] !== undefined) value[field] = clean(input[field], field === 'name' ? 55 : 22);
        }
        if (!value.name || !value.short || !value.unit) throw bad('Enter the product name, short name and order unit.');
        if (input.aliases !== undefined) {
            if (!Array.isArray(input.aliases)) throw bad('Aliases must be a list.');
            value.aliases = [...new Set(input.aliases.slice(0, 12).map(item => clean(item, 40).toLowerCase()).filter(Boolean))];
        }
        for (const [field, range] of Object.entries({ price: [0, 10000000], maximum: [1, 30],
            capacity: [1, 100], bake: [1, 720], cool: [0, 720], pack: [0, 360], turnaround: [0, 240] })) {
            value[field] = int(input[field] ?? value[field], ...range);
        }
        value.available = input.available === undefined ? value.available !== false : input.available === true;
        return [put(key, value, old), audit('product.updated', actor, now, value.id)];
    }

    async function updateCapacity(input, actor, now) {
        const date = dateValue(input.date);
        const key = dayKey(date);
        const old = await store.get(key);
        if (input.version === undefined && input.newDay && published(old)) throw new Conflict();
        if (input.version !== undefined && input.version !== (old?.v || 0)) throw new Conflict();
        if (date < localDay(now)) throw bad('Choose today or a future date.');
        const limit = int(input.limit, 0, 999);
        // A pre-upgrade day marker has no count. Include existing commitments once.
        const used = old?.limit !== undefined ? old.used :
            (await store.list('ORDER#')).filter(o => orderDate(o) === date && counts(o)).length;
        if (limit < used) throw bad('There are already ' + used + ' orders. Set at least ' + used + ' to keep them.');
        return [put(key, { date, limit, used, lastSequence: old?.lastSequence ?? used,
            expiresAt: epoch(timeOn(date, '00:00') + 121 * day) }, old), audit('capacity.updated', actor, now, date)];
    }

    async function run(action, input, actor) {
        const now = clock();
        if (action === 'dashboard') return dashboard(dateValue(input.date));
        if (action === 'manual-options' || action === 'manual-confirm') {
            const phone = String(input.phone || '').replace(/[+\s-]/g, '');
            if (!/^\d{8,15}$/.test(phone)) throw bad('Enter the customer number with its country code.');
            return service.booking(action === 'manual-options' ? 'options' : 'confirm', {
                ...input, actor, customerId: phone, address: { to: phone }, source: 'manual',
            });
        }
        return transaction(store, 'baker:' + actor + ':' + action, input.requestId, clock, async () => {
            const ok = writes => ({ result: { ok: true }, writes });
            if (action === 'settings') return ok(await updateSettings(input, actor, now));
            if (action === 'product') return ok(await updateProduct(input, actor, now));
            if (action === 'capacity') return ok(await updateCapacity(input, actor, now));
            if (action === 'customer-details') {
                const order = await store.get(orderKey(input.id));
                if (!order || order.v !== input.version) throw new Conflict();
                if (terminal.has(order.status)) throw bad('This order is already closed.');
                const updated = { ...order, ...customerDetails(input), updatedAt: now };
                return ok([put(orderKey(order.id), updated, order), audit('order.contact', actor, now, order.id)]);
            }
            if (action === 'status') {
                const order = await store.get(orderKey(input.id));
                if (!order || order.v !== input.version) throw new Conflict();
                const next = input.status;
                if (next === 'cancelled') return service.cancel(order, now, actor, input.refund ? readRefund(input.refund, order) : undefined);
                const transitions = { confirmed: ['baking'], baking: ['ready'], ready: ['collected', 'no-show'] };
                if (!transitions[order.status]?.includes(next)) throw bad('This order cannot move to that status.');
                const updated = { ...order, status: next, updatedAt: now, ...(next === 'baking' && { startedAt: now }) };
                return ok([put(orderKey(order.id), updated, order), audit('order.' + next, actor, now, order.id),
                    ...[notice(next === 'ready' ? 'ready' : 'status', updated, now, { orderStatus: next })].filter(Boolean)]);
            }
            if (action === 'refund') {
                const order = await store.get(orderKey(input.id));
                if (!order || order.v !== input.version) throw new Conflict();
                if (order.status !== 'cancelled') throw bad('A refund update requires a cancelled order.');
                const refund = readRefund(input.refund, order);
                if (order.refund?.status === 'sent' && refund.status !== 'sent') throw bad('A sent refund cannot be moved back to pending.');
                if (JSON.stringify({ status: 'none', ...order.refund }) === JSON.stringify(refund)) return ok([]);
                const updated = { ...order, refund, updatedAt: now };
                return ok([put(orderKey(order.id), updated, order), audit('refund.' + refund.status, actor, now, order.id),
                    ...[notice('refund', updated, now, { refund })].filter(Boolean)]);
            }
            if (action === 'help-reply') {
                const id = 'HELP#' + input.id;
                const ticket = await store.get(id);
                if (ticket?.status !== 'open') throw new Conflict();
                const text = clean(input.text, 750);
                if (text && !ticket.address) throw bad('No WhatsApp delivery address for this request.');
                return ok([put(id, { ...ticket, status: 'resolved', resolvedAt: now }, ticket),
                    ...[text && notice('help', ticket, now, { text })].filter(Boolean), audit('help.resolved', actor, now, ticket.id)]);
            }
            throw bad('Unknown baker action.');
        });
    }
    return { run, dashboard };
}
