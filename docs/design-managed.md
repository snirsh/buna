# Bună managed backend candidate

## Problem

The React app replaces the entire AppState in commit(), then writes browser localStorage. Its role selector is cosmetic, dates use a fixed November 1 clock, and lesson availability is simulated. A deployed two-person app needs authenticated ownership, shared persistence, conflict handling, and server-owned Google credentials. Sites is disabled and no hosting account is configured. This candidate separates the React deployment from managed identity and Postgres.

## Usage, caller's view

```ts
const session = await companion.signIn({ email });
const workspace = await companion.load();
await companion.saveWord({ word, expectedRevision: word.revision });
await companion.submitHomework({ id, text, expectedRevision });
const slots = await companion.availability({ date, duration: 60 });
await companion.book({ slotId: slots[0].id, requestId: crypto.randomUUID() });
```

The UI subscribes to workspace record changes and refetches the changed record. It never uploads a replacement AppState. A failed save keeps the draft visible and offers reload or retry. Student-only connection settings start Google authorization by navigating to a server function URL. The teacher signs in through the same email link flow without access to the owner's account.

## Shape

Supabase owns email-link authentication, Postgres, row policies, and server functions. A static frontend host owns only compiled assets and a public Supabase URL/key. Each environment has a distinct project and callback origin.

Tables:

- workspaces(id), members(workspace_id, auth_user_id, role), invitations(email, workspace_id, role, token_hash, expires_at, consumed_at).
- words(id, workspace_id, romanian, meaning, connection, example, source, checked_by, revision). Editing Romanian or meaning invalidates checked_by in the server function.
- word_progress(word_id, student_id, stage, successes, due, revision). The teacher cannot alter Snir's review progress.
- assignments(id, workspace_id, title, instructions, due, revision), submissions(assignment_id, student_id, draft, submitted_at, revision), feedback(submission_id, teacher_id, text, revision).
- lessons(id, workspace_id, google_event_id unique, starts_at timestamptz, duration in 45/60/90, status, revision), lesson_notes(lesson_id, author_id, text, revision).
- google_connections(owner_id, encrypted_refresh_token, selected_calendar_ids, connection_status). RLS denies browser access to the entire table.
- booking_requests(workspace_id, request_id unique, deterministic_google_id, status, result), calendar_sync_cursors(connection_id, calendar_id, token).

Role comes from members after verifying the Supabase session. The frontend cannot assign roles. Only invited emails may join the single workspace, even if general Auth signup is enabled. Membership RLS protects every learning table. Server functions repeat workspace authorization for operations that use service credentials. Schemas validate boundary payloads and map Postgres transport results into the existing domain, per boundary-discipline.

```ts
type SignedInMember = { userId: UserId; workspaceId: WorkspaceId; role: 'student' | 'teacher' };
type SaveResult<T> = { kind: 'saved'; value: T } | { kind: 'conflict'; current: T };
type CalendarConnection = { kind: 'disconnected' } | { kind: 'connected'; lastSync: string } | { kind: 'reauthorize' };
interface Companion {
  load(): Promise<Workspace>;
  saveWord(input: WordEdit): Promise<SaveResult<Word>>;
  submitHomework(input: SubmissionEdit): Promise<SaveResult<Submission>>;
  reviewHomework(input: FeedbackEdit): Promise<SaveResult<Feedback>>;
  availability(input: AvailabilityQuery): Promise<Slot[]>;
  book(input: BookingRequest): Promise<BookingResult>;
}
```

These are signature sketches; implementation bodies would throw `new Error('not implemented')` until filled in. The module map is src/companion.ts for the domain client, supabase/migrations for schema/policies, functions/learning for authorized mutations, functions/calendar for Google OAuth, availability, sync and booking. Three files or fewer explain each caller operation.

Independent tables avoid treating teacher feedback and student practice as writes to one shared object, per separate-before-serializing-shared-state. Record revision checks catch real shared edits. AppState becomes a derived view for the existing UI during migration, never a persistence API.

Google OAuth uses state bound to the signed-in student, PKCE, offline access, and exact callback origins. The server encrypts refresh tokens using an environment-held AES-GCM key. It verifies the authorized Google identity matches Snir. Read access covers selected calendars; write access is limited as far as Google scopes permit, with writes confined in code to lessons on the primary calendar. Calendar list selection happens after consent, so the vacations calendar ID is observed rather than guessed.

Availability reads current calendar events on the server, excludes transparent/declined/cancelled events, ignores Snir's own OOO and colleagues' vacation records, and blocks overlapping actual meetings. Secondary vacation entries require observed ownership and event shape before applying a rule. The API returns slot IDs and lesson data, never meeting names, attendees, locations, calendar IDs, or Google tokens to the teacher. Generate slots for Sunday through Thursday, 08:00 through 15:30 in Asia/Jerusalem, using timezone-aware timestamps and excluding elapsed times.

Booking takes a Postgres advisory transaction lock per workspace, rechecks live Google availability, reserves the interval with a database exclusion constraint, writes a deterministic Google event ID, and records the resulting event. External I/O prevents a single atomic transaction across Google and Postgres. A durable pending booking row plus retry/reconciliation resolves crash cases; repeat request IDs return the original result. A Google conflict after reservation marks the request failed and releases its reservation. Google can still be edited externally immediately after recheck, so reconciliation must surface later overlaps instead of promising an impossible absolute guarantee.

Sync matches both Romanian Lesson and Romanian studies, retains source identity, handles cancellation/deletion, and updates times without overwriting authored lesson notes. Existing snapshot events keep their booked times outside preferred new-booking hours. Scheduled sync is useful but availability must always fetch current conflicts before confirming.

## Synthesis decision

Candidate only. No selection made by this runner.

## Tradeoffs accepted

- We accept two managed providers and their configuration in exchange for managed email identity and Postgres backups.
- We accept record-based migration work in exchange for safe concurrent practice, homework and feedback.
- We accept a durable booking reconciliation loop because Google and Postgres cannot commit atomically.
- We accept that managed identity and RLS tests need an actual Supabase environment before production verification.

## Alternatives considered

A portable Node plus SQLite server hides database and auth deployment behind one service and runs fully on this Mac. It exposes password and session lifecycle responsibilities to the maintainer. It is likely faster to verify without accounts, while this managed candidate is stronger when managed identity and database operations are preferred.

A single shared JSON blob in Supabase reduces initial migration work but keeps unrelated edits in one conflict domain and encourages client role checks. Reject it.

## Open questions and risks

- Which email will the teacher use, and may Bună send the access email after the address is confirmed?
- Which hosting and Supabase accounts should own the app and its billing?
- Can Snir create a Google OAuth client allowed by the organization's admin policy, if any, for Calendar read/write scopes?
- Is the Google OAuth app internal to an organization or external, and what consent/verification requirements apply to its publishing state?
- What is the actual vacations calendar ID and the format of Snir-owned OOO there?
- Should teacher lesson invitations be emitted at booking, and does the teacher want them at her sign-in address?

These are deployment blockers, not reasons to fabricate a live connection. Never reuse the Codex connector credential as an application credential.

## Next implementation step

Create a local Supabase schema and policy test fixture proving that an uninvited account cannot read a workspace, the teacher can review submitted homework, and Snir cannot write teacher feedback. Then migrate one word capture end to end before replacing the other commit callers.
