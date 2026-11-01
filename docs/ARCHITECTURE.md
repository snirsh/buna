# Shared companion architecture

The existing React components consume an AppState snapshot. All production reads and writes now go through a same-origin server API. The server derives roles from an authenticated session, owns persistence, and validates permitted changes. A revision number rejects stale writes. The client retains unsaved edits and pauses refresh until the user retries or discards them.

## Synthesis

Choose portable Node and SQLite, candidate A. Both candidates scored 8/10. A can verify identity, persistence, and role boundaries locally without provisioning two providers. Candidate B's durable booking request recovery is adopted. Managed auth/Postgres remains a possible later migration; no production resources have been purchased.

The server owns auth and storage and Google calendar operations in separate modules. Calendar availability and booking are dedicated operations. Ordinary learning saves cannot rewrite a lesson's time or Google origin. Google tokens remain encrypted on the server. Only lesson records and available time slots cross into the shared UI; corporate event payloads never do.

A single server instance with a persistent disk is required. Do not scale this SQLite deployment horizontally. Workspace revision checks deliberately favor visible conflicts over silent overwrites. A short polling interval updates the other participant while no local save is pending.

## Access and migration

The operator creates Snir's one-time claim link with the local bootstrap command. Snir sets a password, then creates Teacher's email-bound claim link in settings. The app does not send email. Sharing the exact link is a separate user action.

The production workspace starts with seven imported calendar lessons and empty learning lists. Sample words and homework stay in the original prototype. An explicit JSON import can transfer personal data exported from the old browser origin; copying repository files does not copy localStorage.

## Production gates

A real HTTPS deployment, persistent disk, successful Google consent as Snir, two-account access test, and live booking verification remain necessary before calling this fully connected. Local tests do not prove Google's behavior or a hosting deployment. The Google service cannot atomically reserve time against edits made in other calendar clients; each booking rechecks immediately before writing.

Skill-directed design comparison and review used available inherited GPT models. Claude and Grok model families named by the skill are unavailable in this runtime, so the review does not provide cross-family independence.
