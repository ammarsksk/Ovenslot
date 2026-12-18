import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

export const reuseKeys = [
    'META_GRAPH_API_VERSION', 'META_APP_ID', 'META_WABA_ID', 'META_PHONE_NUMBER_ID',
    'META_BUSINESS_NUMBER', 'META_ACCESS_TOKEN', 'META_APP_SECRET',
];

export function readSource(path) {
    const source = parseEnv(readFileSync(path, 'utf8'));
    const credentials = Object.fromEntries(reuseKeys.filter(key => source[key]).map(key => [key, source[key]]));
    const missing = reuseKeys.filter(key => key !== 'META_GRAPH_API_VERSION' && !credentials[key]);
    if (missing.length) throw new Error(`Missing in BimaSathi configuration: ${missing.join(', ')}`);
    for (const value of Object.values(credentials)) {
        if (!/^[\w.|-]+$/.test(value)) throw new Error('Unexpected character in a Meta setting. Copy the selected fields manually.');
    }
    return credentials;
}

function run() {
    if (process.argv.length !== 3) throw new Error('Usage: npm run init:bimasathi -- <path-to-.env.selfhost>');
    const values = {
        ...readSource(process.argv[2]), META_VERIFY_TOKEN: randomBytes(32).toString('hex'),
        WHATSAPP_MODE: 'shared',
    };
    const template = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
    const output = template.replace(/^([A-Z_]+)=.*$/gm, (line, key) => Object.hasOwn(values, key) ? `${key}=${values[key]}` : line);
    writeFileSync(new URL('../.env', import.meta.url), output, { flag: 'wx', mode: 0o600 });
    console.log('Created a private OvenSlot .env for shared routing. Set BIMASATHI_WEBHOOK_URL to the current BimaSathi callback. Live replies are off.');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    try { run(); }
    catch (error) {
        console.error(error.code === 'EEXIST' ? 'OvenSlot .env already exists. Update it locally or save it elsewhere first.' : error.message);
        process.exitCode = 1;
    }
}
