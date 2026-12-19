import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakerService } from '../src/aws/baker.js';
import { minute, timeOn } from '../src/aws/kitchen.js';
import { bakeryService } from '../src/aws/service.js';
import { memoryStore } from '../src/aws/store.js';
import { handleCustomer, sendDueNotices } from '../src/aws/worker.js';
import { replyPayload } from '../src/meta.js';

const day = '2031-12-24';
const priorDay = '2031-12-23';
const cookie = (quantity = 1) => ({ product: 'butter-cookies', quantity });
const cake = (quantity = 1) => ({ product: 'plum-cake', quantity });
const inputs = (phone, extra = {}) => ({ customerId: phone, address: { to: phone }, ...extra });
const details = { name: 'Mira Shah', customerAddress: '18 Park Road, Bandra, Mumbai' };
const a = '919200000001';
const b = '919200000002';

async function fixture({ capacity = 3, priorityReserve = 1, date = day } = {}) {
    let now = timeOn(priorDay, '09:00');
    let sequence = 0;
    const runId = () => String(++sequence);
    const clock = () => now;
    const store = memoryStore();
    const service = bakeryService(store, clock);
    const baker = bakerService(store, service, clock);
    const action = (action, data) => baker.run(action, { date, requestId: runId(), ...data }, 'test-baker');
    const request = (action, phone, data) => service.booking(action, inputs(phone, { requestId: runId(), ...data }));
    await action('settings', { bookingOpen: true, priorityFee: 10000, address: '10 Main Road', priorityRelease: 60 });
    await action('batch', { start: '11:00', product: 'butter-cookies', capacity, priorityReserve });
    const option = async (phone, data = {}) => (await request('options', phone, {
        items: [cookie()], pickupAt: timeOn(date, '13:00'), ...data,
    })).options[0];
    const reserve = async (phone, data) => {
        const available = await option(phone, data);
        return available && request('confirm', phone, { ...details, optionId: available.id });
    };
    const sent = [];
    const chat = async (phone, text, id = runId(), kind = text?.startsWith('ovenslot:') ? 'choice' : undefined) => {
        const result = await handleCustomer({ store, service, now,
            job: { id, sender: phone, address: { to: phone }, timestamp: now, text, kind },
            deliver: async (job, message) => {
                const payload = replyPayload(message);
                sent.push({ id: job.id, phone, text: message.body, payload });
                return 'message:' + job.id;
            },
        });
        return { ...result, ...sent.at(-1) };
    };
    return { action, request, reserve, option, store, service, setTime: time => { now = time; }, clock, chat, sent };
}

const choices = response => response.payload?.interactive?.action;
const choose = (response, type) => {
    const action = choices(response);
    return (action?.buttons?.map(x => x.reply) || action?.sections?.flatMap(x => x.rows) || [])
        .find(x => x.id.split(':').slice(2).join(':').startsWith(type))?.id;
};

test('priority slots are protected, release on time, and never displace confirmed orders', async () => {
    const f = await fixture({ capacity: 3, priorityReserve: 1 });
    const normal = await f.reserve(a, { items: [cookie(2)] });
    assert.equal(normal.result, 'confirmed');
    assert.equal(await f.option(b), undefined);
    const rush = await f.reserve(b, { kind: 'priority', earliest: true, pickupAt: timeOn(day, '00:00') });
    assert.equal(rush.order.pickupAt, timeOn(day, '12:00'));
    assert.equal(rush.order.total, 40000);
    assert.equal((await f.request('orders', a)).orders[0].status, 'confirmed');
    assert.equal((await f.action('dashboard')).batches[0].priorityUsed, 1);
    await f.request('cancel', b, { orderId: rush.order.id, orderVersion: rush.order.version });
    f.setTime(timeOn(day, '10:00'));
    assert.equal((await f.reserve(b)).result, 'confirmed');
    assert.equal((await f.action('dashboard')).batches[0].used, 3);
});

