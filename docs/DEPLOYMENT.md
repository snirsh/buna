# Deploy Bună and connect both accounts

The app is prepared for one Node process with a persistent SQLite disk. Sites returned `sites_access_disabled` in this workspace. No hosting account is connected, no remote repository exists, and no production URL has been deployed.

## Deployment route

Render is a proposed host because it supports Docker and persistent disks. `render.yaml` declares a paid starter web service and a 1 GB persistent disk. Check current pricing in your account before provisioning. Nothing has been purchased. Render requires a Git source repository or a published container image; this local repository has neither. Keep a source remote private because its history contains personal lesson metadata and references.

References: [Render Docker](https://render.com/docs/docker), [persistent disks](https://render.com/docs/disks), [Blueprints](https://render.com/docs/blueprint-spec), [environment variables](https://render.com/docs/configure-environment-variables).

1. Connect your hosting account and choose a private source repository or container registry. The existing local Git repository can be uploaded after that destination is chosen.
2. Create the web service using `render.yaml`, or use any Docker host with HTTPS and a persistent `/data` volume. Set the health check to `/api/health`.
3. Set `APP_ORIGIN` to the actual HTTPS origin, without a path or trailing slash. Keep `OWNER_EMAIL=owner@example.com`. Set `TEACHER_EMAIL=set-in-vercel-env-TEACHER_EMAIL`; invitations to other addresses are rejected by the server.
4. Generate `TOKEN_ENCRYPTION_KEY` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Store it as a secret on the host. Never reuse the local example or commit a real key.
5. Set the Google credentials described below. The container supplies `PORT=3000`, `NODE_ENV=production` and `DATABASE_PATH=/data/buna.sqlite`.
6. Deploy, verify `/api/health`, and run `node scripts/bootstrap.ts` in the deployed service shell. Open the resulting private claim link to choose Snir's password.
7. Connect Google in Settings and sync. Create Teacher's invitation for the confirmed address `set-in-vercel-env-TEACHER_EMAIL`. Copy the link to her privately. The app does not send mail.

The Dockerfile has not been executed on this Mac because Docker is not installed. The same Node server and built frontend are tested locally. Keep a single service instance; SQLite and the booking queue are not designed for horizontal scaling.

## Google OAuth setup

1. Create or select an appropriate Google Cloud project and enable Google Calendar API.
2. Configure the OAuth consent screen. Snir authorizes the app as `owner@example.com`; Teacher never authorizes the corporate calendar. An internal work OAuth app can be sufficient for the calendar connection because only Snir needs that flow. work administrators may need to permit the app's requested scopes.
3. Create an OAuth client of type **Web application**. Set its authorized redirect URI to `https://YOUR_ACTUAL_ORIGIN/api/calendar/callback`. For local testing, separately add `http://127.0.0.1:3000/api/calendar/callback`.
4. Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the service's secrets. Restart the service after changing configuration.
5. In Bună, sign in as Snir, open Settings and choose **Connect Google Calendar**. Consent must return to the exact origin configured above. The server verifies the Google identity belongs to Snir before saving an encrypted refresh token.
6. Sync and confirm the seven existing lesson records. Check the discovered vacations-calendar status. Vacation entries do not remove availability under the agreed rule.

The app requests `openid`, `email`, `calendar.events`, and `calendar.calendarlist.readonly`. Google Calendar's events scope is broader than lesson-only writes; the server confines its writes to the primary calendar and its own booking operation. Do not copy credentials from Codex or put Google client secrets in Vite environment variables.

Offline OAuth can depend on the consent screen's publishing state and organizational policy. External testing configurations may expire refresh credentials. Confirm the Google project's appropriate publishing setup before relying on continuous use.

References: [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Calendar event listing](https://developers.google.com/workspace/calendar/api/v3/reference/events/list), [Calendar event creation](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert).

## Verification before regular use

- An anonymous request to `/api/state` returns 401 and the unauthenticated page contains no lesson snapshot.
- Snir signs in from one browser and Teacher from another. A newly captured word and connection appear in the other browser, survive a reload and survive a server restart.
- Teacher cannot open calendar authorization, create invitations, retrieve tokens or see work event names.
- Overlapping edits produce a conflict with an exportable pending draft.
- Google sync keeps exact existing times and recognizes both lesson titles.
- Native OOO and exact owner-organized OOO titles remain available while an overlapping real meeting blocks the affected slot.
- After explicit approval of a test booking, confirm exactly one event appears on Google and repeating its request does not duplicate it. Delete the test event in Google and sync.
- A failed Google request prevents booking instead of showing sample availability.

Live Google verification, container execution, authenticated browser checks, and production deployment remain open. The implementation test suite uses calendar fixtures and real local HTTP, not a real Google account.

## Backups and recovery

Run `npm run backup` on the server to write a consistent SQLite snapshot under `data/backups` or the persistent database directory's `backups` folder. Download those files to a private backup destination. Database backups include personal learning data, password hashes and encrypted Google credentials. Retain the encryption key separately in your password manager; losing it requires reconnecting Google.

To restore, stop the service, preserve its current database and WAL files, copy a verified backup to `DATABASE_PATH`, keep the same encryption key, and restart. Test restoration against a separate environment before replacing production data. There is no automatic backup schedule in this repository.

Run the bootstrap command in the service shell to recover Snir's account. A fresh teacher invitation to the same email can reset Teacher's password. Claiming a replacement link revokes that account's existing sessions. Invitation links expire after seven days and are one-use bearer secrets.

## Confirmed access details

Teacher will use `set-in-vercel-env-TEACHER_EMAIL`. The local private configuration has this address. Hosting will use an existing account, but the provider and project are still pending. No teacher invitation has been created or sent.
