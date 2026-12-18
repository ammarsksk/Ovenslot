import { createInterface } from 'node:readline/promises';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { demoBooking, indiaDate } from '../src/booking.js';
import { converse } from '../src/conversation.js';

const db = new DatabaseSync(':memory:');
const date = process.argv[2] || indiaDate(Date.now() + 86_400_000);
const booking = demoBooking(db, date);
const terminal = createInterface({ input: process.stdin, output: process.stdout });
console.log(`Local WhatsApp simulation. Sample pickup deadline: ${date} 13:00 IST.`);
console.log('Try OVENSLOT → 1 → 1 → pickup deadline → 1 → CONFIRM. Enter EXIT to quit.');
let state;
try {
    const lines = terminal[Symbol.asyncIterator]();
    process.stdout.write('You> ');
    for (let line = await lines.next(); !line.done; line = await lines.next()) {
        if (line.value.trim().toLowerCase() === 'exit') break;
        const result = await converse({
            job: { id: randomUUID(), sender: 'local-demo', text: line.value },
            state, booking, config: { mode: 'dedicated' },
        });
        state = result.state;
        console.log(result.text);
        process.stdout.write('You> ');
    }
} finally {
    terminal.close();
    db.close();
}
