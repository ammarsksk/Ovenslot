import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replyPayload, splitWebhook } from '../src/meta.js';
import { a, choose, day, fixture, headerOf, tap, toCheckout } from '../test-support/booking.js';

const found = '12 Park Road, Bandra West, Mumbai 400050, India';
const where = { location: { latitude: 19.0596, longitude: 72.8295 } };

function webhook(message, contacts) {
    const config = { mode: 'dedicated', phoneId: 'PHONE', testSenders: new Set() };
    const payload = { object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
        metadata: { phone_number_id: 'PHONE' }, ...(contacts && { contacts }),
        messages: [{ from: a, id: 'wamid.1', timestamp: String(Math.floor(Date.now() / 1000)), ...message }],
    } }] }] };
    return splitWebhook(payload, config).jobs[0];
}

test('the webhook passes the WhatsApp profile name and a rounded location to the bot', () => {
    const text = webhook({ type: 'text', text: { body: 'hi' } }, [{ wa_id: a, profile: { name: ' Mira Shah ' } }]);
    assert.equal(text.profileName, 'Mira Shah');
    assert.equal(text.kind, undefined);
    assert.equal(webhook({ type: 'text', text: { body: 'hi' } }, [{ wa_id: '919999999999', profile: { name: 'Other' } }]).profileName, undefined);
    assert.equal(webhook({ type: 'text', text: { body: 'hi' } }).profileName, undefined);
    const place = webhook({ type: 'location', location: { latitude: 19.059612345, longitude: 72.829512345 } });
    assert.equal(place.kind, 'location');
    assert.deepEqual(place.location, { latitude: 19.0596, longitude: 72.8295 });
    assert.equal(place.displayText, '[Location]');
    assert.equal(webhook({ type: 'location', location: { latitude: 'x' } }).kind, 'unsupported');
});

test('a location request is sent as a native WhatsApp location request', () => {
    const payload = replyPayload({ kind: 'location_request', body: 'Tap Send location.' });
    assert.deepEqual(payload, { type: 'interactive', interactive: { type: 'location_request_message',
        body: { text: 'Tap Send location.' }, action: { name: 'send_location' } } });
});

test('the WhatsApp name is offered as a button, and typing still works', async () => {
    const f = await fixture();
    f.setJob({ profileName: 'Mira Shah' });
    const name = await toCheckout(f, a);
    assert.match(headerOf(name), /Your name/);
    assert.match(name.text, /Your WhatsApp name: Mira Shah/);
    assert.match(name.text, /tap Use my WhatsApp name/);
    assert.equal(name.payload.interactive.type, 'button');
    assert.ok(choose(name, 'use-profile-name'));
    assert.equal(choose(name, 'share-location'), undefined);
    const address = await tap(f, a, name, 'use-profile-name');
    assert.match(headerOf(address), /Your address/);
    assert.match(address.text, /tap Use my location/);
    assert.equal(address.payload.interactive.type, 'button');
    assert.ok(choose(address, 'share-location'));
    assert.equal(choose(address, 'use-profile-name'), undefined);

    const typed = await fixture();
    typed.setJob({ profileName: 'Mira Shah' });
    await toCheckout(typed, a);
    assert.match(headerOf(await typed.chat(a, 'Asha Rao')), /Your address/);
});

test('a profile name with emoji or digits is never offered', async () => {
    for (const profileName of ['Mira 🎂', 'Mira123', '']) {
        const f = await fixture();
        f.setJob({ profileName });
        const name = await toCheckout(f, a);
        assert.match(headerOf(name), /Your name/);
        assert.equal(choose(name, 'use-profile-name'), undefined);
        assert.doesNotMatch(name.text, /Your WhatsApp name/);
    }
});

