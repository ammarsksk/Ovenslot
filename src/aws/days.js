import { day, localDay, minute, openDay, timeOn } from './kitchen.js';
import { put } from './records.js';

// Only legacy bookings have a promised pickup time.
export const orderDate = order => order.date || localDay(order.pickupAt);
export const dayKey = date => 'DAY#' + date;
export const published = record => Number.isInteger(record?.limit) && record.limit > 0;
export const counts = order => order.status !== 'cancelled' || order.capacitySpent === true;
export const dayOpen = (date, setup, now) => openDay(date, setup) &&
    date >= localDay(now) && date <= localDay(now + day * setup.horizon) &&
    Math.min(timeOn(date, setup.close), timeOn(date, setup.pickupClose)) > now + minute * setup.minimumLead;

// Move the day version even when a legacy order leaves an unpublished day.
// This prevents a concurrent first publication from using a stale count.
export async function release(store, date) {
    const key = dayKey(date);
    const record = await store.get(key);
    return put(key, { ...record, date, used: Math.max(0, (record?.used || 0) - 1) }, record);
}

const stage = { baking: 0, confirmed: 1, ready: 2 };
const rank = order => stage[order.status] ?? 3;
function compare(a, b) {
    return rank(a) - rank(b) ||
        (a.pickupAt ?? Infinity) - (b.pickupAt ?? Infinity) ||
        Number(b.kind === 'priority') - Number(a.kind === 'priority') ||
        (a.sequence ?? a.createdAt) - (b.sequence ?? b.createdAt) || a.id.localeCompare(b.id);
}

// Private work estimates. Each order uses one oven. Cooling and packing
// overlap the next bake. Estimates never become a customer pickup promise.
export function productionPlan(orders, date, setup, products, now) {
    const opening = timeOn(date, setup.open);
    const closing = timeOn(date, setup.close);
    const pickupEnd = timeOn(date, setup.pickupClose);
    const currentMinute = Math.ceil(now / minute) * minute;
    const ovens = Array.from({ length: setup.ovenCount || 1 }, () => opening);
    const menu = new Map(products.map(p => [p.id, p]));
    let position = 0;
    return [...orders].sort(compare).map(order => {
        if (rank(order) > 1) return order;
        const oven = ovens.indexOf(Math.min(...ovens));
        const baking = order.status === 'baking';
        const start = baking ? (order.startedAt ?? order.updatedAt) :
            Math.max(currentMinute, ovens[oven]);
        let free = start;
        let ready = start;
        for (const item of order.items) {
            const recipe = menu.get(item.product);
            if (!recipe) return { ...order, estimateMissing: true };
            const runs = Math.ceil(item.quantity / recipe.capacity);
            free += runs * (recipe.bake + recipe.turnaround) * minute;
            ready = Math.max(ready, free + (recipe.cool + recipe.pack - recipe.turnaround) * minute);
        }
        ovens[oven] = Math.max(ovens[oven], free);
        return { ...order, position: baking ? undefined : ++position, start, ready, oven: oven + 1,
            checkNow: baking && ready < now,
            atRisk: Boolean(order.atRisk || free > closing || ready > (order.pickupAt ?? pickupEnd)) };
    });
}
