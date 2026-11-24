# Mutual-calendar verification

2 November 2026. `npm run verify` passed all 28 tests, TypeScript, Vite build, dependency registry and public bundle privacy checks. Tests exercise both calendars, teacher HTTP/partial/missing/invalid busy responses, stale-slot rejection, separate OAuth identity/session/replay/scopes/PKCE, owner-token preservation, legacy OAuth column migration, booking invitation recipient and sendUpdates, concurrency and insert recovery.

A disposable local browser preview excluded an owner meeting and an independent teacher busy period, then confirmed a synthetic lesson. No live Google event or invitation was created. Desktop 1280px and phone viewport 402×874 renders show connection status and controls in Lessons. These are browser viewport checks, not physical iPhone/Safari testing.

Independent Impeccable finish review returned ship with no material fixes. Documenter found the incumbent design system still applies. No design detector ran; the context launcher had refused earlier in this session. Screenshots were written to .impeccable/review/dual-calendar-desktop.png and dual-calendar-mobile.png and are not committed. A minor subsequent aside-copy clarification does not change the connection layout.

A private database backup preceded deployment. Read-only production checks confirm ownerConnected=true, teacherConnected=false, vacationsConnected=true, and both participant accounts exist. The teacher must personally consent before live mutual scheduling can be validated. Google invitation delivery and guest acceptance remain untested.
