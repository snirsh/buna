# Shared Bună rollout

Done means the complete source and references are versioned locally, two authenticated users see persistent shared learning data, the teacher cannot retrieve work event details or Google tokens, calendar booking checks live conflicts, and a deployed HTTPS URL is verified. A local test does not satisfy the deployment requirement.

## Work list

- [x] Read workflow principles and inspect the current prototype.
- [x] Copy all source and design references to ~/PrivateProjects/buna without removing the original.
- [x] Compare portable and managed backend designs and record the chosen contract.
- [x] Implement authenticated shared storage, role enforcement, conflict handling, and migration.
- [x] Implement owner-only Google authorization, sanitized availability, lesson sync and booking.
- [x] Verify unauthorized access, both roles, concurrent changes, and calendar failure behavior locally.
- [x] Package a reproducible deployment with persistent storage and document account-only steps.
- [ ] Deploy with an authorized hosting account, connect Snir's Google account, and grant the teacher access.

## Grounding and rigor

The original app writes a whole AppState to localStorage. The role menu is a preview only. Existing Google entries are a static seven-event snapshot. Booking uses sample conflicts. We must replace these boundaries before claiming shared access.

This is approximately four implementation units: identity/storage, calendar, React integration, and deployment. Security and booking receive behavior tests; the repository copy receives a file hash comparison. Hosting account access, Google OAuth client registration and consent, and the teacher's email are external prerequisites. Sites returned sites_access_disabled for this workspace on 2026-11-01. No configured hosting CLI was found.

Architecture phases: Ground, Sketch, Agree (proceed without a checkpoint), Implement, Scrap only if evidence invalidates the contract.
Arena phases: Frame, Fan out, Cross-judge, Pick, Graft, Verify.
Rubric: private-calendar isolation, two-user identity and persistence, prevention of lost updates, calendar booking correctness, and local reproducibility with minimal external provisioning. Each criterion is scored 0 to 2.

## Vercel follow-up

- [x] Create private GitHub repository snirsh/buna and push the local commits.
- [x] Renew Vercel CLI authorization. Saved credentials returned forbidden.
- [x] Replace file-backed production storage with shared PostgreSQL, database-backed rate limiting and distributed booking locks.
- [x] Verify the same app on Node 24, Vercel's supported runtime.
- [x] Provision the Vercel project and a suitable database plan.
- [x] Deploy from the exact pushed commit and verify production HTTP and shared-data persistence.
- [ ] Configure Google OAuth redirect using the verified production origin and finish user consent.
- [x] Create the teacher's private account claim link at the production origin without sending mail.
