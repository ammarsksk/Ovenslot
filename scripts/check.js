import { config } from '../src/config.js';
import { graph } from '../src/meta.js';
import { readSource } from './import-bimasathi.js';

async function check() {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--from')) throw new Error('Usage: npm run whatsapp:check -- [--from <path-to-.env.selfhost>]');
    const settings = config(args.length ? readSource(args[1]) : process.env);
    if (!settings.token || !settings.phoneId) throw new Error('Set META_ACCESS_TOKEN and META_PHONE_NUMBER_ID first.');
    if ([settings.appId, settings.wabaId].some(id => id && !/^\d+$/.test(id))) throw new Error('Invalid Meta app or WABA ID.');
    const phone = await graph(settings, `${settings.phoneId}?fields=id,display_phone_number,status,code_verification_status,webhook_configuration,health_status`);
    const number = String(phone.display_phone_number || '').replace(/\D/g, '');
    console.log(`Phone API status: ${phone.status || 'unknown'}; code verification: ${phone.code_verification_status || 'unknown'}.`);
    if (settings.businessNumber && number !== settings.businessNumber) throw new Error('The configured business number differs from Meta.');
    if (number) console.log(`OvenSlot entry link: https://wa.me/${number}?text=OVENSLOT`);
    if (phone.status !== 'CONNECTED') process.exitCode = 1;

    const callbacks = phone.webhook_configuration || {};
    const phoneOverride = callbacks.phone_number;
    let accountOverride = callbacks.whatsapp_business_account;
    let appCallback = callbacks.application;
    if (settings.wabaId && settings.appId) {
        const list = await graph(settings, `${settings.wabaId}/subscribed_apps`);
        const app = list.data?.find(entry => entry.whatsapp_business_api_data?.id === settings.appId);
        console.log(`Configured app subscription on WABA: ${app ? 'present' : 'missing'}.`);
        if (!app) process.exitCode = 1;
        accountOverride ||= app?.override_callback_uri;
    }
    if (settings.appId && settings.appSecret) {
        const list = await graph(settings, `${settings.appId}/subscriptions`, {
            headers: { authorization: `Bearer ${settings.appId}|${settings.appSecret}` },
        });
        const subscription = list.data?.find(item => item.object === 'whatsapp_business_account' && item.active);
        const messages = subscription?.fields?.some(field => field.name === 'messages');
        console.log(`App messages webhook field: ${messages ? 'subscribed' : 'missing or inactive'}.`);
        if (!messages) process.exitCode = 1;
        appCallback ||= subscription?.callback_url;
    }
    const callback = phoneOverride || accountOverride || appCallback;
    if (callback) {
        const { origin, pathname } = new URL(callback);
        console.log(`Current Meta messages callback: ${origin}${pathname} (${phoneOverride ? 'phone override' : accountOverride ? 'WABA override' : 'app default'}).`);
    }
    const health = phone.health_status;
    if (health?.can_send_message) {
        console.log(`Meta messaging health: ${health.can_send_message}.`);
        if (health.can_send_message === 'BLOCKED') process.exitCode = 1;
        for (const entity of health.entities || []) {
            if (!['BLOCKED', 'LIMITED'].includes(entity.can_send_message)) continue;
            for (const error of entity.errors || []) {
                if ([138024, 138025].includes(error.error_code)) continue; // Calling diagnostics are unrelated to text messages.
                console.log(`${entity.entity_type} ${error.error_code}: ${error.error_description || 'Review this entity in Meta.'}`);
                if (error.possible_solution) console.log(error.possible_solution);
            }
        }
    }
}

try { await check(); }
catch (error) {
    console.error(error.cause ? 'Meta API could not be reached.' : error.message);
    process.exitCode = 1;
}
