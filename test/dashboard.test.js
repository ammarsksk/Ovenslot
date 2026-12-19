import test from 'node:test';
import assert from 'node:assert/strict';
import { staticPage } from '../src/aws/http.js';

test('Dashboard serves local sprites, sign-in helper and binary pixel fonts through API Gateway', () => {
    for (const path of ['/dashboard', '/dashboard/']) {
        const page = staticPage(path);
        assert.equal(page.statusCode, 200);
        assert.match(page.body, /id="credentials"/);
        assert.match(page.body, /id="motion"/);
        assert.match(page.headers['content-security-policy'], /font-src 'self'/);
    }
    for (const asset of ['app.js', 'cognito.js', 'art.js', 'style.css']) {
        const response = staticPage('/dashboard/' + asset);
        assert.equal(response.statusCode, 200);
        assert.equal(response.isBase64Encoded, false);
        assert.ok(response.body.length);
    }
    const symbols = staticPage('/dashboard/symbols.woff');
    assert.equal(symbols.headers['content-type'], 'font/woff');
    assert.equal(Buffer.from(symbols.body, 'base64').toString('ascii', 0, 4), 'wOFF');
    for (const font of ['jersey', 'nunito']) {
        const response = staticPage('/dashboard/' + font + '.woff2');
        assert.equal(response.headers['content-type'], 'font/woff2');
        assert.equal(response.isBase64Encoded, true);
        assert.equal(Buffer.from(response.body, 'base64').toString('ascii', 0, 4), 'wOF2');
    }
    assert.equal(staticPage('/dashboard/../.env').statusCode, 404);
});
