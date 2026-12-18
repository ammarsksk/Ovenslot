const knownKinds = new Set(['status', 'ready', 'ready_early', 'reminder', 'delay', 'delay_help', 'waitlist', 'cancelled', 'refund', 'help']);
const cache = new Map();

export async function approvedTemplate(meta, kind, graph, now = Date.now()) {
    const configured = meta.templates[kind];
    if (configured?.name) return configured;
    if (!knownKinds.has(kind)) return undefined;
    const version = ['delay', 'waitlist'].includes(kind) ? 'v1' : 'v2';
    const name = 'ovenslot_' + kind + '_' + version;
    const key = meta.wabaId + '/' + name;
    const previous = cache.get(key);
    if (previous?.until > now) return previous.template;
    const query = new URLSearchParams({ name, fields: 'name,status,language,category', limit: '10' });
    const result = await graph(meta, meta.wabaId + '/message_templates?' + query);
    const approved = result.data?.find(row => row.name === name && row.language === 'en' &&
        row.status === 'APPROVED' && row.category === 'UTILITY');
    const template = approved && { name, language: approved.language };
    cache.set(key, { template, until: now + 5 * 60_000 });
    return template;
}