test('two independent requests cannot both confirm the final spot', async () => {
    const f = await fixture({ capacity: 1, priorityReserve: 0 });
    const [x, y] = await Promise.all([f.option(a), f.option(b)]);
    const outcomes = await Promise.all([
        f.request('confirm', a, { ...details, optionId: x.id }),
        f.request('confirm', b, { ...details, optionId: y.id }),
    ]);
    assert.deepEqual(outcomes.map(x => x.result).sort(), ['confirmed', 'unavailable']);
    assert.equal((await f.action('dashboard')).batches[0].used, 1);
});

test('a delay preview becomes stale when a customer books an affected batch', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const [batch] = (await f.action('dashboard')).batches;
    const { previewToken } = await f.action('preview-delay', { id: batch.id, minutes: 45 });
    await f.reserve(a);
    await assert.rejects(f.action('delay', { id: batch.id, minutes: 45, previewToken }), { name: 'Conflict' });
    assert.equal((await f.action('dashboard')).batches[0].startAt, batch.startAt);
});

test('the baker can cancel an order after baking begins without reopening used oven capacity', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const { order } = await f.reserve(a);
    await f.action('status', { id: order.id, status: 'baking', version: order.version });
    const current = (await f.action('dashboard')).orders[0];
    assert.equal((await f.request('cancel', a, { orderId: order.id, orderVersion: current.version })).result, 'stale_order');
    assert.equal((await f.action('status', { id: order.id, status: 'cancelled', version: current.version })).result, 'cancelled');
    assert.equal((await f.action('dashboard')).batches[0].used, 1);
});

test('Cognito-backed deployment looks up approved utility templates before sending outside the service window', async () => {
    const { approvedTemplate } = await import('../src/aws/templates.js');
    const meta = { templates: {}, wabaId: '0001' };
    let calls = 0;
    const get = async (config, path) => {
        assert.equal(config, meta);
        assert.match(path, /name=ovenslot_ready_v2/);
        calls++;
        return { data: [{ name: 'ovenslot_ready_v2', language: 'en', category: 'UTILITY',
            status: calls === 1 ? 'PENDING' : 'APPROVED' }] };
    };
    assert.equal(await approvedTemplate(meta, 'ready', get, 0), undefined);
    assert.equal(await approvedTemplate(meta, 'ready', get, 100), undefined);
    assert.deepEqual(await approvedTemplate(meta, 'ready', get, 300001), { name: 'ovenslot_ready_v2', language: 'en' });
    assert.equal(calls, 2);
    assert.equal(await approvedTemplate(meta, 'unknown', get, 300001), undefined);
});

const headerOf = response => response.payload?.interactive?.header?.text;
const actionId = (response, prefix) => {
    const id = choose(response, prefix);
    assert.ok(id, 'Expected menu option ' + prefix + ' on ' + headerOf(response));
    assert.match(response.text, /Next: /);
    return id;
};
const tap = (fixture, phone, response, prefix, id) => fixture.chat(phone, actionId(response, prefix), id);
async function bag(f, phone, item = 'butter-cookies', quantity = 1) {
    let flow = await f.chat(phone, 'one cake tomorrow at 5 PM');
    assert.match(headerOf(flow), /Main menu/);
    flow = await tap(f, phone, flow, 'start');
    flow = await tap(f, phone, flow, 'product:' + item);
    return tap(f, phone, flow, 'qty:' + quantity);
}
async function toCheckout(f, phone, kind = 'standard', time = '13:00', cart) {
    let flow = cart || await bag(f, phone);
    if (!headerOf(flow).includes('Pickup type')) flow = await tap(f, phone, flow, 'types');
    flow = await tap(f, phone, flow, 'days:' + kind);
    flow = await tap(f, phone, flow, 'times:' + kind + ':' + day);
    const target = 'quote:' + kind + ':' + timeOn(day, time);
    for (let page = 1; !choose(flow, target) && page < 12; page++) {
        flow = await tap(f, phone, flow, 'times:' + kind + ':' + day + ':' + page);
    }
    return tap(f, phone, flow, target);
}

