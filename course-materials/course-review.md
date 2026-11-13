# SOEN 287 review and handoff

The course brief, not this note, is the grading authority. Tested implementation and administrative submission are separate.

| Requirement | Where to check it |
| --- | --- |
| Public page, registration, login, protected dashboard | Homepage, /book, /account; server-side session lookup |
| Owner create/read/update/delete | Add, display, edit, remove services and availability periods; save and reload |
| Owner isolation | Server chooses owner from session. Tests use two separate owners. Public booking exposes only deliberately published business fields. |
| Dynamic DOM | Change a service/date to load slots; change weekly hours to update the dashboard summary. |
| Server validation and persistence | server.mjs validates profile, services, dates, and guest details before writing through store.mjs. JSON persists across restarts. |
| Semantic and responsive UI | Named sections, headings, labels, keyboard focus, phone media queries. Check desktop and phone layouts before the live demo. |
| Authentication | Salted password hashes, expiring cookie sessions, server-side logout. No production account credentials are supplied in code. |
| Quality | No framework debug mode. Test accounts are disposable fixtures. Private data, logs, dependencies, .env and generated folders are excluded from Git. |

## Evidence still needed from the student

- Team confirmed: Iran Reyes Gelinas, solo. The pair contribution statement does not apply.
- Confirm with your notes whether built-in HTTP routes, async/await and fetch, modules, crypto password hashing, and Intl time-zone conversion match what you learned. The brief expressly permits Node and sessions; it does not identify the libraries used in lecture.
- Team/topic registration, the templated proposal and pitch, and the November 12 milestone demo are separate checkpoints. These files cannot establish whether you submitted them.
- The Desktop repository had one visible commit at review time. Make real, focused commits as you review and improve the project. Do not backdate work or recreate a fictional development history.
- Verify instructor/TA access, submit the repository URL on Moodle, and create the final tag at the December 3 freeze. None of these actions has been done for you.
- Review the draft report and defense slides. Describe only work and decisions you can explain, and complete the contribution section if applicable.

## Rehearse the 8–10 minute defense

1. Register/sign in, add a service and split working hours, enable bookings, and open the public page in another browser window.
2. Book once as a guest. Inspect the real appointment on the owner calendar. Explain why the receipt says pay in person.
3. Edge case: keep the same slot selected in two guest windows, submit one, then submit the other. The second must return an availability error. Explain the overlap comparison using adjacent appointments.
4. Security: sign in as another owner and show that their calendar does not include the first owner's client. Explain how the session determines ownership. Do not display real client information.
5. Live change practice: change the 15-minute start interval in scheduling.mjs, restart, and explain which tests need updating. Revert the practice change afterward.
