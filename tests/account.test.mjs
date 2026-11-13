import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createApp } from '../server.mjs';
const profile = {
    ownerName: 'Test Owner',
    businessName: 'Test Cuts',
    category: 'Barber',
    phone: '',
    address: '',
    website: '',
    bio: '',
    timezone: 'America/Toronto'
};
const password = 'long test passphrase 42';
async function start(dataDir) {
    const app = createApp({ dataDir });
    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
    return app;
}
async function stop(app) {
    await new Promise((resolve, reject) => app.close(error => error ? reject(error) : resolve()));
}
function client(app) {
    const base = `http://127.0.0.1:${app.address().port}`;
    return async (url, { method = 'GET', body, cookie, origin = base, raw, headers = {} } = {}) => {
        const response = await fetch(base + url, {
            method, headers: {
                ...(body || raw ? { 'Content-Type': 'application/json' } : {}),
                ...(method !== 'GET' ? { Origin: origin } : {}),
                ...(cookie ? { Cookie: cookie } : {}),
                ...headers
            }, body: raw ?? (body ? JSON.stringify(body) : undefined)
        });
        const text = await response.text();
        let data;
        try {
            data = JSON.parse(text);
        }
        catch {
            data = text;
        }
        return {
            status: response.status,
            data,
            cookie: response.headers.get('set-cookie')?.split(';')[0],
            headers: response.headers
        };
    };
}
test('accounts, persistence, validation, sessions, and access isolation', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bookbooth-test-'));
    let app = await start(dir);
    let request = client(app);
    try {
        assert.equal((await request('/api/me')).status, 401);
        assert.equal((await request('/.data/bookbooth.json')).status, 404);
        assert.equal((await request('/server.mjs')).status, 404);
        assert.equal((await request('/account')).status, 200);
        assert.equal((await request('/account.js')).status, 200);
        assert.equal((await request('/api/register', { method: 'POST', origin: 'http://evil.example', body: {} })).status, 403);
        assert.equal((await request('/api/register', { method: 'POST', raw: '{bad' })).status, 400);
        const weak = await request('/api/register', { method: 'POST', body: { email: 'weak@example.test', password: 'short', profile } });
        assert.equal(weak.status, 400);
        const a = await request('/api/register', { method: 'POST', body: { email: 'OWNER@example.test', password, profile } });
        assert.equal(a.status, 201);
        assert.ok(a.cookie);
        assert.match(a.headers.get('set-cookie'), /HttpOnly/);
        assert.match(a.headers.get('set-cookie'), /SameSite=Strict/);
        assert.equal(a.data.email, 'owner@example.test');
        assert.equal(a.data.password_hash, undefined);
        const duplicate = await request('/api/register', { method: 'POST', body: { email: 'owner@example.test', password, profile } });
        assert.equal(duplicate.status, 409);
        const badLogin = await request('/api/login', { method: 'POST', body: { email: 'owner@example.test', password: 'wrong password' } });
        assert.equal(badLogin.status, 401);
        const unknown = await request('/api/login', { method: 'POST', body: { email: 'unknown@example.test', password } });
        assert.equal(unknown.data.error, badLogin.data.error);
        const b = await request('/api/register', { method: 'POST', body: { email: 'second@example.test', password, profile: { ...profile, businessName: 'Other Shop' } } });
        assert.equal(b.status, 201);
        const hours = { ...a.data.hours, monday: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }], friday: [] };
        const update = {
            profile: {
                ...profile,
                businessName: 'Saved Business',
                phone: '555-0100',
                bio: 'My independent business'
            }, hours, services: [{ name: 'Fade', duration: 30, priceCents: 3500 }]
        };
        assert.equal((await request('/api/business', { method: 'PUT', body: update })).status, 401);
        const saved = await request('/api/business', { method: 'PUT', cookie: a.cookie, body: update });
        assert.equal(saved.status, 200);
        assert.deepEqual(saved.data.hours.monday, hours.monday);
        assert.equal((await request('/api/me', { cookie: b.cookie })).data.profile.businessName, 'Other Shop');
        assert.equal((await request('/api/me', { cookie: a.cookie })).data.profile.businessName, 'Saved Business');
        for (const invalid of [
            { ...update, hours: { ...hours, monday: [{ start: '09:00', end: '12:00' }, { start: '11:00', end: '14:00' }] } },
            { ...update, hours: { ...hours, monday: [{ start: '17:00', end: '09:00' }] } },
            { ...update, hours: { ...hours, monday: [{ start: '25:00', end: '26:00' }] } },
            { ...update, profile: { ...profile, timezone: 'Not/AZone' } },
            { ...update, profile: { ...profile, website: 'javascript:alert(1)' } },
            { ...update, services: [{ name: 'Cut', duration: 0, priceCents: -1 }] },
            { ...update, services: [{ name: 'Cut', duration: 30, priceCents: 1.5 }] },
        ])
            assert.equal((await request('/api/business', { method: 'PUT', cookie: a.cookie, body: invalid })).status, 400);
        assert.equal((await request('/api/me', { cookie: a.cookie })).data.profile.businessName, 'Saved Business');
        assert.equal((await request('/api/business', { method: 'PUT', cookie: a.cookie, raw: '"' + 'a'.repeat(33000) + '"' })).status, 413);
        await stop(app);
        app = null;
        const data = JSON.parse(readFileSync(path.join(dir, 'bookbooth.json'), 'utf8'));
        const stored = data.users.find(owner => owner.email === 'owner@example.test');
        assert.notEqual(stored.password_hash, password);
        assert.equal(stored.password_hash.length, 128);
        assert.equal(stored.salt.length, 32);
        assert.ok(data.sessions.every(session => !a.cookie.includes(session.token_hash)));
        app = await start(dir);
        request = client(app);
        const restored = await request('/api/me', { cookie: a.cookie });
        assert.equal(restored.status, 200);
        assert.equal(restored.data.services[0].priceCents, 3500);
        assert.equal((await request('/api/logout', { method: 'POST', cookie: a.cookie })).status, 200);
        assert.equal((await request('/api/me', { cookie: a.cookie })).status, 401);
        const login = await request('/api/login', { method: 'POST', body: { email: 'owner@example.test', password } });
        assert.equal(login.status, 200);
        assert.notEqual(login.cookie, a.cookie);
        const rotation = await request('/api/login', { method: 'POST', cookie: login.cookie, body: { email: 'owner@example.test', password } });
        assert.equal(rotation.status, 200);
        assert.equal((await request('/api/me', { cookie: login.cookie })).status, 401);
        let limited;
        for (let i = 0; i < 13; i++)
            limited = await request('/api/login', { method: 'POST', body: { email: 'rate@example.test', password: 'incorrect password' } });
        assert.equal(limited.status, 429);
    }
    finally {
        if (app)
            await stop(app);
        rmSync(dir, { recursive: true, force: true });
    }
});
