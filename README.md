# BookBooth

A local web application for independent business owners to create an account and manage their business profile, weekly availability, and services.

## Start on Windows

Double-click `Start-BookBooth.cmd`, keep its terminal open, and visit **http://localhost:3000**. The launcher uses Node.js from your PATH, or the bundled Codex Node runtime on this computer.

Alternatively, with **Node.js 24 or newer**, open a terminal in this folder and run:

```text
node server.mjs
```

No dependency installation is needed. Do not open `account.html` directly: accounts require the server.

To stop, press Ctrl+C in the server terminal. To use another port in PowerShell:

```powershell
$env:PORT = '3001'
node server.mjs
```

Then visit http://localhost:3001. Use the same hostname consistently; localhost and 127.0.0.1 have separate browser cookies.

## Use

1. Click **Get started** and register your name, business name/type, email, and a password of at least 12 characters.
2. Add your contact details, website, description, and time zone.
3. Review the initial Monday–Friday 9 AM–5 PM availability. Set days off or add up to four non-overlapping periods per day. Split periods leave room for breaks. Split overnight shifts across two days.
4. Add services with a duration of 5–480 minutes and a CAD price.
5. Click **Save changes**. Your details remain available after logout and server restarts.

The account email is the login identifier and cannot be edited in this version. Each account represents one owner and one business. Default hours are initial values, not an indication that any appointments exist. The homepage calendar is illustrative; the owner workspace calendar shows real saved appointments.

## Files and data

- `BookBooth.html`, `BookBooth.css`: homepage.
- `account.html`, `account.css`, `account.js`: registration, login, and dashboard.
- `server.mjs`: HTTP server, authentication, validation, and SQLite storage.
- `.data/bookbooth.sqlite`: private local database, created on first launch and excluded from Git.
- `tests/account.test.mjs`: integration checks with an isolated temporary database.

Keep the `.data` folder when updating the app. Stop the server before copying that folder for a backup. The database contains business details and password hashes; it is not encrypted at rest. Development tests never use this live database. `BOOKBOOTH_DATA_DIR` can select a separate database folder for development.

## Authentication and scope

Passwords are salted and hashed using scrypt. Opaque sessions are stored as hashes server-side and use HttpOnly, SameSite=Strict cookies with a seven-day expiry. Logging out revokes the current session. Server-side validation, parameterized queries, request size limits, login throttling, host and origin checks, and a content security policy are included. API responses never expose password hashes or session tokens.

This is a local development application: the server listens only on 127.0.0.1 and permits localhost hosts. It is not deployed for public access. Public deployment would need HTTPS, production host/origin configuration, Secure cookies, durable backed-up storage, and deployment-appropriate rate limiting. Email verification and password recovery are not implemented.

Guest appointment booking and the owner calendar are included. Online payments, notifications, staff accounts, and date-specific time-off exceptions are not included. All payments are made in person.

## Test

```text
node --test tests/account.test.mjs
```

Tests cover registration, duplicate emails, rejected passwords, login failure, authenticated updates, account isolation, split shifts, invalid availability/prices/time zones, database persistence, logout, session rotation, rate limiting, and blocked access to private files. Browser checks also cover registration, saving business settings, reloading, logout, and login.

## Guest bookings and the live calendar

Owners: sign in, add your services and weekly hours, then turn on **Accept guest bookings** and click **Save changes**. The workspace shows your booking link. Turning bookings off hides your listing and stops new bookings without removing existing appointments.

Clients: choose **Book an appointment** on the homepage (or use the business booking link), pick a service and date, select an available time, and enter a name, email, phone number, and optional note. No account or payment information is required. The confirmation shows the amount due **in person** and a booking reference. Email/SMS confirmations are not sent; clients should save the reference and contact the business for changes.

The owner workspace includes **Your appointments**, with week navigation, day selection, client details, and cancellation. Refresh the calendar to pick up new bookings; it also refreshes when you return to its browser tab. Cancelling an upcoming appointment releases its slot. Owners must notify clients themselves.

Scheduling rules:

- New bookings can be made for the next 90 days, with start times spaced 15 minutes apart from the start of each work period.
- The entire service must fit within a single work period. Breaks, days off, past times, and existing confirmed appointments are excluded.
- Appointments share one capacity per business: two different services cannot overlap.
- Dates and times use the business time zone. Ambiguous/nonexistent daylight-saving times and appointments crossing a clock change are not offered.
- Price, duration, service name, and time zone are copied into each booking. Later service edits do not rewrite existing appointments.
- Changing availability does not move or cancel existing bookings. Changing the business time zone is blocked while upcoming confirmed appointments exist.
- The booking is checked and inserted inside one SQLite transaction, so a stale slot cannot be double-booked. Retrying an unchanged submission uses the same request key to avoid duplicate bookings.

Enabling bookings publishes the business name, category, description, phone, address, website, and service menu. Login emails, owner names, and guest details are not returned by public business/slot APIs. Owner appointment APIs require a session and only return that owner's bookings.

New files: `booking.html`, `booking.css`, `booking.js` (guest booking); `owner-calendar.js` (owner calendar); `scheduling.mjs` (time-zone-aware slots); `tests/booking.test.mjs` (booking/migration tests). Existing databases upgrade automatically, retaining accounts, services, availability, and sessions. Bookings start disabled for existing businesses.

The server still runs locally. Booking links on localhost only work on this computer until the app is deployed with public hosting.

Run all tests:

```text
node --test tests/account.test.mjs tests/booking.test.mjs
```

