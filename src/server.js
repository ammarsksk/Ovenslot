import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { demoBooking, externalBooking } from './booking.js';
import { config } from './config.js';
import { dynamoConversationStore } from './conversation-store.js';
import { inbox } from './inbox.js';
import { equal, forward, signature, splitWebhook } from './meta.js';

const limit = 3 * 1024 * 1024;
export const webhookPath = '/webhook/whatsapp';

export function webhookServer(settings, queue, request = fetch) {
    return createServer(async (req, res) => {
        const send = (status, body, type = 'text/plain; charset=utf-8') => {
            res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            res.end(body);
        };
        try {
            const url = new URL(req.url, 'http://localhost');
            if (req.method === 'GET' && url.pathname === '/healthz') {
                return send(200, JSON.stringify({ ok: true, service: 'ovenslot-whatsapp', mode: settings.mode }), 'application/json');
            }
            if (url.pathname !== webhookPath) return send(404, 'Not found');
            if (req.method === 'GET') {
                const challenge = url.searchParams.get('hub.challenge');
                if (challenge && url.searchParams.get('hub.mode') === 'subscribe' &&
                    equal(url.searchParams.get('hub.verify_token'), settings.verifyToken)) return send(200, challenge);
                return send(403, 'Forbidden');
            }
            if (req.method !== 'POST') return send(405, 'Method not allowed');
            if (!settings.appSecret || !settings.phoneId) return send(503, 'Webhook configuration is incomplete');
            if (req.headers['x-ovenslot-relay']) return send(400, 'Relay loop');
            if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return send(415, 'Expected JSON');
            if (Number(req.headers['content-length']) > limit) {
                req.resume();
                return send(413, 'Payload too large');
            }
            const chunks = [];
            let size = 0;
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
                size += chunk.length;
                if (size > limit) {
                    req.resume();
                    return send(413, 'Payload too large');
                }
                chunks.push(chunk);
            }
            const raw = Buffer.concat(chunks);
            if (!equal(req.headers['x-hub-signature-256'], signature(settings.appSecret, raw))) return send(403, 'Forbidden');
            let payload;
            try { payload = JSON.parse(raw.toString('utf8')); }
            catch { return send(400, 'Invalid JSON'); }
            const { jobs, statuses, relay } = splitWebhook(payload, settings);
            queue.accept(jobs, statuses, { dryRun: !settings.send });
            await forward(settings, payload, relay, request);
            return send(200, 'EVENT_RECEIVED');
        } catch {
            console.error('OvenSlot webhook could not persist or relay an event.');
            if (!res.headersSent && !res.destroyed) send(503, 'Please retry');
        }
    });
}

function start() {
    const settings = config();
    mkdirSync(settings.dataDir, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(join(settings.dataDir, 'ovenslot.sqlite'));
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000');
    const booking = settings.connectionOnly ? undefined
        : settings.bookingUrl ? externalBooking(settings) : demoBooking(db, settings.demoDate);
    const queue = inbox(db, dynamoConversationStore(settings));
    const server = webhookServer(settings, queue);
    let timer;
    let active;
    let stopping = false;
    let nextPrune = 0;

    async function work() {
        try {
            if (Date.now() >= nextPrune) {
                queue.prune();
                nextPrune = Date.now() + 60 * 60_000;
            }
            return await queue.tick({ config: settings, booking });
        } catch {
            console.error('OvenSlot inbox worker failed.');
            return false;
        }
    }
    function schedule(delay) {
        if (stopping) return;
        timer = setTimeout(() => {
            active = work();
            active.then(didWork => schedule(didWork ? 25 : 350));
        }, delay);
    }
    server.listen(settings.port, settings.host, () => {
        const replies = settings.send ? settings.connectionOnly ? 'connection only' : 'enabled' : 'off';
        console.log(`OvenSlot WhatsApp on port ${settings.port}, ${settings.mode} routing, replies ${replies}.`);
        schedule(0);
    });
    function stop() {
        if (stopping) return;
        stopping = true;
        clearTimeout(timer);
        server.close(async () => {
            await active;
            db.close();
        });
    }
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    try { start(); }
    catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
