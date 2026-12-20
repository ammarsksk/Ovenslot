
import { customerMessage } from './customer.js';
import { Conflict } from './store.js';
import { day, formatTime, minute, money, timeOn } from './kitchen.js';
import { epoch, hash, orderKey, put, waitKey } from './records.js';
import { refundText } from './refunds.js';

const replyId = id => 'REPLY#' + hash(id);
const chatId = id => 'CHAT#' + hash(id);
const windowMs = day;

export async function handleCustomer({ store, service, job, deliver, geocode, now = Date.now() }) {
    const customer = job.address?.to || job.sender;
    const key = chatId(customer);
    const recordId = replyId(job.id);
    if (job.timestamp + windowMs <= now) return { state: 'expired' };
    let outbound = await store.get(recordId);
    if (!outbound) {
        const previous = await store.get(key);
        if (previous?.lastAt > job.timestamp) return { state: 'older-message' };
        const state = previous && previous.lastAt + windowMs > job.timestamp ? previous.state : {};
        let response;
        try { response = await customerMessage({ job, state, booking: service.booking, geocode, now }); }
        catch (error) {
            if (error.status !== 400 && !/valid whole number/.test(error.message)) throw error;
            const message = state.prompt ? { ...state.prompt, body: error.message + '\n\nChoose an option below.' } :
                { kind: 'buttons', body: error.message + '\n\nNext: Open the main menu to continue.',
                    buttons: [{ id: 'ovenslot:notice:home', title: 'Main menu' }] };
            response = { state, message, text: message.body };
        }
        const privateStep = state.contactField || response.state.contactField || response.state.draft?.customerAddress;
        const history = [...(previous?.history || []),
            { role: 'customer', text: privateStep ? '[Checkout]' : job.displayText || job.text, at: job.timestamp },
            { role: 'bakery', text: privateStep ? '[Checkout]' : response.text, at: now }].slice(-30);
        try {
            await store.commit([
                put(key, { state: response.state, history, lastAt: job.timestamp, expiresAt: epoch(now + 30 * day) }, previous),
                put(recordId, { message: response.message, privateStep: Boolean(privateStep), state: 'ready', expiresAt: epoch(now + 14 * day) }),
            ]);
        } catch (error) {
            if (!(error instanceof Conflict)) throw error;
        }
        outbound = await store.get(recordId);
        if (!outbound) throw new Conflict();
    }
    if (outbound.state === 'sending' && now - outbound.startedAt > 3 * minute) {
        await store.commit([put(recordId, { ...outbound, state: 'unknown' }, outbound)]);
        return { state: 'unknown' };
    }
    if (outbound.state === 'sending') throw new Conflict();
    if (outbound.state !== 'ready') return outbound;
    const claimed = { ...outbound, state: 'sending', startedAt: now };
    await store.commit([put(recordId, claimed, outbound)]);
    const versioned = { ...claimed, v: outbound.v + 1 };
    let delivery;
    try {
        delivery = await deliver(job, claimed.message);
    } catch (error) {
        const state = error.retryable && !error.ambiguous ? 'ready' : error.ambiguous === false ? 'failed' : 'unknown';
        await store.commit([put(recordId, { ...versioned, state }, versioned)]);
        if (state === 'ready') throw error;
        return { state };
    }
    await store.commit([put(recordId, { ...versioned, ...(versioned.privateStep && { message: undefined }), state: 'sent', delivery }, versioned)]);
    return { state: 'sent', delivery };
}

function noticeButton(action, title, id = '') {
    return { id: 'ovenslot:notice:' + action + (id ? ':' + id : ''), title };
}

const statusLine = { confirmed: 'Confirmed', baking: 'Baking', ready: 'Ready for pickup', collected: 'Collected',
    cancelled: 'Cancelled', 'no-show': 'Pickup missed' };

