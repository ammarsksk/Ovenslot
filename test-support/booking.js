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

async function fixture({ capacity = 3, date = day, geocode } = {}) {
    // Fields every inbound job carries in production, such as the WhatsApp profile name.
    let jobDefaults = {};
    let now = timeOn(priorDay, '09:00');
    let sequence = 0;
    const runId = () => String(++sequence);
    const clock = () => now;
    const store = memoryStore();
    const service = bakeryService(store, clock);
    const baker = bakerService(store, service, clock);
    const action = (action, data) => baker.run(action, { date, requestId: runId(), ...data }, 'test-baker');
    const request = (action, phone, data) => service.booking(action, inputs(phone, { requestId: runId(), ...data }));
    await action('settings', { bookingOpen: true, priorityFee: 10000, address: '10 Main Road' });
    await action('capacity', { limit: capacity });
    const option = async (phone, data = {}) => (await request('options', phone, {
        items: [cookie()], date, ...data,
    })).options[0];
    const reserve = async (phone, data) => {
        const available = await option(phone, data);
        return available && request('confirm', phone, { ...details, optionId: available.id });
    };
    const sent = [];
    const chat = async (phone, text, id = runId(), kind = text?.startsWith('ovenslot:') ? 'choice' : undefined, extra = {}) => {
        const result = await handleCustomer({ store, service, now, geocode,
            job: { id, sender: phone, address: { to: phone }, timestamp: now, text, kind, ...jobDefaults, ...extra },
            deliver: async (job, message) => {
                const payload = replyPayload(message);
                sent.push({ id: job.id, phone, text: message.body, payload });
                return 'message:' + job.id;
            },
        });
        return { ...result, ...sent.at(-1) };
    };
    return { action, request, reserve, option, store, service, setTime: time => { now = time; }, clock, chat, sent,
        setJob: extra => { jobDefaults = extra; } };
}

const choices = response => response.payload?.interactive?.action;
const choose = (response, type) => {
    const action = choices(response);
    return (action?.buttons?.map(x => x.reply) || action?.sections?.flatMap(x => x.rows) || [])
        .find(x => x.id.split(':').slice(2).join(':').startsWith(type))?.id;
};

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
    if (choose(flow, 'wait-start')) flow = await tap(f, phone, flow, 'wait-start');
    flow = await tap(f, phone, flow, 'product:' + item);
    return tap(f, phone, flow, 'qty:' + quantity);
}
async function toCheckout(f, phone, kind = 'standard', date = day, cart) {
    let flow = cart || await bag(f, phone);
    if (!headerOf(flow).includes('Booking type')) flow = await tap(f, phone, flow, 'types');
    flow = await tap(f, phone, flow, 'days:' + kind);
    return tap(f, phone, flow, 'quote:' + kind + ':' + date);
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
export { day, priorDay, cookie, cake, inputs, details, a, b, fixture, choices, choose, headerOf, actionId, tap, bag, toCheckout, addDetails, toReview };
