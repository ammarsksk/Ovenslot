import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { mkdtemp, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { demoBooking, pickupTimestamp } from '../src/booking.js';
import { converse } from '../src/conversation.js';
import { config } from '../src/config.js';
import { inbox } from '../src/inbox.js';
import { replyPayload, signature, splitWebhook } from '../src/meta.js';
import { webhookServer } from '../src/server.js';

const date = '2031-12-24';
const now = pickupTimestamp('2031-12-23 08:00');
const requested = pickupTimestamp(`${date} 13:00`);
const settings = {
    appSecret: 'test-secret', verifyToken: 'test-verify', phoneId: '1000', wabaId: '2000',
    testSenders: new Set(), graphVersion: 'v27.0', token: 'test-api-key', mode: 'shared',
    upstream: new URL('https://example.com/webhook/whatsapp'), send: true,
};

function fixture(t) {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    return { db, booking: demoBooking(db, date, () => now) };
}

function message(id, text, from = '15550001234') {
    return { id, type: 'text', from, timestamp: String(Math.floor(Date.now() / 1000)), text: { body: text } };
}
function interactiveMessage(id, choiceId, title, from = '15550001234') {
    return {
        id, type: 'interactive', from, timestamp: String(Math.floor(Date.now() / 1000)),
        interactive: { type: 'button_reply', button_reply: { id: choiceId, title } },
    };
}
function envelope(messages, statuses = []) {
    return JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '2000', changes: [{
        field: 'messages', value: {
            metadata: { phone_number_id: '1000' }, messages, statuses,
            contacts: [{ wa_id: '15550001234' }, { wa_id: '15550001235' }],
        },
    }] }] });
}
async function listen(t, queue, request, webhookSettings = settings) {
    const server = webhookServer(webhookSettings, queue, request);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}/webhook/whatsapp`;
}

test('verifies the challenge and raw signature, then routes a mixed batch once', async t => {
    const { db, booking } = fixture(t);
    const queue = inbox(db);
    const relays = [];
    const url = await listen(t, queue, async (target, request) => {
        assert.equal(String(target), settings.upstream.href);
        assert.equal(request.headers['x-hub-signature-256'], signature(settings.appSecret, request.body));
        relays.push(JSON.parse(request.body));
        return new Response('EVENT_RECEIVED');
    });
    const verify = await fetch(`${url}?hub.mode=subscribe&hub.challenge=721&hub.verify_token=test-verify`);
    assert.equal(await verify.text(), '721');
    assert.equal((await fetch(`${url}?hub.mode=subscribe&hub.challenge=721&hub.verify_token=wrong`)).status, 403);
    const body = envelope([message('oven', 'OVENSLOT'), message('bima', 'BIMASATHI', '15550001235')]);
    const post = digest => fetch(url, { method: 'POST', body, headers: {
        'content-type': 'application/json', 'x-hub-signature-256': digest,
    } });
    assert.equal((await post('sha256=bad')).status, 403);
    assert.equal(relays.length, 0);
    for (let i = 0; i < 2; i++) assert.equal((await post(signature(settings.appSecret, body))).status, 200);
    for (const relay of relays) {
        const value = relay.entry[0].changes[0].value;
        assert.deepEqual(value.messages.map(item => item.id), ['bima']);
        assert.deepEqual(value.contacts, [{ wa_id: '15550001235' }]);
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM wa_events').get().n, 1);
    const calls = [];
    const request = async (target, options) => {
        calls.push(JSON.parse(options.body));
        assert.match(target, /graph\.facebook\.com\/v27\.0\/1000\/messages$/);
        return Response.json({ messages: [{ id: 'outgoing-1' }] });
    };
    while (await queue.tick({ config: settings, booking, request })) { /* drain one event */ }
    assert.equal(calls.length, 1);
    assert.equal(calls[0].to, '15550001234');
    assert.equal(calls[0].type, 'interactive');
    assert.match(calls[0].interactive.header.text, /OvenSlot Bakery/);
    assert.deepEqual(calls[0].interactive.action.buttons.map(item => item.reply.id), [
        'ovenslot:product:plum-cake', 'ovenslot:product:butter-cookies', 'ovenslot:orders',
    ]);
    assert.equal(db.prepare("SELECT stage FROM wa_events WHERE id = 'oven'").get().stage, 'sent');
});

test('routes native WhatsApp choices and builds button and list payloads', async t => {
    const selected = interactiveMessage('choice', 'ovenslot:product:plum-cake', 'Order plum cake');
    const parsed = splitWebhook(JSON.parse(envelope([selected])), settings);
    assert.equal(parsed.relay.length, 0);
    assert.equal(parsed.jobs.length, 1);
    assert.equal(parsed.jobs[0].text, 'ovenslot:product:plum-cake');
    assert.equal(parsed.jobs[0].displayText, 'Order plum cake');

    const { booking } = fixture(t);
    const menu = await converse({
        job: { id: 'menu', sender: 'buyer', text: 'menu' }, config: settings, booking, now,
    });
    const menuPayload = replyPayload(JSON.stringify(menu.message));
    assert.equal(menuPayload.type, 'interactive');
    assert.equal(menuPayload.interactive.type, 'button');
    assert.equal(menuPayload.interactive.action.buttons.length, 3);

    const quantity = await converse({
        job: { id: 'product', sender: 'buyer', text: 'ovenslot:product:plum-cake' },
        state: menu.state, config: settings, booking, now,
    });
    const quantityPayload = replyPayload(JSON.stringify(quantity.message));
    assert.equal(quantityPayload.interactive.type, 'list');
    assert.equal(quantityPayload.interactive.action.sections[0].rows.length, 4);
    assert.equal(quantityPayload.interactive.action.sections[0].rows[0].id, 'ovenslot:qty:1');
});

test('completes an order using only native WhatsApp button and list IDs', async t => {
    const { booking } = fixture(t);
    let state;
    let sequence = 0;
    const tap = async text => {
        const result = await converse({
            job: { id: `tap-${++sequence}`, sender: 'button-buyer', text },
            state, config: settings, booking, now,
        });
        state = result.state;
        replyPayload(JSON.stringify(result.message));
        return result;
    };

    await tap('menu');
    await tap('ovenslot:product:plum-cake');
    await tap('ovenslot:qty:1');
    await tap(`ovenslot:pickup:${date}_13:00`);
    const review = await tap('ovenslot:slot:0');
    assert.match(review.message.body, /Please check your order/);
    const confirmed = await tap('ovenslot:confirm');
    assert.match(confirmed.message.body, /Order confirmed/);
    assert.equal(booking('orders', { customerId: 'button-buyer' }).orders.length, 1);
});

test('persists OvenSlot before a BimaSathi relay failure and deduplicates the retried POST', async t => {
    const { db } = fixture(t);
    let attempts = 0;
    const url = await listen(t, inbox(db), async () => new Response('upstream', { status: ++attempts === 1 ? 503 : 200 }));
    const body = envelope([message('oven', 'OVENSLOT'), message('bima', 'BIMASATHI')]);
    const options = { method: 'POST', body, headers: {
        'content-type': 'application/json', 'x-hub-signature-256': signature(settings.appSecret, body),
    } };
    assert.equal((await fetch(url, options)).status, 503);
    assert.equal(db.prepare('SELECT count(*) AS n FROM wa_events').get().n, 1);
    assert.equal((await fetch(url, options)).status, 200);
    assert.equal(db.prepare('SELECT count(*) AS n FROM wa_events').get().n, 1);
});

test('dedicated OvenSlot routing accepts plain messages and never calls the shared relay', async t => {
    const { db, booking } = fixture(t);
    const queue = inbox(db);
    const dedicated = { ...settings, mode: 'dedicated', connectionOnly: true, upstream: undefined };
    const url = await listen(t, queue, () => assert.fail('Dedicated routing must not relay messages'), dedicated);
    const body = envelope([message('oven', 'Hi'), message('old-command', 'BIMASATHI', '15550001235')]);
    const response = await fetch(url, { method: 'POST', body, headers: {
        'content-type': 'application/json', 'x-hub-signature-256': signature(settings.appSecret, body),
    } });
    assert.equal(response.status, 200);
    const replies = [];
    const request = async (_, options) => {
        replies.push(JSON.parse(options.body).text.body);
        return Response.json({ messages: [{ id: `dedicated-reply-${replies.length}` }] });
    };
    while (await queue.tick({ config: dedicated, booking, request })) { /* drain both events */ }
    assert.equal(replies.length, 2);
    assert.ok(replies.every(reply => /OvenSlot is connected to WhatsApp/.test(reply)));
});

test('offers a later pickup after the last mould is taken and supports waitlisting', async t => {
    const { db, booking } = fixture(t);
    const states = {};
    let id = 0;
    const next = async (sender, text) => {
        const result = await converse({
            job: { id: String(++id), sender, text }, state: states[sender], config: settings, booking, now,
        });
        states[sender] = result.state;
        replyPayload(JSON.stringify(result.message));
        return result.text;
    };
    for (const sender of ['buyer-a', 'buyer-b']) {
        for (const text of ['menu', '1', '1', `${date} 13:00`, '1']) await next(sender, text);
    }
    assert.match(await next('buyer-a', 'confirm'), /Order confirmed/);
    const alternate = await next('buyer-b', 'confirm');
    assert.match(alternate, /slot is no longer available/);
    assert.match(alternate, /24 Dec, 2:00 PM/);
    assert.match(await next('buyer-b', 'waitlist'), /Waitlist request saved/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM demo_orders').get().n, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM demo_waitlist').get().n, 1);
    assert.match(await next('buyer-b', 'orders'), /no confirmed orders/);
    for (const text of ['orders', '1', 'cancel']) await next('buyer-a', text);
    assert.match(await next('buyer-a', 'confirm'), /cancelled/);
    assert.equal(db.prepare("SELECT free FROM demo_batches WHERE id LIKE '%B3'").get().free, 1);
});

test('rejects a change to a full batch and keeps the original reservation; replay commits once', t => {
    const { db, booking } = fixture(t);
    const buy = {
        customerId: 'buyer-a', requestId: 'first', product: 'plum-cake', quantity: 1,
        pickupAt: requested, optionId: `${date}/B3`,
    };
    const result = booking('confirm', buy);
    assert.equal(result.result, 'confirmed');
    assert.deepEqual(booking('confirm', buy), result);
    const change = {
        ...buy, requestId: 'change', optionId: `${date}/B1`, orderId: result.order.id, orderVersion: 1,
    };
    assert.equal(booking('change', change).result, 'unavailable');
    assert.equal(db.prepare('SELECT batch FROM demo_orders').get().batch, buy.optionId);
    assert.equal(db.prepare("SELECT free FROM demo_batches WHERE id LIKE '%B3'").get().free, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM demo_orders').get().n, 1);
    assert.equal(booking('change', { ...change, requestId: 'net', optionId: buy.optionId }).result, 'changed');
    assert.equal(db.prepare("SELECT free FROM demo_batches WHERE id LIKE '%B3'").get().free, 0);
});

test('admits exactly two of ten independent concurrent claims for two demo units', async t => {
    const directory = await mkdtemp(join(tmpdir(), 'ovenslot-race-'));
    const filename = join(directory, 'race.sqlite');
    const db = new DatabaseSync(filename);
    t.after(async () => {
        db.close();
        await unlink(filename);
        await rmdir(directory);
    });
    demoBooking(db, date, () => now);
    db.prepare('UPDATE demo_batches SET free = 2 WHERE id = ?').run(`${date}/B3`);
    const workers = Array.from({ length: 10 }, (_, i) => new Worker(`
        const { parentPort, workerData } = require('node:worker_threads');
        const { DatabaseSync } = require('node:sqlite');
        (async () => {
            const { demoBooking } = await import(workerData.moduleUrl);
            const db = new DatabaseSync(workerData.filename);
            db.exec('PRAGMA busy_timeout = 5000');
            const booking = demoBooking(db, workerData.date, () => workerData.now);
            parentPort.once('message', () => {
                const result = booking('confirm', workerData.input);
                db.close();
                parentPort.postMessage(result);
            });
            parentPort.postMessage('ready');
        })().catch(error => { throw error; });
    `, {
        eval: true, execArgv: ['--disable-warning=ExperimentalWarning'],
        workerData: { moduleUrl: new URL('../src/booking.js', import.meta.url).href, filename, date, now, input: {
            customerId: `buyer-${i}`, requestId: `request-${i}`, product: 'plum-cake',
            quantity: 1, pickupAt: requested, optionId: `${date}/B3`,
        } },
    }));
    try {
        await Promise.all(workers.map(worker => once(worker, 'message')));
        const completed = workers.map(worker => once(worker, 'message').then(([value]) => value));
        workers.forEach(worker => worker.postMessage('confirm'));
        const results = await Promise.all(completed);
        assert.equal(results.filter(result => result.result === 'confirmed').length, 2);
    } finally {
        await Promise.all(workers.map(worker => worker.terminate()));
    }
    assert.equal(db.prepare("SELECT free FROM demo_batches WHERE id LIKE '%B3'").get().free, 0);
});

test('keeps dry-run events out of the booking API and requires explicit live-demo opt-in', async t => {
    const { db } = fixture(t);
    const queue = inbox(db);
    queue.accept([{ id: 'dry', sender: 'buyer', timestamp: now, text: 'orders' }], []);
    await queue.tick({ config: { ...settings, send: false }, clock: () => now, booking: () => assert.fail('Booking must be skipped') });
    assert.equal(db.prepare('SELECT stage FROM wa_events').get().stage, 'simulated');
    assert.equal(config({ DEMO_DATE: '' }).demoDate, undefined);
    assert.throws(() => config({
        WHATSAPP_SEND_ENABLED: 'true', META_PHONE_NUMBER_ID: '1000', META_ACCESS_TOKEN: 'token',
        META_APP_SECRET: 'secret', META_VERIFY_TOKEN: 'verify',
    }), /explicit WHATSAPP_TEST_SENDERS/);
});

test('replies in connection-only mode without calling the booking service and saves delivery', async t => {
    const { db } = fixture(t);
    const queue = inbox(db);
    queue.accept([{ id: 'hello', sender: 'buyer', address: { to: '15550001234' }, timestamp: now, text: 'menu' }], []);
    let sends = 0;
    const request = async (_, options) => {
        sends += 1;
        assert.match(JSON.parse(options.body).text.body, /OvenSlot is connected to WhatsApp/);
        return Response.json({ messages: [{ id: 'reply-hello' }] });
    };
    const tick = () => queue.tick({
        config: { ...settings, connectionOnly: true }, clock: () => now, request,
        booking: () => assert.fail('Connection-only mode must never create bookings'),
    });
    while (await tick()) { /* drain one event */ }
    queue.accept([], [{
        id: 'reply-hello', biz_opaque_callback_data: 'ovenslot', status: 'delivered', timestamp: now / 1000,
    }]);
    assert.equal(sends, 1);
    assert.equal(db.prepare('SELECT delivery FROM wa_events').get().delivery, 'delivered');
});