async function addDetails(f, phone, flow) {
    assert.match(headerOf(flow), /Your name/);
    assert.equal(choose(flow, 'confirm'), undefined);
    const address = await f.chat(phone, details.name);
    assert.match(headerOf(address), /Your address/);
    assert.equal(choose(address, 'confirm'), undefined);
    return f.chat(phone, details.customerAddress);
}
async function toReview(f, phone, ...args) {
    const flow = await toCheckout(f, phone, ...args);
    return choose(flow, 'confirm') ? flow : addDetails(f, phone, flow);
}
test('checkout requires customer details, then order changes and cancellation use buttons', async () => {
    const f = await fixture();
    await f.action('batch', { start: '13:30', product: 'plum-cake', capacity: 3, priorityReserve: 1 });
    let flow = await bag(f, a, 'butter-cookies', 2);
    flow = await tap(f, a, flow, 'catalog:0');
    flow = await tap(f, a, flow, 'product:plum-cake');
    flow = await tap(f, a, flow, 'qty:1');
    const review = await toReview(f, a, 'priority', '17:00', flow);
    assert.match(review.text, /2 x Butter cookies/);
    assert.match(review.text, /1 x 1 kg plum cake/);
    assert.match(review.text, /₹1,300/);
    assert.match(review.text, /Priority fee/);
    assert.equal((await f.request('orders', a)).orders.length, 0);
    const confirmed = await tap(f, a, review, 'confirm-updates', 'same-tap');
    const order = (await f.request('orders', a)).orders[0];
    assert.equal(order.pickupAt, timeOn(day, '17:00'));
    assert.equal(order.fee, 10000);
    assert.match(confirmed.text, /10 Main Road/);
    assert.match(confirmed.text, /confirmed/i);
    assert.equal((await f.request('orders', a)).updates, true);
    const sent = f.sent.length;
    await tap(f, a, review, 'confirm-updates', 'same-tap');
    assert.equal(f.sent.length, sent);
    assert.equal((await f.request('orders', b)).orders.length, 0);

    const changing = await tap(f, a, confirmed, 'change:');
    const changedReview = await toReview(f, a, 'priority', '18:00', changing);
    assert.match(changedReview.text, /stays in place/);
    assert.equal((await f.request('orders', a)).orders[0].pickupAt, order.pickupAt);
    const changed = await tap(f, a, changedReview, 'confirm');
    assert.equal((await f.request('orders', a)).orders[0].pickupAt, timeOn(day, '18:00'));

    const cancellation = await tap(f, a, changed, 'cancel:');
    assert.match(cancellation.text, /keep your booking/);
    await tap(f, a, cancellation, 'cancel-confirm');
    const board = await f.action('dashboard');
    assert.equal(board.orders[0].status, 'cancelled');
    assert.equal(board.batches.reduce((n, batch) => n + batch.used, 0), 0);
});

test('typing, forged text IDs, and buttons from an earlier screen do not fill fields', async () => {
    const f = await fixture();
    const menu = await f.chat(a, 'urgent two cakes tomorrow');
    const catalogue = await tap(f, a, menu, 'start');
    const quantity = await tap(f, a, catalogue, 'product:butter-cookies');
    const typed = await f.chat(a, '2');
    assert.equal(headerOf(typed), headerOf(quantity));
    const forged = await f.chat(a, actionId(quantity, 'qty:2'), 'forged', 'text');
    assert.equal(headerOf(forged), headerOf(quantity));
    const basket = await tap(f, a, quantity, 'qty:1');
    const stale = await tap(f, a, quantity, 'qty:2');
    assert.equal(headerOf(stale), headerOf(basket));
    assert.match(stale.text, /1 x Butter cookies/);
    assert.doesNotMatch(stale.text, /2 x Butter cookies/);
});

test('earliest pickup compares standard against the faster priority opening and shows both totals', async () => {
    const f = await fixture({ capacity: 1, priorityReserve: 1 });
    await f.action('batch', { start: '14:00', product: 'butter-cookies', capacity: 1, priorityReserve: 0 });
    const cart = await bag(f, a);
    let flow = await tap(f, a, cart, 'types');
    flow = await tap(f, a, flow, 'earliest');
    assert.match(flow.text, /soonest pickup is Priority/);
    const standard = actionId(flow, 'quote:standard:');
    const priority = actionId(flow, 'quote:priority:');
    assert.ok(Number(standard.split(':').at(-1)) > Number(priority.split(':').at(-1)));
    const review = await addDetails(f, a, await f.chat(a, priority));
    assert.match(review.text, /Priority fee: ₹100/);
    assert.match(review.text, /Total: ₹400/);
});

