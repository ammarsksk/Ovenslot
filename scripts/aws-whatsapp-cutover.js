import { randomBytes } from 'node:crypto';
import { graph, signature } from '../src/meta.js';
import { config } from '../src/config.js';

async function activate() {
    const [destination, flag] = process.argv.slice(2);
    if (!destination || flag !== '--apply' || process.argv.length !== 4) {
        throw Error('Usage: npm run whatsapp:aws-cutover -- https://API.execute-api.REGION.amazonaws.com/webhook/whatsapp --apply');
    }

    const target = new URL(destination);
    if (target.protocol !== 'https:' || !/^[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com$/.test(target.hostname) ||
        target.username || target.password || target.search || target.hash || target.pathname !== '/webhook/whatsapp') {
        throw Error('Use the AWS stack WhatsAppWebhook output.');
    }

    const settings = config();
    if (settings.mode !== 'dedicated' || !settings.token || !settings.verifyToken || !settings.appSecret ||
        !settings.appId || !settings.wabaId || !settings.phoneId || !settings.businessNumber) {
        throw Error('Set the Meta credentials in .env and select dedicated OvenSlot mode.');
    }

    const getPhone = () => graph(settings, settings.phoneId + '?fields=display_phone_number,status,webhook_configuration');
    const [phone, numbers, apps] = await Promise.all([
        getPhone(), graph(settings, settings.wabaId + '/phone_numbers?fields=id'),
        graph(settings, settings.wabaId + '/subscribed_apps'),
    ]);
    if (String(phone.display_phone_number || '').replace(/\D/g, '') !== settings.businessNumber ||
        phone.status !== 'CONNECTED') throw Error('The selected phone is not connected.');
    if (numbers.data?.length !== 1 || numbers.data[0].id !== settings.phoneId || numbers.paging?.next) {
        throw Error('This change requires a WhatsApp business account with only the OvenSlot phone number.');
    }
    const scope = phone.webhook_configuration?.phone_number ? 'phone_number' : 'whatsapp_business_account';
    if (!apps.data?.some(app => app.whatsapp_business_api_data?.id === settings.appId)) {
        throw Error('The OvenSlot Meta application must already be subscribed to this account.');
    }

    const fetchTarget = (url, options = {}) => fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error', ...options });
    const health = await fetchTarget(new URL('/healthz', target)).then(r => r.json());
    if (!health.ok || health.service !== 'ovenslot-aws' || !health.whatsapp) throw Error('The AWS WhatsApp worker is paused.');
    const challenge = randomBytes(16).toString('hex');
    const verify = new URL(target);
    verify.search = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': settings.verifyToken, 'hub.challenge': challenge });
    const verified = await fetchTarget(verify);
    if (!verified.ok || await verified.text() !== challenge) throw Error('The public webhook did not pass Meta verification.');

    // A signed empty event exercises the production route without messaging any customer.
    const body = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }));
    const accepted = await fetchTarget(target, { method: 'POST', body, headers: {
        'Content-Type': 'application/json', 'X-Hub-Signature-256': signature(settings.appSecret, body),
    } });
    if (!accepted.ok || await accepted.text() !== 'EVENT_RECEIVED') throw Error('AWS rejected the signed Meta event.');
    const previous = phone.webhook_configuration?.[scope];
    const fallback = phone.webhook_configuration?.application;
    const active = destination === previous || destination === fallback && !previous;
    if (!active) {
        const override = { override_callback_uri: target.href, verify_token: settings.verifyToken };
        const resource = scope === 'phone_number' ? settings.phoneId : settings.wabaId + '/subscribed_apps';
        const response = await graph(settings, resource, {
            method: 'POST', body: JSON.stringify(scope === 'phone_number' ? { webhook_configuration: override } : override),
        });
        if (!response.success) throw Error('Meta did not acknowledge the callback change.');
        const after = await getPhone();
        if (after.webhook_configuration?.[scope] !== target.href) {
            throw Error('Meta acknowledgment received but the callback readback differed. Inspect with npm run whatsapp:check.');
        }
    }
    console.log('OvenSlot Meta callback verified at ' + target.href);
    if (previous && previous !== target.href) console.log('Previous callback ' + previous);
}

try { await activate(); }
catch (error) {
    console.error(error.cause ? 'The AWS or Meta endpoint could not be reached.' : error.message);
    process.exitCode = 1;
}
