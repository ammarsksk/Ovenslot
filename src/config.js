const phoneNumber = /^\d{8,15}$/;

export function endpoint(value, name) {
    const url = new URL(value);
    const local = ['127.0.0.1', 'localhost', '[::1]', 'host.docker.internal'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash) {
        throw new Error(`${name} must be an HTTPS URL or a local HTTP URL without credentials or query parameters.`);
    }
    return url;
}

export function config(env = process.env) {
    const mode = env.WHATSAPP_MODE || 'dedicated';
    const send = env.WHATSAPP_SEND_ENABLED === 'true';
    const connectionOnly = env.WHATSAPP_CONNECTION_ONLY === 'true';
    const graphVersion = env.META_GRAPH_API_VERSION || 'v27.0';
    const port = Number(env.PORT || 3200);
    const phoneId = env.META_PHONE_NUMBER_ID || '';
    const bookingUrl = env.BOOKING_API_URL && endpoint(env.BOOKING_API_URL, 'BOOKING_API_URL');
    const upstream = env.BIMASATHI_WEBHOOK_URL && endpoint(env.BIMASATHI_WEBHOOK_URL, 'BIMASATHI_WEBHOOK_URL');
    const testSenders = new Set((env.WHATSAPP_TEST_SENDERS || '').split(',').map(value => value.trim()).filter(Boolean));
    const conversationTable = env.DYNAMODB_CONVERSATION_TABLE || 'OvenSlotConversations';
    const conversationTtlDays = Number(env.CONVERSATION_TTL_DAYS || 30);
    const conversationHistoryLimit = Number(env.CONVERSATION_HISTORY_LIMIT || 50);
    if (!['shared', 'dedicated'].includes(mode)) throw new Error('WHATSAPP_MODE must be shared or dedicated.');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
    if (!/^v\d+\.\d+$/.test(graphVersion)) throw new Error('Invalid META_GRAPH_API_VERSION.');
    if (phoneId && !/^\d+$/.test(phoneId)) throw new Error('Invalid META_PHONE_NUMBER_ID.');
    if (env.META_BUSINESS_NUMBER && !phoneNumber.test(env.META_BUSINESS_NUMBER)) throw new Error('Invalid META_BUSINESS_NUMBER.');
    if (mode === 'shared' && !upstream) throw new Error('Shared mode requires BIMASATHI_WEBHOOK_URL.');
    if (bookingUrl && !env.BOOKING_API_TOKEN) throw new Error('BOOKING_API_TOKEN is required with BOOKING_API_URL.');
    if (!/^[A-Za-z0-9_.-]{3,255}$/.test(conversationTable)) throw new Error('Invalid DYNAMODB_CONVERSATION_TABLE.');
    if (!Number.isInteger(conversationTtlDays) || conversationTtlDays < 1 || conversationTtlDays > 365) {
        throw new Error('CONVERSATION_TTL_DAYS must be an integer from 1 to 365.');
    }
    if (!Number.isInteger(conversationHistoryLimit) || conversationHistoryLimit < 2 || conversationHistoryLimit > 200) {
        throw new Error('CONVERSATION_HISTORY_LIMIT must be an integer from 2 to 200.');
    }
    if (send && (!phoneId || !env.META_ACCESS_TOKEN || !env.META_APP_SECRET || !env.META_VERIFY_TOKEN)) {
        throw new Error('Live replies require the Meta phone ID, access token, app secret and verify token.');
    }
    if (send && !connectionOnly && !bookingUrl && (env.ALLOW_LIVE_DEMO !== 'true' || !testSenders.size)) {
        throw new Error('Live demo replies require ALLOW_LIVE_DEMO=true and an explicit WHATSAPP_TEST_SENDERS list.');
    }
    return {
        mode, send, connectionOnly, graphVersion, port, upstream, bookingUrl, testSenders, phoneId,
        host: env.HOST || '127.0.0.1', dataDir: env.DATA_DIR || './data', demoDate: env.DEMO_DATE || undefined,
        appId: env.META_APP_ID, wabaId: env.META_WABA_ID, businessNumber: env.META_BUSINESS_NUMBER,
        token: env.META_ACCESS_TOKEN, appSecret: env.META_APP_SECRET, verifyToken: env.META_VERIFY_TOKEN,
        bookingToken: env.BOOKING_API_TOKEN, awsRegion: env.AWS_REGION || 'ap-south-1',
        conversationTable, conversationTtlDays, conversationHistoryLimit,
    };
}

export { phoneNumber };
