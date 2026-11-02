# Connect Snir’s Google Calendar

Production callback URI:

```
https://buna-chi.vercel.app/api/calendar/callback
```

Only Snir authorizes the calendar. Teacher signs in to Bună using her own account and does not need work access.

1. Open [Google Cloud credentials](https://console.cloud.google.com/apis/credentials). Select the project that will own Bună’s OAuth client.
2. Enable Google Calendar API. Configure the OAuth consent screen for Snir’s work account. If work blocks the app, use the organization’s app approval process.
3. Create an OAuth client of type **Web application** and add the exact callback URI above. A JavaScript origin is not required for this server OAuth flow.
4. Put the client ID and secret in the ignored local `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or enter them directly in Bună’s Vercel production environment variables. Keep the secret out of chat and Git. The deployment operator can transfer local values to Vercel without printing them.
5. Redeploy after configuring those values. Open Bună’s Settings as Snir, choose **Connect Google Calendar**, approve consent and sync the schedule.

The server requests `openid`, `email`, `calendar.events` and `calendar.calendarlist.readonly`. It verifies the Google account is `owner@example.com`, keeps its refresh token encrypted, and returns lesson availability without corporate meeting details. Existing lesson entries are already in the database as a snapshot; live booking stays disabled until consent succeeds.

See [Google’s web-server OAuth documentation](https://developers.google.com/identity/protocols/oauth2/web-server) for consent and publishing requirements.

## Current configuration

As of 2 November 2026, the personal Google Cloud project `GCP_PROJECT_ID` owns the Bună production web OAuth client. Calendar API is enabled, the four scopes above are saved, and `owner@example.com` is the sole test user. Client credentials are stored in ignored local environment files and Vercel production secrets. Owner consent completed on 2 November 2026. A production-database check confirmed the encrypted Google connection and vacations calendar, successfully synced seven actual lessons, and returned 12 available 45-minute slots for 3 November. No new Calendar events were created during verification.

Google Audience was changed to External / In production on 2 November 2026 after the owner confirmed publication. The app remains unverified and is used as a personal application under Google’s personal-use exception and 100-user cap. The owner completed reconnection after publishing on 2 November 2026. Bună’s authenticated settings report connected and vacations calendar found; a subsequent server refresh, seven-lesson sync and live availability query succeeded. Refresh tokens can still expire or be revoked for reasons other than Testing mode.

## Production publishing preparation

Public homepage https://buna-chi.vercel.app/about.html and privacy notice https://buna-chi.vercel.app/privacy.html are live and saved in Google Branding. The authorized domain remains buna-chi.vercel.app. Publish app is enabled in Audience. The owner confirmed publishing and Google now reports In production. Post-publication owner reconnection completed and live Calendar calls succeeded. Publishing does not grant teacher access to corporate calendars or change Bună’s server-side owner restriction.
