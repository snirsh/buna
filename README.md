# Bună

A Romanian learning companion for two people, a learner (Snir) and the teacher. Capture words, meanings and personal connections, practice recall, exchange homework and feedback, and keep lesson notes together.

This repository holds the full React source, the Node server, design decisions and references. The app runs at [buna.snirsh.codes](https://buna.snirsh.codes) on Vercel with Neon PostgreSQL. Google Calendar needs a Google OAuth client and the owner's consent; see `docs/GOOGLE-SETUP.md`.

## Run locally

Use Node 24, matching the Vercel runtime.

```sh
npm ci
npm run setup
npm run build
npm run bootstrap
npm start
```

The bootstrap command prints a private, one-use account link. Open it to choose Snir's password, then use [Bună locally](http://127.0.0.1:3000). The link expires after seven days. Running bootstrap again revokes older unused owner links and can reset the owner's password after claiming the new link.

`npm run setup` creates a private `.env` and an ignored `data/` directory. Local persistence uses PGlite, a PostgreSQL engine; production uses a remote PostgreSQL database. It never replaces an existing encryption key. Keep `.env`, database files, backups and invitation links out of Git. The server starts a fresh workspace with no lessons and empty vocabulary and homework lists. An existing workspace is never reseeded. Existing SQLite data can be preserved with `npm run migrate:sqlite`; see the deployment guide before changing an existing database.

The people in the shared space and the owner's vacations calendar come from the server environment (see `.env.example`; [the deployment guide](docs/DEPLOYMENT.md) lists the rest):

| Variable                   | Meaning                                                                                                                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OWNER_EMAIL`              | Snir's sign-in and Google account. Unset or empty, the server still runs but refuses every owner sign-in and owner session.                                                                                            |
| `TEACHER_EMAIL`            | The only address a teacher invitation may use. Unset, invitations and the teacher's calendar stay off.                                                                                                                 |
| `TEACHER_NAME`             | The teacher's name in the app and in server messages, at most 40 characters. Unset, the app says "Teacher". The browser reads it from `GET /api/session`, never from the static bundle.                                |
| `VACATIONS_CALENDAR_TITLE` | The exact title of the owner's vacations calendar, matched case-insensitively when Snir connects Google Calendar. Unset, no vacations calendar is connected and the server logs `vacations_calendar title_unset` once. |

Local PGlite must be opened by one process at a time. Stop `npm start` before running a local bootstrap, backup, or migration command. Production PostgreSQL supports concurrent serverless connections.

For frontend development, run `npm start` and `npm run dev` in separate terminals. Vite proxies `/api` to the local server. The built server URL is the simplest route for everyday local use. `npm run preview` previews assets only; it is not the shared application server.

## Give the teacher access

Sign in as Snir, open Settings, enter the teacher's confirmed email, and create a private invitation. The server permits only the address configured in `TEACHER_EMAIL`. Share the link directly with her. Bună does not email invitations. Whoever holds an unused claim link can activate its account, so share it privately. The teacher chooses her own password and signs in with her own Bună account. Roles come from the server, and the role preview selector has been removed.

Bună sends one kind of account email: the password reset. **Forgot password?** on the sign-in screen emails a one-time link that works for 60 minutes. It goes through Snir's connected Google email (**Settings**, then **Connect email sending**), so reset mail needs that connection.

The teacher can add and check words, set homework and review submitted work. Snir can capture words, record personal connections, practice, draft and submit homework. Both can write lesson notes and request a booking. Teacher accounts cannot access the Google connection controls or tokens.

## Connect your calendar

Follow [deployment and Google setup](docs/DEPLOYMENT.md). The deployed app needs its own Google OAuth client; the Calendar plugin in this chat cannot supply reusable credentials. After configuring the client, sign in as Snir and choose **Connect Google Calendar** in Settings. Then sync the lesson schedule.

The server checks both calendars to suggest free times Sunday through Thursday, 08:00 to 15:30 in Asia/Jerusalem, for 45, 60 or 90 minutes. Either person can enter any valid future date and time. Bold warnings identify who is unavailable, unknown availability, and times outside schedule hours. Sending a request with warnings requires confirmation. Native OOO, transparent events, declined invitations, and working-location events do not count as conflicts. Exact OOO and Out of Office titles are also ignored when Google identifies Snir as the organizer.

Sending a request records the sender's approval. The calendar event is created only after the other person approves in Bună. Approval creates the event with a Google Meet link and sends the teacher a calendar invitation. Both people can also propose a new time for an existing lesson. The current event stays unchanged until the counterpart approves. Availability warnings do not prevent approval. Either participant can cancel an upcoming lesson with a required note.

Only lesson records, suggested times, and availability warnings reach the shared UI. Work meeting details and encrypted Google refresh tokens remain on the server.

Sync recognizes both exact titles **Romanian Lesson** and **Romanian studies**, preserves notes, and reconciles removed events within its rolling 90-day-past to 180-day-future window. An unsupported lesson duration stops sync with an explicit error. Availability reads live conflicts even if the lesson list has not been manually synced. There is no background sync job.

## Bring data from the prototype

The old app saves learning data in the browser origin where you used it. Copying this repository cannot copy that storage. Open Settings in the original prototype, export learning data, then import that JSON from the new app's Settings. The import adds learning records with new IDs, clears imported teacher approvals, and keeps calendar bookings under server control. Existing shared records with matching IDs take precedence. Retain the export as a backup.

## Save and sync behavior

Learning edits save after a short pause. The other person's browser checks for updates every ten seconds while no edit is pending. A stale save gets a visible conflict instead of overwriting the newer version. The pending edit remains visible and can be exported. Export it before discarding and reloading, then reapply the changes you want. Retrying a stale revision does not merge changes automatically.

Booking requests have stable IDs and retry recovery. Google does not provide an atomic transaction with our database or other calendar clients. Approved lessons may overlap other meetings. Availability warnings are advisory, and external calendar changes can introduce new conflicts.

## Words export (read-only)

`GET /api/export/words` returns the current word list for the buna-keeper sync bot: `revision`, `count`, and `words` (id, romanian, meaning, english, example, connection, source, reviewedByTeacher, stage, due, successes, acceptedAnswers). `english` is `""` for a word that has no English meaning yet. It never writes state or changes the revision, sends `Cache-Control: no-store`, and exposes nothing else (no teacher data, sessions, emails, or tokens).

Access is limited to Snir's signed-in session or `Authorization: Bearer <token>`, where the token matches the server env var `BUNA_EXPORT_TOKEN`. If that variable is unset, token access is disabled. Teacher sessions get 403; anonymous requests and wrong tokens get 401. Generate a token with `openssl rand -hex 32`, set it only in the server environment, and never commit it.

## Exam drills

**Drills** (`#/drills`) draws on two kinds of items. Imported exam content is not in Git. It lives in `data/exam/` and reaches the database through `scripts/import-exam-content.ts`. Built-in grammar sets are invented sentences that live in the repo in `server/grammar-sets.ts`: question words, connection words, and *a fi* and *a avea* by tense. A B1 pack in `server/grammar-b1/` adds nine more (conditional, subjunctive, relative clauses, supine, passive, *cel / cea*, pluperfect, reported speech and B1 connectors). Each B1 set has a short rule card in `src/grammar-rules.ts`, shown as a collapsed disclosure above the drill when that grammar point is selected. The server serves them read-only next to the imported items. It merges them on every read and never writes them to the database, so they work right after a deploy with no import. Each set is its own entry in the grammar-point filter. Built-in ids start with `builtin-`, and the importer refuses any id with that prefix.

## Writing practice

Snir opens **Writing**, chooses a task A letter (70 to 80 words) or a task B presentation, narration or essay (90 to 100 words) by sphere and register, ticks every support point, and submits. The text becomes homework for the teacher, with the four B1 criteria (communicative effectiveness, language complexity, organisation, accuracy) at 2.5 points each. The screen stays usable when no prompts have been imported. Official papers are linked, not copied.

Prompts and phrases are not in Git. Put them in `data/writing/writing.json` (or set `WRITING_CONTENT_PATH`). `data/` is already ignored, so this file stays out of Git. The default is not under `data/exam/`, because the exam importer reads every JSON file in that directory and expects an array. Start the app once so it creates `writing_prompts` and `phrase_bank`, stop it (local PGlite allows one process), back up, then import. The import is a dry run until `--apply`. It only inserts missing ids. An id that already exists is skipped, even if the text changed, and a correction is a new id. Nothing is deleted.

```sh
npm run backup
node --env-file-if-exists=.env scripts/import-writing-content.ts
node --env-file-if-exists=.env scripts/import-writing-content.ts --apply
```

`server/writing.fixture.json` is a tiny fake example of the file shape (a shop that sells only blue hats). It is not study material. The script comment lists every field. Task A uses register `informal` or `semi-formal` and 70/80 words. Task B uses `presentation`, `narration` or `essay` and 90/100 words. Phrase `register` is `informal`, `semi-formal` or `neutral` (`neutral` is shown for every task). `gloss` is the English meaning; `hebrew` is optional. `source` is `generated`, `public-domain` or `teacher`.

Deploy this version before importing into Neon. The app creates the tables on startup. The import connects with `BUNA_KEEPER_DATABASE_URL`, falling back to `DATABASE_URL`, or `DATABASE_PATH` locally, and it has no permission to create tables.

## Lesson plan homework

The **Lessons** screen shows the homework from the teacher's lesson-plan notebook beside each lesson that a plan matches. This catalog is read-only and separate from assigned homework. Nothing in it becomes a task, and nobody edits it in the app. Signed-in people read it from `GET /api/lesson-homework`.

The catalog is not in Git. `npm run parse:lesson-homework` writes it to `data/lesson-homework/homework.json`, and the import reads that file unless you set `LESSON_HOMEWORK_PATH`. `data/` is already ignored. Deploy this version first, or start the app once locally, so that it creates `lesson_homework_plans` and `lesson_homework`. Stop a local app before you import, because local PGlite allows one process. Back up before an import into production, run the dry run, read its counts, and then apply:

```sh
npm run backup
npm run import:lesson-homework
npm run import:lesson-homework -- --apply
```

When a plan has two copies that disagree, such as two booklet pastes or a booklet paste and the plan's own tab, the parse lists the plans and writes nothing. Pick the copy for each plan with `--copy-mismatch-plan`. `first` and `last` follow manifest order:

```sh
npm run parse:lesson-homework -- --copy-mismatch-plan=06b:first --copy-mismatch-plan=07:last,08:last
```

The flag may repeat. A plan named both `first` and `last` stops the parse. `--copy-mismatch=first` or `--copy-mismatch=last` picks for every disagreeing plan that has no pick of its own. Without it, those plans still stop the parse.

The import only inserts. It never updates or deletes a row. A stored plan revision or item with the same content counts as unchanged. An item whose only change is its position is listed under `moved` and keeps its stored position. A stored id with different content refuses the whole run, in the dry run and with `--apply`. An item id that does not come from its own text also refuses the run. The refusal names ids, never homework text.

### Lesson dates

Synced Google lessons all share one generic title, so a title cannot tell them apart. A private file maps each lesson date to the lesson plan it used instead. Keep it at `data/lesson-homework/dates.csv`, or set `LESSON_PLAN_DATES_PATH`. Never commit it: it records the real lesson dates. `scripts/lesson-plan-dates.example.csv` is an invented template:

```csv
date,plan
2030-01-06,07
2030-01-13,08
```

The header is exactly `date,plan`. Each row holds a lesson date (`YYYY-MM-DD`, Israel time) and a numbered lesson plan, such as `07` or `06b`. A row with no plan yet is skipped and counted under `skippedBlank`. A date can name a plan that is not imported yet. That lesson shows no homework until the plan is imported.

Deploy this version first, or start the app once locally, so that it creates `lesson_plan_dates`. Stop a local app before you import. Back up before an import into production, run the dry run, read its counts, and then apply:

```sh
npm run backup
npm run import:lesson-plan-dates
npm run import:lesson-plan-dates -- --apply
```

The date import also only inserts. It never updates or deletes a row, and a stored date with the same plan counts as unchanged. Its output holds counts, never the mapping. The file is refused before the import connects to the database when a row:

- names `syllabus` or any other plan that is not a number
- has a date that does not exist, such as `2030-02-30`
- does not have exactly two cells
- gives a date a second, different plan

A refusal names each refused row by its line number, its date cell, and its plan cell, never other cells. A date that is stored with a different plan refuses the whole run, in the dry run and with `--apply`. That refusal names the date and both plans. The import cannot change a stored date.

### Which plan a lesson shows

A lesson shows a plan when its date is mapped to the plan in `lesson_plan_dates`, its title contains one of the plan's `titleContains` phrases as whole words (any case), its title matches the plan's `titleRegex`, or it falls on one of the plan's own `lessonDates`. Synced lessons rely on the date table. Title matchers are for invented or renamed lesson titles. The syllabus covers the whole course, so no lesson shows it, whatever its matchers say. Every plan with homework, the syllabus included, is also listed under the lessons. Each plan has a revision, and the catalog shows the highest one. To change a plan's title or matchers, import the plan again with the next revision. The comments in `scripts/import-lesson-homework.ts` and `scripts/import-lesson-plan-dates.ts` list every field. `server/lesson-homework.fixture.json` is invented. Its blue hats and its cat called Zuzu are not lesson material.

### Answers and book answer keys

Snir can answer each lesson plan item where it is listed, under an opened lesson or in the index. When an item has a book answer key, **Check** saves the answer and shows whether it is correct, then shows the book's answers. When an item has no key, **Save** stores the answer as unchecked. Each try adds a new row to `lesson_homework_attempts`, and the latest try per item is shown again after a reload. The app never updates or deletes an answer.

An answer matches a book answer when the two are equal after the app folds compatibility forms (NFKC), ignores case, Romanian diacritics (cedilla ş ţ and comma-below ș ț alike), Hebrew niqqud and cantillation, extra spaces, and punctuation or quotes at the end. Punctuation inside an answer still counts. The server checks the answer. A blank or punctuation-only answer is refused with 400.

The teacher sees the same plans with Snir's latest answers, read-only. The teacher has no answer fields. A teacher's `POST /api/lesson-homework/attempts` writes nothing and returns `{ "status": "teacher-skipped" }`, as study events do. `GET /api/lesson-homework` only marks whether each item has a key (`hasKey`). `GET /api/lesson-homework/attempts` returns book answers only for items Snir has already answered.

The keys are not in Git. Keep them at `data/lesson-homework/keys.json`, or pass `--file <path>` or set `LESSON_HOMEWORK_KEYS_PATH`. `scripts/lesson-homework-keys.example.json` is an invented example:

```json
{
  "keys": [
    {
      "itemId": "hw:07:98b7f0a0a1",
      "answers": [
        "Zuzu are o pălărie albastră.",
        "Pălăria lui Zuzu este albastră."
      ]
    }
  ]
}
```

Import the homework first, so every item id exists. Then run the dry run, read its counts, and apply. `--apply` takes a backup before it inserts:

```sh
npm run import:lesson-homework-keys
npm run import:lesson-homework-keys -- --apply
```

The key import only inserts, and it never updates or deletes a row. A stored key with the same answers in the same order counts as unchanged. The whole run is refused, in the dry run and with `--apply`, when a stored key has different answers, when an id is not a lesson homework item, when an id appears twice, or when a key has no answers or a blank one. Refusals name ids. Output holds counts. Neither ever shows answer text.

The key import needs this grant for the keeper role. It is not applied yet:

```sql
GRANT SELECT, INSERT ON TABLE lesson_homework_keys TO buna_keeper_scripts;
```

`lesson_homework_attempts` gets no keeper grant. Only the app writes it.

So a backup taken as the keeper role, including the one `--apply` takes, leaves Snir's answers out. It lists `lesson_homework_attempts` under `skippedTables` in the file and names it on stderr. Any other table the role cannot read stops the backup, and it writes no file. A backup taken with the app's `DATABASE_URL` holds the answers.

`npm run import:backup` refuses a file with `skippedTables` before it connects, names those tables, and imports nothing. To restore it anyway, without the answers, pass the flag. The import then warns on stderr that those tables are empty:

```sh
npm run import:backup -- --allow-partial <backup.json>
```

All three imports connect with `BUNA_KEEPER_DATABASE_URL`, falling back to `DATABASE_URL`, or `DATABASE_PATH` locally.

## Word enrichment

`npm run import:word-enrichment` previews an enrichment file against `word_enrichment`. Add `-- --apply` to write. The import only inserts. A stored row that differs from the file refuses the whole run. The file format is described at the top of `scripts/import-word-enrichment.ts`.

The import needs this grant for the keeper role. It is not applied yet:

```sql
GRANT SELECT, INSERT ON TABLE word_enrichment TO buna_keeper_scripts;
```

`--apply` takes a backup before it writes. The keeper cannot read `lesson_homework_attempts` on purpose, so a keeper backup always leaves that table out. The import refuses to write after a backup that left any table out. To write anyway, pass the flag:

```sh
npm run import:word-enrichment -- --apply --accept-partial-backup
```

The report names the backup file and lists the tables it left out under `skippedTables`.

## Verify

```sh
npm run verify
```

This runs model tests, real HTTP tests with temporary PostgreSQL databases, calendar adapter tests with fixtures, TypeScript, a production build, and a check that Google Calendar event links and the configured account emails are absent from unauthenticated HTML. Calendar fixtures do not verify a real Google account. Separate real Neon and production HTTPS checks are recorded in `docs/production-verification.json` and `docs/DEPLOYMENT.md`. Browser checks of the UI are the `verify:*` scripts in `package.json`; their screenshots stay local and are not committed.

## Repository map

| Path                          | Contents                                                                 |
| ----------------------------- | ------------------------------------------------------------------------ |
| `src/`                        | React UI, API client, shared Zod learning schemas and rules              |
| `server/`                     | Sessions, permissions, PostgreSQL storage, Google adapter and HTTP tests |
| `scripts/`                    | Local setup, owner bootstrap, backup and package verification            |
| `docs/DEPLOYMENT.md`          | Hosting, Google consent, deployment gates and operations                 |
| `docs/ARCHITECTURE.md`        | Chosen design and tradeoffs                                              |
| `docs/decisions.tsv`          | Decision and verification trail                                          |
| `DESIGN.md`, `.impeccable/`   | Full design system, references, decisions and review notes               |
| `api/index.ts`, `vercel.json` | Vercel function entry point and deployment routing                       |

Bună is released under the MIT License; see `LICENSE`.

See `THIRD-PARTY-LICENSES.txt` for bundled library and Figtree licenses. Regenerate `dist/index.html` from source. Never edit the build directly.
