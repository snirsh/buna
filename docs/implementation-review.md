# Bună final review

Reviewed by the inherited GPT model. A different model family was unavailable, so this is an independent agent review within the same model family.

## Findings

1. **P1: A valid import can make the shared workspace unreadable.** `server/index.ts:214` converts every imported `reviewed` homework record into `submitted`, even when `text` is empty. The public state schema allows empty reviewed text but requires nonempty submitted text. `store.save` persists the constructed invalid record. A real temporary HTTP reproduction returned 200 from `/api/import`, followed by 400 from `/api/state`. Both accounts will fail to open their workspace. Reject or normalize the empty record before saving and test the real import route. Root was sent the reproduction results.

2. **P2: A delayed polling response can replace a newer saved UI snapshot.** `src/App.tsx:283` accepts any revision different from the current one. A GET started before a save may arrive after that save finishes, when the dirty/saving flags are false. The old response then rolls the visible state and expected revision backward. Apply only strictly greater revisions. Server optimistic checks prevent silent database overwrite, but the user can see an edit disappear and get an unnecessary conflict.

3. **Audit trail is incomplete.** `docs/decisions.tsv` contains only the initial copy and Sites-disabled fork. The architecture choice, new auth and storage, calendar integration, private seed separation, tests, and unavailable browser/container checks need rows before handback. This is a documentation gap rather than a code defect.

## Production status

Deployment and actual two-person Google integration are still open. The documentation accurately says no hosting account, remote source, production URL or Google OAuth consent has been verified. The teacher's email is pending. No messages were sent. Render is a proposed paid service, not a completed deployment. Docker and authenticated browser verification remain unavailable here.

## Positive checks

Server roles protect calendar controls and teacher approvals, cookies are HttpOnly and production-Secure, secrets are encrypted at rest, calendar requests are server-side, stale writes return conflicts, and the private seed is excluded from frontend assets. Real HTTP and SQLite tests complement calendar fixtures. Fixture success is correctly distinguished from real Google verification.

## Follow-up verification

Root corrected finding 1 by normalizing an empty reviewed import to an empty todo draft and added a real HTTP regression. Root corrected finding 2 by accepting only strictly greater poll revisions. I independently ran `npm run verify`: all 17 tests passed, TypeScript and production build passed, and the private snapshot check passed. The first two findings are resolved in the inspected working tree.

One remaining wording issue was sent to root: the generic Google fetch error says "No time has been booked" even when a timed-out POST may have succeeded. The error must avoid claiming a negative outcome and direct the user to retry the same booking request. Root is also examining client persistence of the pending booking request across reloads. These must be described as unverified if not resolved and tested before handback.

No further material authentication or calendar-privacy defect was found in this bounded review. The incomplete decision trail still needs its implementation and verification rows appended by root. Production, real Google, Docker, and browser gates remain open as documented.
