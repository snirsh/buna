# Bună product contract

Bună is a private Romanian learning space for Snir and Teacher. The application now includes an authenticated Node server and PostgreSQL storage. Production hosting is live at https://buna-chi.vercel.app. On 2 November 2026, live Google Calendar consent and access were verified for the primary calendar and the configured vacations calendar, and seven lessons synced successfully. Google OAuth is published In production; the owner’s post-publication reconnection remains pending.

## Learning

Words have a Romanian spelling, meaning, optional example, and optional personal connection. A connection captures the first image, person, memory or association that comes to mind. It is separate from the meaning and can be shown as a practice hint. Teacher meaning checks survive connection-only edits and are invalidated when Snir changes spelling or meaning.

Snir drafts and submits homework. Teacher creates assignments and reviews submitted work. Both can record lesson notes and vocabulary. Practice progress belongs to Snir. The server enforces these roles. Changes persist in a shared database, and revision checks prevent silent overwrites.

## Scheduling

Aim for four or five lessons a week. Offer new bookings Sunday through Thursday, 08:00 to 14:30, in Asia/Jerusalem, with 45, 60 or 90 minute durations and 15-minute start increments. Existing calendar lessons retain their actual times even outside those preferences.

The work calendar belongs to owner@example.com. Native OOO and exact owner-organized OOO titles stay available. Actual meetings block their times. The VACATIONS_CALENDAR_TITLE calendar is discovered through the owner's authorized calendar list. Its vacation entries do not block because Snir allows his own OOO and colleagues' vacations are irrelevant.

Teacher sees lessons and available slots without work meeting details or Google tokens. Calendar authorization belongs only to Snir. Booking checks live conflicts and creates a Google lesson event, with durable request IDs for retry. No calendar invitations or email are automatically sent. Change and cancel bookings in Google Calendar, then sync. There is no background sync job.

## Access and data

Only an operator-created owner account and an invited teacher can sign in. One-use claim links are private bearer credentials, not independent proof of email ownership. Teacher does not need a work account. Seven calendar lessons were synced on 2 November 2026; the learning lists initially start empty. Import a JSON export to transfer personal data from the original prototype. Personal browser data stays on its original origin until explicitly imported.

## Remaining setup

Teacher’s confirmed email is set-in-vercel-env-TEACHER_EMAIL. The Vercel deployment and Neon database are provisioned. A teacher invitation exists, but account claiming has not been verified. Snir has completed live Google consent; Google OAuth is published In production; the owner’s post-publication reconnection remains pending. Public about and privacy pages are deployed at /about.html and /privacy.html. The private GitHub repository is snirsh/buna. Vercel hosts the application, with PostgreSQL for durable shared data and cross-instance booking locks. Vercel authorization and production provisioning are complete. See docs/DEPLOYMENT.md for deployment instructions.
