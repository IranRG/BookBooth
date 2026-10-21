import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localParts, validDate, addDays, availableSlots } from './scheduling.mjs';

const scrypt = promisify(scryptCallback);
const root = path.dirname(fileURLToPath(import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DEFAULT_HOURS = Object.fromEntries(DAYS.map((day, i) => [day, i < 5 ? [{ start: '09:00', end: '17:00' }] : []]));
const FILES = new Map([
  ['/', ['BookBooth.html', 'text/html']], ['/BookBooth.html', ['BookBooth.html', 'text/html']],
  ['/BookBooth.css', ['BookBooth.css', 'text/css']], ['/account', ['account.html', 'text/html']],
  ['/account.html', ['account.html', 'text/html']], ['/account.css', ['account.css', 'text/css']],
  ['/account.js', ['account.js', 'text/javascript']],
  ['/book', ['booking.html', 'text/html']], ['/booking.html', ['booking.html', 'text/html']],
  ['/booking.js', ['booking.js', 'text/javascript']], ['/booking.css', ['booking.css', 'text/css']],
  ['/owner-calendar.js', ['owner-calendar.js', 'text/javascript']],
]);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function check(condition, message, status = 400) { if (!condition) throw new HttpError(status, message); }
function clean(value, label, max, required = false) {
  check(typeof value === 'string', `${label} must be text.`);
  const result = value.trim();
  check(result.length <= max && (!required || result.length > 0), `${label} ${required ? 'is required and ' : ''}must be at most ${max} characters.`);
  return result;
}
function emailValue(value) {
  const email = clean(value, 'Email', 254, true).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
  return email;
}
function timezoneValue(value) {
  const zone = clean(value, 'Time zone', 80, true);
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { throw new HttpError(400, 'Choose a valid time zone.'); }
  return zone;
}
function profileValue(input) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid business details.');
  const website = clean(input.website, 'Website', 300);
  if (website) { let url; try { url = new URL(website); } catch { throw new HttpError(400, 'Website must be a full http:// or https:// URL.'); } check(['http:', 'https:'].includes(url.protocol), 'Website must use http:// or https://.'); }
  return {
    ownerName: clean(input.ownerName, 'Your name', 100, true),
    businessName: clean(input.businessName, 'Business name', 120, true),
    category: clean(input.category, 'Business type', 80, true),
    phone: clean(input.phone, 'Phone', 40), address: clean(input.address, 'Address', 250),
    website, bio: clean(input.bio, 'Business description', 1200), timezone: timezoneValue(input.timezone),
  };
}
function hoursValue(input) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid availability.');
  const result = {};
  for (const day of DAYS) {
    const periods = input[day];
    check(Array.isArray(periods) && periods.length <= 4, `Choose up to four work periods for ${day}.`);
    result[day] = periods.map(period => {
      check(period && typeof period === 'object', 'Invalid time period.');
      const valid = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
      check(valid(period.start) && valid(period.end), `Use valid times for ${day}.`);
      check(period.start < period.end, `End time must be after start time on ${day}. Split overnight hours across two days.`);
      return { start: period.start, end: period.end };
    }).sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < result[day].length; i++) check(result[day][i].start >= result[day][i - 1].end, `Work periods cannot overlap on ${day}.`);
  }
  return result;
}
function servicesValue(input, existing = []) {
  check(Array.isArray(input) && input.length <= 30, 'Add up to 30 services.');
  const seen = new Set();
  return input.map(service => {
    check(service && typeof service === 'object', 'Invalid service.');
    const name = clean(service.name, 'Service name', 100, true);
    check(Number.isInteger(service.duration) && service.duration >= 5 && service.duration <= 480, 'Service duration must be a whole number between 5 and 480 minutes.');
    check(Number.isInteger(service.priceCents) && service.priceCents >= 0 && service.priceCents <= 1000000, 'Service price must be between $0 and $10,000.');
    const id = service.id || randomBytes(12).toString('hex');
    check(!service.id || existing.some(s => s.id === id), 'This service is no longer available. Reload your workspace.');
    check(!seen.has(id), 'A service cannot appear twice.'); seen.add(id);
    return { id, name, duration: service.duration, priceCents: service.priceCents };
  });
}
async function readJson(req) {
  check((req.headers['content-type'] || '').split(';')[0] === 'application/json', 'Send JSON data.', 415);
  const chunks = []; let length = 0;
  for await (const chunk of req) { length += chunk.length; check(length <= 32768, 'Request is too large.', 413); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new HttpError(400, 'Invalid JSON.'); }
}

