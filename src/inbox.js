import { converse } from './conversation.js';
import { transaction } from './booking.js';
import { sendReply } from './meta.js';

const hour = 60 * 60_000;

export function inbox(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS wa_events (
            id TEXT PRIMARY KEY, sender TEXT, payload TEXT, incoming_at INTEGER,
            stage TEXT DEFAULT 'incoming', available_at INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0,
            reply TEXT, meta_id TEXT, delivery TEXT
        );
        CREATE INDEX IF NOT EXISTS wa_sender ON wa_events(sender, incoming_at);
        CREATE INDEX IF NOT EXISTS wa_meta_id ON wa_events(meta_id);
        CREATE TABLE IF NOT EXISTS wa_sessions (sender TEXT PRIMARY KEY, state TEXT, updated_at INTEGER);
        CREATE TABLE IF NOT EXISTS wa_receipts (id TEXT PRIMARY KEY, status TEXT, received_at INTEGER);
        UPDATE wa_events SET stage = 'delivery_unknown', payload = NULL, reply = NULL WHERE stage = 'sending';
    `);
    const insert = db.prepare('INSERT OR IGNORE INTO wa_events(id, sender, payload, incoming_at, stage) VALUES (?, ?, ?, ?, ?)');
    const receipt = db.prepare(`INSERT INTO wa_receipts VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET
        status = excluded.status, received_at = excluded.received_at WHERE excluded.received_at >= received_at`);
    const getReceipt = db.prepare('SELECT status FROM wa_receipts WHERE id = ?');
    const reflect = db.prepare('UPDATE wa_events SET delivery = (SELECT status FROM wa_receipts WHERE id = ?) WHERE meta_id = ?');
    const getSession = db.prepare('SELECT state, updated_at FROM wa_sessions WHERE sender = ?');
    const saveSession = db.prepare(`INSERT INTO wa_sessions VALUES (?, ?, ?) ON CONFLICT(sender) DO UPDATE SET
        state = excluded.state, updated_at = excluded.updated_at`);
    const queued = db.prepare(`SELECT * FROM wa_events e WHERE stage IN ('incoming', 'ready') AND available_at <= ?
        AND NOT EXISTS (SELECT 1 FROM wa_events p WHERE p.sender = e.sender AND p.stage IN ('incoming', 'ready')
            AND (p.incoming_at, p.rowid) < (e.incoming_at, e.rowid)) ORDER BY incoming_at, rowid LIMIT 1`);
    const finish = db.prepare('UPDATE wa_events SET stage = ?, payload = NULL, reply = NULL, meta_id = ? WHERE id = ?');
    const ready = db.prepare("UPDATE wa_events SET stage = 'ready', reply = ?, attempts = 0, available_at = 0 WHERE id = ?");
    const retry = db.prepare('UPDATE wa_events SET stage = ?, attempts = attempts + 1, available_at = ? WHERE id = ?');
    const sending = db.prepare("UPDATE wa_events SET stage = 'sending' WHERE id = ?");

    return {
        accept(jobs, statuses, { dryRun = false } = {}) {
            transaction(db, () => {
                for (const job of jobs) {
                    insert.run(job.id, job.sender, dryRun ? null : JSON.stringify(job), job.timestamp,
                        dryRun ? 'simulated' : 'incoming');
                }
                for (const event of statuses) {
                    if (event.biz_opaque_callback_data !== 'ovenslot') continue;
                    const at = Number(event.timestamp) * 1000;
                    if (!['sent', 'delivered', 'read', 'failed'].includes(event.status) || !Number.isFinite(at) || at <= 0) continue;
                    receipt.run(event.id, event.status, at);
                    reflect.run(event.id, event.id);
                }
            });
        },
        async tick({ config, booking, request = fetch, clock = Date.now }) {
            const now = clock();
            const row = queued.get(now);
            if (!row) return false;
            const job = JSON.parse(row.payload);
            if (now - job.timestamp >= 24 * hour) {
                finish.run('expired', null, row.id);
                return true;
            }
            if (!config.send) {
                finish.run('simulated', null, row.id);
                return true;
            }
            if (row.stage === 'incoming') {
                const previous = getSession.get(job.sender);
                if (previous && previous.updated_at > job.timestamp) {
                    finish.run('superseded', null, row.id);
                    return true;
                }
                try {
                    const state = previous && job.timestamp - previous.updated_at < 24 * hour
                        ? JSON.parse(previous.state) : undefined;
                    const result = config.connectionOnly
                        ? { state: {}, text: 'OvenSlot is connected to WhatsApp. Thanks for testing! Bakery bookings are not open yet.' }
                        : await converse({ job, state, config, booking, now });
                    transaction(db, () => {
                        saveSession.run(job.sender, JSON.stringify(result.state), job.timestamp);
                        ready.run(result.text, row.id);
                    });
                } catch {
                    if (row.attempts < 4) retry.run('incoming', now + 1000 * 2 ** row.attempts, row.id);
                    else transaction(db, () => {
                        saveSession.run(job.sender, '{}', job.timestamp);
                        const prefix = config.mode === 'shared' ? 'OVENSLOT ' : '';
                        ready.run(`OvenSlot could not finish this request. Send ${prefix}ORDERS to check your bookings before trying again.`, row.id);
                    });
                    console.error('OvenSlot booking processing failed.');
                }
                return true;
            }
            sending.run(row.id);
            let id;
            try {
                id = await sendReply(config, job, row.reply, request);
            } catch (error) {
                if (error.retryable && row.attempts < 4) retry.run('ready', now + 5000 * 2 ** row.attempts, row.id);
                else finish.run(error.ambiguous === false ? 'send_failed' : 'delivery_unknown', null, row.id);
                console.error('OvenSlot WhatsApp reply failed.');
                return true;
            }
            transaction(db, () => {
                finish.run('sent', id, row.id);
                if (getReceipt.get(id)) reflect.run(id, id);
            });
            console.log('OvenSlot reply accepted by WhatsApp.');
            return true;
        },
        prune(now = Date.now()) {
            const cutoff = now - 14 * 24 * hour;
            db.prepare("DELETE FROM wa_events WHERE incoming_at < ? AND stage NOT IN ('incoming', 'ready', 'sending')").run(cutoff);
            db.prepare('DELETE FROM wa_sessions WHERE updated_at < ?').run(now - 24 * hour);
            db.prepare('DELETE FROM wa_receipts WHERE received_at < ?').run(cutoff);
        },
    };
}