test('closing a batch in the baker dashboard changes dates on the very next interaction', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const cart = await bag(f, a);
    const types = await tap(f, a, cart, 'types');
    const dates = await tap(f, a, types, 'days:standard');
    const [batch] = (await f.action('dashboard')).batches;
    await f.action('batch', { id: batch.id, close: true });
    const lost = await tap(f, a, dates, 'times:standard');
    assert.match(lost.text, /schedule changed/);
    assert.match(lost.text, /no standard openings/);
    assert.equal(choose(lost, 'quote:'), undefined);
});

test('a stale price is never confirmed and the customer can choose again', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const review = await toReview(f, a, 'priority');
    assert.match(review.text, /₹400/);
    await f.action('settings', { priorityFee: 15000 });
    const refresh = await tap(f, a, review, 'confirm');
    assert.match(refresh.text, /price changed/);
    assert.equal((await f.request('orders', a)).orders.length, 0);
    const times = await tap(f, a, refresh, 'times:priority');
    const fresh = await tap(f, a, times, 'quote:priority:' + timeOn(day, '13:00'));
    assert.match(fresh.text, /₹450/);
});

test('waitlist enrolment, opt-in and acceptance use buttons after a cancellation opens space', async () => {
    const f = await fixture({ capacity: 1, priorityReserve: 0 });
    const occupied = await f.reserve(a);
    let flow = await bag(f, b);
    flow = await tap(f, b, flow, 'types');
    flow = await tap(f, b, flow, 'days:standard');
    flow = await tap(f, b, flow, 'wait-days:standard');
    flow = await tap(f, b, flow, 'wait-review:standard');
    flow = await tap(f, b, flow, 'wait-confirm');
    assert.match(flow.text, /Waitlist reference/);
    await f.request('cancel', a, { orderId: occupied.order.id, orderVersion: occupied.order.version });
    const messages = [];
    await sendDueNotices({ store: f.store, service: f.service, now: f.clock(),
        deliver: async (address, payload) => { messages.push({ address, payload }); return 'receipt'; },
    });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].address.to, b);
    const offer = messages[0].payload.interactive.action.buttons[0].reply.id;
    const review = await addDetails(f, b, await f.chat(b, offer));
    assert.equal((await f.request('orders', b)).orders.length, 0);
    await tap(f, b, review, 'confirm');
    assert.equal((await f.action('dashboard')).orders.find(order => order.status === 'confirmed').customerAddress, details.customerAddress);
    assert.equal((await f.request('orders', b)).orders[0].status, 'confirmed');
});

test('a priority-related delay is visible in order details and notifies the opted-in customer', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const review = await toReview(f, a, 'standard', '12:00');
    const confirmation = await tap(f, a, review, 'confirm-updates');
    const [order] = (await f.request('orders', a)).orders;
    const [batch] = (await f.action('dashboard')).batches;
    const preview = await f.action('preview-delay', { id: batch.id, minutes: 90, reason: 'priority' });
    assert.equal(preview.customers[0].proposedAt, timeOn(day, '13:30'));
    await f.action('delay', { id: batch.id, minutes: 90, reason: 'priority', previewToken: preview.previewToken });
    assert.equal((await f.request('orders', a)).orders[0].pickupAt, order.pickupAt);
    const status = await tap(f, a, confirmation, 'order:');
    assert.match(status.text, /Proposed pickup/);
    const messages = [];
    await sendDueNotices({ store: f.store, service: f.service, now: f.clock(),
        deliver: async (_address, payload) => { messages.push(payload); return 'delay'; },
    });
    assert.equal(messages.length, 1);
    assert.match(messages[0].interactive.body.text, /priority batch/);
    const result = await f.chat(a, messages[0].interactive.action.buttons[0].reply.id);
    assert.match(result.text, /revised pickup is confirmed/);
    assert.equal((await f.action('dashboard')).orders[0].pickupAt, timeOn(day, '13:30'));
});

