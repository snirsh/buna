# Mutually available lesson slots

The user requested primary-calendar agreement for the owner address (set in OWNER_EMAIL) and the teacher address (set in vercel env TEACHER_EMAIL) and approved Calendar invitations for confirmed new bookings on 2 November 2026.

## Runtime and ownership

Calendar remains the single scheduling module. Routes pass the authenticated actor and session into OAuth. Calendar selects the configured account, token key, scope and callback destination; browser parameters cannot select an account. Owner event listing, lesson import and event creation remain owner-only.

```ts
calendar.begin({ actor, session }): Promise<string>
calendar.callback({ actor, session, state, code }): Promise<void>
calendar.status(): Promise<CalendarStatus>
calendar.slots(date, duration): Promise<number[]>
calendar.book({ date, start, duration, requestId }): Promise<Workspace>
```

The owner keeps the current encrypted google-refresh value and existing event/list scopes. Teacher authorization requests openid, email and calendar.freebusy only. A separate email-qualified encrypted token identifies the configured teacher. Private teacherBusy returns validated intervals; no teacher event-list capability is introduced. Availability excludes the union of owner blockers and teacher busy intervals. Owner OOO remains available. Google-reported teacher busy time blocks.

OAuth state gains nullable target and expected_email columns. New states bind both values to the initiating app actor and session. Callbacks validate every binding and the verified Google account before writing credentials. Legacy unfinished four-column states are rejected, while existing refresh tokens remain unchanged. Backup and migration scripts already insert named columns from each record, so old rows remain importable. Malformed stored ciphertext appears disconnected and cannot authorize booking.

FreeBusy must explicitly return the requested teacher calendar, complete time coverage, an errors-free busy array and valid ordered timestamps. Missing, malformed, failed or partial responses stop scheduling. Both calendars are checked again under the existing booking lock. Recovery of an already-created deterministic owner event occurs before checking current availability. New inserts add exactly the configured teacher attendee and use sendUpdates=all. Existing imported bookings are not changed or reinvited. Google controls notification delivery and guest acceptance. Independent Google clients can still add conflicts after the final check.

## Synthesis

Two independent candidates compared a credential helper with JSON state envelopes against one Calendar module with explicit OAuth columns. The cross-judge recommended the latter. Chosen base: the existing deep Calendar interface with explicit nullable OAuth bindings. Grafts: strict identity/state validation, preflight teacher capability before replacing credentials, teacher connection inside Lessons, and tests proving owner-only sync. Rejected: a general multi-account event client, a second event insertion, manual cross-account ACL sharing, and an extra credential class for two fixed capabilities.

The architect/how/arena skills requested model aliases unavailable in this harness. Independent candidates and the cross-judge used the inherited available model; no cross-family review is claimed. Their private working artifacts are under ignored data/.

## Verification

Exercise real HTTP sessions and PGlite with simulated Google responses. Cover independent OAuth credentials, wrong identities/sessions, expiry/replay, old state migration, exact scopes, partial FreeBusy errors, overlap boundaries, stale slot recheck, invitation recipient and sendUpdates, cross-instance locking, uncertain insert recovery, and owner-only sync. Do not create a real test lesson or send a test invitation.

Google references: [availability scope](https://developers.google.com/workspace/calendar/api/auth), [FreeBusy query](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query), [event invitations](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert).
