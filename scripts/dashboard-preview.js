import { createServer } from 'node:http';
import { bakerService } from '../src/aws/baker.js';
import { failure, json, staticPage } from '../src/aws/http.js';
import { day, localDay, timeOn } from '../src/aws/kitchen.js';
import { bakeryService } from '../src/aws/service.js';
import { memoryStore } from '../src/aws/store.js';

const now = Date.now();
const tomorrow = localDay(now + day);
const store = memoryStore();
const service = bakeryService(store);
const baker = bakerService(store, service);
const actor = 'local-preview';
await baker.run('settings', { requestId: 'demo-settings', bookingOpen: true, priorityFee: 10000,
    name: 'OvenSlot Bakery', address: '10 Baker Street' }, actor);
await baker.run('batch', { requestId: 'demo-batch', date: tomorrow, start: '11:00',
    product: 'butter-cookies', capacity: 3, priorityReserve: 1 }, actor);
await baker.run('batch', { requestId: 'demo-batch-2', date: tomorrow, start: '12:00',
    product: 'plum-cake', capacity: 4, priorityReserve: 1 }, actor);
const pickupAt = timeOn(tomorrow, '16:30');
const terms = { phone: '919200000001', name: 'Demo pickup', customerAddress: '12 Pine Lane, Mumbai', items: [{ product: 'plum-cake', quantity: 1 }],
    pickupAt, kind: 'standard' };
const { options } = await baker.run('manual-options', terms, actor);
await baker.run('manual-confirm', { ...terms, optionId: options[0].id, requestId: 'demo-order' }, actor);

const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    let result;
    try {
        if (path === '/dashboard/config.json') result = json(200, { demo: true });
        else if (path === '/api/baker' && request.method === 'POST') {
            let body = '';
            for await (const chunk of request) {
                body += chunk.toString();
                if (body.length > 16 * 1024) throw Object.assign(new Error('Request is too large.'), { status: 413 });
            }
            const { action, ...input } = JSON.parse(body);
            result = json(200, await baker.run(action, input, actor));
        } else result = staticPage(path);
    } catch (error) { result = failure(error); }
    response.writeHead(result.statusCode, result.headers).end(result.isBase64Encoded ? Buffer.from(result.body, 'base64') : result.body);
});
const port = Number(process.env.OVENSLOT_PREVIEW_PORT || 3300);
server.listen(port, '127.0.0.1', () => console.log('Local dashboard http://127.0.0.1:' + port + '/dashboard?date=' + tomorrow));