test('ready updates use a quick reply in-session and an approved template after the session', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const review = await toReview(f, a);
    await tap(f, a, review, 'confirm-updates');
    const [order] = (await f.request('orders', a)).orders;
    await f.action('status', { id: order.id, status: 'baking', version: order.version });
    const [{ version }] = (await f.action('dashboard')).orders;
    await f.action('status', { id: order.id, status: 'ready', version });
    f.setTime(f.clock() + 25 * 60 * minute);
    const payloads = [];
    await sendDueNotices({ store: f.store, service: f.service, now: f.clock(),
        templates: { ready_early: { name: 'ovenslot_ready_early_v2', language: 'en' } },
        deliver: async (_address, payload) => { payloads.push(payload); return 'ready'; },
    });
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].type, 'template');
    assert.equal(payloads[0].template.name, 'ovenslot_ready_early_v2');
    assert.ok(payloads[0].template.components.some(component => component.type === 'button'));
});

test('oven count controls parallel batches and working hours immediately hide ineligible pickups', async () => {
    const f = await fixture({ priorityReserve: 0 });
    await assert.rejects(f.action('batch', { start: '11:00', oven: 1, product: 'plum-cake' }), /overlaps/);
    await f.action('settings', { ovenCount: 2 });
    await f.action('batch', { start: '11:00', oven: 2, product: 'plum-cake', capacity: 2 });
    assert.deepEqual((await f.action('dashboard')).batches.map(x => x.oven), [1, 2]);
    const view = await f.request('browse', a, { items: [cake(), cookie()], date: day });
    assert.ok(view.times.length);
    await assert.rejects(f.action('settings', { ovenCount: 1 }), /Move or close/);
    await f.action('settings', { open: '12:00' });
    assert.equal((await f.request('browse', a, { items: [cake(), cookie()], date: day })).times.length, 0);
    assert.ok((await f.action('dashboard')).batches.every(batch => !batch.available));
});


test('date and time menus are paginated within WhatsApp limits and skip closures', async () => {
    const f = await fixture({ priorityReserve: 0 });
    await f.action('settings', { closedDates: ['2031-12-26'] });
    for (const date of ['2031-12-25', '2031-12-27', '2031-12-28', '2031-12-29', '2031-12-30', '2031-12-31']) {
        await f.action('batch', { date, start: '11:00', product: 'butter-cookies' });
    }
    const cart = await bag(f, a);
    const types = await tap(f, a, cart, 'types');
    const dates = await tap(f, a, types, 'days:standard');
    const more = await tap(f, a, dates, 'days:standard:1');
    assert.ok(choose(more, 'times:standard:2031-12-31'));
    assert.equal(choose(more, 'times:standard:2031-12-26'), undefined);
    const times = await tap(f, a, more, 'times:standard:2031-12-31');
    assert.ok(choose(times, 'times:standard:2031-12-31:1'));
    assert.ok(choices(times).sections[0].rows.length <= 10);
});

test('adding and removing other items updates the basket before a capacity check', async () => {
    const f = await fixture();
    await f.action('batch', { start: '13:30', product: 'plum-cake' });
    let flow = await bag(f, a);
    flow = await tap(f, a, flow, 'catalog:0');
    flow = await tap(f, a, flow, 'product:plum-cake');
    flow = await tap(f, a, flow, 'qty:1');
    flow = await tap(f, a, flow, 'edit-items:0');
    flow = await tap(f, a, flow, 'edit:plum-cake');
    flow = await tap(f, a, flow, 'remove:plum-cake');
    assert.doesNotMatch(flow.text, /cake/);
    const final = await toReview(f, a, 'standard', '13:00', flow);
    await tap(f, a, final, 'confirm');
    assert.deepEqual((await f.request('orders', a)).orders[0].items.map(row => row.product), ['butter-cookies']);
});

