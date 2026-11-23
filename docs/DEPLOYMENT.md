# Deploy Bună on Vercel

Source repository: https://github.com/snirsh/buna. It is private. The user selected their existing Vercel account for the frontend and API. Vercel authorization is complete. Production is live in Snir’s Hobby workspace. The canonical address is https://buna.snirsh.codes, and https://buna-chi.vercel.app still serves the same deployment as an alias. Neon resource `buna-db` uses the `free_v3` plan in Frankfurt and is connected only to production. GitHub pushes to `main` trigger deployment. Metadata is recorded in deployment.json; HTTP checks are in production-verification.json.

## Architecture

Vercel serves the Vite build and routes `/api/*` to `api/index.ts`. The API uses PostgreSQL for learning data, accounts, sessions, OAuth state, encrypted Google credentials, rate limits and booking requests. Production requires `DATABASE_URL` and never stores shared data on a function's temporary filesystem.

Neon through Vercel Marketplace is provisioned on its free plan. No paid service was purchased. PGlite provides a local PostgreSQL engine for development and tests. The earlier SQLite implementation remains in Git history, and a migration script preserves existing local data.

References: [Vercel storage integrations](https://vercel.com/docs/marketplace-storage), [Node runtimes](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables).

## Provision and deploy

1. Complete Vercel CLI sign-in, then verify the authenticated username and available teams. Use Snir's personal/default scope unless a different scope is selected explicitly.
2. Create and link a Vercel project named `buna`. Connect it to the private GitHub repository. Keep automatic deployment disconnected until production secrets and the database are configured.
3. Add the Neon Marketplace integration, choose an appropriate confirmed free plan, and connect it to the **production** environment. Do not share the production database with preview deployments by default. The integration supplies `DATABASE_URL`.
4. Set production environment variables:

| Variable | Value |
| --- | --- |
| `OWNER_EMAIL` | `owner@example.com` |
| `TEACHER_EMAIL` | `set-in-vercel-env-TEACHER_EMAIL` |
| `TOKEN_ENCRYPTION_KEY` | 32 random bytes encoded as base64, held as a secret |
| `APP_ORIGIN` | The canonical HTTPS production origin, `https://buna.snirsh.codes` |
| `APP_ALLOWED_ORIGINS` | Optional comma-separated extra origins allowed to send mutations, such as `https://buna-chi.vercel.app` |
| `GOOGLE_CLIENT_ID` | Google web OAuth client, when registered |
| `GOOGLE_CLIENT_SECRET` | Google web OAuth secret, when registered |

The API can derive its canonical origin from Vercel's trusted `VERCEL_PROJECT_PRODUCTION_URL` before an explicit `APP_ORIGIN` is configured. It never trusts the request Host header or a preview deployment URL for account links. Production cookies are Secure, HttpOnly and host-only, so each host keeps its own session.

Every generated link uses `APP_ORIGIN`: claim and invitation links, lesson and review links, the Google Calendar `redirect_uri` and post-callback redirects. The password-reset link is the exception: it uses the origin the request came from when that origin is allow-listed, because sessions are host-only. So remove an origin from `APP_ALLOWED_ORIGINS` before you give up its hostname. A mutation (any method other than GET or HEAD) needs an `Origin` header that exactly matches `APP_ORIGIN` or an entry in `APP_ALLOWED_ORIGINS`. Every other request is rejected with 403, including one with a missing Origin, an unknown host or a preview deployment URL. Each `APP_ALLOWED_ORIGINS` entry follows the `APP_ORIGIN` rules: a bare origin without path, query, fragment or credentials, using HTTPS in production. A wildcard or invalid entry stops the server at startup with an error that names the variable. The allow-list comes only from these two variables, never from the Host header, `X-Forwarded-Host` or `VERCEL_URL`.

To move the canonical origin, first add the new callback URI in Google Cloud (see GOOGLE-SETUP.md). Then set `APP_ORIGIN=https://buna.snirsh.codes` and `APP_ALLOWED_ORIGINS=https://buna-chi.vercel.app`, and redeploy.

5. Pull production variables into an ignored private environment file when running migration or account bootstrap from this Mac. Never replace the local `.env` accidentally or print database URLs and keys.
6. Run `npm run verify`, commit the exact source, push it to GitHub, and deploy that source with `vercel --prod`. `vercel.json` runs verification before building the deployment. The lockfile must use public npm tarball URLs; `scripts/verify-registry.mjs` rejects private registry hosts. The first build exposed work mirror URLs and the corrected lockfile deployed successfully.
7. Confirm the deployment status, actual HTTPS domain, `/api/health`, anonymous `/api/state` returning 401, and API routing. Verify the deployment commit matches GitHub `main`.
8. Bootstrap the owner account against the production database and canonical origin, then open the private claim link to choose Snir's password. Create Teacher's account invitation at the same origin after owner sign-in. Share the link privately. Bună sends no email.
9. Connect Vercel's Git integration so future pushes to `main` deploy automatically. Confirm that connection rather than assuming a CLI deployment created it.

The local Vercel device URL is short-lived. If it expires, run `vercel login` again. Never put Vercel access tokens in source, shell arguments, or the application environment.

## Existing local data

Stop the old SQLite server before migration. Keep `data/buna.sqlite` and its backups. Set `DATABASE_PATH=./data/postgres` for a local PostgreSQL target, or supply the remote `DATABASE_URL` for a cloud target. Keep the existing `TOKEN_ENCRYPTION_KEY` when migrating encrypted Google credentials.

Run `npm run migrate:sqlite`. The script first creates a consistent backup of the SQLite database, copies account and learning records transactionally, and refuses a destination that already contains user data or has already been migrated. It retains the original file. Do not run an owner bootstrap before this migration if you intend to migrate old accounts.

Browser-only learning data from the original prototype still needs its separate JSON export/import. Repository and database migration cannot read another browser origin's localStorage.

## Google Calendar

1. Create or select an appropriate Google Cloud project and enable Google Calendar API.
2. Configure OAuth consent for Snir's `owner@example.com` account. Only Snir authorizes the work calendar; Teacher never needs work access. work administrators may need to permit the requested scopes.
3. Create a **Web application** OAuth client. Add the verified production URI `https://ACTUAL_PRODUCTION_HOST/api/calendar/callback`. Optionally add `http://127.0.0.1:3000/api/calendar/callback` for local testing.
4. Store the client ID and secret in Vercel production variables and redeploy. Sign in as Snir, choose **Connect Google Calendar** in Settings, complete consent, then sync.
5. Confirm both Romanian Lesson and Romanian studies records and the discovered vacations calendar. Own OOO remains available; real meetings block their times.

Owner scopes remain `openid`, `email`, `calendar.events`, and `calendar.calendarlist.readonly`. Teacher consent requests only `openid`, `email`, and `calendar.freebusy`. Declare the additional freebusy scope in Google Cloud Data Access. Teacher signs into her own Bună account, opens Lessons and chooses Connect my calendar. Google must verify her configured email. Booking stays unavailable until both credentials work. Each booking rechecks the teacher primary calendar through FreeBusy, fails closed on incomplete responses, and sends Teacher a Calendar invitation using `sendUpdates=all`. Existing bookings are not backfilled. Owner sync remains independent of teacher consent. The events scope is broader than lesson-only writes, so the server confines writes to its primary-calendar lesson booking operation. Refresh tokens stay encrypted in PostgreSQL; the encryption key remains in Vercel secrets. External testing consent configurations can expire refresh tokens, so confirm the project's publishing state and work policy before relying on continuous use.

References: [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [event listing](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [event creation](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert).

## Verification gates

- Anonymous requests cannot retrieve learning data; public HTML contains no imported lesson IDs or timestamps.
- Separate student and teacher sessions share a word and personal connection across reloads and independent server instances.
- Teacher access can connect only the configured teacher Google account and cannot retrieve work meeting details.
- Stale edits return conflicts with an exportable pending draft.
- Cross-instance booking attempts serialize through PostgreSQL. Uncertain Google outcomes retain their request IDs and reconcile before another insert.
- Failed Google requests prevent booking. After explicit approval of a test booking, confirm exactly one actual calendar event appears and sync handles its later removal.

PGlite tests prove SQL behavior locally. They do not prove the real Neon network, Vercel deployment routing or real Google consent. Those require deployment checks. Browser access is available. Sign-out was verified in an isolated browser workspace, and the public information pages were reviewed at desktop and mobile sizes. A real Google Calendar test booking has not been created.

## Backup and recovery

For local PGlite, stop the app server before running bootstrap, backup or migration commands; do not open the same local database from two processes. Production PostgreSQL supports concurrent connections.

Run `npm run backup` with the intended database environment. It writes a private JSON snapshot under `data/backups` in one repeatable-read transaction. The backup contains personal data, password hashes, hashed sessions and encrypted Google credentials. Retain the encryption key separately. Use the database provider's managed backup and restore tools for production point-in-time recovery; do not describe the JSON export as a tested full restore procedure.

Run the owner bootstrap against the production database to recover Snir's account. A fresh invitation to Teacher's configured email can reset her password. Claiming a replacement link revokes the account's sessions. Links expire after seven days and are one-use bearer secrets, not independent proof of email ownership.

## Current verified state

The production site, API health, anonymous-data denial, strict Origin checks and static security headers pass real HTTPS checks. Real Neon checks also verified cross-connection advisory locking, authenticated student/teacher sessions in a temporary schema, shared word connections, stale-write rejection and persistence across independent connections. That test schema was removed afterward. The migrated production learning state matches the preserved local backup.

Private account setup links for Snir and Teacher are stored separately under ignored `data/`. They have not been emailed. Google Calendar OAuth is connected to the owner and vacations calendars. Live sync verified seven lessons and a real availability query. Google OAuth is published In production. The owner reconnected after publishing; live token refresh, lesson sync and availability calls succeeded. See GOOGLE-SETUP.md. Teacher has not yet been verified as having claimed her invitation.

The successful Vercel build passed all 24 tests and the normal strict TypeScript check. Vercel’s separate function transpilation emitted type-library lookup diagnostics for node and vite/client, then completed; the resulting function passed real HTTPS health, authentication and Origin checks. Those isolated transpilation diagnostics remain a tooling issue to investigate separately. They are not counted as a clean function-typecheck pass.

## Reviewed rescheduling and proposal email

A new `reschedule_proposals` table has immutable schedules/recipient, lifecycle state and one mail-attempt state. It is included in private backups/imports, with old backups defaulting it empty. Back up production before deploying migrations. Only owner-organized upcoming Romanian event instances may be proposed. One open suggestion per source event prevents conflicting negotiations. Opening a review URL is read-only and requires authentication; only the opposite participant can approve. Same-event conditional PATCH retains Calendar metadata and guests, adds Teacher if needed, and sends guest updates. Google marker recovery prevents a repeated update after lost responses. A committed applying claim prevents process crashes from making an in-flight change cancellable.

Gmail sending is a separate owner consent using gmail.send. No provider key or domain is needed. Enable Gmail API, declare the scope, then have Snir authorize through Settings. Emails use the server-rendered yellow/charcoal HTML template and a plain-text alternative. Pending proposals can be previewed, copied or explicitly emailed. A mail failure never removes the proposal. Unknown Gmail outcomes are not auto-retried. Verification must use the disposable teacher preview and mocked Google boundaries, never real messages or reschedules.

## Cancellation with a note

Cancellation adds `lesson_cancellations` to schema, backups and imports. Old backups default it empty. A required note and expected displayed schedule are bound to a durable UUID request before Google writes. Conditional same-event DELETE uses If-Match/sendUpdates=all; retries reconcile missing/cancelled events before any second delete. Applying cancellation and move claims are mutually exclusive. History retains the reason, original schedule and latest available lesson notes, while the active workspace removes that lesson. A restored event is active again and may receive a fresh cancellation request; old completed requests never remove it again.

Gmail sends the saved note to the fixed other participant only after cancellation is confirmed. Its separately committed attempt cannot repeat after an unknown outcome. The existing Calendar and send-only Gmail grants suffice; no new consent or provider is needed. Review locks retain uncertain outcomes for recovery rather than allowing contradictory actions.

The current lesson interval is explicitly agreed time during rescheduling. Teacher busy time outside it and other owner meetings still block; new bookings do not receive this credit. This supersedes the former conservative self-conflict restriction.

## Add links to existing calendar lessons

New Bună bookings include a Google Meet conference and a link to manage the lesson. When a shared lesson room is configured, bookings copy that room’s full conference details, including Google’s signature when supplied, instead of generating a new conference. For lessons created directly in Google Calendar, run:

```sh
node --env-file=.env.vercel.production scripts/prepare-calendar-lessons.ts
```

The command updates upcoming Romanian lessons organized by the owner within 180 days. It keeps existing descriptions, times, guests, and conferences. Google sends event updates to existing guests. Run the command again if its output reports pending conferences or a request fails. Completed updates are detected before another write, so a retry does not send the same update again.

Links require Bună sign-in and retain the existing role checks. Opening a link does not change or cancel the lesson. Metadata changes can make an older pending reschedule proposal stale. Create a fresh proposal in that case.

### Shared lesson Meet room

Set the source lesson’s Video call options to Open and turn its waiting room off in Google Calendar. Then configure that room for the owner and teacher and update existing upcoming lessons:

```sh
node --env-file=.env.vercel.production scripts/prepare-calendar-lessons.ts --meet-source EVENT_ID
```

The source must be an owner-organized Romanian lesson with the configured teacher invited and a completed Google Meet conference. Bună stores an encrypted copy of the conference details for this owner/teacher pair. Newly approved bookings reuse it even after the source event passes or is removed. Other calendar meetings keep their own conferences. This command replaces existing lesson conferences within the maintenance window, preserves lesson times and notes, and sends Calendar updates to attendees. Re-running it skips completed updates. Lessons created outside Bună need the maintenance command run again. A new owner/teacher pair needs its own room configured.

This copies the room; it does not change Google Meet access settings. Verify those settings in Calendar before selecting the source. [Google’s conference-copying documentation](https://developers.google.com/workspace/calendar/api/guides/create-events).
