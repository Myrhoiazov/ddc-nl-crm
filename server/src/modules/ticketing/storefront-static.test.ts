import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
    applyStorefrontHeaders, readEmbedOrigins, readFrameAncestors, withFrameAncestors, withSource,
} from './storefront-static';

const response = (headers: Record<string, string>) => ({
    headers,
    getHeader: (name: string) => headers[name],
    setHeader: (name: string, value: string) => { headers[name] = value; },
    removeHeader: (name: string) => { delete headers[name]; },
});

test('frame ancestors default to the own origin and reject anything that is not a CSP source', () => {
    assert.equal(readFrameAncestors({}), "'self'");
    assert.equal(readFrameAncestors({ TICKETING_FRAME_ANCESTORS: '  ' }), "'self'");
    assert.equal(
        readFrameAncestors({ TICKETING_FRAME_ANCESTORS: "'self'  https://talentcenterddc.nl http://localhost:8080" }),
        "'self' https://talentcenterddc.nl http://localhost:8080",
    );
    assert.equal(readFrameAncestors({ TICKETING_FRAME_ANCESTORS: 'https://site.example; script-src *' }), "'self'");
    assert.equal(readFrameAncestors({ TICKETING_FRAME_ANCESTORS: 'http://site.example' }), "'self'");
    assert.equal(readFrameAncestors({ TICKETING_FRAME_ANCESTORS: 'http://ddc-nl.loc http://site.test:8080' }), 'http://ddc-nl.loc http://site.test:8080');
    assert.equal(readFrameAncestors({ TICKETING_FRAME_ANCESTORS: 'http://loc' }), "'self'");
    assert.equal(readFrameAncestors({ TICKETING_FRAME_ANCESTORS: 'http://evil.example.loc.attacker.com' }), "'self'");
    assert.equal(readFrameAncestors({ TICKETING_FRAME_ANCESTORS: '*' }), "'self'");
});

test('only the frame-ancestors directive of the policy is replaced', () => {
    const policy = "default-src 'self';frame-ancestors 'self';form-action 'self'";
    assert.equal(
        withFrameAncestors(policy, 'https://site.example'),
        "default-src 'self';form-action 'self';frame-ancestors https://site.example",
    );
    assert.equal(withFrameAncestors('', "'self'"), "frame-ancestors 'self'");
});

test('storefront files may be framed by the configured sites, other static files may not', () => {
    const env = { TICKETING_FRAME_ANCESTORS: 'https://site.example' };
    const initial = () => ({ 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN' });

    const storefront = response(initial());
    applyStorefrontHeaders(storefront, path.join('public', 'tickets', 'index.html'), env);
    assert.deepEqual(storefront.headers, {
        'Content-Security-Policy': 'frame-ancestors https://site.example', 'Cache-Control': 'no-cache',
    });

    const asset = response(initial());
    applyStorefrontHeaders(asset, path.join('public', 'tickets', 'app-1.js'), env);
    assert.equal(asset.headers['Cache-Control'], undefined);

    const miniApp = response(initial());
    applyStorefrontHeaders(miniApp, path.join('public', 'telegram-admin', 'index.html'), env);
    assert.deepEqual(miniApp.headers, initial());
});

test('the storefront policy additionally allows the Turnstile script and frame', () => {
    const policy = "default-src 'self';script-src 'self' https://telegram.org;frame-src 'self' blob:";
    assert.equal(
        withSource(policy, 'script-src', 'https://challenges.cloudflare.com'),
        "default-src 'self';script-src 'self' https://telegram.org https://challenges.cloudflare.com;frame-src 'self' blob:",
    );
    assert.equal(withSource(policy, 'img-src', 'https://x.example'), policy);

    const headers: Record<string, string> = { 'Content-Security-Policy': `${policy};script-src-attr 'none'` };
    applyStorefrontHeaders(response(headers), path.join('public', 'tickets', 'index.html'), {});
    assert.match(headers['Content-Security-Policy'], /script-src 'self' https:\/\/telegram\.org https:\/\/challenges\.cloudflare\.com;/);
    assert.match(headers['Content-Security-Policy'], /frame-src 'self' blob: https:\/\/challenges\.cloudflare\.com;/);
    assert.match(headers['Content-Security-Policy'], /script-src-attr 'none';frame-ancestors 'self'$/);
});

test('embed origins are the concrete sites from the frame-ancestors list', () => {
    assert.deepEqual(readEmbedOrigins({}), []);
    assert.deepEqual(
        readEmbedOrigins({ TICKETING_FRAME_ANCESTORS: "'self' https://talentcenterddc.nl http://localhost:8080 https://*.example.com" }),
        ['https://talentcenterddc.nl', 'http://localhost:8080'],
    );
    assert.deepEqual(readEmbedOrigins({ TICKETING_FRAME_ANCESTORS: 'https://site.example; script-src *' }), []);
});
