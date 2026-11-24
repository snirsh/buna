# Vercel and PostgreSQL bounded review

Reviewed by an independent agent using the inherited GPT model. The exact model identifier is unavailable to this child agent, and a different model family was not available.

## Findings resolved during review

- Calendar sync could erase a concurrently booked lesson. Sync fetched Google before reading the current database revision, so a stale listing could replace a booking that committed while the fetch was in flight. `server/calendar.ts` now runs sync under the same database lock as booking. A deferred-sync concurrency regression passes.
- An idle PostgreSQL connection error could emit an unhandled Pool error and terminate the runtime. `server/database.ts` now handles that event with a secret-free diagnostic.
- Failed schema initialization or invalid calendar encryption configuration could leave a newly opened database pool behind while the Vercel entrypoint retried startup. `Store.open` and `createApplication` now close the database on those failure paths.
- A Google event followed by a local persistence conflict must remain an uncertain, retryable outcome. `finishBooking` returns 503 with instructions to reuse the same request, and the new regression verifies recovery without another Google insert.

No unresolved material authentication, SQL-parameterization, calendar-privacy, or booking-retry defect was found in this bounded pass.

## Independent checks

`npm run check` passed. Using Node 24.22.0, `node --test src/model.test.ts server/*.test.ts` passed all 22 tests. These cover real local HTTP and PGlite persistence, parsed Vercel request bodies, migration and backup, shared rate limits, competing calendar instances, deferred sync, and uncertain booking recovery. `git diff --check` was clean when inspected.

The remote PostgreSQL lock uses BEGIN and pg_advisory_xact_lock on one dedicated connection, so it is compatible in shape with transaction-pooled URLs. Durable booking request insertion precedes that transaction. BIGINT timestamps are coerced at database boundaries. Google credentials and raw work events do not cross into learning API responses.

## Remaining production gates

PGlite tests exercise the shared local queue; they do not prove the remote pg advisory-lock branch. A real Neon connection must verify TLS, transaction pooling, locks, and reconnect behavior. Vercel production still needs verification of rewritten request URLs, parsed body behavior, canonical Origin, cookies, deployment access without a Vercel account, and persistent two-user data after a cold start. Confirm anonymous health returns 200 and workspace returns the application's 401 without a hosting bypass token.

Google OAuth consent and real calendar booking remain unverified. Adapter fixtures do not substitute for those checks. The intended secret environment and production database must be provisioned before claiming an end-to-end deployment.

## Decision trail

The inspected trail accurately records the earlier SQLite/Render state and the teacher's confirmed email. The current Vercel choice, private GitHub push, PostgreSQL migration, review fixes, and still-pending Vercel authorization need their follow-up rows before handback. Do not rewrite the older rows as though Vercel was the original design. The final verification artifact should reflect 22 tests; an earlier run captured while tests were still being added may show 21.
