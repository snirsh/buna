# Bună architecture judgment

Read both candidates in full against the rollout rubric. This is an independent agent review using the inherited GPT model. A different model family was unavailable, so this does not satisfy the workflow's cross-family review preference.

| Criterion | Portable Node and SQLite | Managed Supabase |
| --- | ---: | ---: |
| Private-calendar isolation | 2 | 2 |
| Two-user identity and persistence | 2 | 2 |
| Prevention of lost updates | 1 | 2 |
| Calendar booking correctness | 1 | 2 |
| Local reproducibility with minimal external provisioning | 2 | 0 |
| Total | 8 | 8 |

Choose the portable candidate as the base. It can exercise real login, roles, database persistence and optimistic conflicts on this Mac before any account is provisioned. Supabase is stronger for managed identity and independent record writes, but its additional account, RLS, functions and hosting contracts cannot currently be verified. Neither candidate removes the hosting, Google OAuth client, consent or the teacher's email prerequisites.

Adopt the managed candidate's durable pending booking record and explicit retry/reconciliation state. A deterministic Google event ID alone prevents duplicate creation but does not resolve all crashes between the remote write and local persistence. Keep server-controlled lesson writes separate from learning saves.

Do not graft record-based Postgres storage into the portable design now. Whole-workspace revisions are acceptable for two people if a conflict preserves the unsent edit, never claims success, and gives a deliberate reload/export path. Polling must pause during edits and pending saves.

Implementation gates:

- The teacher must not receive raw work-event payloads or Google tokens. If the contract promises no calendar IDs, redact the current lesson IDs and Google source metadata too, because the prototype encodes the primary calendar email in lesson IDs.
- A client role variable must never authorize a mutation. Validate both the new state and its permitted differences from current server state.
- Missing Google authorization or any calendar page failure must produce unavailable/error, never simulated or empty-conflict availability.
- Recheck live conflicts at booking, use timezone-aware conversion, and document Google's unavoidable external check/insert race.
- Existing user localStorage does not move with the repository. Preserve an explicit validated migration path.
- A local HTTP test is not evidence of a deployed URL or live Google connection.

No shallow or pass-through design module is required by either sketch. The key risk in the portable shape is split ownership if generic state saving can change lesson dates or if the client becomes authoritative after an API failure. The API contract must rule both out.
