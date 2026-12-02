import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfirmationSender } from '../email.mjs';

const booking = {
    id: 'abc123', guest_email: 'guest@example.test', guest_name: 'Guest',
    service_name: 'Haircut', duration: 30, price_cents: 3500,
    starts_at: Date.parse('2027-01-04T14:00:00Z'), timezone: 'America/Toronto'
};
const profile = { businessName: 'Test Cuts', phone: '5145550100', address: 'Test address' };

test('preview saves a private message without contacting the email service', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'bookbooth-email-'));
    try {
        const send = createConfirmationSender({ dataDir,
            createTransport: () => assert.fail('No Gmail connection in preview mode'),
            fetchEmail: () => assert.fail('No network in preview mode') });
        assert.equal(await send(booking, profile), 'preview');
        const text = readFileSync(path.join(dataDir, 'emails', 'abc123.txt'), 'utf8');
        assert.match(text, /guest@example.test/);
        assert.match(text, /America\/Toronto/);
        assert.match(text, /35\.00 CAD/);
        assert.match(text, /pay in person/);
        assert.match(text, /ABC123/);
    } finally {
        rmSync(dataDir, { recursive: true, force: true });
    }
});

test('Gmail sends from the configured account and uses a private app password', async () => {
    const env = { EMAIL_MODE: 'gmail', GMAIL_USER: 'sender@gmail.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop' };
    let settings, message;
    const send = createConfirmationSender({ env, createTransport: options => {
        settings = options;
        return { sendMail: async value => {
            message = value;
            return { accepted: ['guest@example.test'] };
        } };
    } });
    assert.equal(await send(booking, profile), 'sent');
    assert.equal(settings.host, 'smtp.gmail.com');
    assert.equal(settings.port, 465);
    assert.equal(settings.secure, true);
    assert.deepEqual(settings.auth, { user: 'sender@gmail.com', pass: 'abcdefghijklmnop' });
    assert.equal(message.from.address, 'sender@gmail.com');
    assert.deepEqual(message.to, ['guest@example.test']);
    assert.match(message.text, /ABC123/);
    assert.ok(!JSON.stringify(message).includes(settings.auth.pass));
});

test('Gmail rejects missing credentials and reports failed delivery', async () => {
    assert.throws(() => createConfirmationSender({ env: { EMAIL_MODE: 'gmail' } }), /GMAIL_APP_PASSWORD/);
    const env = { EMAIL_MODE: 'gmail', GMAIL_USER: 'sender@gmail.com', GMAIL_APP_PASSWORD: 'fake-app-password' };
    const rejected = createConfirmationSender({ env, createTransport: () => ({
        sendMail: async () => ({ accepted: [] })
    }) });
    await assert.rejects(rejected(booking, profile), /did not accept/);
    const offline = createConfirmationSender({ env, createTransport: () => ({
        sendMail: async () => { throw new Error('Simulated connection failure'); }
    }) });
    await assert.rejects(offline(booking, profile), /connection failure/);
});

test('email uses server credentials, booking recipient and a stable duplicate-prevention key', async () => {
    const env = { EMAIL_MODE: 'resend', RESEND_API_KEY: 'fake-test-key', EMAIL_FROM: 'BookBooth <sender@example.test>' };
    let options;
    const send = createConfirmationSender({ env, fetchEmail: async (url, request) => {
        assert.equal(url, 'https://api.resend.com/emails');
        options = request;
        return { ok: true };
    } });
    assert.equal(await send(booking, profile), 'sent');
    assert.equal(options.headers.Authorization, 'Bearer fake-test-key');
    assert.equal(options.headers['Idempotency-Key'], 'booking-abc123');
    assert.deepEqual(JSON.parse(options.body).to, ['guest@example.test']);
    assert.equal(JSON.parse(options.body).from, env.EMAIL_FROM);
    const failed = createConfirmationSender({ env, fetchEmail: async () => ({ ok: false }) });
    await assert.rejects(failed(booking, profile));
    assert.throws(() => createConfirmationSender({ env: { EMAIL_MODE: 'resend' } }), /RESEND_API_KEY/);
});
