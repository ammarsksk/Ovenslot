
import { createHash, randomUUID } from 'node:crypto';
import { Conflict } from './store.js';
import { day } from './kitchen.js';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const put = (id, value, current) => ({ id, value, from: current?.v });
export const verify = (id, current) => ({ id, check: true, from: current?.v });
export const uid = () => randomUUID().slice(0, 8).toUpperCase();
export const epoch = ms => Math.floor(ms / 1000);
export const orderKey = id => 'ORDER#' + id;
export const customerKey = customer => 'CUSTOMER#' + hash(customer);
export const indexKey = order => customerKey(order.customerId) + '#' + order.id;
export const quoteKey = id => 'QUOTE#' + id;
export const waitKey = id => 'WAIT#' + id;
export const bad = message => Object.assign(new Error(message), { status: 400 });
export const terminal = new Set(['collected', 'cancelled', 'no-show']);
export const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function displayOrder(order) {
    const { customerId, address, allocations, v, ...details } = order;
    return { ...details, version: v };
}

export function addressFor(value) {
    if (/^\d{8,15}$/.test(value?.to || '')) return { to: value.to };
    if (typeof value?.recipient === 'string' && /^[A-Za-z0-9_.:+-]{6,128}$/.test(value.recipient)) {
        return { recipient: value.recipient };
    }
}

export function notice(kind, order, now, detail = {}) {
    if (!order.address) return undefined;
    const id = randomUUID();
    return put('NOTICE#' + id, {
        id, kind, orderId: order.id, customerId: order.customerId, address: order.address,
        date: order.date, pickupAt: order.pickupAt, due: now, state: 'pending', createdAt: now, orderVersion: order.v ?? 0,
        expiresAt: epoch(now + 14 * day), ...detail,
    });
}

export function audit(kind, actor, now, reference = '') {
    return put('AUDIT#' + now + '#' + randomUUID(), {
        kind, actor, reference, at: now, expiresAt: epoch(now + 90 * day),
    });
}

export async function transaction(store, scope, requestId, clock, calculate) {
    if (typeof requestId !== 'string' || !requestId.length || requestId.length > 512) throw bad('Request reference is missing.');
    const key = 'REQUEST#' + hash(scope + ':' + requestId);
    for (let attempt = 0; attempt < 8; attempt++) {
        const previous = await store.get(key);
        if (previous) return previous.result;
        const { result, writes } = await calculate();
        try {
            await store.commit([...writes, put(key, { result, expiresAt: epoch(clock() + 14 * day) })]);
            return result;
        } catch (error) {
            if (!(error instanceof Conflict) || attempt === 7) throw error;
            await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 25));
        }
    }
}

// Customer-entered text is separate from the Meta delivery address and bakery location.
export function contactField(field, value) {
    if (typeof value !== 'string') return '';
    const text = value.normalize('NFC').replace(/\s+/gu, ' ').trim();
    if (/[\p{Cc}\u202a-\u202e\u2066-\u2069<>]|^ovenslot:|^(?:hi|hello|menu|back|cancel|stop|confirm|yes|no|none|na|skip)$/iu.test(text)) return '';
    if (field === 'name') {
        return text.length <= 80 && /\p{L}/u.test(text) && /^[\p{L}\p{M}\u200c\u200d .'’\-·]+$/u.test(text) ? text : '';
    }
    return text.length >= 8 && text.length <= 240 && /\p{L}/u.test(text) &&
        /[\s,،、/]/u.test(text) && !/https?:\/\/|www\./i.test(text) ? text : '';
}

export function customerDetails(input) {
    const name = contactField('name', input.name);
    const customerAddress = contactField('customerAddress', input.customerAddress);
    if (!name) throw bad('Enter a customer name using letters, up to 80 characters.');
    if (!customerAddress) throw bad('Enter a street or building, area and city in 8 to 240 characters.');
    return { name, customerAddress };
}
