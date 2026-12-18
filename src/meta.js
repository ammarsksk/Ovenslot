import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { phoneNumber } from './config.js';

const PREFIX = /^OVENSLOT(?:\s*[:\-]\s*|\s+|$)/i;
const array = value => Array.isArray(value) ? value : [];

export function equal(left, right) {
    if (typeof left !== 'string' || typeof right !== 'string' || !right.length) return false;
    const digest = value => createHash('sha256').update(value).digest();
    return timingSafeEqual(digest(left), digest(right));
}

export function signature(secret, bytes) {
    return `sha256=${createHmac('sha256', secret).update(bytes).digest('hex')}`;
}

export function splitWebhook(payload, config) {
    const jobs = [];
    const statuses = [];
    const relay = [];
    if (payload?.object !== 'whatsapp_business_account') return { jobs, statuses, relay };
    for (const entry of array(payload.entry)) {
        const changes = [];
        for (const change of array(entry?.changes)) {
            const value = change?.value;
            if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== config.phoneId ||
                (config.wabaId && entry.id !== config.wabaId)) {
                changes.push(change);
                continue;
            }
            const other = [];
            for (const message of array(value.messages)) {
                if (!message || typeof message !== 'object') continue;
                const text = typeof message.text?.body === 'string' && message.type === 'text'
                    ? message.text.body.trim() : '';
                const ours = config.mode === 'dedicated' || PREFIX.test(text);
                if (!ours) {
                    other.push(message);
                    continue;
                }
                const phone = phoneNumber.test(message.from || '') ? message.from : '';
                const bsuid = typeof message.from_user_id === 'string' ? message.from_user_id : '';
                const sender = bsuid || phone;
                if (!sender || typeof message.id !== 'string' || !message.id || message.id.length > 512 ||
                    (config.testSenders.size && !config.testSenders.has(sender) && !config.testSenders.has(phone))) continue;
                const timestamp = Number(message.timestamp) * 1000;
                if (!Number.isFinite(timestamp) || timestamp <= 0 || timestamp > Date.now() + 5 * 60_000) continue;
                jobs.push({
                    id: message.id, sender, address: phone ? { to: phone } : { recipient: bsuid }, timestamp,
                    text: (config.mode === 'shared' ? text.replace(PREFIX, '') || 'menu' : text).slice(0, 512),
                });
            }
            statuses.push(...array(value.statuses).filter(item => typeof item?.id === 'string'));
            // Keep receipts for BimaSathi and strip contact profiles belonging only to OvenSlot customers.
            const otherSenders = new Set(other.map(message => message.from).filter(Boolean));
            const otherUsers = new Set(other.map(message => message.from_user_id).filter(Boolean));
            const { messages, contacts, statuses: incomingStatuses, ...remainder } = value;
            const otherStatuses = array(incomingStatuses).filter(item => item?.biz_opaque_callback_data !== 'ovenslot');
            if (other.length || otherStatuses.length || (!array(messages).length && !array(incomingStatuses).length)) {
                changes.push({ ...change, value: {
                    ...remainder,
                    ...(otherStatuses.length && { statuses: otherStatuses }),
                    ...(other.length && { messages: other, contacts: array(contacts).filter(contact =>
                        otherSenders.has(contact?.wa_id) || otherUsers.has(contact?.user_id)) }),
                } });
            }
        }
        if (changes.length) relay.push({ ...entry, changes });
    }
    return { jobs, statuses, relay };
}

export async function forward(config, payload, entries, request = fetch) {
    if (config.mode !== 'shared' || !entries.length) return;
    const raw = Buffer.from(JSON.stringify({ ...payload, entry: entries }));
    const result = await request(config.upstream, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: {
            'content-type': 'application/json', 'x-hub-signature-256': signature(config.appSecret, raw),
            'x-ovenslot-relay': '1',
        },
        body: raw,
    });
    await result.body?.cancel();
    if (!result.ok) throw new Error(`BimaSathi webhook returned HTTP ${result.status}.`);
}

export async function graph(config, resource, options = {}, request = fetch) {
    const response = await request(`https://graph.facebook.com/${config.graphVersion}/${resource}`, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}`, ...options.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
        const code = Number(data.error?.code);
        const error = new Error(`Meta HTTP ${response.status}${code ? ` (code ${code})` : ''}`);
        error.retryable = response.status === 429 || [4, 17, 32, 130429, 131048, 131056].includes(code);
        error.ambiguous = response.status >= 500;
        throw error;
    }
    return data;
}

export async function sendReply(config, job, reply, request = fetch) {
    const data = await graph(config, `${config.phoneId}/messages`, {
        method: 'POST', body: JSON.stringify({
            messaging_product: 'whatsapp', recipient_type: 'individual', ...job.address,
            context: { message_id: job.id }, biz_opaque_callback_data: 'ovenslot',
            type: 'text', text: { body: reply, preview_url: false },
        }),
    }, request);
    if (!data.messages?.[0]?.id) throw new Error('Meta reply receipt missing.');
    return data.messages[0].id;
}