test('a manual booking is immediately reflected in WhatsApp and shares the capacity limit', async () => {
    const f = await fixture({ capacity: 1, priorityReserve: 0 });
    const terms = { phone: '+' + a, items: [cookie()], pickupAt: timeOn(day, '13:00'), name: 'A Customer' };
    const [option] = (await f.action('manual-options', terms)).options;
    await f.action('manual-confirm', { ...terms, optionId: option.id });
    assert.equal(await f.option(b), undefined);
    const menu = await f.chat(a, 'hello');
    const list = await tap(f, a, menu, 'orders');
    const detail = await tap(f, a, list, 'order:');
    assert.match(detail.text, /Status: Confirmed/);
});

test('a refused delay keeps the original booking and its response is visible to the baker', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const review = await toReview(f, a, 'standard', '12:00');
    const confirmation = await tap(f, a, review, 'confirm');
    const [batch] = (await f.action('dashboard')).batches;
    await f.action('delay', { id: batch.id, minutes: 60 });
    const current = await tap(f, a, confirmation, 'order:');
    const declined = await tap(f, a, current, 'decline-delay:');
    assert.match(declined.text, /you declined/);
    const [order] = (await f.action('dashboard')).orders;
    assert.equal(order.pickupAt, timeOn(day, '12:00'));
    assert.equal(order.proposal.declined, true);
});

test('an oven delay changes batches in its own oven only', async () => {
    const f = await fixture({ priorityReserve: 0 });
    await f.action('settings', { ovenCount: 2 });
    await f.action('batch', { start: '11:00', product: 'butter-cookies', oven: 2 });
    const after = await f.action('dashboard');
    const first = after.batches.find(row => row.oven === 1);
    const second = after.batches.find(row => row.oven === 2);
    const changes = await f.action('delay', { id: first.id, minutes: 30 });
    assert.deepEqual(changes.shifted.map(row => row.id), [first.id]);
    assert.equal((await f.action('dashboard')).batches.find(row => row.id === second.id).startAt, second.startAt);
});

test('greetings on a paused bakery still expose order history and button-based help', async () => {
    const f = await fixture();
    await f.action('settings', { bookingOpen: false });
    const menu = await f.chat(a, 'good morning');
    const paused = await tap(f, a, menu, 'start');
    assert.match(paused.text, /paused/);
    const back = await tap(f, a, paused, 'home');
    const help = await tap(f, a, back, 'help');
    const sent = await tap(f, a, help, 'support:ingredient');
    assert.match(sent.text, /Request sent|Reference/);
    assert.equal((await f.action('dashboard')).help[0].reason, 'Menu or ingredient question');
});


test('every baker status transition produces an ordered update, including ready before pickup', async () => {
    const f = await fixture({ priorityReserve: 0 });
    const review = await toReview(f, a, 'standard', '13:00');
    const confirmation = await tap(f, a, review, 'confirm-updates');
    const [booked] = (await f.action('dashboard')).orders;
    const events = [];
    async function flush() {
        await sendDueNotices({ store: f.store, service: f.service, now: f.clock(),
            deliver: async (address, payload) => { assert.equal(address.to, a); events.push(payload.interactive.body.text); return 'notice-' + events.length; },
        });
    }
    await f.action('status', { id: booked.id, status: 'baking', version: booked.version });
    let [current] = (await f.action('dashboard')).orders;
    await f.action('status', { id: booked.id, status: 'ready', version: current.version });
    await flush();
    assert.match(events[0], /started preparing/);
    assert.match(events[1], /ready early/);
    assert.match(events[1], /original pickup time still stands/);
    [current] = (await f.action('dashboard')).orders;
    await f.action('status', { id: booked.id, status: 'collected', version: current.version });
    await flush();
    assert.match(events[2], /marked your order as collected/);
    await flush();
    assert.equal(events.length, 3);
    const refreshed = await tap(f, a, confirmation, 'order:');
    assert.match(refreshed.text, /Status: Collected/);
});

test('rapid transitions are all delivered without claiming an old pickup is still ready', async () => {
    const f = await fixture();
    const review = await toReview(f, a, 'standard', '13:00');
    await tap(f, a, review, 'confirm-updates');
    for (const status of ['baking', 'ready', 'no-show']) {
        const [order] = (await f.action('dashboard')).orders;
        await f.action('status', { id: order.id, status, version: order.version });
    }
    const events = [];
    await sendDueNotices({ store: f.store, service: f.service, now: f.clock(),
        deliver: async (_address, payload) => { events.push(payload.interactive.body.text); return 'notice-' + events.length; },
    });
    assert.equal(events.length, 3);
    assert.match(events[1], /was marked ready/);
    assert.match(events[1], /Latest status: Pickup missed/);
    assert.match(events[2], /marked your pickup as missed/);
});