test('a shared location becomes an address the customer approves before it is used', async () => {
    const lookups = [];
    const f = await fixture({ geocode: async (latitude, longitude) => { lookups.push({ latitude, longitude }); return found; } });
    f.setJob({ profileName: 'Mira Shah' });
    const name = await toCheckout(f, a);
    const address = await tap(f, a, name, 'use-profile-name');
    const request = await tap(f, a, address, 'share-location');
    assert.equal(request.payload.interactive.type, 'location_request_message');
    assert.match(request.text, /not saved/);
    assert.deepEqual(lookups, []);

    const confirm = await f.chat(a, '', undefined, 'location', where);
    assert.deepEqual(lookups, [where.location]);
    assert.match(headerOf(confirm), /Confirm address/);
    assert.match(confirm.text, /12 Park Road/);
    const review = await tap(f, a, confirm, 'use-found');
    assert.match(headerOf(review), /Review and confirm/);
    assert.match(review.text, /12 Park Road, Bandra West/);
    const done = await tap(f, a, review, 'confirm');
    assert.match(done.text, /confirmed/i);
    const [order] = (await f.request('orders', a)).orders;
    assert.equal(order.name, 'Mira Shah');
    assert.equal(order.customerAddress, found);
    assert.doesNotMatch(JSON.stringify(f.sent.map(x => x.text)), /19\.05|72\.82/);
});

test('the customer can add a flat or room to a suggested address', async () => {
    const f = await fixture({ geocode: async () => found });
    const name = await toCheckout(f, a);
    const address = await f.chat(a, 'Mira Shah');
    await tap(f, a, address, 'share-location');
    const confirm = await f.chat(a, '', undefined, 'location', where);
    const room = await tap(f, a, confirm, 'add-room');
    assert.match(headerOf(room), /Flat or room/);
    const review = await f.chat(a, 'H2 Room 204');
    assert.match(headerOf(review), /Review and confirm/);
    assert.match(review.text, /H2 Room 204, 12 Park Road/);
    assert.ok(name);
});

test('declining the location prompt keeps the typed address path', async () => {
    const f = await fixture({ geocode: async () => { throw new Error('must not be called'); } });
    const name = await toCheckout(f, a);
    const address = await f.chat(a, 'Mira Shah');
    await tap(f, a, address, 'share-location');
    const review = await f.chat(a, '18 Park Road, Bandra, Mumbai');
    assert.match(headerOf(review), /Review and confirm/);
    assert.match(review.text, /18 Park Road, Bandra, Mumbai/);
    assert.ok(name);
});

test('a failed or missing geocoder falls back to typing the address', async () => {
    for (const geocode of [async () => '', undefined]) {
        const f = await fixture({ geocode });
        await toCheckout(f, a);
        const address = await f.chat(a, 'Mira Shah');
        await tap(f, a, address, 'share-location');
        const failed = await f.chat(a, '', undefined, 'location', where);
        assert.match(headerOf(failed), /Your address/);
        assert.match(failed.text, /could not turn that location into an address/);
        const review = await f.chat(a, '18 Park Road, Bandra, Mumbai');
        assert.match(headerOf(review), /Review and confirm/);
    }
});

test('a location sent at any other time is ignored safely', async () => {
    const f = await fixture({ geocode: async () => { throw new Error('must not be called'); } });
    const stray = await f.chat(a, '', undefined, 'location', where);
    assert.match(headerOf(stray), /Main menu/);
    const name = await toCheckout(f, a);
    const again = await f.chat(a, '', undefined, 'location', where);
    assert.match(headerOf(again), /Your name/);
    assert.ok(name);
});

test('More options keeps the other checkout choices and typing still works there', async () => {
    const f = await fixture();
    await toCheckout(f, a);
    const address = await f.chat(a, 'Mira Shah');
    const more = await tap(f, a, address, 'more');
    assert.match(headerOf(more), /More options/);
    assert.ok(choose(more, 'edit-address'));
    assert.ok(choose(more, 'types'));
    const review = await f.chat(a, '18 Park Road, Bandra, Mumbai');
    assert.match(headerOf(review), /Review and confirm/);
    const back = await tap(f, a, review, 'edit-address');
    assert.match(headerOf(back), /Your address/);
});

test('a forged More options tap outside checkout only opens the menu', async () => {
    const f = await fixture();
    const menu = await f.chat(a, 'hi');
    const forged = await f.chat(a, 'ovenslot:notice:more', undefined, 'choice');
    assert.equal(headerOf(forged), headerOf(menu));
});
