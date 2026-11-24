# Connect Snir’s Google Calendar

Production callback URIs:

```
https://buna.snirsh.codes/api/calendar/callback
https://buna-chi.vercel.app/api/calendar/callback
```

Bună sends `APP_ORIGIN` + `/api/calendar/callback` as the `redirect_uri`. Before you switch `APP_ORIGIN` to `https://buna.snirsh.codes`, add `https://buna.snirsh.codes/api/calendar/callback` as an authorized redirect URI on the web OAuth client, and add `snirsh.codes` as an authorized domain in Google Branding. Keep the `buna-chi.vercel.app` URI and domain until no deployment uses that origin. If you switch first, Google rejects consent with `redirect_uri_mismatch`.

Snir authorizes his work calendar. Teacher separately authorizes availability access to set-in-vercel-env-TEACHER_EMAIL from Lessons in her own Bună account. She does not need work access.

1. Open [Google Cloud credentials](https://console.cloud.google.com/apis/credentials). Select the project that will own Bună’s OAuth client.
2. Enable Google Calendar API. Configure the OAuth consent screen for Snir’s work account. If work blocks the app, use the organization’s app approval process.
3. Create an OAuth client of type **Web application** and add the exact callback URIs above. A JavaScript origin is not required for this server OAuth flow.
4. Put the client ID and secret in the ignored local `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or enter them directly in Bună’s Vercel production environment variables. Keep the secret out of chat and Git. The deployment operator can transfer local values to Vercel without printing them.
5. Redeploy after configuring those values. Open Bună’s Settings as Snir, choose **Connect Google Calendar**, approve consent and sync the schedule.

For Snir, the server requests `openid`, `email`, `calendar.events` and `calendar.calendarlist.readonly`. Teacher’s flow requests only `openid`, `email` and `calendar.freebusy`. It verifies the Google account is `owner@example.com`, keeps its refresh token encrypted, and returns lesson availability without corporate meeting details. Existing lesson entries are already in the database as a snapshot; new booking stays disabled until both people complete consent.

See [Google’s web-server OAuth documentation](https://developers.google.com/identity/protocols/oauth2/web-server) for consent and publishing requirements.

## Current configuration

As of 2 November 2026, the personal Google Cloud project `GCP_PROJECT_ID` owns the Bună production web OAuth client. Calendar API is enabled, the owner scopes above are saved, and `owner@example.com` is the sole test user. Client credentials are stored in ignored local environment files and Vercel production secrets. Owner consent completed on 2 November 2026. A production-database check confirmed the encrypted Google connection and vacations calendar, successfully synced seven actual lessons, and returned 12 owner-only available 45-minute slots for 3 November before mutual-calendar scheduling was introduced. No new Calendar events were created during verification.

Google Audience was changed to External / In production on 2 November 2026 after the owner confirmed publication. The app remains unverified and is used as a personal application under Google’s personal-use exception and 100-user cap. The owner completed reconnection after publishing on 2 November 2026. Bună’s authenticated settings report connected and vacations calendar found; a subsequent server refresh, seven-lesson sync and live availability query succeeded. Refresh tokens can still expire or be revoked for reasons other than Testing mode.

## Production publishing preparation

Public homepage https://buna-chi.vercel.app/about.html and privacy notice https://buna-chi.vercel.app/privacy.html are live and saved in Google Branding. The authorized domain remains buna-chi.vercel.app. Publish app is enabled in Audience. The owner confirmed publishing and Google now reports In production. Post-publication owner reconnection completed and live Calendar calls succeeded. Publishing does not grant teacher access to corporate calendars or change Bună’s server-side owner restriction.

## Mutual-calendar scheduling

The additional `calendar.freebusy` scope was saved in Google Cloud Data Access on 2 November 2026. Production checks show the owner connection and vacations discovery remain intact. Teacher’s Bună account exists, but she has not yet connected her Google calendar. She must sign in, open Lessons, select Connect my calendar, and approve availability access for set-in-vercel-env-TEACHER_EMAIL. No shared calendar ACL or work access is required. Until then, new availability fails closed.

New user-confirmed bookings invite Teacher using the configured attendee and `sendUpdates=all`. Existing lessons are not retroactively modified. Verification used simulated Google responses and a separate disposable local preview; no live event or invitation was sent.

## Proposal emails through Gmail

The user selected Google sending because the app has no DNS-controlled domain for Resend. Gmail API was enabled and `https://www.googleapis.com/auth/gmail.send` declared in the existing project. Snir connects **Settings → Connect email sending** with owner@example.com. This OAuth flow stores a separate encrypted `google-mail-refresh:<owner-email>` token and never replaces Calendar credentials. Consent verifies the owner email and actual granted send scope. No inbox reading scope is requested.

Both participants can explicitly email their own active proposal to its fixed other participant. Bună sends through Snir’s account and sets Reply-To to the proposer. An email submission attempt is committed before provider I/O. Because Gmail has no send idempotency key, an uncertain attempt is not retried automatically. Provider acceptance is not a delivery receipt. Review links and the email-app fallback remain available without consent. Real sending requires the owner’s personal consent; do not send a test email or alter a real Calendar event during agent verification.

Password-reset mail uses the same connection and needs it connected. Without it, or when Google refuses the send, a reset request still answers neutrally and keeps no token.

Every POST to `/api/password/forgot` writes one line to the server log, so search Vercel logs for `password_reset_request`. The line reads `password_reset_request outcome=<outcome> [scope=…] [reason=…] [stage=…] [status=…] [code=…] [gmail_reason=…] [cleanup=…] [sender=…]`. The outcomes are `sent`, `no_match` (no account has that email), `rate_limited scope=ip` (the shared sign-in limit, answered 429), `rate_limited scope=email` (three requests per email in 15 minutes), `forbidden_origin` (no allowed `Origin` header, answered 403), `invalid_input`, `error reason=<error name>` (`unknown` when the name is not on a short list of known error classes), and `send_failed` with a `reason`: `not_configured` (no Google OAuth client), `no_mail_token` (email sending not connected, or its token cannot be decrypted), `token_refresh_failed` with Google's `status` and OAuth `code` (`invalid_grant` means reconnect), `gmail_error` with `status`, `code` and `gmail_reason`, `unconfirmed` (Gmail answered without a message id), `timed_out` or `network`. `timed_out` and `network` carry `stage=token` when they hit the OAuth refresh, before Gmail was asked, and `stage=send` once the Gmail send request was made. `send_failed` lines, and `error` lines after a reset link was made, end with `cleanup=deleted` when Gmail certainly did not take the mail, or `cleanup=kept` when it may have (`unconfirmed`, or `stage=send`). A kept link still works once and expires after 60 minutes as usual. `send_failed` and `error` go to stderr. A `code` or `gmail_reason` appears only when it is one of Google's documented values, so an unknown value is left out. `sender` is the masked sending account, such as `s***@gmail.com`. The line never carries the requested email, the reset token or link, or any credential.
