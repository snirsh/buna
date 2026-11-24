# Portable Node and SQLite design candidate

## Problem

Bună currently commits one entire AppState into browser localStorage. The role dropdown changes a presentation variable, so it cannot authorize the teacher. The calendar import is bundled and has no server credentials. A shared version needs one server owner of learning data, identity derived from a session, and a calendar service that returns slots rather than work events. Sites is disabled and no hosting account is connected.

## Usage, caller's view

The operator runs `npm run build && npm start` with a persistent database path, public origin, bootstrap student email and a 32-byte encryption key. The operator mints Snir's one-use claim link locally and hands it to Snir. Once signed in, Snir creates the teacher's email-bound invitation and copies its claim link for delivery. The server never sends an invitation without an explicit action.

```ts
const session = await api.session(); // signed-in role comes only from server
const { state, revision } = await api.workspace();
await api.saveLearning({ expectedRevision: revision, state: edited });
const slots = await api.slots({ date: '2026-11-03', duration: 45 });
await api.book({ date: '2026-11-03', start: 600, duration: 45, requestId });
```

A revision conflict preserves the unsent edit and offers reload/export, rather than silently overwriting the teacher's work. The client polls only while no edit is pending. Every returned workspace is role-sanitized.

## Shape

Modules are `server/auth.ts`, `server/store.ts`, `server/calendar.ts`, and `server/index.ts`. A single `src/shared.ts` owns request/response schemas and canonical learning schemas. No HTTP request objects escape the server entry module. Client sees domain operations rather than OAuth token refresh or SQLite statements.

```ts
type Actor = { kind: 'student'; email: string } | { kind: 'teacher'; email: string };
type Workspace = { state: AppState; revision: number };
type Slot = { date: string; start: number; duration: 45 | 60 | 90 };
type SaveResult = { kind: 'saved'; workspace: Workspace } | { kind: 'conflict'; workspace: Workspace };
function saveLearning(actor: Actor, input: {expectedRevision:number; state:AppState}): SaveResult { throw new Error('not implemented'); }
function availableSlots(input:{date:string;duration:45|60|90}): Promise<Slot[]> { throw new Error('not implemented'); }
function book(actor:Actor,input:Slot & {requestId:string}): Promise<Lesson> { throw new Error('not implemented'); }
```

SQLite tables own users, hashed sessions, hashed one-use invitations, encrypted Google credentials, workspace snapshot/revision, and booking requests. Keep initial snapshot storage to avoid rewriting all existing UI; use a transaction plus expected-revision compare on every write. Unique IDs and duplicate-ID validation stop list ambiguity. Dedicated booking endpoint is the only writer of lesson date/time/origin; generic state saves allow lesson notes only. The backend rejects teacher impersonation, student teacher-check flags, student homework creation/review, and teacher changes to submitted student text or review progress. Both can add words and notes under explicit rules. Boundary schemas validate external input; permissions run against current database state, per boundary-discipline.

Session cookies are HttpOnly, SameSite=Lax and Secure in production, with opaque random tokens stored hashed. Mutations require exact configured Origin; authentication has bounded body sizes and per-IP attempt limits. Claim links contain a high-entropy secret, expire, are consumed transactionally, set the invited account's password, and never appear in logs. Password hashes use scrypt with random salts. No unauthenticated production bootstrap endpoint exists.

Only Snir may start Google OAuth, using state bound to his session, PKCE, exact callback URI and offline access. Refresh tokens use AES-GCM encryption with a deployment secret held outside SQLite. Callback verifies the authorized account email is the account set in OWNER_EMAIL. Request calendar events read/write plus calendar-list read permission so Snir can select the vacations calendar by title. The teacher never receives OAuth tokens or calendar identifiers. Both get only sanitized lesson records and slots. Every calendar request is paginated and errors fail availability closed. Primary calendar conflicts exclude outOfOffice, transparent events, working-location and declined events; actual busy meetings block. Vacations calendar entries cannot block because Snir explicitly allows his OOO and colleague OOO is irrelevant. Read/select that calendar to report its connection state but do not make opaque vacation entries block.

Bookings validate Sun–Thu, 08:00–15:30 in Asia/Jerusalem, 45/60/90 minutes, and future start. Convert timezone with a proper zone-aware library or Temporal, not a fixed +02 offset. Serialize booking operations on the single process and re-read Google immediately before insert. Derive Google event ID from requestId so retries converge after a crash, use sendUpdates=all only for the teacher on newly booked lesson events, and record remote result before committing local lesson. Google does not offer atomic check-and-insert against unrelated clients, so that external race must remain explicit. Reschedules/cancels use the remote event ETag and only identified lesson events. Calendar sync recognizes both Romanian lesson and Romanian studies, preserves notes, reflects canceled/deleted events, and retains unsupported event durations visibly rather than crashing the entire sync.

A clean workspace starts with no lessons, words or homework; lessons arrive through calendar sync. Snir can explicitly import a validated local export, merge by ID, and preview counts. Automatic import from a deployed origin cannot read localStorage at 127.0.0.1; preserve an export/import flow and never claim a move copied that browser data. `DEMO_TODAY` is replaced by the actual Jerusalem date; prototype mode is kept only behind an explicit development command, not a runtime fallback when API fails.

## Synthesis decision

Candidate only. The parent chooses against the managed-backend candidate.

## Tradeoffs accepted

- Accept one server instance and a persistent disk in exchange for simple deployment and transactionally consistent two-person data.
- Accept SQLite snapshot revisions in exchange for retaining the current UI; conflicts are explicit, and no last-write-wins merge hides edits.
- Accept manual invitation delivery in exchange for avoiding a mail provider and unsolicited messages.
- Accept polling instead of realtime subscriptions for this two-person app.

## Alternatives considered

Supabase plus frontend hosting provides managed auth and row storage, but exposes deployment across two providers, RLS policies, an OAuth-token-holding function runtime and separate migrations. It hides password handling while increasing the number of deployment contracts. It becomes preferable if a connected Supabase account already exists.

An exposed localhost/tunnel leaves availability dependent on Snir's Mac and is unsuitable as the permanent companion.

## Open questions and risks

- Which hosting account can the user connect, and can it provide a persistent volume? A Render Docker blueprint is preparable locally but cannot be deployed without an account and paid persistent storage.
- What is the teacher's email? Invites must be bound to the exact address and cannot be guessed.
- Can Snir create or obtain an approved Google OAuth web client for the owner's Google account? The Codex Google Calendar connector does not supply reusable OAuth credentials.
- Will the organization's admin policy, if any, permit this OAuth application's calendar scopes? A rejected consent requires administrator approval; the app must surface that state.
- Should old calendar lessons invite the teacher retroactively? Default is no; only new bookings send invitations.

## Next implementation step

Build a real HTTP integration test using a temporary SQLite database proving login, two actor sessions, role rejection, revision conflicts and restart persistence before connecting the existing React commit function.
