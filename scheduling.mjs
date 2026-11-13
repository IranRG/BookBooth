// Local calendar dates are interpreted in the business time zone, never the server's zone.
const formatters = new Map();
function formatter(zone) {
    if (!formatters.has(zone))
        formatters.set(zone, new Intl.DateTimeFormat('en-CA', {
            timeZone: zone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
        }));
    return formatters.get(zone);
}
export function localParts(timestamp, zone) {
    const parts = {};
    for (const part of formatter(zone).formatToParts(new Date(timestamp))) {
        parts[part.type] = part.value;
    }
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
export function validDate(date) {
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date;
}
export function addDays(date, days) {
    return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}
export function minutes(time) {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
}
export function clock(minute) {
    return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}
// A repeated or nonexistent wall-clock minute is not offered, avoiding ambiguous DST bookings.
export function localInstant(date, time, zone) {
    // Treat the clock reading as UTC temporarily so we can compare offsets.
    const wall = Date.parse(date + 'T' + time + ':00Z');
    const offsets = [];
    for (const hours of [-36, -12, 0, 12, 36]) {
        const sample = wall + hours * 3600000;
        const local = localParts(sample, zone);
        const offset = Date.parse(local.date + 'T' + local.time + ':00Z') - sample;
        if (!offsets.includes(offset)) offsets.push(offset);
    }

    // Around a clock change, two UTC times (or none) can match one local time.
    const matches = [];
    for (const offset of offsets) {
        const timestamp = wall - offset;
        const local = localParts(timestamp, zone);
        if (local.date === date && local.time === time) matches.push(timestamp);
    }
    return matches.length === 1 ? matches[0] : null;
}
export function availableSlots({ date, zone, hours, duration, bookings = [], now = Date.now() }) {
    const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)).toLowerCase();
    const slots = [];
    for (const period of hours[day] || []) {
        // Try starts 15 minutes apart. The full service must fit before this work period ends.
        for (let minute = minutes(period.start); minute + duration <= minutes(period.end); minute += 15) {
            const start = localInstant(date, clock(minute), zone);
            if (start === null || start <= now)
                continue;
            const end = start + duration * 60000, endLocal = localParts(end, zone);
            // Do not span a clock change: the displayed and actual duration must match.
            if (endLocal.date !== date || minutes(endLocal.time) !== minute + duration)
                continue;
            // A 9:00-9:30 visit blocks 9:15 but allows 9:30. Strict comparisons let appointments touch at the ends.
            if (bookings.some(b => b.starts_at < end && b.ends_at > start && b.status !== 'cancelled'))
                continue;
            slots.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString(), time: clock(minute) });
        }
    }
    return slots;
}