test('baker cancellations and later refund changes send the amount, method and reference recorded by the baker', async () => {
    const f = await fixture();
    const review = await toReview(f, a, 'standard', '13:00');
    const confirmed = await tap(f, a, review, 'confirm-updates');
    let [order] = (await f.action('dashboard')).orders;
    await assert.rejects(f.action('status', { id: order.id, status: 'cancelled', version: order.version,
        refund: { status: 'pending', amount: 31000, method: 'UPI' } }), /no more than/);
    await f.action('status', { id: order.id, status: 'cancelled', version: order.version,
        refund: { status: 'pending', amount: 30000, method: 'UPI', expected: day } });
    const notices = [];
    const flush = () => sendDueNotices({ store: f.store, service: f.service, now: f.clock(),
        deliver: async (_address, message) => { notices.push(message.interactive.body.text); return 'notice-' + notices.length; },
    });
    await flush();
    assert.match(notices[0], /Refund pending: ₹300.00 via UPI/);
    assert.match(notices[0], /2031-12-24/);
    [order] = (await f.action('dashboard')).orders;
    await f.action('refund', { id: order.id, version: order.version,
        refund: { status: 'sent', amount: 30000, method: 'UPI', reference: 'RF-204' } });
    await flush();
    assert.match(notices[1], /Refund sent by the bakery: ₹300.00 via UPI. Reference: RF-204/);
    assert.equal(notices.length, 2);
    const updated = await tap(f, a, confirmed, 'order:');
    assert.match(updated.text, /RF-204/);
});

test('customer cancellations explain pay at pickup and do not claim to issue a refund', async () => {
    const f = await fixture();
    const review = await toReview(f, a, 'standard', '13:00');
    const confirmed = await tap(f, a, review, 'confirm');
    const cancellation = await tap(f, a, confirmed, 'cancel:');
    const result = await tap(f, a, cancellation, 'cancel-confirm');
    assert.match(result.text, /no payment on file to refund/i);
    assert.match(result.text, /Get help/);
    assert.doesNotMatch(result.text, /Refund sent/);
});

test('a missing approval keeps the out-of-window update queued for retry', async () => {
    const f = await fixture();
    const review = await toReview(f, a, 'standard', '13:00');
    await tap(f, a, review, 'confirm-updates');
    const [order] = (await f.action('dashboard')).orders;
    f.setTime(f.clock() + 25 * 60 * minute);
    await f.action('status', { id: order.id, status: 'baking', version: order.version });
    await sendDueNotices({ store: f.store, service: f.service, now: f.clock(), deliver: () => assert.fail('Approved template expected.') });
    const [pending] = (await f.store.list('NOTICE#')).filter(event => event.orderStatus === 'baking');
    assert.equal(pending.state, 'awaiting-template');
    f.setTime(f.clock() + 16 * minute);
    const deliveries = [];
    await sendDueNotices({ store: f.store, service: f.service, now: f.clock(),
        templates: { status: { name: 'ovenslot_status_v2', language: 'en' } },
        deliver: async (_address, payload) => { deliveries.push(payload); return 'status-template'; },
    });
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].template.name, 'ovenslot_status_v2');
});

test('contact details are required by the booking service and invalid input never consumes capacity', async () => {
    const f = await fixture();
    const quote = await f.option(a);
    for (const input of [{}, { name: 'Alice' }, { ...details, name: '123' }, { ...details, customerAddress: '  ' }]) {
        await assert.rejects(f.request('confirm', a, { ...input, optionId: quote.id }), { status: 400 });
    }
    assert.equal((await f.action('dashboard')).batches[0].used, 0);
});

