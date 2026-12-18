import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

try {
    const port = Number(process.env.PORT || 3200);
    const response = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(3000) });
    const health = await response.json();
    if (!response.ok || health.service !== 'ovenslot-whatsapp') throw new Error('OvenSlot is not listening on the expected port.');
    console.log(`OvenSlot is running locally on port ${port} in ${health.mode} mode.`);
} catch {
    console.log('Could not reach the local OvenSlot server.');
    process.exitCode = 1;
}

const database = join(process.env.DATA_DIR || './data', 'ovenslot.sqlite');
if (existsSync(database)) {
    const db = new DatabaseSync(database, { readOnly: true });
    try {
        const totals = db.prepare(`SELECT stage, COALESCE(delivery, 'pending') AS delivery, count(*) AS total
            FROM wa_events WHERE incoming_at >= ? GROUP BY stage, delivery ORDER BY stage, delivery`)
            .all(Date.now() - 60 * 60_000);
        for (const { stage, delivery, total } of totals) console.log(`Last hour: ${total} ${stage} (${delivery}).`);
        if (!totals.length) console.log('No OvenSlot WhatsApp events recorded in the last hour.');
    } finally {
        db.close();
    }
}
