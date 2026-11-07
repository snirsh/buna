# Bună product contract

Bună is a private Romanian learning space for Snir and Teacher. The application now includes an authenticated Node server and PostgreSQL storage. Production hosting is live at https://buna-chi.vercel.app. On 2 November 2026, live Google Calendar consent and access were verified for the primary calendar and the configured vacations calendar, and seven lessons synced successfully. Google OAuth is published In production and post-publication owner reconnection is complete.

## Learning

Words have a Romanian spelling, meaning, optional example, and optional personal connection. A connection captures the first image, person, memory or association that comes to mind. It is separate from the meaning and can be shown as a practice hint. Teacher meaning checks survive connection-only edits and are invalidated when Snir changes spelling or meaning.

Snir drafts and submits homework. Teacher creates assignments and reviews submitted work. Both can record lesson notes and vocabulary. Practice progress belongs to Snir. The server enforces these roles. Changes persist in a shared database, and revision checks prevent silent overwrites.

## Written practice

Snir types a meaning in English or Hebrew and checks it before seeing the saved meaning and example. The checker accepts saved definitions, configured translations, and common formatting variants. It is a conservative matcher, not a general semantic model. Practice is a little forgiving. A small English or Hebrew typo counts as correct, and the feedback shows the saved spelling. Short words, pronouns, negations and plural changes still need an exact match. Reverse practice asks for Romanian spelling and offers ă, â, î, ș and ț buttons. A Romanian answer that is right except for accents, or has a small spelling slip, is Almost. The feedback marks the letters that differ. A wrong or almost first answer gets one more try before the answer is shown. A valid unmatched phrasing can be marked correct manually.

Each practice session shuffles the due words once. Reviewing remaining words creates a fresh shuffle, and the order stays stable while answering. Next word saves the review. Correct first answers without a hint use the existing Easy schedule. Correct answers with a connection hint, correct second tries and final Almost answers use Difficult. Wrong or revealed answers use Forgot and return today. Forgotten words come back once more, reshuffled, after the rest of the session. The session ends with a summary of each word's outcome. Checking alone does not change progress. Accepted translations are bound to the word's spelling and meaning, so edits disable stale translations. Hebrew equivalents were prepared for the 100 current vocabulary entries on 4 November 2026. Future document imports can include `acceptedAnswers`; private source data and translations stay out of the frontend bundle.

## Teacher workspace

Teacher's navigation contains only Today, Lessons, and Homework. Teacher links to Vocabulary, Practice, Settings, or an unknown view resolve to Today. This navigation rule complements the server's role enforcement.

Today opens with submitted homework ready for review, followed by Snir's work in progress and the next lesson. Homework defaults to Submitted for Teacher. She can create assignments and save feedback, but does not get Snir's draft editor or submission controls. Snir keeps his word capture, personal connections, and practice views.

The teacher and student layouts have been checked in Chromium at an iPhone 17 Pro-sized viewport. Actual iPhone and iOS Safari testing remains outstanding. See docs/TEACHER-MOBILE-VALIDATION.md for evidence and limits. The existing visual identity remains defined by DESIGN.md and .impeccable/design.json.

## Scheduling

Aim for four or five lessons a week. Offer new bookings Sunday through Thursday, 08:00 to 15:30, in Asia/Jerusalem, with 45, 60 or 90 minute durations and 15-minute start increments. Existing calendar lessons retain their actual times even outside those preferences.

The work calendar belongs to owner@example.com. Native OOO and exact owner-organized OOO titles stay available. Actual meetings block their times. The VACATIONS_CALENDAR_TITLE calendar is discovered through the owner's authorized calendar list. Its vacation entries do not block because Snir allows his own OOO and colleagues' vacations are irrelevant.

Teacher sees lessons and available slots without work meeting details or Google tokens. Each person authorizes their own Google account. Teacher grants availability-only access to her primary calendar, with no event details. New slots require both calendars to be free; missing or failed availability blocks booking. Booking rechecks live conflicts and creates a lesson on Snir’s primary calendar with Teacher as an attendee and Google invitations enabled. Durable request IDs prevent duplicate events and invitations on retry. Existing lessons are not retroactively invited. Either participant can suggest a new time for an upcoming owner-organized lesson, share its authenticated review URL, and email the link explicitly after Snir connects send-only Gmail access. Only the recipient can approve; the original event is conditionally updated and guests notified. Proposals do not reserve availability and expire at the earlier lesson start or seven days. The current lesson’s exact interval is agreed time for rescheduling, so it is removed from teacher busy intervals for that change. Additional time and other owner meetings still block. New bookings get no interval credit. Pending proposals may be declined or withdrawn; uncertain applied updates require recipient confirmation before further decisions. Either participant can cancel an upcoming owner-organized lesson with a required note. The final action removes the same Calendar event, requests guest notifications, records history with the note, and emails the note to the fixed other participant when Gmail sending is connected. Unknown outcomes retain a recovery action; cancellation and email outcomes remain separate. New bookings request a separate Google Meet conference and include an authenticated lesson-management URL in their Calendar description. That URL opens the specific lesson after sign-in, where either participant can suggest a new time or cancel with a note. Rescheduling preserves the event's conference. The explicit `scripts/prepare-calendar-lessons.ts` maintenance command adds missing links to upcoming owner-organized Romanian lessons in the next 180 days. It preserves descriptions and existing conferences, uses conditional updates, and requests Google guest notifications. Ordinary calendar reads and sync do not modify event metadata. There is no background sync job.

## Access and data

Only an operator-created owner account and an invited teacher can sign in. One-use claim links are private bearer credentials, not independent proof of email ownership. Teacher does not need a work account. Seven calendar lessons were synced on 2 November 2026; the learning lists initially start empty. Import a JSON export to transfer personal data from the original prototype. Personal browser data stays on its original origin until explicitly imported.

## Remaining setup

Teacher’s confirmed email is set-in-vercel-env-TEACHER_EMAIL. The Vercel deployment and Neon database are provisioned. Both Bună accounts and both Calendar connections were verified on 2 November 2026. Gmail sending requires separate owner consent. Snir has completed live Google consent; Google OAuth is published In production and post-publication owner reconnection is complete. Public about and privacy pages are deployed at /about.html and /privacy.html. The private GitHub repository is snirsh/buna. Vercel hosts the application, with PostgreSQL for durable shared data and cross-instance booking locks. Vercel authorization and production provisioning are complete. See docs/DEPLOYMENT.md for deployment instructions.

## Vocabulary from lesson notes

Vocabulary can be refreshed on request from Teacher's multi-tab lesson document. Only dated meeting tabs establish covered material. Future lesson plans stay outside the current study list. The import preserves existing vocabulary fields and practice progress, adds missing words as unreviewed Lesson entries, and keeps private document revision and paragraph references. There is no scheduled refresh. See docs/VOCABULARY-SYNC.md for the source and import procedure.
