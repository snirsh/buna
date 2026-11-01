# Bună

A responsive React and TypeScript prototype for learning Romanian with a private teacher. It connects daily practice, vocabulary capture, homework, lesson records, and simulated booking. The user selected the "Clear next step" visual direction.

## Run locally

Tested with Node 26.13 and npm 11.20. Dependencies are pinned and `package-lock.json` is included.

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Vite uses a strict port, so free port 5173 before starting it.

```sh
npm run build
npm test
```

The build runs TypeScript checking and produces one distributable file, `dist/index.html`, with JavaScript, CSS, and bundled fonts inlined through `vite-plugin-singlefile`. `npm run preview` serves that build locally. The source remains a React project ready for further development.

## Prototype behavior

The sample day is fixed at **2026-11-01**. "Today", review due dates, and the initial booking week use this date rather than the current clock. Vocabulary and homework examples and new-booking conflicts are synthetic. The seven entries titled Romanian Lesson or Romanian studies are real calendar records imported on 2026-11-01.

Words, personal connections, review state, homework drafts, submissions, feedback, and sample bookings persist in this browser under the local-storage key `buna-companion-v1`. Reloading the same origin keeps those changes. Other browsers, origins, and devices have separate data. Settings can export the current learning data as JSON. There is no import or shared database. If storage is unavailable, changes remain visible for the current session and the app reports the problem.

Each word has an optional Connection field for the first association it brings to mind. Connections stay separate from meanings and examples, can be edited later, and can be revealed as hints during recall. Existing saved words load with an empty connection without losing their other content. Changing only a connection preserves Teacher's existing meaning check.

The perspective selector demonstrates student and Teacher’s workflows over the same local data. It is a preview switch, not authentication or an access-control boundary. Teacher feedback does not travel to another person or device.

Availability is a local simulation. It offers Sunday through Thursday between 08:00 and 14:30, in 15-minute start increments, for 45-, 60-, or 90-minute lessons. Meetings, explicit lesson-unavailable blocks, and existing lessons block overlapping times. The student's OOO and colleagues' vacations do not. Booking, rescheduling, and removal change sample data only. They create no real events, messages, or invitations. Imported calendar bookings retain their original times, including bookings ending at 15:30. Imported dates and times are read-only in the app; use their Google Calendar links to change the actual events. Asia/Jerusalem is a working timezone assumption that needs confirmation.

The project contains no tokens, secrets, or Google authorization credentials. It contains the seven requested lesson and study records, their event IDs, and Google Calendar links in src/calendar-lessons.json. This is a one-time snapshot, not live synchronization.

## Imported lesson schedule

All times are in Asia/Jerusalem.

| Date | Time | Duration |
| --- | --- | --- |
| 1 November 2026 | 14:30–15:30 | 60 minutes |
| 2 November 2026 | 14:30–15:30 | 60 minutes |
| 3 November 2026 | 08:30–09:30 | 60 minutes |
| 5 November 2026 | 14:30–15:30 | 60 minutes |
| 8 November 2026 | 14:30–15:30 | 60 minutes |
| 9 November 2026 | 14:00–15:30 | 90 minutes |
| 10 November 2026 | 14:00–15:30 | 90 minutes |

The snapshot includes both calendar titles, Romanian Lesson and Romanian studies. Events that ended before importedAt are labeled Past, without making an attendance claim.

Loading the app merges these records by stable calendar-event IDs, replaces the four original sample lesson entries, and preserves personal words, connections, homework, custom local bookings, and notes attached to imported lessons. Before replacing a saved sample schedule, the app keeps the prior serialized state in the browser key `buna-companion-v1-before-calendar-import`. Repeated reloads do not duplicate imports. The home planner shows the next lesson week when the current week has no lessons.

## File ownership

| File | Responsibility |
| --- | --- |
| `src/App.tsx` | Navigation, student and teacher previews, forms, vocabulary, practice, homework, lessons, and settings UI. |
| `src/calendar-lessons.json` | Authorized snapshot of Romanian Lesson and Romanian studies events, their exact timestamps, source IDs, links, and import window. |
| `src/model.ts` | Zod schemas, synthetic data, fixed sample date, scheduling and review rules, and browser persistence. |
| `src/model.test.ts` | Eleven behavioral tests for scheduling boundaries, OOO handling, overlap prevention, and review dates. |
| `src/styles.css` | Layered styles, source design tokens, component states, responsive layout, and reduced motion. |
| `src/main.tsx` | React entry point and bundled Figtree imports. |
| `vite.config.ts` | React, single-file packaging, and local server configuration. |
| `PRODUCT.md` | Product scope, privacy requirements, and unresolved product decisions. |
| `DESIGN.md` | Implemented visual tokens and component guidance. |
| `.impeccable/design.json` | Design metadata and standalone component previews that extend `DESIGN.md`. |
| `.impeccable/surfaces/src-app-tsx.md` | Selected visual direction and page intent. |
| `.impeccable/verification.json` | Recorded build, model-test, and browser verification evidence. |
| `.impeccable/review/` | Review findings and screenshots. These are evidence, not shipping assets. |

Figtree comes from `@fontsource/figtree`; SVG icons come from `lucide-react`. No illustrations or photos ship with the app. Regenerate `dist/index.html` from source instead of editing it.

## Verification

The recorded checks include eleven passing model tests and browser checks for vocabulary capture, duplicate validation, reload persistence, homework submission and feedback, meaning reveal and ratings, a 90-minute own-OOO booking, and the mobile booking layout. The test command covers the model. Browser checks are recorded manual verification, not an automated UI suite.

## Next backend work

- Add student and teacher sign-in, server-enforced permissions, and shared durable storage for learning records.
- Add private Google calendar authorization and conflict reads for the work calendar. Confirm the vacation calendar ID and how its events identify the student's OOO. Return only available lesson times to the teacher.
- Recheck availability on the server when booking or rescheduling. Add concurrent-booking protection, calendar event creation, cancellation, and invitations.
- Replace the fixed sample date with an explicit timezone-aware clock. Confirm both participants' timezones, the Romanian level and goal, and the teacher's account details.
- Add integration and browser tests for those real services, including permission boundaries, synchronization failures, and booking conflicts.
