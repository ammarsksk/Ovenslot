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

const policyGroup = order => order.pickupAt !== undefined ? 'timed' :
    order.kind === 'priority' ? 'priority' : 'standard';
const scoreBefore = (a, b) => a.lateCount - b.lateCount || a.maxLate - b.maxLate ||
    a.totalLate - b.totalLate || a.movement - b.movement;

function work(order, menu) {
    let ovenTime = 0;
    let readyTime = 0;
    for (const item of order.items) {
        const recipe = menu.get(item.product);
        if (!recipe) return undefined;
        const runs = Math.ceil(item.quantity / recipe.capacity);
        ovenTime += runs * (recipe.bake + recipe.turnaround) * minute;
        readyTime = Math.max(readyTime,
            ovenTime + (recipe.cool + recipe.pack - recipe.turnaround) * minute);
    }
    return { ovenTime, readyTime, tail: readyTime - ovenTime };
}

function calculate(sequence, inactive, date, setup, menu, now, baselinePosition) {
    const opening = timeOn(date, setup.open);
    const closing = timeOn(date, setup.close);
    const pickupEnd = timeOn(date, setup.pickupClose);
    const currentMinute = Math.ceil(now / minute) * minute;
    const ovens = Array.from({ length: setup.ovenCount || 1 }, () => opening);
    let position = 0;
    let lateCount = 0;
    let maxLate = 0;
    let totalLate = 0;
    let movement = 0;
    const plan = sequence.map((order, index) => {
        const oven = ovens.indexOf(Math.min(...ovens));
        const baking = order.status === 'baking';
        const start = baking ? (order.startedAt ?? order.updatedAt) :
            Math.max(currentMinute, ovens[oven]);
        const timing = work(order, menu);
        if (!timing) return { ...order, estimateMissing: true };
        const free = start + timing.ovenTime;
        const ready = start + timing.readyTime;
        ovens[oven] = Math.max(ovens[oven], free);
        const lateBy = Math.max(0, free - closing, ready - (order.pickupAt ?? pickupEnd));
        if (lateBy) {
            lateCount++;
            maxLate = Math.max(maxLate, lateBy);
            totalLate += lateBy;
        }
        movement += Math.abs(index - baselinePosition.get(order.id));
        return { ...order, position: baking ? undefined : ++position, start, ready, oven: oven + 1,
            checkNow: baking && ready < now,
            atRisk: Boolean(order.atRisk || lateBy) };
    });
    return { plan: [...plan, ...inactive], score: { lateCount, maxLate, totalLate, movement } };
}

function rearrange(sequence, inactive, date, setup, menu, now) {
    const baselinePosition = new Map(sequence.map((order, index) => [order.id, index]));
    const evaluate = candidate => calculate(candidate, inactive, date, setup, menu, now, baselinePosition);
    let bestSequence = sequence;
    let best = evaluate(sequence);
    const baking = sequence.filter(order => order.status === 'baking');
    const pending = sequence.filter(order => order.status === 'confirmed');
    const groups = [...new Set(pending.map(policyGroup))];
    const metrics = new Map(pending.map(order => [order.id, work(order, menu)]));
    const deadline = order => order.pickupAt ?? timeOn(date, setup.pickupClose);
    const original = (a, b) => baselinePosition.get(a.id) - baselinePosition.get(b.id);
    const strategies = [
        (a, b) => deadline(a) - deadline(b) || (metrics.get(b.id)?.tail ?? 0) - (metrics.get(a.id)?.tail ?? 0) || original(a, b),
        (a, b) => (metrics.get(b.id)?.tail ?? 0) - (metrics.get(a.id)?.tail ?? 0) || deadline(a) - deadline(b) || original(a, b),
        (a, b) => (deadline(a) - (metrics.get(a.id)?.readyTime ?? 0)) -
            (deadline(b) - (metrics.get(b.id)?.readyTime ?? 0)) || original(a, b),
        (a, b) => (metrics.get(a.id)?.readyTime ?? Infinity) - (metrics.get(b.id)?.readyTime ?? Infinity) || original(a, b),
    ];

    // Keep timed commitments, priority work and standard work in their policy
    // groups, but try useful orderings inside each group before local swaps.
    for (const strategy of strategies) {
        const candidate = [...baking];
        for (const group of groups) candidate.push(...pending.filter(order => policyGroup(order) === group).sort(strategy));
        const result = evaluate(candidate);
        if (scoreBefore(result.score, best.score) < 0) {
            best = result;
            bestSequence = candidate;
        }
    }

    // Pair swaps catch improvements that the general heuristics miss. Bound
    // the search so a very large day remains quick to open on the dashboard.
    if (pending.length <= 80) {
        for (let pass = 0; pass < Math.min(6, pending.length); pass++) {
            let improvedSequence;
            let improved = best;
            for (let left = baking.length; left < bestSequence.length - 1; left++) {
                for (let right = left + 1; right < bestSequence.length; right++) {
                    if (policyGroup(bestSequence[left]) !== policyGroup(bestSequence[right])) continue;
                    const candidate = [...bestSequence];
                    [candidate[left], candidate[right]] = [candidate[right], candidate[left]];
                    const result = evaluate(candidate);
                    if (scoreBefore(result.score, improved.score) < 0) {
                        improved = result;
                        improvedSequence = candidate;
                    }
                }
            }
            if (!improvedSequence) break;
            best = improved;
            bestSequence = improvedSequence;
        }
    }

    const moved = new Set(bestSequence.filter((order, index) =>
        order.status === 'confirmed' && baselinePosition.get(order.id) !== index).map(order => order.id));
    return best.plan.map(order => moved.has(order.id) ? { ...order, optimized: true } : order);
}

// Private work estimates. Each order uses one oven. Cooling and packing can
// overlap the next bake. The optimizer reshuffles pending work only when that
// reduces projected lateness; estimates never become a customer pickup promise.
export function productionPlan(orders, date, setup, products, now) {
    const sorted = [...orders].sort(compare);
    const sequence = sorted.filter(order => rank(order) <= 1);
    const inactive = sorted.filter(order => rank(order) > 1);
    const menu = new Map(products.map(product => [product.id, product]));
    return rearrange(sequence, inactive, date, setup, menu, now);
}
