import { money, timeOn } from './kitchen.js';
import { bad, clean } from './records.js';

const methods = new Set(['UPI', 'Card', 'Bank transfer', 'Cash', 'Other']);

export function readRefund(input, order) {
    if (!input || !['none', 'pending', 'sent'].includes(input.status)) throw bad('Choose a refund status.');
    if (input.status === 'none') return { status: 'none' };
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || input.amount > order.total) {
        throw bad('Enter a refund amount greater than zero and no more than the order total.');
    }
    if (!methods.has(input.method)) throw bad('Choose how the refund will be paid.');
    const reference = clean(input.reference, 40);
    if (input.status === 'sent' && !reference) throw bad('Enter the refund reference or receipt number.');
    const expected = clean(input.expected, 10);
    if (expected && (!Number.isFinite(timeOn(expected, '00:00')) || input.status !== 'pending')) {
        throw bad('Enter an expected refund date in YYYY-MM-DD format for a pending refund.');
    }
    return { status: input.status, amount: input.amount, method: input.method,
        ...(reference && { reference }), ...(expected && { expected }) };
}

export function refundText(refund) {
    if (!refund || refund.status === 'none') {
        return 'OvenSlot records this as pay at pickup. There is no payment on file to refund. If you paid separately, select Get help to reach the bakery.';
    }
    const payment = money(refund.amount) + ' via ' + refund.method;
    if (refund.status === 'sent') return 'Refund sent by the bakery: ' + payment + '. Reference: ' + refund.reference + '.';
    return 'Refund pending: ' + payment + (refund.expected ? '. The bakery expects to send it by ' + refund.expected + '.' :
        '. The bakery will post an update when it has been sent.') +
        (refund.reference ? ' Reference: ' + refund.reference + '.' : '');
}
