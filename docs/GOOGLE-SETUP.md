# Connect Snir’s Google Calendar

Production callback URIs:

```
https://buna.snirsh.codes/api/calendar/callback
https://buna-chi.vercel.app/api/calendar/callback
```

Bună sends `APP_ORIGIN` + `/api/calendar/callback` as the `redirect_uri`. Before you switch `APP_ORIGIN` to `https://buna.snirsh.codes`, add `https://buna.snirsh.codes/api/calendar/callback` as an authorized redirect URI on the web OAuth client, and add `snirsh.codes` as an authorized domain in Google Branding. Keep the `buna-chi.vercel.app` URI and domain until no deployment uses that origin. If you switch first, Google rejects consent with `redirect_uri_mismatch`.

Snir authorizes his own calendar. The teacher separately authorizes availability access to her calendar (the address set in vercel env TEACHER_EMAIL) from Lessons in her own Bună account. She never needs access to the owner's Google account.

1. Open [Google Cloud credentials](https://console.cloud.google.com/apis/credentials). Select the project that will own Bună’s OAuth client.
2. Enable Google Calendar API. Configure the OAuth consent screen for the owner's Google account (the account set in OWNER_EMAIL). If the organization's admin policy, if any, blocks the app, use its app approval process.
3. Create an OAuth client of type **Web application** and add the exact callback URIs above. A JavaScript origin is not required for this server OAuth flow.
4. Put the client ID and secret in the ignored local `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or enter them directly in Bună’s Vercel production environment variables. Keep the secret out of chat and Git. The deployment operator can transfer local values to Vercel without printing them.
5. Redeploy after configuring those values. Open Bună’s Settings as Snir, choose **Connect Google Calendar**, approve consent and sync the schedule.

For Snir, the server requests `openid`, `email`, `calendar.events` and `calendar.calendarlist.readonly`. The teacher’s flow requests only `openid`, `email` and `calendar.freebusy`. It verifies the Google account is the account set in OWNER_EMAIL, keeps its refresh token encrypted, and returns lesson availability without work meeting details. New booking stays disabled until both people complete consent.

See [Google’s web-server OAuth documentation](https://developers.google.com/identity/protocols/oauth2/web-server) for consent and publishing requirements.

## Publishing

Add the public homepage (`/about.html`) and privacy notice (`/privacy.html`) in Google Branding, then publish the app in Audience. An unverified app can run as a personal application under Google’s personal-use exception and 100-user cap. Reconnect the owner account after publishing. Refresh tokens can still expire or be revoked for reasons other than Testing mode. Publishing does not grant teacher access to the owner's calendars or change Bună’s server-side owner restriction.

## Mutual-calendar scheduling

Save the additional `calendar.freebusy` scope in Google Cloud Data Access. The teacher must sign in, open Lessons, select Connect my calendar, and approve availability access for the address set in vercel env TEACHER_EMAIL. No shared calendar ACL or access to the owner's account is required. Until then, new availability fails closed.

New user-confirmed bookings invite the teacher using the configured attendee and `sendUpdates=all`. Existing lessons are not retroactively modified.

## Proposal emails through Gmail

Bună sends mail through Google because the app has no DNS-controlled domain for another provider. Enable Gmail API and declare `https://www.googleapis.com/auth/gmail.send` in the same project. Snir connects **Settings → Connect email sending** with the account set in OWNER_EMAIL. This OAuth flow stores a separate encrypted `google-mail-refresh:<owner-email>` token and never replaces Calendar credentials. Consent verifies the owner email and actual granted send scope. No inbox reading scope is requested.

Both participants can explicitly email their own active proposal to its fixed other participant. Bună sends through Snir’s account and sets Reply-To to the proposer. An email submission attempt is committed before provider I/O. Because Gmail has no send idempotency key, an uncertain attempt is not retried automatically. Provider acceptance is not a delivery receipt. Review links and the email-app fallback remain available without consent. Real sending requires the owner’s personal consent; do not send a test email or alter a real Calendar event during agent verification.

Password-reset mail uses the same connection and needs it connected. Without it, or when Google refuses the send, a reset request still answers neutrally and keeps no token.

Every POST to `/api/password/forgot` writes one line to the server log, so search Vercel logs for `password_reset_request`. The line reads `password_reset_request outcome=<outcome> [scope=…] [reason=…] [stage=…] [status=…] [code=…] [gmail_reason=…] [cleanup=…] [sender=…]`. The outcomes are `sent`, `no_match` (no account has that email), `rate_limited scope=ip` (the shared sign-in limit, answered 429), `rate_limited scope=email` (three requests per email in 15 minutes), `forbidden_origin` (no allowed `Origin` header, answered 403), `invalid_input`, `error reason=<error name>` (`unknown` when the name is not on a short list of known error classes), and `send_failed` with a `reason`: `not_configured` (no Google OAuth client, or `OWNER_EMAIL` unset), `no_mail_token` (email sending not connected, or its token cannot be decrypted), `token_refresh_failed` with Google's `status` and OAuth `code` (`invalid_grant` means reconnect), `gmail_error` with `status`, `code` and `gmail_reason`, `unconfirmed` (Gmail answered without a message id), `timed_out` or `network`. `timed_out` and `network` carry `stage=token` when they hit the OAuth refresh, before Gmail was asked, and `stage=send` once the Gmail send request was made. `send_failed` lines, and `error` lines after a reset link was made, end with `cleanup=deleted` when Gmail certainly did not take the mail, or `cleanup=kept` when it may have (`unconfirmed`, or `stage=send`). A kept link still works once and expires after 60 minutes as usual. `send_failed` and `error` go to stderr. A `code` or `gmail_reason` appears only when it is one of Google's documented values, so an unknown value is left out. `sender` is the masked sending account, such as `s***@gmail.com`, and is left out when `OWNER_EMAIL` is unset. The line never carries the requested email, the reset token or link, or any credential.
