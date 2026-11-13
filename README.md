# BookBooth

**Solo project by Iran Reyes Gelinas.**

BookBooth helps an independent barber or business owner set working hours and accept appointments. Guests choose an available service and time without creating an account. Payment takes place in person.

## Run it

Install Node.js 24 or newer. In the folder containing `server.mjs`, run:

```text
node server.mjs
```

Open http://localhost:3000. On Windows you can also double-click `Start-BookBooth.cmd`. Keep the terminal open while using the site, and press Ctrl+C to stop. No packages, external API keys, or database installation are needed.

## Try the main workflow

1. Register an owner account. In the dashboard add a 30-minute service, enter its CAD price, and set the hours for at least one day.
2. Enable **Accept guest bookings**, save, and open your booking link. Guests can also browse the directory at `/book`.
3. Choose a service and an available date/time, enter guest contact details, and confirm. Save the booking reference.
4. Return to **Your appointments**, choose that date and refresh. The card shows the service, guest, time, and in-person price. Cancelling an upcoming appointment releases the slot.
5. To try service CRUD, add a service, save, edit its duration, save, and then remove it and save again. Keep at least one service if guest bookings are enabled.

## How the parts fit together

| Part | Files | Responsibility |
| --- | --- | --- |
| Interface | BookBooth.html/.css; account.html/.css; booking.html/.css | Semantic HTML, labelled forms, responsive layout |
| Browser JavaScript | account.js; booking.js; owner-calendar.js | Edit hours and services, request slots, show totals and appointments using DOM elements |
| Node.js server | server.mjs | HTTP routes, input validation, cookie sessions and owner authorization |
| Scheduling | scheduling.mjs | Convert business-local times into real instants; check working periods and overlaps |
| File persistence | store.mjs | Read and save three arrays in a private JSON file |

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
