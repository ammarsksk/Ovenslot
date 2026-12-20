
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { equal, graph, sendReply, signature, splitWebhook } from '../meta.js';
import { dynamoStore } from './store.js';
import { bakeryService } from './service.js';
import { bakerService } from './baker.js';
import { hash } from './records.js';
import { failure, json, parseBody, staticPage, text } from './http.js';
import { handleCustomer, recordReceipt, sendDueNotices } from './worker.js';
import { approvedTemplate } from './templates.js';
import { reverseGeocode } from './geocode.js';

let secretPromise;
const queue = new SQSClient({});
const sm = new SecretsManagerClient({});
const table = process.env.BAKERY_TABLE && dynamoStore(process.env.BAKERY_TABLE);
const bakery = table && bakeryService(table);
const baker = table && bakerService(table, bakery);

const isLive = () => process.env.WHATSAPP_LIVE === 'true';

async function metaConfig() {
    if (!secretPromise) {
        secretPromise = sm.send(new GetSecretValueCommand({ SecretId: process.env.META_SECRET_ARN }))
            .then(result => {
                const s = JSON.parse(result.SecretString);
                return { mode: 'dedicated', phoneId: s.phoneId, wabaId: s.wabaId, appSecret: s.appSecret,
                    verifyToken: s.verifyToken, token: s.token, graphVersion: s.graphVersion || 'v27.0',
                    testSenders: new Set(s.testSenders || []), templates: s.templates || {} };
            }).catch(error => { secretPromise = undefined; throw error; });
    }
    return secretPromise;
}

const customer = job => job.address?.to || job.sender;

async function webhook(event, method) {
    const config = await metaConfig();
    if (method === 'GET') {
        const q = event.queryStringParameters || {};
        return q['hub.mode'] === 'subscribe' && q['hub.challenge'] && equal(q['hub.verify_token'], config.verifyToken)
            ? text(200, q['hub.challenge']) : text(403, 'Forbidden');
    }
    if (method !== 'POST') return text(405, 'Method not allowed');
    const raw = parseBody(event.body, event.isBase64Encoded);
    if (!equal(event.headers?.['x-hub-signature-256'], signature(config.appSecret, raw))) return text(403, 'Forbidden');
    if (!isLive()) return text(503, 'WhatsApp is paused. Retry later.');
    const { jobs, statuses } = splitWebhook(JSON.parse(raw.toString('utf8')), config);
    // FIFO grouping keeps a customer's choices in order without limiting other customers.
    for (const job of jobs) {
        await queue.send(new SendMessageCommand({
            QueueUrl: process.env.INBOX_QUEUE, MessageBody: JSON.stringify(job),
            MessageGroupId: hash(customer(job)), MessageDeduplicationId: hash(job.id),
        }));
    }
    await Promise.all(statuses.map(status => recordReceipt(table, status)));
    return text(200, 'EVENT_RECEIVED');
}

function isBaker(claims) {
    const groups = claims?.['cognito:groups'];
    return Boolean(claims?.sub && (Array.isArray(groups) ? groups : String(groups || '').split(/[\s,[\]"]+/)).includes('Bakers'));
}

export async function api(event) {
    const method = event.requestContext?.http?.method;
    const path = event.rawPath;
    try {
        if (path === '/healthz') return json(200, { ok: true, service: 'ovenslot-aws', whatsapp: isLive() });
        if (path === '/webhook/whatsapp') return await webhook(event, method);
        const loginOrigin = process.env.AUTH_ORIGIN || '';
        if (path === '/dashboard/config.json') {
            return json(200, { authOrigin: loginOrigin, userPoolId: process.env.AUTH_POOL_ID, clientId: process.env.AUTH_CLIENT_ID });
        }
        if (path === '/api/baker' && method === 'POST') {
            const claims = event.requestContext?.authorizer?.jwt?.claims;
            if (!isBaker(claims)) return json(403, { error: 'Baker access is required.' });
            const { action, ...input } = JSON.parse(parseBody(event.body, event.isBase64Encoded));
            return json(200, await baker.run(action, input, claims.sub));
        }
        if (method === 'GET') return staticPage(path, loginOrigin);
        return text(404, 'Not found');
    } catch (error) { return failure(error); }
}

export async function inbox(event) {
    if (!isLive()) return { batchItemFailures: event.Records.map(row => ({ itemIdentifier: row.messageId })) };
    const meta = await metaConfig();
    for (const [index, record] of event.Records.entries()) {
        try {
            await handleCustomer({ store: table, service: bakery, geocode: reverseGeocode, job: JSON.parse(record.body),
                deliver: (job, message) => sendReply(meta, job, message) });
        } catch (error) {
            console.error('OvenSlot inbound retry', { name: error.name });
            return { batchItemFailures: event.Records.slice(index).map(row => ({ itemIdentifier: row.messageId })) };
        }
    }
    return { batchItemFailures: [] };
}

export async function notifications() {
    if (!isLive()) return { sent: 0 };
    const meta = await metaConfig();
    return sendDueNotices({
        store: table, service: bakery, resolveTemplate: kind => approvedTemplate(meta, kind, graph),
        async deliver(address, content, noticeId) {
            const result = await graph(meta, meta.phoneId + '/messages', { method: 'POST', body: JSON.stringify({
                messaging_product: 'whatsapp', recipient_type: 'individual', ...address, ...content,
                biz_opaque_callback_data: 'ovenslot:n:' + noticeId,
            }) });
            if (!result.messages?.[0]?.id) throw new Error('Meta delivery receipt missing.');
            return result.messages[0].id;
        },
    });
}
