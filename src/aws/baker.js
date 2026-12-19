
import { Conflict } from './store.js';
import { readRefund } from './refunds.js';
import { available, dateValue, day, defaultKitchen, initialProducts, int, localDay, minute,
    openDay, ovenOf, priorityUnits, roundPickup, timeOn, workingBatch } from './kitchen.js';
import { audit, bad, clean, customerDetails, displayOrder, epoch, hash, notice, orderKey, put, terminal, transaction, uid, verify } from './records.js';

export function bakerService(store, service, clock = Date.now) {
    async function dashboard(date) {
        const [setup, products, batches, orders, waitlist, help, notices] = await Promise.all([
            service.settings(), service.catalog(), store.list('BATCH#' + date + '#'), store.list('ORDER#'),
            store.list('WAIT#'), store.list('HELP#'), store.list('NOTICE#'),
        ]);
        const now = clock();
        return { setup, products, batches: batches.sort((a, b) => a.startAt - b.startAt).map(batch => ({
                ...batch, oven: ovenOf(batch), available: workingBatch(batch, setup),
                started: now >= batch.startAt, finished: now >= batch.readyAt,
                reserveUntil: batch.startAt - setup.priorityRelease * minute,
                priorityHeld: batch.closed ? 0 : priorityUnits(batch, setup, now),
            })),
            orders: orders.filter(order => localDay(order.pickupAt) === date)
                .sort((a, b) => a.pickupAt - b.pickupAt).map(order => ({ ...displayOrder(order), contact: order.address?.to })),
            waitlist: waitlist.filter(item => item.state === 'waiting' || item.state === 'offered' && item.offerExpires * 1000 > clock())
                .map(({ id, items, pickupAt, state, kind }) => ({ id, items, pickupAt, state, kind })),
            help: help.filter(item => item.status === 'open').map(({ id, reason, at, address }) => ({ id, reason, at, contact: address?.to })),
            noticeIssues: notices.filter(item => ['failed', 'unknown', 'undelivered', 'awaiting-template'].includes(item.state)).length,
        };
    }

    async function updateSettings(input, actor, now) {
        const [old, ovens] = await Promise.all([store.get('SETTINGS'), store.get('OVEN#CONFIG')]);
        const value = { ...defaultKitchen, ...old };
        for (const field of ['open', 'close', 'pickupOpen', 'pickupClose']) {
            if (input[field] === undefined) continue;
            if (!Number.isFinite(timeOn('2031-01-01', input[field]))) throw bad('Enter times in HH:MM format.');
            value[field] = input[field];
        }
        if (value.open >= value.close || value.pickupOpen >= value.pickupClose) throw bad('Opening time must precede closing time.');
        for (const [field, range] of Object.entries({ minimumLead: [0, 1440], horizon: [1, 60],
            priorityRelease: [0, 1440], priorityFee: [0, 100000], ovenCount: [1, 12] })) {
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
        if (value.ovenCount < (old?.ovenCount ?? 1)) {
            const batches = await store.list('BATCH#');
            if (batches.some(batch => !batch.closed && batch.ovenUntil > now && ovenOf(batch) > value.ovenCount)) {
                throw bad('Move or close future batches in the ovens you are removing.');
            }
            changes.push(verify('OVEN#CONFIG', ovens));
        }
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

    async function updateBatch(input, actor, now) {
        const date = dateValue(input.date);
        const [setup, products, batches, marker, ovens] = await Promise.all([
            service.settings(), service.catalog(), store.list('BATCH#' + date + '#'), store.get('DAY#' + date), store.get('OVEN#CONFIG'),
        ]);
        const old = input.id && batches.find(batch => batch.id === input.id);
        if (input.id && (!old || old.startAt <= now)) throw bad('This batch has started or is unavailable.');
        if (input.close === true) {
            if (!old || old.used) throw bad('A batch with orders cannot be closed.');
            return [put(old.key, { ...old, closed: true }, old), put('DAY#' + date, { date }, marker),
                audit('batch.closed', actor, now, old.id)];
        }
        if (old?.used) throw bad('Use delay to change the timing of a batch with bookings.');
        const product = products.find(item => item.id === input.product && item.available);
        if (!product) throw bad('Choose an available product.');
        const oven = int(input.oven ?? (old ? ovenOf(old) : 1), 1, setup.ovenCount ?? 1);
        const startAt = timeOn(date, input.start);
        const ovenUntil = startAt + (product.bake + product.turnaround) * minute;
        const readyAt = startAt + (product.bake + product.cool + product.pack) * minute;
        if (!Number.isFinite(startAt) || startAt <= now || !openDay(date, setup) ||
            startAt < timeOn(date, setup.open) || ovenUntil > timeOn(date, setup.close) ||
            readyAt > timeOn(date, setup.pickupClose)) throw bad('The batch must fit future baking and pickup hours.');
        if (batches.some(batch => batch.id !== old?.id && !batch.closed && ovenOf(batch) === oven &&
            startAt < batch.ovenUntil && ovenUntil > batch.startAt)) throw bad('This batch overlaps another batch in the selected oven.');
        const capacity = int(input.capacity ?? product.capacity, 1, product.capacity);
        const id = old?.id ?? uid();
        const batch = { id, date, oven, product: product.id, startAt, ovenUntil, readyAt, capacity,
            priorityReserve: int(input.priorityReserve ?? 0, 0, capacity), used: 0, priorityUsed: 0,
            key: 'BATCH#' + date + '#' + id, closed: false, expiresAt: epoch(startAt + 45 * day),
        };
        return [put(batch.key, batch, old), put('DAY#' + date, { date }, marker),
            verify('SETTINGS', setup.v ? setup : undefined),
            verify('PRODUCT#' + product.id, product.v ? product : undefined),
            ...(oven > 1 ? [put('OVEN#CONFIG', { updatedAt: now }, ovens)] : []), audit('batch.saved', actor, now, id)];
    }

    async function planDelay(input, actor, now) {
        const date = dateValue(input.date);
        const [setup, marker, slots, orders] = await Promise.all([service.settings(), store.get('DAY#' + date),
            store.list('BATCH#' + date + '#'), store.list('ORDER#')]);
        const selected = slots.find(batch => batch.id === input.id && !batch.closed);
        const activeBatches = slots.filter(batch => !batch.closed && workingBatch(batch, setup));
        const sorted = activeBatches.filter(batch => selected && ovenOf(batch) === ovenOf(selected)).sort((a, b) => a.startAt - b.startAt);
        const index = sorted.findIndex(batch => batch.id === input.id);
        if (index < 0) throw bad('The batch does not exist on this date.');
        const modified = new Map();
        let ovenUntil = sorted[index - 1]?.ovenUntil ?? 0;
        const minutes = int(input.minutes, 1, 360);
        const reason = ({ kitchen: 'The kitchen is running late.', priority: 'The baking schedule shifted around a priority batch.',
            equipment: 'An equipment delay affected the baking schedule.', other: 'The bakery needs to adjust your pickup.' })[input.reason]
            || 'The kitchen is running late.';
        for (let i = index; i < sorted.length; i++) {
            const batch = sorted[i];
            const start = Math.max(ovenUntil, batch.startAt + (i === index ? minutes * minute : 0));
            const delta = start - batch.startAt;
            ovenUntil = batch.ovenUntil + delta;
            if (!delta) continue;
            if (batch.startAt <= now || ovenUntil > timeOn(date, setup.close) ||
                orders.some(order => ['baking', 'ready', 'collected'].includes(order.status) &&
                    order.allocations.some(part => part.key === batch.key))) {
                throw bad('The delay would move a batch in production or extend baking past closing.');
            }
            modified.set(batch.key, { ...batch, startAt: start, readyAt: batch.readyAt + delta, ovenUntil });
        }
        const shifted = new Set(modified.keys());
        const affected = orders.filter(order => !terminal.has(order.status) &&
            order.allocations.some(line => shifted.has(line.key))).sort((a, b) => a.pickupAt - b.pickupAt);
        const previewToken = hash(JSON.stringify([marker?.v, setup.v, activeBatches.map(batch => [batch.key, batch.v]),
            affected.map(order => [order.id, order.v])]));
        if (input.previewToken && input.previewToken !== previewToken) throw new Conflict();
        const updates = [];
        const customers = [];
        const closes = timeOn(date, setup.pickupClose);
        for (const order of affected) {
            const allocations = order.allocations.map(line => ({ ...line, readyAt: modified.get(line.key)?.readyAt ?? line.readyAt }));
            const occupied = new Set(allocations.map(line => line.key));
            for (const line of allocations) {
                if (line.readyAt <= order.pickupAt || order.status !== 'confirmed') continue;
                const replacement = activeBatches.map(batch => modified.get(batch.key) || batch).filter(batch =>
                    batch.product === line.product && !occupied.has(batch.key) && batch.readyAt <= order.pickupAt &&
                    available(batch, order.kind, setup, now) >= line.units).sort((a, b) => a.readyAt - b.readyAt)[0];
                if (!replacement) continue;
                const source = modified.get(line.key);
                const priority = order.kind === 'priority' ? line.units : 0;
                modified.set(line.key, { ...source, used: source.used - line.units, priorityUsed: source.priorityUsed - priority });
                modified.set(replacement.key, { ...replacement, used: replacement.used + line.units, priorityUsed: replacement.priorityUsed + priority });
                occupied.add(replacement.key);
                line.key = replacement.key;
                line.readyAt = replacement.readyAt;
            }
            const readyAt = roundPickup(Math.max(...allocations.map(line => line.readyAt)));
            const atRisk = readyAt > order.pickupAt;
            const proposal = atRisk && readyAt <= closes ? { id: uid(), pickupAt: readyAt } : undefined;
            const updated = { ...order, allocations, atRisk, proposal, updatedAt: now };
            customers.push({ id: order.id, pickupAt: order.pickupAt, atRisk, proposedAt: proposal?.pickupAt });
            updates.push(put(orderKey(order.id), updated, order));
            if (atRisk && order.address) updates.push(notice('delay', updated, now, { proposedAt: proposal?.pickupAt, proposalId: proposal?.id, reason }));
        }
        return {
            result: { ok: true, shifted: [...shifted].map(key => modified.get(key)), customers, previewToken },
            writes: [...activeBatches.filter(batch => modified.has(batch.key)).map(batch => put(batch.key, modified.get(batch.key), batch)),
                ...updates, put('DAY#' + date, { date }, marker), verify('SETTINGS', setup.v ? setup : undefined),
                audit('schedule.delayed', actor, now, input.id)],
        };
    }

    async function run(action, input, actor) {
        const now = clock();
        if (action === 'dashboard') return dashboard(dateValue(input.date));
        if (action === 'preview-delay') return (await planDelay(input, actor, now)).result;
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
            if (action === 'batch') return ok(await updateBatch(input, actor, now));
            if (action === 'delay') return planDelay(input, actor, now);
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
                const updated = { ...order, status: next, updatedAt: now };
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
