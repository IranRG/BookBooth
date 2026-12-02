# BookBooth

**Solo project by Iran Reyes Gelinas.**

BookBooth helps an independent barber or business owner set working hours and accept appointments. Guests choose an available service and time without creating an account. Payment takes place in person.

## Run it

Install Node.js 24 or newer. In the folder containing `server.mjs`, run:

```text
npm install
node server.mjs
```

Open http://localhost:3000. After installing dependencies, on Windows you can also double-click `Start-BookBooth.cmd`. Keep the terminal open while using the site, and press Ctrl+C to stop. Nodemailer is the only installed package; it handles Gmail sending. No database installation is needed.

## Try the main workflow

1. Register an owner account. In the dashboard add a 30-minute service, enter its CAD price, and set the hours for at least one day.
2. Enable **Accept guest bookings**, save, and open your booking link. Guests can also browse the directory at `/book`.
3. Choose a service and an available date/time, enter guest contact details, and confirm. Save the booking reference.
4. Return to **Your appointments**, choose that date and refresh. The card shows the service, guest, time, and in-person price. Cancelling an upcoming appointment releases the slot.
5. To try service CRUD, add a service, save, edit its duration, save, and then remove it and save again. Keep at least one service if guest bookings are enabled.

## Business reviews

Guests can open **Reviews · Leave a review** on a business booking page, choose 1–5 stars, and optionally add a comment (up to 1,000 characters). The directory and business page show the average and review count. The business page shows the latest 20 reviews; the average includes all reviews.

Reviews are stored in the JSON file's `reviews` array. Older data files are supported automatically. Comments are displayed as text, not HTML. Repeated requests with the same submission key do not add duplicate reviews. The server accepts at most 10 new reviews per hour per IP address. These are unverified guest reviews: they do not require an account or proof of a completed appointment, and the limit is not a guarantee against repeat reviewers.

## Booking confirmation emails

By default, new bookings save an email preview in `.data/emails/<booking-id>.txt`. No email is sent in preview mode. These files contain guest details and remain private and ignored by Git.

To send through your Gmail account (localhost works):

1. Enable 2-Step Verification on your Google account, then create an app password named BookBooth at https://myaccount.google.com/apppasswords. Google explains requirements and account restrictions at https://support.google.com/accounts/answer/185833/sign-in-with-app-passwords. Some school/work accounts do not allow app passwords.
2. Copy `.env.example` to `.env` next to `server.mjs` (or edit the existing `.env`). Keep this file private.
3. Set `EMAIL_MODE=gmail`, `GMAIL_USER` to your Gmail address, and `GMAIL_APP_PASSWORD` to the generated app password, not your normal Google password. Spaces in the app password are removed automatically. All business confirmations are sent from this one configured account.
4. Restart the server. Make a booking using your own email address to test delivery. Do not commit `.env` or paste your key into browser JavaScript.

`email.mjs` formats a plain-text confirmation. Nodemailer connects securely to Gmail and sends it to the booking guest. The `.env` file is loaded only when starting the server directly; automated tests use previews or fake senders, never real email. This email package is an additional backend concept beyond the original course examples. The original Resend option remains available with `EMAIL_MODE=resend`, `RESEND_API_KEY` and `EMAIL_FROM`.

The server reserves the appointment before contacting the email service. It records the email result separately, so delivery failure does not cancel the booking. A repeated booking request returns the original booking without sending another email. Resend also receives a duplicate-prevention key; Gmail relies on the server's saved booking check. An accepted email may still bounce or go to spam; the site does not track final delivery. Cancellation emails and automatic retries are not implemented. If the server stops during delivery, the email status may remain pending; the reservation stays saved.

## How the parts fit together

| Part | Files | Responsibility |
| --- | --- | --- |
| Interface | BookBooth.html/.css; account.html/.css; booking.html/.css | Semantic HTML, labelled forms, responsive layout |
| Browser JavaScript | account.js; booking.js; owner-calendar.js | Edit hours and services, request slots, show totals and appointments using DOM elements |
| Node.js server | server.mjs | HTTP routes, input validation, cookie sessions and owner authorization |
| Scheduling | scheduling.mjs | Convert business-local times into real instants; check working periods and overlaps |
| File persistence | store.mjs | Read and save users, sessions, bookings and reviews in a private JSON file |

The server creates `.data/bookbooth.json` on first launch. **users** stores the profile, weekly hours, service list, salt and password hash. **sessions** links a hashed random token to a user ID and expiry. **bookings** links an owner ID to a service snapshot, start/end timestamps, guest details and status. Prices are integer cents. The server exposes only allowlisted public files. Back up the private data folder while the server is stopped; never commit it.

## Why a slot can only be booked once

The browser shows suggested start times every 15 minutes. On confirmation the server finds the current service and checks the full duration against the saved working hours and confirmed bookings. Two appointments overlap when the existing start is before the proposed end **and** the existing end is after the proposed start. Adjacent appointments are allowed. A cancelled appointment no longer blocks the time.

This local MVP runs **one server process per data folder**. There is no asynchronous pause between the last slot check and the synchronous JSON save, so competing requests in that process cannot both reserve the slot. A temporary file is written first and then renamed to replace the previous complete file. Do not share this data folder between multiple servers.

## Test it

```text
npm test
```

The tests start local servers with disposable data folders. They check account isolation, saved data after restart, logout, invalid inputs, two requests for the same slot, cancellations, service price changes, and time-zone transitions. No real customer or account information is needed.

## Scope

Bookings are offered up to 90 days ahead in the business time zone. Split shifts and days off are supported. Ambiguous or missing local times during daylight-saving changes are not offered. A business has one appointment at a time. Existing bookings keep their original service name, duration and price.

This version runs on localhost, so links work on this computer. There is no online payment, notification delivery, password recovery, or multi-server hosting. Guest contact data is private to the relevant owner in the app, but the local data file is not encrypted at rest.
