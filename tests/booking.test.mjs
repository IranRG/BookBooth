import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { availableSlots, localInstant, localParts, addDays, validDate } from '../scheduling.mjs';
const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const hours = Object.fromEntries(days.map(d => [d, [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }]]));
const profile = {
    ownerName: 'Private Owner',
    businessName: 'Public Cuts',
    category: 'Barber',
    phone: '5145550100',
    address: 'Test address',
    website: '',
    bio: 'Our shop',
    timezone: 'America/Toronto'
};
async function start(dir, sendConfirmation) {
    const app = createApp({ dataDir: dir, sendConfirmation });
    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
    return app;
}
async function stop(app) {
    await new Promise(resolve => app.close(resolve));
}
function client(app) {
    const base = `http://127.0.0.1:${app.address().port}`;
    return async (url, method = 'GET', body, cookie) => {
        const res = await fetch(base + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' ? { Origin: base } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
    };
}
test('guest slots, atomic booking, private owner schedule, cancellations, and service snapshots', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bookbooth-booking-'));
    let emails = 0;
    const sender = async () => {
        emails++;
        // Allow another request to run while email delivery is in progress.
        await new Promise(resolve => setTimeout(resolve, 20));
        if (emails > 1) throw new Error('Simulated email failure');
        return 'sent';
    };
    let app = await start(dir, sender), request = client(app);
    try {
        const owner = await request('/api/register', 'POST', { email: 'private-owner@example.test', password: 'a long owner passphrase', profile });
        assert.equal(owner.status, 201);
        const second = await request('/api/register', 'POST', { email: 'other@example.test', password: 'another long passphrase', profile: { ...profile, businessName: 'Other' } });
        const slug = owner.data.bookingSlug, base = `/api/public/businesses/${slug}`;
        assert.equal((await request(base)).status, 404);
        assert.deepEqual((await request('/api/public/businesses')).data, []);
        const initial = {
            profile,
            hours,
            services: [{ name: 'Haircut', duration: 30, priceCents: 3500 }, { name: 'Full service', duration: 60, priceCents: 6000 }],
            bookingEnabled: true
        };
        const saved = await request('/api/business', 'PUT', initial, owner.cookie);
        assert.equal(saved.status, 200);
        const [service, longService] = saved.data.services;
        const info = (await request(base)).data;
        assert.equal(info.businessName, 'Public Cuts');
        assert.ok(!JSON.stringify(info).includes('Private Owner'));
        assert.ok(!JSON.stringify(info).includes('private-owner@example.test'));
        assert.equal(info.ownerName, undefined);
        const date = addDays(info.today, 2);
        let slots = (await request(`${base}/slots?service=${service.id}&date=${date}`)).data.slots;
        assert.ok(slots.length > 0);
        assert.ok(slots.every(s => s.time < '12:00' || s.time >= '13:00'));
        assert.ok(!slots.some(s => s.time === '11:45'));
        assert.ok(!slots.some(s => s.time === '16:45'));
        assert.equal((await request(`${base}/slots?service=${service.id}&date=2026-02-30`)).status, 400);
        assert.equal((await request(`${base}/slots?service=${service.id}&date=${addDays(info.today, -1)}`)).status, 400);
        assert.equal((await request(`${base}/slots?service=${service.id}&date=${addDays(info.today, 91)}`)).status, 400);
        const payload = {
            serviceId: service.id,
            serviceVersion: info.services[0].version,
            start: slots[0].start,
            guestName: 'Guest One',
            guestEmail: 'guest@example.test',
            guestPhone: '5145550123',
            notes: 'Short sides please',
            requestKey: 'request-key-aaaaaaaaaaaaaaaa'
        };
        const results = await Promise.all([request(`${base}/bookings`, 'POST', payload), request(`${base}/bookings`, 'POST', { ...payload, requestKey: 'request-key-bbbbbbbbbbbbbbbb' })]);
        assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
        const success = results.find(r => r.status === 201), successPayload = results[0].status === 201 ? payload : { ...payload, requestKey: 'request-key-bbbbbbbbbbbbbbbb' };
        assert.equal(success.data.payment, 'Pay in person');
        assert.equal(success.data.emailStatus, 'sent');
        assert.equal(success.data.priceCents, 3500);
        const replay = await request(`${base}/bookings`, 'POST', successPayload);
        assert.equal(replay.status, 200);
        assert.equal(replay.data.id, success.data.id);
        assert.equal(emails, 1, 'A repeated booking must not send a second email');
        assert.equal((await request(`${base}/bookings`, 'POST', { ...successPayload, guestName: 'Changed' })).status, 409);
        slots = (await request(`${base}/slots?service=${service.id}&date=${date}`)).data.slots;
        assert.ok(!slots.some(s => s.time === '09:00' || s.time === '09:15'));
        assert.ok(slots.some(s => s.time === '09:30'));
        const longSlots = (await request(`${base}/slots?service=${longService.id}&date=${date}`)).data.slots;
        assert.ok(!longSlots.some(s => s.time === '09:15'));
        assert.equal((await request(`/api/appointments?date=${date}`)).status, 401);
        const calendar = await request(`/api/appointments?date=${date}`, 'GET', undefined, owner.cookie);
        assert.equal(calendar.data.appointments.length, 1);
        assert.equal(calendar.data.appointments[0].guestEmail, 'guest@example.test');
        assert.equal((await request(`/api/appointments?date=${date}`, 'GET', undefined, second.cookie)).data.appointments.length, 0);
        assert.equal((await request(`/api/appointments/${success.data.id}/cancel`, 'POST', undefined, second.cookie)).status, 404);
        assert.equal((await request('/api/business', 'PUT', { ...initial, services: saved.data.services, profile: { ...profile, timezone: 'UTC' } }, owner.cookie)).status, 400);
        const changed = await request('/api/business', 'PUT', { ...initial, services: [{ ...service, name: 'New haircut', priceCents: 4000 }, longService] }, owner.cookie);
        assert.equal(changed.status, 200);
        assert.equal(changed.data.services[0].id, service.id);
        assert.equal((await request(`${base}/bookings`, 'POST', { ...payload, start: slots[0].start, requestKey: 'request-key-cccccccccccccccc' })).status, 409);
        assert.equal((await request(`/api/appointments?date=${date}`, 'GET', undefined, owner.cookie)).data.appointments[0].serviceName, 'Haircut');
        assert.equal((await request(`/api/appointments/${success.data.id}/cancel`, 'POST', undefined, owner.cookie)).status, 200);
        assert.ok((await request(`${base}/slots?service=${service.id}&date=${date}`)).data.slots.some(s => s.time === '09:00'));
        const info2 = (await request(base)).data;
        const rebook = await request(`${base}/bookings`, 'POST', { ...payload, serviceVersion: info2.services[0].version, requestKey: 'request-key-dddddddddddddddd' });
        assert.equal(rebook.status, 201);
        assert.equal(rebook.data.emailStatus, 'failed');
        assert.equal(emails, 2);
        assert.equal(rebook.data.priceCents, 4000);
        // A forged off-grid slot or empty contact information never creates a booking.
        assert.equal((await request(`${base}/bookings`, 'POST', {
            ...payload,
            serviceVersion: info2.services[0].version,
            start: payload.start.replace(':00.000', ':01.000'),
            requestKey: 'request-key-eeeeeeeeeeeeeeee'
        })).status, 409);
        assert.equal((await request(`${base}/bookings`, 'POST', { ...payload, guestEmail: 'not-email', requestKey: 'request-key-ffffffffffffffff' })).status, 400);
        await stop(app);
        app = null;
        app = await start(dir);
        request = client(app);
        assert.equal((await request(`/api/appointments?date=${date}`, 'GET', undefined, owner.cookie)).data.appointments.length, 2);
        const off = await request('/api/business', 'PUT', { ...initial, services: changed.data.services, bookingEnabled: false }, owner.cookie);
        assert.equal(off.status, 200);
        assert.equal((await request(base)).status, 404);
    }
    finally {
        if (app)
            await stop(app);
        rmSync(dir, { recursive: true, force: true });
    }
});
test('business time zones, real calendar dates, breaks, past times and daylight-saving transitions', () => {
    assert.equal(validDate('2026-02-30'), false);
    assert.equal(validDate('2028-02-29'), true);
    assert.equal(localInstant('2027-03-14', '02:30', 'America/Toronto'), null);
    assert.equal(localInstant('2027-11-07', '01:30', 'America/Toronto'), null);
    assert.equal(localParts(localInstant('2027-01-04', '09:00', 'America/Toronto'), 'America/Toronto').time, '09:00');
    const special = Object.fromEntries(days.map(d => [d, [{ start: '00:00', end: '04:00' }]]));
    const spring = availableSlots({
        date: '2027-03-14',
        zone: 'America/Toronto',
        hours: special,
        duration: 30,
        now: 0
    });
    assert.ok(spring.length > 0);
    assert.ok(!spring.some(s => s.time.startsWith('02:')));
    assert.ok(!spring.some(s => s.time === '01:45'));
    const fall = availableSlots({
        date: '2027-11-07',
        zone: 'America/Toronto',
        hours: special,
        duration: 30,
        now: 0
    });
    assert.ok(!fall.some(s => s.time.startsWith('01:')));
    const date = '2027-01-04', now = localInstant(date, '10:00', 'America/Toronto');
    const today = availableSlots({
        date,
        zone: 'America/Toronto',
        hours,
        duration: 30,
        now
    });
    assert.ok(today.every(s => Date.parse(s.start) > now));
    assert.ok(!today.some(s => s.time === '11:45'));
    const tokyo = availableSlots({
        date,
        zone: 'Asia/Tokyo',
        hours,
        duration: 60,
        now: 0
    });
    assert.equal(tokyo[0].start, '2027-01-04T00:00:00.000Z');
});
