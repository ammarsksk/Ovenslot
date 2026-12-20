import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productionPlan } from '../src/aws/days.js';
import { timeOn } from '../src/aws/kitchen.js';
import { day, priorDay, cookie, cake, details, a, b, fixture, choices, choose, tap, bag, toReview } from '../test-support/booking.js';

test('one mixed basket uses one daily place and defeats a stale priority confirmation', async () => {
    const f = await fixture({ capacity: 1 });
    const review = await toReview(f, b, 'priority');
    const { order } = await f.reserve(a, { items: [cake(4), cookie(3)] });
    assert.equal(order.date, day);
    assert.equal(order.pickupAt, undefined);
    assert.equal((await f.action('dashboard')).capacity.full, true);
    assert.equal(await f.option(b, { kind: 'priority' }), undefined);
    const lost = await tap(f, b, review, 'confirm');
    assert.match(lost.text, /Booked out/);
    assert.equal(choose(lost, 'quote:'), undefined);
    assert.equal((await f.request('orders', b)).orders.length, 0);
    await f.request('cancel', a, { orderId: order.id, orderVersion: order.version });
    assert.equal((await f.action('dashboard')).capacity.used, 0);
    assert.ok(await f.option(b));
});

test('full days are text only, without times, and a withdrawn date cannot book', async () => {
    const f = await fixture({ capacity: 1 });
    await f.reserve(a);
    await f.action('capacity', { date: priorDay, limit: 1 });
    const type = await tap(f, b, await bag(f, b), 'types');
    const dates = await tap(f, b, type, 'days:priority');
    assert.match(dates.text, /24 Dec.*Booked out/);
    assert.equal(choose(dates, 'quote:priority:' + day), undefined);
    assert.equal(choose(dates, 'times:'), undefined);
    await f.action('capacity', { date: priorDay, limit: 0 });
    const stale = await tap(f, b, dates, 'quote:priority:' + priorDay);
    assert.match(stale.text, /Availability changed/);
    assert.equal(choose(stale, 'quote:'), undefined);
    const home = await tap(f, b, stale, 'home');
    const full = await tap(f, b, home, 'start');
    assert.match(full.text, /Booked out/);
    assert.equal(choose(full, 'product:'), undefined);
});

test('queue protects baking work and ranks pending priority then standard by confirmation sequence', async () => {
    const f = await fixture({ capacity: 6 });
    const { order: first } = await f.reserve(a);
    const { order: second } = await f.reserve(b);
    const { order: third } = await f.reserve(a);
    await f.action('status', { id: first.id, version: first.version, status: 'baking' });
    const { order: fast } = await f.reserve(a, { kind: 'priority' });
    const { order: fast2 } = await f.reserve(b, { kind: 'priority' });
    const { orders } = await f.action('dashboard');
    assert.deepEqual(orders.map(o => o.id), [first.id, fast.id, fast2.id, second.id, third.id]);
    assert.deepEqual(orders.map(o => o.position), [undefined, 1, 2, 3, 4]);
    await f.action('status', { id: first.id, version: orders[0].version, status: 'ready' });
    assert.equal((await f.action('dashboard')).orders.at(-1).id, first.id);
    assert.equal((await f.action('dashboard')).capacity.used, 5);
});

test('oven estimates account for loads, cooling, parallel work and closing time', async () => {
    const f = await fixture();
    await f.action('settings', { ovenCount: 2, close: '09:30' });
    await f.action('product', { id: 'plum-cake', capacity: 1 });
    await f.reserve(a, { items: [cake(2)] });
    await f.reserve(b);
    await f.reserve(a);
    const { orders: [first, second, third] } = await f.action('dashboard');
    assert.equal(first.start, timeOn(day, '08:00'));
    assert.equal(first.ready, timeOn(day, '12:00'));
    assert.equal(first.atRisk, true);
    assert.equal(second.start, first.start);
    assert.equal(third.start, timeOn(day, '08:40'));
    assert.equal(third.oven, 2);
});

test('optimizer reshuffles equal-priority orders when that makes the day fit', () => {
    const setup = { open: '08:00', close: '11:00', pickupClose: '09:45', ovenCount: 1 };
    const products = [
        { id: 'quick', capacity: 1, bake: 30, turnaround: 0, cool: 0, pack: 0 },
        { id: 'long-cooling', capacity: 1, bake: 30, turnaround: 0, cool: 60, pack: 0 },
    ];
    const order = (id, product, sequence) => ({ id, status: 'confirmed', kind: 'standard', sequence,
        createdAt: sequence, items: [{ product, quantity: 1 }] });
    const plan = productionPlan([
        order('quick-first', 'quick', 1),
        order('cooling-second', 'long-cooling', 2),
    ], day, setup, products, timeOn(day, '07:00'));

    assert.deepEqual(plan.map(item => item.id), ['cooling-second', 'quick-first']);
    assert.ok(plan.every(item => !item.atRisk));
    assert.ok(plan.every(item => item.optimized));
});