test('WhatsApp validates, reviews and corrects personal details without changing the pickup or message destination', async () => {
    const f = await fixture();
    const name = await toCheckout(f, a);
    for (const [text, kind] of [['menu'], ['12345'], ['a'.repeat(81)], ['ovenslot:x:confirm', 'text'], ['photo', 'unsupported']]) {
        assert.match(headerOf(await f.chat(a, text, undefined, kind)), /Your name/);
    }
    await f.chat(a, '  Zoë   O’Connor ');
    for (const bad of ['  ', 'ovenslot:bad:confirm', '1 st', 'A '.repeat(125), '1234567890']) {
        assert.match(headerOf(await f.chat(a, bad)), /Your address/);
    }
    let review = await f.chat(a, '12 King St\n Pune');
    assert.match(review.text, /Zoë O’Connor/);
    assert.match(review.text, /12 King St Pune/);
    const stale = actionId(review, 'confirm');
    await tap(f, a, review, 'edit-name');
    review = await f.chat(a, 'आर्या शर्मा');
    await tap(f, a, review, 'edit-address');
    review = await f.chat(a, 'Flat 17, Lake Road, Pune');
    assert.match(review.text, /आर्या शर्मा/);
    assert.match(review.text, /Flat 17/);
    await f.chat(a, stale);
    assert.equal((await f.action('dashboard')).orders.length, 0);
    const receipt = await tap(f, a, review, 'confirm');
    assert.match(receipt.text, /Bakery pickup address: 10 Main Road/);
    assert.doesNotMatch(receipt.text, /Flat 17/);
    const board = await f.action('dashboard');
    assert.equal('audit' in board, false);
    const [order] = board.orders;
    assert.equal(order.contact, a);
    assert.equal(order.name, 'आर्या शर्मा');
    assert.equal(order.customerAddress, 'Flat 17, Lake Road, Pune');
    assert.equal(board.setup.address, '10 Main Road');
    assert.equal((await f.request('orders', b)).orders.length, 0);
    assert.equal(JSON.stringify(await f.store.list('CHAT#')).includes('Flat 17'), false);
    await f.action('customer-details', { id: order.id, version: order.version, ...details });
    await assert.rejects(f.action('customer-details', { id: order.id, version: order.version, ...details }), { name: 'Conflict' });
    const current = (await f.action('dashboard')).orders[0];
    assert.equal(current.customerAddress, details.customerAddress);
    assert.equal(current.contact, a);
    assert.equal(current.pickupAt, order.pickupAt);
    assert.equal((await f.action('dashboard')).batches[0].used, 1);
});

test('expired quotes keep contact details for the next time selection without booking', async () => {
    const f = await fixture();
    const review = await toReview(f, a);
    f.setTime(timeOn(priorDay, '09:11'));
    const dates = await tap(f, a, review, 'confirm');
    const times = await tap(f, a, dates, 'times:standard');
    const refreshed = await tap(f, a, times, 'quote:standard:');
    assert.match(refreshed.text, /Mira Shah/);
    assert.match(refreshed.text, /18 Park Road/);
    assert.equal((await f.action('dashboard')).orders.length, 0);
});

test('dashboard distinguishes reserved units, booked priority units and released capacity', async () => {
    const f = await fixture({ capacity: 3, priorityReserve: 2 });
    const summary = async () => (await f.action('dashboard')).batches[0];
    assert.equal((await summary()).priorityHeld, 2);
    assert.equal((await summary()).reserveUntil, timeOn(day, '10:00'));
    await f.reserve(a);
    const rush = await f.reserve(b, { kind: 'priority' });
    const mixed = await summary();
    assert.equal(mixed.used - mixed.priorityUsed, 1);
    assert.equal(mixed.priorityUsed, 1);
    assert.equal(mixed.priorityHeld, 1);
    assert.equal(await f.option(a), undefined);
    f.setTime(timeOn(day, '10:00'));
    assert.equal((await summary()).priorityHeld, 0);
    assert.ok(await f.option(a));
    assert.equal((await f.request('orders', b)).orders[0].pickupAt, rush.order.pickupAt);
    f.setTime(timeOn(day, '11:00'));
    assert.equal((await summary()).started, true);
    assert.equal(await f.option(a), undefined);
});