function makeNotice(item, order) {
    const id = item.orderId;
    const when = item.date ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' })
        .format(timeOn(item.date, '12:00')) : Number.isFinite(item.pickupAt) ? formatTime(item.pickupAt) : '';
    const orderLink = [noticeButton('order', 'View order', id)];
    const helpLink = [noticeButton('help', 'Get help')];
    switch (item.kind) {
    case 'ready': {
        const early = !item.date && item.createdAt < item.pickupAt;
        const current = order?.status === 'ready' && order.date === item.date && order.pickupAt === item.pickupAt;
        const title = current ? (early ? 'Your order is ready early.' : 'Your order is ready for pickup.') :
            'Your order was marked ready. Latest status: ' + (statusLine[order?.status] || 'Open your order') + '.';
        const pickup = current && item.date ? 'Pickup day: ' + when + '. Show your order number at the bakery.' :
            current ? 'Scheduled pickup: ' + when + (early ? '. Your original pickup time still stands.' : '.') :
            'Open your order for the latest pickup details.';
        return { text: title + '\n\nOrder: ' + id + '\n' + pickup + '\n\nNext: View your order.',
            detail: current && item.date ? when : title + ' ' + pickup, buttons: orderLink,
            templateKind: current ? (early ? 'ready_early' : 'ready') : 'status' };
    }
    case 'status': {
        const lead = ({
            confirmed: 'Your order is confirmed.',
            baking: 'The baker started preparing your order.',
            collected: 'The bakery marked your order as collected.',
            'no-show': 'The bakery marked your pickup as missed.',
        })[item.orderStatus] || 'Your order status was updated.';
        const latest = order?.status !== item.orderStatus && statusLine[order?.status] ?
            ' Latest status: ' + statusLine[order.status] + '.' : '';
        const pickup = ['confirmed', 'baking'].includes(item.orderStatus) && !latest ? (item.date ? ' Pickup day: ' : ' Scheduled pickup: ') + when + '.' : '';
        const details = lead + pickup + latest;
        return { text: 'Order: ' + id + '\n' + details + '\n\nNext: View your order for details.', detail: details, buttons: orderLink };
    }
    case 'reminder': return { text: 'Pickup reminder for ' + id + ': ' + when + '.\n\nNext: View your booking.',
        detail: when, buttons: orderLink };
    case 'cancelled': {
        const detail = refundText(order?.refund || item.refund);
        return { text: 'Order ' + id + ' was cancelled by the bakery.\n\n' + detail + '\n\nNext: View your order for details.',
            detail: 'Cancelled. ' + detail, buttons: orderLink };
    }
    case 'refund': {
        const detail = refundText(order?.refund || item.refund);
        return { text: 'Refund update for ' + id + '\n\n' + detail + '\n\nNext: View your order for details.',
            detail, buttons: orderLink };
    }
    case 'help': return { text: 'Reply from the baker: ' + item.text + '\n\nNext: Get help if you need anything else.',
        detail: item.text.replace(/\s+/g, ' '), buttons: helpLink };
    case 'delay': {
        const reason = item.reason || 'The kitchen is running late.';
        const proposed = item.proposedAt && formatTime(item.proposedAt);
        return proposed ? {
            text: reason + '\n\nOrder: ' + id + '\nCurrent pickup: ' + when + '\nProposed pickup: ' + proposed +
                '\n\nNext: Accept or decline the proposed time.',
            detail: proposed + '. ' + reason, buttons: [
                noticeButton('accept-delay:' + id, 'Accept new pickup', item.proposalId),
                noticeButton('decline-delay:' + id, 'Decline new pickup', item.proposalId),
            ],
        } : { text: reason + '\n\nThe bakery needs to arrange a new pickup for ' + id + '.\n\nNext: Get help to contact the baker.',
            detail: reason, buttons: helpLink, templateKind: 'delay_help' };
    }
    case 'waitlist': return {
        text: 'A waitlist pickup opened for ' + when + '. Total ' + money(item.total) +
            '.\n\nNext: Review the opening and add your details before confirming.',
        detail: when + ' | ' + money(item.total), buttons: [
            noticeButton('accept-wait', 'Review opening', item.offerId), noticeButton('decline-wait', 'Decline opening', item.offerId),
        ],
    };
    default: return { text: 'You have an OvenSlot update.\n\nNext: Open your order to see its latest status.',
        detail: order?.status || 'Update', buttons: orderLink };
    }
}

async function noticeStillCurrent(item, order, store, now) {
    if (item.kind === 'help') return true;
    if (item.kind === 'waitlist') {
        const entry = await store.get(waitKey(item.offerId));
        return entry?.state === 'offered' && entry.offerExpires === item.offerExpires && item.offerExpires * 1000 > now;
    }
    if (item.kind === 'delay') return order?.atRisk && order.proposal?.id === item.proposalId && !order.proposal?.declined;
    if (item.kind === 'reminder') return ['confirmed', 'baking', 'ready'].includes(order?.status) &&
        !order.atRisk && order.pickupAt === item.pickupAt && item.pickupAt > now;
    if (item.kind === 'ready' || item.kind === 'status') return Boolean(order);
    return order?.status === 'cancelled';
}