test('optimizer keeps paid priority ahead of standard work even when lateness remains', () => {
    const setup = { open: '08:00', close: '11:00', pickupClose: '09:45', ovenCount: 1 };
    const products = [
        { id: 'quick', capacity: 1, bake: 30, turnaround: 0, cool: 0, pack: 0 },
        { id: 'long-cooling', capacity: 1, bake: 30, turnaround: 0, cool: 60, pack: 0 },
    ];
    const plan = productionPlan([
        { id: 'priority', status: 'confirmed', kind: 'priority', sequence: 1, createdAt: 1,
            items: [{ product: 'quick', quantity: 1 }] },
        { id: 'standard', status: 'confirmed', kind: 'standard', sequence: 2, createdAt: 2,
            items: [{ product: 'long-cooling', quantity: 1 }] },
    ], day, setup, products, timeOn(day, '07:00'));

    assert.deepEqual(plan.map(item => item.id), ['priority', 'standard']);
    assert.equal(plan[1].atRisk, true);
    assert.ok(plan.every(item => !item.optimized));
});


test('same-day edits reuse their own place, moves are atomic and limits protect commitments', async () => {
    const f = await fixture({ capacity: 1 });
    const { order } = await f.reserve(a);
    await assert.rejects(f.action('capacity', { limit: 0 }), /already 1/);
    const edit = await f.option(a, { orderId: order.id, items: [cake(2)] });
    const changed = await f.request('change', a, { optionId: edit.id, orderId: order.id, orderVersion: order.version });
    assert.equal(changed.result, 'changed');
    assert.equal((await f.action('dashboard')).capacity.used, 1);
    await f.action('capacity', { date: priorDay, limit: 1 });
    const move = await f.option(a, { orderId: order.id, date: priorDay });
    await f.reserve(b, { date: priorDay });
    assert.equal((await f.request('change', a, { optionId: move.id, orderId: order.id,
        orderVersion: changed.order.version })).result, 'unavailable');
    assert.equal((await f.action('dashboard')).capacity.used, 1);
    assert.equal((await f.action('dashboard', { date: priorDay })).capacity.used, 1);
});

test('IST cutoff, holidays, horizon and pagination restrict daily menus', async () => {
    const f = await fixture();
    for (let i = 1; i <= 20; i++) await f.action('capacity', { date: '2032-01-' + String(i).padStart(2, '0'), limit: 1 });
    await f.action('settings', { closedDates: ['2032-01-02'] });
    const flow = await tap(f, a, await bag(f, a), 'types');
    let dates = await tap(f, a, flow, 'days:standard');
    const seen = [];
    for (let page = 1; page <= 3; page++) {
        const rows = choices(dates).sections?.flatMap(s => s.rows) || choices(dates).buttons.map(b => b.reply);
        assert.ok(rows.length <= 10);
        for (const row of rows) if (row.id.includes(':quote:')) seen.push(row.id.split(':').at(-1));
        if (page < 3) dates = await tap(f, a, dates, 'days:standard:' + page);
    }
    assert.equal(seen.length, 13);
    assert.ok(!seen.includes('2032-01-02'));
    f.setTime(timeOn(day, '19:30'));
    assert.equal(await f.option(a), undefined);
});

test('first limit includes legacy bookings and rejects old time quotes', async () => {
    const f = await fixture();
    await f.store.commit([{ id: 'DAY#' + priorDay, value: { date: priorDay } },
        { id: 'ORDER#old', value: { id: 'old', pickupAt: timeOn(priorDay, '12:00'), status: 'confirmed',
            items: [cake()], customerId: a, createdAt: f.clock(), allocations: [] } },
        { id: 'QUOTE#old', value: { customerId: b, pickupAt: timeOn(priorDay, '14:00'), expiresAt: 9999999999 } }]);
    await f.action('capacity', { date: priorDay, limit: 1 });
    const board = await f.action('dashboard', { date: priorDay });
    assert.equal(board.capacity.full, true);
    assert.equal(board.orders[0].pickupAt, timeOn(priorDay, '12:00'));
    assert.equal((await f.request('confirm', b, { optionId: 'old', ...details })).result, 'unavailable');
    await f.request('cancel', a, { orderId: 'old', orderVersion: 1 });
    assert.ok(await f.option(b, { date: priorDay }));
});

test('phone and priority orders race for the last place with idempotent retries', async () => {
    const f = await fixture({ capacity: 1 });
    const phone = { phone: a, date: day, items: [cake()] };
    const [manual] = (await f.action('manual-options', phone)).options;
    const quote = await f.option(b, { kind: 'priority' });
    const input = { optionId: quote.id, requestId: 'repeat', ...details };
    const [x, y, z] = await Promise.all([f.action('manual-confirm', { ...phone, optionId: manual.id }),
        f.request('confirm', b, input), f.request('confirm', b, input)]);
    assert.deepEqual(y, z);
    assert.deepEqual([x.result, y.result].sort(), ['confirmed', 'unavailable']);
    assert.equal((await f.action('dashboard')).orders.length, 1);
});
