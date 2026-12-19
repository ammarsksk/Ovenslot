
import { readFileSync } from 'node:fs';

const assets = {
    '/dashboard': ['index.html', 'text/html; charset=utf-8'],
    '/dashboard/': ['index.html', 'text/html; charset=utf-8'],
    '/dashboard/art.js': ['art.js', 'application/javascript; charset=utf-8'],
    '/dashboard/cognito.js': ['cognito.js', 'application/javascript; charset=utf-8'],
    '/dashboard/symbols.woff': ['symbols.woff', 'font/woff'],
    '/dashboard/jersey.woff2': ['jersey.woff2', 'font/woff2'],
    '/dashboard/nunito.woff2': ['nunito.woff2', 'font/woff2'],
    '/dashboard/app.js': ['app.js', 'application/javascript; charset=utf-8'],
    '/dashboard/style.css': ['style.css', 'text/css; charset=utf-8'],
};
export const json = (statusCode, data) => ({
    statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify(data),
});
export const text = (statusCode, body) => ({
    statusCode, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }, body,
});

export function staticPage(path, loginOrigin = '') {
    const asset = assets[path];
    if (!asset) return text(404, 'Not found');
    const font = asset[1].startsWith('font/');
    const identity = process.env.AWS_REGION ? ' https://cognito-idp.' + process.env.AWS_REGION + '.amazonaws.com' : '';
    return { statusCode: 200, isBase64Encoded: font, headers: {
        'content-type': asset[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' " +
            loginOrigin + identity + "; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    }, body: readFileSync(new URL('../../dashboard/' + asset[0], import.meta.url), font ? 'base64' : 'utf8') };
}

export function parseBody(encoded, base64) {
    const raw = Buffer.from(encoded || '', base64 ? 'base64' : 'utf8');
    if (raw.length > 512 * 1024) throw Object.assign(new Error('Request is too large.'), { status: 413 });
    return raw;
}

export function failure(error) {
    if (error.name === 'Conflict') return json(409, { error: error.message });
    if (error.status >= 400 && error.status < 500) return json(error.status, { error: error.message });
    if (error instanceof SyntaxError) return json(400, { error: 'Invalid request.' });
    if (/^(Enter|Choose|A valid)/.test(error.message)) return json(400, { error: error.message });
    console.error('OvenSlot operation failed', { name: error.name });
    return json(503, { error: 'OvenSlot could not complete this request. Try again shortly.' });
}
