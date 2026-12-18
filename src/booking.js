export const products = Object.freeze({
    'plum-cake': { name: '1 kg plum cake', unit: 'cake', max: 4 },
    'butter-cookies': { name: 'Butter cookies', unit: 'tray', max: 3 },
});

export function indiaDate(timestamp) {
    return new Date(timestamp + 330 * 60_000).toISOString().slice(0, 10);
}

export function pickupTimestamp(text) {
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return NaN;
    const timestamp = Date.parse(text.replace(' ', 'T') + ':00+05:30');
    const local = new Date(timestamp + 330 * 60_000);
    return Number.isFinite(timestamp) && local.toISOString().slice(0, 16).replace('T', ' ') === text ? timestamp : NaN;
}

export function describePickup(timestamp) {
    return new Date(timestamp + 330 * 60_000).toISOString().slice(0, 16).replace('T', ' ') + ' IST';
}

export function transaction(db, work) {
    db.exec('BEGIN IMMEDIATE');
    try {
        const result = work();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

export function demoBooking(db, date = indiaDate(Date.now() + 86_400_000), clock = Date.now) {
    if (!Number.isFinite(pickupTimestamp(`${date} 08:00`))) throw new Error('DEMO_DATE must be YYYY-MM-DD.');
    db.exec(`
        CREATE TABLE IF NOT EXISTS demo_batches (
            id TEXT PRIMARY KEY, product TEXT, start INTEGER, ready INTEGER, free INTEGER CHECK(free >= 0)
        );
        CREATE TABLE IF NOT EXISTS demo_orders (
            id INTEGER PRIMARY KEY, owner TEXT, product TEXT, quantity INTEGER,
            pickup INTEGER, batch TEXT, status TEXT DEFAULT 'confirmed', version INTEGER DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS demo_requests (id TEXT PRIMARY KEY, result TEXT);
        CREATE TABLE IF NOT EXISTS demo_waitlist (
            owner TEXT, product TEXT, quantity INTEGER, pickup INTEGER, PRIMARY KEY(owner, product, pickup)
        );
    `);
    const seed = db.prepare('INSERT OR IGNORE INTO demo_batches VALUES (?, ?, ?, ?, ?)');
    transaction(db, () => {
        for (const [id, product, start, ready, free] of [
            ['B1', 'plum-cake', '08:00', '10:45', 0],
            ['B2', 'butter-cookies', '09:15', '10:10', 3],
            ['B3', 'plum-cake', '10:00', '12:45', 1],
            ['B4', 'plum-cake', '11:15', '14:00', 4],
        ]) {
            seed.run(`${date}/${id}`, product, pickupTimestamp(`${date} ${start}`),
                pickupTimestamp(`${date} ${ready}`), free);
        }
    });
    const batches = db.prepare('SELECT * FROM demo_batches WHERE product = ? AND start > ? ORDER BY ready');
    const findBatch = db.prepare('SELECT * FROM demo_batches WHERE id = ?');
    const adjust = db.prepare('UPDATE demo_batches SET free = free + ? WHERE id = ?');
    const findOrder = db.prepare('SELECT * FROM demo_orders WHERE id = ? AND owner = ?');
    const findRequest = db.prepare('SELECT result FROM demo_requests WHERE id = ?');
    const saveRequest = db.prepare('INSERT INTO demo_requests VALUES (?, ?)');
    const orderView = row => ({
        id: `OS-${row.id}`, product: row.product, quantity: row.quantity,
        pickupAt: row.pickup, status: row.status, version: row.version,
    });
    const getOrder = input => /^OS-\d+$/.test(input.orderId || '')
        ? findOrder.get(Number(input.orderId.slice(3)), input.customerId) : undefined;
    const validQuantity = input => Object.hasOwn(products, input.product) && Number.isInteger(input.quantity)
        && input.quantity >= 1 && input.quantity <= products[input.product].max;
    const ownedOpen = (order, input, now) => order?.status === 'confirmed' && order.version === input.orderVersion
        && findBatch.get(order.batch).start > now;
    const sameDay = (batch, pickupAt) => indiaDate(batch.start) === indiaDate(pickupAt);

    return function booking(action, input) {
        const now = clock();
        if (action === 'orders') {
            return { orders: db.prepare(`SELECT * FROM demo_orders WHERE owner = ? AND status = 'confirmed'
                ORDER BY pickup DESC LIMIT 5`).all(input.customerId).map(orderView) };
        }
        if (action === 'options') {
            const old = getOrder(input);
            const options = [];
            if (!validQuantity(input)) return { options };
            for (const batch of batches.all(input.product, now)) {
                if (!sameDay(batch, input.pickupAt)) continue;
                const held = old?.status === 'confirmed' && old.batch === batch.id ? old.quantity : 0;
                if (batch.free + held < input.quantity) continue;
                const quarter = 15 * 60_000;
                const offered = batch.ready <= input.pickupAt ? input.pickupAt : Math.ceil(batch.ready / quarter) * quarter;
                if (!options.some(option => option.pickupAt === offered)) {
                    options.push({ id: batch.id, pickupAt: offered });
                }
            }
            return { options: options.slice(0, 3) };
        }
        return transaction(db, () => {
            const previous = findRequest.get(input.requestId);
            if (previous) return JSON.parse(previous.result);
            const result = mutate(action, input, now);
            saveRequest.run(input.requestId, JSON.stringify(result));
            return result;
        });
    };

    function mutate(action, input, now) {
        if (action === 'waitlist') {
            if (!validQuantity(input) || !Number.isFinite(input.pickupAt) || input.pickupAt <= now) return { result: 'unavailable' };
            db.prepare(`INSERT INTO demo_waitlist VALUES (?, ?, ?, ?) ON CONFLICT(owner, product, pickup)
                DO UPDATE SET quantity = excluded.quantity`).run(input.customerId, input.product, input.quantity, input.pickupAt);
            return { result: 'waitlisted' };
        }
        if (!['confirm', 'change', 'cancel'].includes(action)) throw new Error('Unknown booking action.');
        const old = getOrder(input);
        if (action !== 'confirm' && !ownedOpen(old, input, now)) return { result: 'stale_order' };
        if (action === 'cancel') {
            adjust.run(old.quantity, old.batch);
            db.prepare("UPDATE demo_orders SET status = 'cancelled', version = version + 1 WHERE id = ?").run(old.id);
            return { result: 'cancelled', order: orderView(findOrder.get(old.id, input.customerId)) };
        }
        const batch = findBatch.get(input.optionId);
        const held = old?.batch === batch?.id ? old?.quantity || 0 : 0;
        if (!batch || !validQuantity(input) || batch.product !== input.product || batch.start <= now ||
            !Number.isFinite(input.pickupAt) || !sameDay(batch, input.pickupAt) || batch.ready > input.pickupAt ||
            batch.free + held < input.quantity) return { result: 'unavailable' };
        adjust.run(held - input.quantity, batch.id);
        if (action === 'change') {
            if (old.batch !== batch.id) adjust.run(old.quantity, old.batch);
            db.prepare(`UPDATE demo_orders SET product = ?, quantity = ?, pickup = ?, batch = ?,
                version = version + 1 WHERE id = ?`).run(input.product, input.quantity, input.pickupAt, batch.id, old.id);
            return { result: 'changed', order: orderView(findOrder.get(old.id, input.customerId)) };
        }
        const { lastInsertRowid } = db.prepare(`INSERT INTO demo_orders (owner, product, quantity, pickup, batch)
            VALUES (?, ?, ?, ?, ?)`).run(input.customerId, input.product, input.quantity, input.pickupAt, batch.id);
        return { result: 'confirmed', order: orderView(findOrder.get(lastInsertRowid, input.customerId)) };
    }
}

export function externalBooking(config, request = fetch) {
    return async (action, input) => {
        const response = await request(config.bookingUrl, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
            headers: { authorization: `Bearer ${config.bookingToken}`, 'content-type': 'application/json' },
            body: JSON.stringify({ action, ...input }),
        });
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(`Booking API HTTP ${response.status}.`);
        }
        return response.json();
    };
}
