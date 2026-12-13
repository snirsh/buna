# Shared companion architecture

The existing React components consume an AppState snapshot. All production reads and writes now go through a same-origin server API. The server derives roles from an authenticated session, owns persistence, and validates permitted changes. A revision number rejects stale writes. The client retains unsaved edits and pauses refresh until the user retries or discards them.

## Synthesis

The initial local implementation used SQLite. Snir subsequently chose GitHub and Vercel, so production storage moves to PostgreSQL and the API runs as a Vercel function. Keep the existing server-owned authentication and revision-checked learning snapshots; use the managed design's durable database and cross-instance locking rather than replacing the UI or identity flow. Neon through the Vercel Marketplace is the intended production database, subject to account access and provisioning. Local tests use the real PostgreSQL engine in PGlite. Production never falls back to a local file database.

The server owns auth and storage and Google calendar operations in separate modules. Calendar availability and booking are dedicated operations. Ordinary learning saves cannot rewrite a lesson's time or Google origin. Google tokens remain encrypted on the server. Only lesson records and available time slots cross into the shared UI; corporate event payloads never do.

Serverless instances share PostgreSQL. Database transactions protect invitation claims and revisions. A PostgreSQL advisory lock serializes booking checks and remote writes across instances; durable booking request IDs support crash recovery. Rate limits are stored in the database rather than per-process memory. Workspace revision checks deliberately favor visible conflicts over silent overwrites. A short polling interval updates the other participant while no local save is pending.

## Access and migration

The operator creates Snir's one-time claim link with the local bootstrap command. Snir sets a password, then creates the teacher's email-bound claim link in settings. The app does not email claim links. Sharing the exact link is a separate user action.

A fresh workspace starts with no lessons and empty learning lists; lessons arrive through calendar sync, and an existing workspace is never reseeded. Sample words and homework stay in the original prototype. An explicit JSON import can transfer personal data exported from the old browser origin; copying repository files does not copy localStorage.

## Production gates

A real HTTPS deployment, durable PostgreSQL, successful Google consent as Snir, two-account access test, and live booking verification remain necessary before calling this fully connected. Local tests do not prove Google's behavior or a hosting deployment. The Google service cannot atomically reserve time against edits made in other calendar clients; each booking rechecks immediately before writing.

Skill-directed design comparison and review used available inherited GPT models. Claude and Grok model families named by the skill are unavailable in this runtime, so the review does not provide cross-family independence.

## Exam drill content

Imported exam items are rows in `exam_items`, added from gitignored `data/exam/` by an add-only importer. Built-in grammar sets are invented content in `server/grammar-sets.ts` and `server/grammar-b1/`; the B1 sets take their grammar point names from `src/grammar-rules.ts`, which also holds the rule cards the client shows. The store merges them with the stored rows on read and grades their answers from that in-memory copy, so the database never holds built-in content and no migration or startup write exists. Attempts on both kinds are rows in `exam_attempts`, keyed by item id with no foreign key to `exam_items`. Built-in ids start with `builtin-`, and an import with any such id is refused whole.
