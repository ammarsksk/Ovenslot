import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { phoneNumber } from './config.js';

const PREFIX = /^OVENSLOT(?:\s*[:\-]\s*|\s+|$)/i;
const array = value => Array.isArray(value) ? value : [];

function incomingChoice(message) {
    if (message.type === 'text' && typeof message.text?.body === 'string') {
        const text = message.text.body.trim();
        return { text, label: text };
    }
    if (message.type === 'interactive') {
        const choice = message.interactive?.button_reply || message.interactive?.list_reply;
        if (typeof choice?.id === 'string') {
            return { text: choice.id.trim(), label: String(choice.title || choice.id).trim() };
        }
    }
    if (message.type === 'button' && typeof message.button?.payload === 'string') {
        return {
            text: message.button.payload.trim(),
            label: String(message.button.text || message.button.payload).trim(),
        };
    }
    return { text: '', label: '' };
}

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
                const choice = incomingChoice(message);
                const prefixedText = message.type === 'text' && PREFIX.test(choice.text);
                const interactiveOvenSlot = choice.text.toLowerCase().startsWith('ovenslot:');
                const ours = config.mode === 'dedicated' || prefixedText || interactiveOvenSlot;
                if (!ours) {
                    other.push(message);
                    continue;
                }
                const phone = phoneNumber.test(message.from || '') ? message.from : '';
                const bsuid = typeof message.from_user_id === 'string' ? message.from_user_id : '';
                const sender = bsuid || phone;
                const profile = array(value.contacts).find(contact => (contact?.wa_id && contact.wa_id === message.from) ||
                    (bsuid && contact?.user_id === bsuid))?.profile?.name;
                const profileName = typeof profile === 'string' ? profile.trim().slice(0, 80) : '';
                const { latitude, longitude } = message.type === 'location' ? message.location || {} : {};
                const place = Number.isFinite(latitude) && Number.isFinite(longitude)
                    ? { latitude: Math.round(latitude * 1e4) / 1e4, longitude: Math.round(longitude * 1e4) / 1e4 } : undefined;
                if (!sender || typeof message.id !== 'string' || !message.id || message.id.length > 512 ||
                    (config.testSenders.size && !config.testSenders.has(sender) && !config.testSenders.has(phone))) continue;
                const timestamp = Number(message.timestamp) * 1000;
                if (!Number.isFinite(timestamp) || timestamp <= 0 || timestamp > Date.now() + 5 * 60_000) continue;
                const text = config.mode === 'shared' && prefixedText
                    ? choice.text.replace(PREFIX, '') || 'menu' : choice.text || 'menu';
                jobs.push({
                    id: message.id, sender, address: phone ? { to: phone } : { recipient: bsuid }, timestamp,
                    ...(['interactive', 'button'].includes(message.type) && { kind: 'choice' }),
                    ...(place ? { kind: 'location', location: place } :
                        !['text', 'interactive', 'button'].includes(message.type) && { kind: 'unsupported' }),
                    ...(profileName && { profileName }),
                    text: text.slice(0, 512), displayText: (place ? '[Location]' : choice.label || text).slice(0, 512),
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

function decodeReply(reply) {
    if (reply && typeof reply === 'object') return reply;
    if (typeof reply !== 'string') return { kind: 'text', body: 'Please send MENU to continue.' };
    try {
        const parsed = JSON.parse(reply);
        if (parsed && typeof parsed === 'object' && typeof parsed.body === 'string') return parsed;
    } catch { /* Existing queued text replies are intentionally supported. */ }
    return { kind: 'text', body: reply };
}

function limited(value, maximum, name) {
    if (typeof value !== 'string' || !value.length || Array.from(value).length > maximum) {
        throw new Error(`${name} must contain 1 to ${maximum} characters.`);
    }
    return value;
}

export function replyPayload(reply) {
    const message = decodeReply(reply);
    limited(message.body, 1024, 'Message body');
    if (message.header) limited(message.header, 60, 'Message header');
    if (message.footer) limited(message.footer, 60, 'Message footer');
    if (message.kind === 'buttons') {
        if (!Array.isArray(message.buttons) || message.buttons.length < 1 || message.buttons.length > 3) {
            throw new Error('Interactive reply messages require one to three buttons.');
        }
        for (const button of message.buttons) {
            limited(button.id, 256, 'Reply button ID');
            limited(button.title, 20, 'Reply button title');
            if (button.id !== button.id.trim()) throw new Error('Reply button IDs cannot start or end with spaces.');
        }
        return {
            type: 'interactive', interactive: {
                type: 'button',
                ...(message.header && { header: { type: 'text', text: message.header } }),
                body: { text: message.body },
                ...(message.footer && { footer: { text: message.footer } }),
                action: { buttons: message.buttons.map(button => ({
                    type: 'reply', reply: { id: button.id, title: button.title },
                })) },
            },
        };
    }
    if (message.kind === 'list') {
        const rows = array(message.sections).flatMap(section => array(section.rows));
        if (!rows.length || rows.length > 10) throw new Error('Interactive lists require one to ten rows.');
        limited(message.button, 20, 'List button title');
        for (const section of message.sections) {
            limited(section.title, 24, 'List section title');
            for (const row of section.rows) {
                limited(row.id, 200, 'List row ID');
                limited(row.title, 24, 'List row title');
                if (row.description) limited(row.description, 72, 'List row description');
            }
        }
        return {
            type: 'interactive', interactive: {
                type: 'list',
                ...(message.header && { header: { type: 'text', text: message.header } }),
                body: { text: message.body },
                ...(message.footer && { footer: { text: message.footer } }),
                action: {
                    button: message.button,
                    sections: message.sections.map(section => ({
                        title: section.title,
                        rows: section.rows.map(row => ({
                            id: row.id, title: row.title,
                            ...(row.description && { description: row.description }),
                        })),
                    })),
                },
            },
        };
    }
    if (message.kind === 'location_request') {
        return { type: 'interactive', interactive: { type: 'location_request_message',
            body: { text: message.body }, action: { name: 'send_location' } } };
    }
    return { type: 'text', text: { body: message.body, preview_url: false } };
}

export async function sendReply(config, job, reply, request = fetch) {
    const content = replyPayload(reply);
    const data = await graph(config, `${config.phoneId}/messages`, {
        method: 'POST', body: JSON.stringify({
            messaging_product: 'whatsapp', recipient_type: 'individual', ...job.address,
            context: { message_id: job.id }, biz_opaque_callback_data: 'ovenslot',
            ...content,
        }),
    }, request);
    if (!data.messages?.[0]?.id) throw new Error('Meta reply receipt missing.');
    return data.messages[0].id;
}