export async function sendDueNotices({ store, service, deliver, templates = {}, resolveTemplate = async kind => templates[kind], now = Date.now() }) {
    await service.offerWaitlist(now);
    const items = await store.list('NOTICE#');
    let sent = 0;
    const due = items.filter(row => (['pending', 'awaiting-template'].includes(row.state) && row.due <= now) ||
        (row.state === 'sending' && row.startedAt + 3 * minute < now));
    due.sort((a, b) => a.createdAt - b.createdAt || (a.orderVersion || 0) - (b.orderVersion || 0));
    for (const item of due.slice(0, 30)) {
        const id = 'NOTICE#' + item.id;
        const finish = async (state, data = {}, from = item) => store.commit([put(id, { ...from, state, ...data }, from)]);
        if (item.state === 'sending') {
            try { await finish('unknown'); } catch (error) { if (!(error instanceof Conflict)) throw error; }
            continue;
        }
        const [consent, chat, order] = await Promise.all([
            store.get('CONSENT#' + hash(item.customerId)), store.get(chatId(item.customerId)),
            item.orderId ? store.get(orderKey(item.orderId)) : undefined,
        ]);
        const windowOpen = chat?.lastAt && chat.lastAt + windowMs > now + minute;
        if ((!consent?.enabled && !(item.kind === 'help' && windowOpen)) ||
            !await noticeStillCurrent(item, order, store, now)) {
            try { await finish('skipped'); } catch (error) { if (!(error instanceof Conflict)) throw error; }
            continue;
        }
        const { text, detail, buttons, templateKind } = makeNotice(item, order);
        let payload = buttons ? { type: 'interactive', interactive: {
            type: 'button', body: { text }, action: { buttons: buttons.map(button => ({ type: 'reply', reply: button })) },
        } } : { type: 'text', text: { body: text } };
        if (!windowOpen) {
            const template = await resolveTemplate(templateKind || item.kind);
            if (!template?.name) {
                try { await finish('awaiting-template', { due: now + 15 * minute, reason: 'approved_template_required' }); }
                catch (error) { if (!(error instanceof Conflict)) throw error; }
                continue;
            }
            payload = { type: 'template', template: { name: template.name,
                language: { code: template.language || 'en' },
                components: [{ type: 'body', parameters: [
                    { type: 'text', text: item.orderId || 'Waitlist' }, { type: 'text', text: detail },
                ] }, ...(buttons || []).map((button, index) => ({
                    type: 'button', sub_type: 'quick_reply', index: String(index),
                    parameters: [{ type: 'payload', payload: button.id }],
                }))],
            } };
        }
        try { await finish('sending', { startedAt: now }); }
        catch (error) { if (error instanceof Conflict) continue; throw error; }
        const from = { ...item, v: item.v + 1, startedAt: now };
        let receipt;
        try { receipt = await deliver(item.address, payload, item.id); }
        catch (error) {
            if (error.retryable && !error.ambiguous && (item.attempts || 0) < 4) {
                await finish('pending', { due: now + 2 * minute, attempts: (item.attempts || 0) + 1 }, from);
            } else {
                await finish(error.ambiguous === false ? 'failed' : 'unknown', {}, from);
            }
            continue;
        }
        await finish('sent', { receipt }, from);
        sent++;
    }
    return { sent };
}

export async function recordReceipt(store, status) {
    const marker = /^ovenslot:n:([0-9a-f-]{36})$/.exec(status?.biz_opaque_callback_data || '');
    if (!marker || !['sent', 'delivered', 'read', 'failed'].includes(status.status)) return;
    const id = 'NOTICE#' + marker[1];
    const notice = await store.get(id);
    const at = Number(status.timestamp) * 1000;
    if (!notice || !Number.isFinite(at) || at < (notice.receiptAt || 0) ||
        notice.receipt && status.id !== notice.receipt) return;
    await store.commit([put(id, { ...notice, delivery: status.status, receiptAt: at,
        ...(status.status === 'failed' && { state: 'failed' }) }, notice)]);
}
