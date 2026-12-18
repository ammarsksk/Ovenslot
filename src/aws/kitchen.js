
import { indiaDate, pickupTimestamp, describePickup } from '../booking.js';

export const minute = 60_000;
export const day = 1440 * minute;
export const defaultKitchen = Object.freeze({
    name: 'OvenSlot Bakery', bookingOpen: false, open: '08:00', close: '20:00',
    pickupOpen: '10:00', pickupClose: '20:00', minimumLead: 30, horizon: 21,
    priorityRelease: 90, priorityFee: 0, ovenCount: 1, closedDates: [], address: '',
    pickupNote: 'Have your order reference ready at pickup.',
});
export const initialProducts = [
    { id: 'plum-cake', name: '1 kg plum cake', short: 'Plum cake', aliases: ['plum cake', 'cake'], unit: 'cake',
        price: 60000, maximum: 4, bake: 60, cool: 90, pack: 15, turnaround: 15, capacity: 4, available: true },
    { id: 'butter-cookies', name: 'Butter cookies (one tray)', short: 'Butter cookies', aliases: ['butter cookies', 'butter cookie', 'cookies', 'cookie'],
        unit: 'tray', price: 30000, maximum: 3, bake: 25, cool: 20, pack: 10, turnaround: 15, capacity: 3, available: true },
];

export const money = paise => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(paise / 100);

export const timeOn = (date, time) => pickupTimestamp(date + ' ' + time);
export const localDay = indiaDate;
export const formatTime = describePickup;
export const roundPickup = time => Math.ceil(time / (15 * minute)) * 15 * minute;
export const openDay = (date, settings) => !settings.closedDates.includes(date);
export const ovenOf = batch => batch.oven ?? 1;
export const workingBatch = (batch, settings) => ovenOf(batch) <= (settings.ovenCount ?? 1) &&
    batch.startAt >= timeOn(batch.date, settings.open) && batch.ovenUntil <= timeOn(batch.date, settings.close);

export function int(value, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) throw new Error('Enter a valid whole number.');
    return value;
}

export function dateValue(value) {
    if (!Number.isFinite(timeOn(value, '00:00'))) throw new Error('Enter a valid date in YYYY-MM-DD format.');
    return value;
}

export function priorityUnits(batch, settings, now) {
    return now < batch.startAt - settings.priorityRelease * minute
        ? Math.max(0, batch.priorityReserve - batch.priorityUsed) : 0;
}
export function available(batch, type, settings, now, own = 0, ownPriority = 0) {
    if (batch.startAt <= now || batch.closed) return 0;
    const adjusted = { ...batch, priorityUsed: batch.priorityUsed - ownPriority };
    const free = batch.capacity - batch.used + own;
    return Math.max(0, free - (type === 'priority' ? 0 : priorityUnits(adjusted, settings, now)));
}

export function pickupRange(date, settings) {
    return [timeOn(date, settings.pickupOpen), timeOn(date, settings.pickupClose)];
}
