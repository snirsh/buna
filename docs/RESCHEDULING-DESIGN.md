# Reviewable lesson changes

Either participant creates a proposed time for an upcoming owner-organized Google Romanian lesson. The other signs in through a private review URL and approves or declines. Merely opening a URL never approves. Proposals expire by seven days or either lesson start. The old event remains until approval, and proposals do not reserve a slot.

## Usage and ownership

Calendar.propose(actor, {requestId, lessonId, date, start, duration}) returns a proposal view. Calendar.proposal(actor,id) and proposals(actor) are reads; decide(actor,id,action) owns all state transitions and Calendar.emailProposal(actor,id) sends only to the fixed other participant. The browser never receives ETags, tokens or private meeting data. Shared public schemas describe schedule and review fields.

One explicit proposals table stores immutable source snapshot/ETag, target, actor/recipient, request signature, expiry, lifecycle state and email attempt state. Backup/import census includes this table; old backups default it empty. All scheduling mutations share bookingLock. Proposals are independent of learning JSON revisions. The review route intercepts Connection before App and survives sign-in. Pending learning edits must finish before navigating from a lesson.

Approve GETs the exact source instance, verifies owner organization/title/upcoming times, and PATCHes the same event with If-Match and sendUpdates=all. Preserve guests, details, notes, recurring occurrence identity and private properties; add the teacher if absent. A private proposal marker plus exact target times lets retry finish SQL without another Google update. Reject series masters and stale original ETags/times. Pending moves become applying in a committed transaction even after a remote failure; applying may only be retried by the recipient, never declined or withdrawn. This prevents a delayed remote PATCH from conflicting with a local cancellation. Reconcile the Google marker before expiry/availability checks. Exclude the exact owner source event from availability and credit its exact existing interval against teacher busy time, following the user’s explicit agreed-time policy on 2 November 2026. Preserve teacher busy time outside that interval and all other owner blockers.

## Synthesis and email refinement

Independent candidates A and B, compared by an independent inherited-model judge, scored 25 and23. Choose A for Calendar lifecycle ownership; graft B's committed mail attempt outside the scheduling transaction and dedicated public DTO/review components. Configured model aliases unavailable; no cross-family comparison claimed. Private artifacts under data/reschedule-*.

User has no DNS-controlled domain and selected Google account sending instead of Resend. Add separate owner-only Gmail OAuth token using openid,email,gmail.send. Existing Calendar scopes/keys stay unchanged, teacher availability consent stays narrow. Gmail API is declared/enabled in the same project. Both proposers can explicitly send a proposal email through the owner's configured sender, with reply-to set to proposer and recipient fixed to the counterpart. Escape HTML, include plaintext, old/new Israel times, expiry, and a review CTA. Gmail has no send idempotency key: commit one attempt before I/O, and never auto-retry attempted/unknown sends. Provider success means submitted, not delivered. No real emails or Calendar changes are sent during verification.

## Verification

Real HTTP/PGlite tests with synthetic Google boundaries cover participant authority, GET purity, sign-in deep links, expiry, one open proposal, request replay, conditional same-event update, metadata preservation, busy conflicts, stale events, uncertain PATCH/local save recovery, concurrent decisions, and mail attempt safety. Desktop/mobile review and HTML email renders follow the existing yellow/charcoal Bună identity. User-owned Gmail consent remains a final human step.
