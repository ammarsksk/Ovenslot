import { randomBytes } from 'node:crypto';
import { config, endpoint } from '../src/config.js';
import { graph, signature } from '../src/meta.js';
import { webhookPath } from '../src/server.js';

async function probe(url, options = {}) {
    return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(6000) });
}

async function route() {
    const [action, address, flag, scope, extra] = process.argv.slice(2);
    if (!['set', 'clear'].includes(action) || !address || flag !== '--apply' || (scope && scope !== '--waba') || extra) {
        throw new Error('Usage: npm run whatsapp:route -- set|clear https://YOUR-OVENSLOT-HOST/webhook/whatsapp --apply [--waba]');
    }
    const waba = scope === '--waba';
    const settings = config();
    if (!settings.phoneId || !settings.businessNumber || !settings.token) {
        throw new Error('Set META_PHONE_NUMBER_ID, META_BUSINESS_NUMBER and META_ACCESS_TOKEN first.');
    }
    const target = endpoint(address, 'OvenSlot callback');
    if (target.protocol !== 'https:' || target.pathname !== webhookPath) throw new Error('Use a public HTTPS OvenSlot webhook URL.');
    const inspect = () => graph(settings, `${settings.phoneId}?fields=display_phone_number,status,webhook_configuration`);
    const override = data => data.webhook_configuration?.[waba ? 'whatsapp_business_account' : 'phone_number'];
    const phone = await inspect();
    if (String(phone.display_phone_number || '').replace(/\D/g, '') !== settings.businessNumber ||
        phone.status !== 'CONNECTED') throw new Error('Meta does not report the selected number as connected.');
    if (waba && !/^\d+$/.test(settings.wabaId || '')) throw new Error('A valid META_WABA_ID is required for account routing.');
    const current = override(phone);
    if (action === 'clear') {
        if (current !== target.href) throw new Error('The current override does not match that URL. No change was made.');
    } else {
        if (current && current !== target.href) throw new Error('A different override is already configured. Review it in Meta first.');
        if (!settings.verifyToken || !settings.appSecret) throw new Error('Set META_VERIFY_TOKEN and META_APP_SECRET first.');
        if (waba) {
            if (phone.webhook_configuration?.phone_number) throw new Error('Clear the phone override before switching to account routing.');
            const phones = await graph(settings, `${settings.wabaId}/phone_numbers?fields=id`);
            if (phones.data?.length !== 1 || phones.data[0].id !== settings.phoneId || phones.paging?.next) {
                throw new Error('Account routing requires this to be the only phone number in the WhatsApp account.');
            }
        }
        const fallback = (!waba && phone.webhook_configuration?.whatsapp_business_account) ||
            phone.webhook_configuration?.application;
        if (settings.mode === 'shared' && settings.upstream.href !== fallback) {
            throw new Error('BIMASATHI_WEBHOOK_URL must match this number’s current fallback callback.');
        }
        const health = await probe(new URL('/healthz', target));
        const service = await health.json().catch(() => ({}));
        if (!health.ok || service.service !== 'ovenslot-whatsapp' || service.mode !== settings.mode) {
            throw new Error('Public OvenSlot health check or routing-mode check failed.');
        }
        const challenge = randomBytes(12).toString('hex');
        const verify = new URL(target);
        verify.search = new URLSearchParams({
            'hub.mode': 'subscribe', 'hub.verify_token': settings.verifyToken, 'hub.challenge': challenge,
        });
        const result = await probe(verify);
        if (!result.ok || (await result.text()) !== challenge) throw new Error('Public OvenSlot verification challenge failed.');
        if (settings.mode === 'shared') {
            const raw = Buffer.from(JSON.stringify({
                object: 'whatsapp_business_account',
                entry: [{ id: settings.wabaId || '0', changes: [{ field: 'messages', value: {
                    messaging_product: 'whatsapp', metadata: { phone_number_id: settings.phoneId }, messages: [],
                } }] }],
            }));
            const upstream = await probe(target, {
                method: 'POST', body: raw,
                headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature(settings.appSecret, raw) },
            });
            if (!upstream.ok || (await upstream.text()) !== 'EVENT_RECEIVED') {
                throw new Error('The deployed router did not relay the signed empty webhook. No change was made.');
            }
        }
    }
    const webhook = action === 'set'
        ? { override_callback_uri: target.href, verify_token: settings.verifyToken }
        : { override_callback_uri: '' };
    const resource = waba ? `${settings.wabaId}/subscribed_apps` : settings.phoneId;
    const body = waba ? (action === 'set' ? webhook : undefined) : { webhook_configuration: webhook };
    const result = await graph(settings, resource, { method: 'POST', body: body && JSON.stringify(body) });
    if (result.success !== true) throw new Error('Meta did not confirm the operation. Run whatsapp:check.');
    const after = override(await inspect());
    if (action === 'set' ? after !== target.href : Boolean(after)) throw new Error('Meta readback differs from the requested route. Run whatsapp:check.');
    const label = waba ? 'Account-level' : 'Phone-specific';
    console.log(action === 'set' ? `${label} OvenSlot callback verified.` : `${label} callback removed. Meta will use the fallback callback.`);
}

try { await route(); }
catch (error) {
    console.error(error.cause ? 'A callback or Meta API could not be reached. Check routing with whatsapp:check.' : error.message);
    process.exitCode = 1;
}