export function createApp({ dataDir = path.join(root, '.data'), secureCookies = false } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'bookbooth.sqlite'));
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, salt TEXT NOT NULL, profile TEXT NOT NULL, hours TEXT NOT NULL, services TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), service_id TEXT NOT NULL,
      service_name TEXT NOT NULL, duration INTEGER NOT NULL, price_cents INTEGER NOT NULL,
      starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, timezone TEXT NOT NULL,
      guest_name TEXT NOT NULL, guest_email TEXT NOT NULL, guest_phone TEXT NOT NULL, notes TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'confirmed', request_key TEXT NOT NULL, request_fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL,
      UNIQUE(user_id, request_key));
    CREATE INDEX IF NOT EXISTS booking_schedule ON bookings(user_id, starts_at, ends_at);`);
  const columns = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!columns.includes('booking_slug')) db.exec('ALTER TABLE users ADD COLUMN booking_slug TEXT');
  if (!columns.includes('booking_enabled')) db.exec('ALTER TABLE users ADD COLUMN booking_enabled INTEGER NOT NULL DEFAULT 0');
  for (const owner of db.prepare('SELECT id, booking_slug, services FROM users').all()) {
    const services = JSON.parse(owner.services).map(s => ({ ...s, id: s.id || randomBytes(12).toString('hex') }));
    db.prepare('UPDATE users SET booking_slug = ?, services = ? WHERE id = ?').run(owner.booking_slug || randomBytes(12).toString('hex'), JSON.stringify(services), owner.id);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS booking_slug_unique ON users(booking_slug)');
  const limits = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, value] of limits) if (value.until <= now) limits.delete(key);
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  }, 60000).unref();
  const dummySalt = randomBytes(16).toString('hex');
  const cookieName = secureCookies ? '__Host-bookbooth' : 'bookbooth_session';
  const cookie = (token, age) => `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secureCookies ? '; Secure' : ''}`;
  function rateLimit(req, email) {
    // Bound both client requests and attempts against a single account; never trust forwarded IP headers.
    const now = Date.now();
    for (const [key, max] of [[`ip:${req.socket.remoteAddress}`, 40], [`email:${email}`, 12]]) {
      let entry = limits.get(key);
      if (!entry || entry.until <= now) { entry = { count: 0, until: now + 15 * 60000 }; limits.set(key, entry); }
      entry.count++;
      check(entry.count <= max, 'Too many account attempts. Try again in 15 minutes.', 429);
    }
  }
  function session(req) {
    const entry = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${cookieName}=`));
    if (!entry) return null;
    const token = entry.slice(cookieName.length + 1);
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    return db.prepare('SELECT users.*, sessions.token_hash FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?').get(hash(token), Date.now());
  }
  function publicUser(user) { return { email: user.email, profile: JSON.parse(user.profile), hours: JSON.parse(user.hours), services: JSON.parse(user.services), bookingSlug: user.booking_slug, bookingEnabled: Boolean(user.booking_enabled) }; }
  const serviceVersion = service => hash(JSON.stringify(service));
  function guestBusiness(owner) {
    const {businessName, category, phone, address, website, bio, timezone} = JSON.parse(owner.profile);
    const today = localParts(Date.now(), timezone).date;
    return {slug:owner.booking_slug, businessName, category, phone, address, website, bio, timezone, today, lastDate:addDays(today,90), services:JSON.parse(owner.services).map(s=>({...s,version:serviceVersion(s)}))};
  }
  function publishedOwner(slug) {
    const owner = db.prepare('SELECT * FROM users WHERE booking_slug = ? AND booking_enabled = 1').get(slug);
    check(owner, 'This business is not accepting online bookings right now.', 404); return owner;
  }
  function serviceFor(owner,id) { const service=JSON.parse(owner.services).find(s=>s.id===id); check(service,'This service is no longer offered. Choose another service.',409); return service; }
  function slotsFor(owner,service,date) {
    check(validDate(date),'Choose a valid date.');
    const zone=JSON.parse(owner.profile).timezone, today=localParts(Date.now(),zone).date;
    check(date>=today && date<=addDays(today,90),'Choose a date within the next 90 days.');
    const base=Date.parse(`${date}T00:00:00Z`);
    const bookings=db.prepare("SELECT starts_at, ends_at, status FROM bookings WHERE user_id=? AND status='confirmed' AND starts_at < ? AND ends_at > ?").all(owner.id,base+2*86400000,base-86400000);
    return availableSlots({date,zone,hours:JSON.parse(owner.hours),duration:service.duration,bookings});
  }
  function bookingView(b) { return {id:b.id,serviceName:b.service_name,duration:b.duration,priceCents:b.price_cents,currency:'CAD',start:new Date(b.starts_at).toISOString(),end:new Date(b.ends_at).toISOString(),timezone:b.timezone,guestName:b.guest_name,guestEmail:b.guest_email,guestPhone:b.guest_phone,notes:b.notes,status:b.status,payment:'Pay in person'}; }
  function newSession(res, userId) {
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hash(token), userId, Date.now() + SESSION_MS);
    res.setHeader('Set-Cookie', cookie(token, SESSION_MS / 1000));
  }
  function json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const host = req.headers.host;
      const actualPort = server.address()?.port;
      check(host === `localhost:${actualPort}` || host === `127.0.0.1:${actualPort}`, 'Unrecognized host.', 403);
      const url = new URL(req.url, `http://${host}`), pathname = url.pathname;
      if (pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(req.method)) check(req.headers.origin === `${secureCookies ? 'https' : 'http'}://${host}`, 'Request origin is not allowed.', 403);
        if (pathname === '/api/public/businesses' && req.method === 'GET') {
          return json(res,200,db.prepare('SELECT * FROM users WHERE booking_enabled=1 ORDER BY id DESC').all().map(guestBusiness));
        }
        const publicMatch = pathname.match(/^\/api\/public\/businesses\/([a-f0-9]{24})(?:\/(slots|bookings))?$/);
        if (publicMatch) {
          const [,slug,action] = publicMatch;
          if (req.method === 'GET' && !action) return json(res,200,guestBusiness(publishedOwner(slug)));
          if (req.method === 'GET' && action === 'slots') {
            const owner=publishedOwner(slug), service=serviceFor(owner,url.searchParams.get('service'));
            return json(res,200,{slots:slotsFor(owner,service,url.searchParams.get('date')),timezone:JSON.parse(owner.profile).timezone});
          }
          if (req.method === 'POST' && action === 'bookings') {
            const input=await readJson(req); check(input && typeof input==='object','Enter your booking details.');
            const key=clean(input.requestKey,'Booking request',80,true); check(/^[a-zA-Z0-9-]{20,80}$/.test(key),'Invalid booking request.');
            const guestName=clean(input.guestName,'Your name',100,true), guestEmail=emailValue(input.guestEmail), guestPhone=clean(input.guestPhone,'Phone number',40,true), notes=clean(input.notes || '','Notes',1000);
            check(/^[0-9]{7,15}$/.test(guestPhone.replace(/\D/g,'')),'Enter a phone number with 7 to 15 digits.');
            check(typeof input.start==='string' && Number.isFinite(Date.parse(input.start)),'Choose an available time.');
            const fingerprint=hash(JSON.stringify([input.serviceId,input.serviceVersion,input.start,guestName,guestEmail,guestPhone,notes]));
            const owner=publishedOwner(slug);
            const prior=db.prepare('SELECT * FROM bookings WHERE user_id=? AND request_key=?').get(owner.id,hash(key));
            if(prior) { check(prior.request_fingerprint===fingerprint,'This booking request has already been used.',409); return json(res,200,bookingView(prior)); }
            const rateKey=`booking:${req.socket.remoteAddress}`, now=Date.now(); let rate=limits.get(rateKey);
            if(!rate || rate.until<=now) {rate={count:0,until:now+3600000};limits.set(rateKey,rate);} check(++rate.count<=30,'Too many booking attempts. Please try again later.',429);
            // No awaits inside this transaction: refresh availability and insert as one operation.
            db.exec('BEGIN IMMEDIATE');
            let booked;
            try {
              const fresh=publishedOwner(slug), service=serviceFor(fresh,input.serviceId), zone=JSON.parse(fresh.profile).timezone;
              check(input.serviceVersion===serviceVersion(service),'This service has changed. Refresh the page to review its latest price and duration.',409);
              const start=Date.parse(input.start), date=localParts(start,zone).date;
              const selected=slotsFor(fresh,service,date).find(slot=>Date.parse(slot.start)===start);
              check(selected,'That time is no longer available. Please choose another slot.',409);
              const id=randomBytes(8).toString('hex');
              db.prepare('INSERT INTO bookings (id,user_id,service_id,service_name,duration,price_cents,starts_at,ends_at,timezone,guest_name,guest_email,guest_phone,notes,request_key,request_fingerprint,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,fresh.id,service.id,service.name,service.duration,service.priceCents,start,Date.parse(selected.end),zone,guestName,guestEmail,guestPhone,notes,hash(key),fingerprint,Date.now());
              booked=db.prepare('SELECT * FROM bookings WHERE id=?').get(id); db.exec('COMMIT');
            } catch(error) {db.exec('ROLLBACK');throw error;}
            return json(res,201,bookingView(booked));
          }
        }
        if (pathname === '/api/appointments' && req.method === 'GET') {
          const owner=session(req); check(owner,'Please log in to continue.',401);
          const zone=JSON.parse(owner.profile).timezone, date=url.searchParams.get('date') || localParts(Date.now(),zone).date;
          check(validDate(date),'Choose a valid calendar date.');
          const end=addDays(date,7), base=Date.parse(`${date}T00:00:00Z`);
          const bookings=db.prepare('SELECT * FROM bookings WHERE user_id=? AND starts_at>=? AND starts_at<? ORDER BY starts_at').all(owner.id,base-86400000,base+8*86400000).filter(b=>{const d=localParts(b.starts_at,zone).date;return d>=date && d<end;});
          return json(res,200,{date,timezone:zone,appointments:bookings.map(bookingView)});
        }
        const cancelMatch=pathname.match(/^\/api\/appointments\/([a-f0-9]{16})\/cancel$/);
        if(cancelMatch && req.method==='POST') {
          const owner=session(req); check(owner,'Please log in to continue.',401);
          const booking=db.prepare('SELECT * FROM bookings WHERE id=? AND user_id=?').get(cancelMatch[1],owner.id); check(booking,'Appointment not found.',404);
          check(booking.starts_at>Date.now(),'Past appointments cannot be cancelled.',409);
          db.prepare("UPDATE bookings SET status='cancelled' WHERE id=? AND user_id=?").run(booking.id,owner.id);
          return json(res,200,{ok:true});
        }
        if (pathname === '/api/me' && req.method === 'GET') {
          const user = session(req); check(user, 'Please log in to continue.', 401); return json(res, 200, publicUser(user));
        }
        if (['/api/register', '/api/login'].includes(pathname) && req.method === 'POST') {
          const input = await readJson(req);
          check(input && typeof input === 'object', 'Invalid account details.');
          const email = emailValue(input.email);
          rateLimit(req, email);
          check(typeof input.password === 'string' && input.password.length <= 128, 'Password must be at most 128 characters.');
          if (pathname === '/api/register') {
            check(input.password.length >= 12, 'Use a password with at least 12 characters.');
            const profile = profileValue(input.profile);
            const salt = randomBytes(16).toString('hex');
            const derived = (await scrypt(input.password, salt, 64)).toString('hex');
            let id;
            try {
              id = db.prepare('INSERT INTO users (email, password_hash, salt, profile, hours, services, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(email, derived, salt, JSON.stringify(profile), JSON.stringify(DEFAULT_HOURS), '[]', Date.now()).lastInsertRowid;
              db.prepare('UPDATE users SET booking_slug=? WHERE id=?').run(randomBytes(12).toString('hex'),id);
            } catch (error) {
              if (error.code === 'ERR_SQLITE_ERROR' && error.message.includes('UNIQUE')) throw new HttpError(409, 'An account with that email already exists. Please log in.');
              throw error;
            }
            newSession(res, id);
            return json(res, 201, publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)));
          }
          const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
          const derived = await scrypt(input.password, user?.salt || dummySalt, 64);
          check(user && timingSafeEqual(derived, Buffer.from(user.password_hash, 'hex')), 'Email or password is incorrect.', 401);
          const previous = session(req);
          if (previous) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(previous.token_hash);
          newSession(res, user.id); return json(res, 200, publicUser(user));
        }
        if (pathname === '/api/logout' && req.method === 'POST') {
          const user = session(req);
          if (user) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(user.token_hash);
          res.setHeader('Set-Cookie', cookie('', 0)); return json(res, 200, { ok: true });
        }
        if (pathname === '/api/business' && req.method === 'PUT') {
          const user = session(req); check(user, 'Please log in to continue.', 401);
          const input = await readJson(req); check(input && typeof input === 'object', 'Invalid business details.');
          const profile = profileValue(input.profile), hours = hoursValue(input.hours), services = servicesValue(input.services, JSON.parse(user.services));
          check(input.bookingEnabled === undefined || typeof input.bookingEnabled === 'boolean','Invalid booking setting.');
          if(profile.timezone!==JSON.parse(user.profile).timezone) check(!db.prepare("SELECT 1 FROM bookings WHERE user_id=? AND status='confirmed' AND ends_at>? LIMIT 1").get(user.id,Date.now()),'Your time zone cannot change while you have upcoming appointments.');
          const enabled=input.bookingEnabled === undefined ? user.booking_enabled : Number(input.bookingEnabled);
          check(!enabled || services.length>0,'Add at least one service before enabling guest bookings.');
          db.prepare('UPDATE users SET profile = ?, hours = ?, services = ?, booking_enabled = ? WHERE id = ?').run(JSON.stringify(profile), JSON.stringify(hours), JSON.stringify(services), enabled, user.id);
          return json(res, 200, publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)));
        }
        throw new HttpError(404, 'API endpoint not found.');
      }
      check(req.method === 'GET' || req.method === 'HEAD', 'Method not allowed.', 405);
      const file = FILES.get(pathname); check(file, 'Page not found.', 404);
      const body = readFileSync(path.join(root, file[0]));
      res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (!error.status) console.error('BookBooth request failed:', error.message);
      if (!res.headersSent) json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong. Please try again.' });
      else res.end();
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.on('close', () => { clearInterval(cleanup); db.close(); });
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const server = createApp({ dataDir: process.env.BOOKBOOTH_DATA_DIR || path.join(root, '.data') });
  server.listen(port, '127.0.0.1', () => console.log(`BookBooth is ready: http://localhost:${server.address().port}`));
}
