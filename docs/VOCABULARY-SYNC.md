# Refresh vocabulary from meeting notes

The source is the teacher's lesson document. Its id comes from the `BUNA_LESSON_DOC_ID` env var or the operator's private note, and is never committed. Snir requested a sync on 4 November 2026 and chose to refresh again when asked. There is no daily job or additional Google authorization for Bună.

Read the document through the connected Google Drive tools when Snir asks for a refresh. Inspect the tab tree first. Use dated `מפגש` meeting tabs through the current date in Israel. The syllabus and `שיעור` lesson plans include future material and do not establish that a topic was covered.

If the connector times out, the supported signed-in browser export can read each meeting tab as Markdown. Capture tab IDs from the visible navigation. If a native revision is unavailable, use `browser-export-sha256:<digest>` as an explicitly labelled content fingerprint in `revisionId`.

Save a private input under `data/imports/` with the document ID, revision, retrieval time, meeting titles, dates, paragraphs, and curated words. Each word must name a meeting tab and paragraph. Add useful words, conjugated forms, and phrases from the actual notes. Normalize Romanian diacritics and obvious spelling errors. Every word needs an `english` value: a short English gloss with at least one English letter and no Hebrew, in the format of the existing English meanings. `meaning` may stay Hebrew when that is how the notes give it. The preview refuses an input with a word that has no usable `english`. Examples may normalize the source sentence. Imported vocabulary is not marked as reviewed by the teacher.

Preview the import before applying it:

```sh
node --env-file=.env.vercel.production scripts/sync-lesson-vocabulary.ts data/imports/INPUT.json
```

Create a private backup, then apply the same input:

```sh
node --env-file=.env.vercel.production scripts/backup.ts
node --env-file=.env.vercel.production scripts/sync-lesson-vocabulary.ts data/imports/INPUT.json --apply
```

The importer adds missing entries with the Lesson source. Matching entries keep their meanings, English meanings, examples, personal connections, teacher review, and practice progress. A repeat import adds no duplicates. Romanian accents remain significant, so `fată` and `față` remain separate words. Existing words are never removed because a document changes.

The workspace save and source record commit in one database transaction. The private source record is stored under `lesson-vocabulary-source:<documentId>` with the document revision, source paragraphs, and matching vocabulary IDs. Local source files and backups remain ignored by Git. Re-read the live workspace after importing and verify the old entries, lessons, and homework are intact.

## Sections

Sections are the 15 subject headings of the last tab of the lesson document, "חוברת מתכללת" (the booklet Snir studies by). A word's stored `section` is the Hebrew heading (at most 40 characters); the English label below is display only, shown as a quiet secondary line under the heading. Words that are not in the booklet stay under Unsorted. The picker lists booklet sections in booklet order (only those holding words), then any other section in first-appearance order, then Unsorted. Snir and the teacher can still change a word's section by hand in the word form, which suggests the 15 headings plus existing sections. A hand-picked section is never replaced by a sync or backfill.

| # | Hebrew heading (stored) | English label |
| --- | --- | --- |
| 1 | מדינות ולאומים | Countries & nationalities |
| 2 | ימים, חודשים ושעות | Days, months & time |
| 3 | אוכל, שתייה והזמנות במסעדה | Food, drink & ordering at a restaurant |
| 4 | קניות, מחירים, צבעים ובגדים | Shopping, prices, colors & clothes |
| 5 | שגרה יומיומית ופעלים | Daily routine & verbs |
| 6 | תיאור אנשים ומקומות | Describing people & places |
| 7 | התמצאות בעיר, תחבורה והנחיות | Getting around town, transport & directions |
| 8 | הבית שלי: חדרים ורהיטים | My home: rooms & furniture |
| 9 | מזג האוויר ועונות השנה | Weather & seasons |
| 10 | זמן פנוי ותחביבים | Free time & hobbies |
| 11 | הגוף והבריאות: אצל הרופא | Body & health: at the doctor |
| 12 | תוכניות לעתיד | Future plans |
| 13 | מה עשית אתמול? זמן עבר | What did you do yesterday? Past tense |
| 14 | נסיעות: שדה התעופה והמלון | Travel: airport & hotel |
| 15 | חזרה מסכמת ומבחן עצמי לרמת A1 | Final review & A1 self-test |

A sync input may name a `section` on a meeting, a word, or both; use the booklet's Hebrew headings. The word's own section wins. New words take it. A known word gets it only when its section is empty. Inputs without sections remain valid.

To file words that are already in the workspace, write a private `data/imports/sections-booklet-<date>.json`. It lives under `data/`, which Git ignores: never commit it or copy its word lists into the repository.

```json
{
  "note": "…",
  "sections": [{ "he": "ימים, חודשים ושעות", "en": "Days, months & time", "order": 2 }],
  "words": { "luni": "Days, months & time" },
  "words_he": { "luni": "ימים, חודשים ושעות" }
}
```

`words_he` maps each word to its Hebrew heading and wins: when it is present, the English `words` map is ignored, so long English labels cannot fail the 40-character limit. When `sections` is present, every `words_he` label must be one of its `he` values. `note`, `count` and `plan` are ignored. Keys are Romanian spellings, compared the same way the sync matches words. The older shape `{ "documentId", "tabs": { "<tabId>": "label" }, "words": { … } }` still works: a word override beats its meeting, otherwise the word takes the section of the earliest meeting in the stored source ledger, and `tabs` needs the `documentId`. `Unsorted` is reserved and cannot be used as a label.

Preview, back up, apply, then preview again:

```sh
node --env-file=.env.vercel.production scripts/assign-word-sections.ts data/imports/sections-booklet-<date>.json
node --env-file=.env.vercel.production scripts/backup.ts
node --env-file=.env.vercel.production scripts/assign-word-sections.ts data/imports/sections-booklet-<date>.json --apply
node --env-file=.env.vercel.production scripts/assign-word-sections.ts data/imports/sections-booklet-<date>.json
```

The report lists `assigned`, `alreadySet`, `unsorted`, and `bySection` (the words this run files, per Hebrew heading). Only words whose section is empty change, and only their section. The second preview must report `assigned: 0`. Saves from a browser tab still running an older version keep stored sections, because the server copies a word's section when an incoming save omits the field. Deploy the code before applying sections.

## English meanings

Every word has an English meaning in `english`, next to its `meaning` (which stays Hebrew for most booklet words). A usable gloss has at least one English letter and no Hebrew letters. The server refuses a save that adds a word, or changes a word's Romanian, meaning or English, without one, and an import whose new words lack one. Words nobody touches are not judged, so words stored before the field existed never block a rating, a teacher's check or a lesson note. A browser tab still running an older version keeps stored English meanings, as it keeps sections, but cannot add or re-word a word until it reloads: a re-worded word loses its stored gloss and the save is refused. Changing a word's English meaning clears "Meaning checked by the teacher", as a Romanian or meaning change does.

Words stored before 22 November 2026 got their English from the plan `vocabulary/english-glosses-2026-11-22.json`: one entry per word with `id`, `romanian`, `meaning` (byte for byte as exported at revision 630), `english` and `origin`. `app-meaning` copies an English meaning verbatim, `doc` is English the booklet gives itself, and `inferred` is translated from the booklet's Hebrew and needs Snir's review. The plan is lesson material, so it stays out of Git (the path is gitignored) and lives only on the operator's machine. The words in production already store its `english`; the app reads glosses from the words, never from this file. `scripts/backfill-english-glosses.ts` takes the plan's path as its argument, and its tests use their own small plan.

Deploy the code first: the old code drops `english` on its next save. Apply the plan the same day. Until it runs, the word form asks for English on every save of a booklet word, even a section or example edit, although the server would accept it.

Snir reviews the `inferred` entries in the plan file before the apply, and corrections go into the plan file, not the form. After the apply, the app does not show which glosses were inferred, a stored gloss is never replaced by a later apply, and the two words spelled `mai` cannot be saved from the form at all (the form refuses a duplicate spelling), so the plan is the only place to correct them.

Back up, preview, and apply only after Snir says yes:

```sh
node --env-file=.env.vercel.production scripts/backup.ts
node --env-file=.env.vercel.production scripts/backfill-english-glosses.ts vocabulary/english-glosses-2026-11-22.json
node --env-file=.env.vercel.production scripts/backfill-english-glosses.ts vocabulary/english-glosses-2026-11-22.json --apply
node --env-file=.env.vercel.production scripts/backfill-english-glosses.ts vocabulary/english-glosses-2026-11-22.json
```

A word gets its planned gloss only when its id, Romanian and meaning still match the plan exactly and it has no English yet. No other field and no other word changes, and a stored English meaning is never replaced. The report lists `planned`, `wouldSet` (or `set` when applied), `byOrigin`, `alreadySet`, `mismatched` (with `deleted`, `romanian-changed` or `meaning-changed`), `missingBefore`, `stillMissing` (words with no usable English after this run, by id and Romanian), `totalWords` and `revision`. The apply is one transaction; if a save lands in between it fails with 409 and writes nothing, so run it again. A word is `mismatched` when its Romanian or meaning changed after the export, even if it has English already. An apply exits 1 when `stillMissing` is not empty. The second preview must report `wouldSet: 0` and `stillMissing: []`. Then confirm `english` in `GET /api/export/words`. Words in `stillMissing` get their English in the word form.

After a rollback to code from before English meanings, the first save strips `english` from every word. Restoring a backup taken before the apply also removes every gloss. In both cases, run the preview and the apply again once the current code is back; the apply is idempotent. It restores only the plan's text: a gloss corrected in the form goes back to the plan's version, and a word added after 22 November 2026 comes back in `stillMissing`. To keep those, take a backup with `scripts/backup.ts` as above before the rollback, and restore that backup once the current code is back.

## Practice sentences

Sentence mode reads its sentences from the `practice_sentences` table: `key`, `ro`, `en`, `also` (a JSON array, `[]` when none), `meaning` (null unless the key is a homonym) and `position` (the entry's index in the seeded file, because practice rotates a word's sentences in file order), with primary key `(key, ro)`. The app creates the table on startup. The sentences are lesson material, so they stay out of Git: `server/practice-sentences.json` is gitignored. Until the table has rows, `GET /api/practice/sentences` answers 503 and Sentence mode shows its load error. A running instance keeps the sentences it first loaded, so a reseed reaches it on the next deploy or cold start.

`scripts/seed-practice-sentences.ts` reads `server/practice-sentences.json`, or the file named in `PRACTICE_SENTENCES_PATH`. It checks every entry against the sentence authoring rules and stops before connecting if any entry breaks one. It connects with `BUNA_KEEPER_DATABASE_URL`, falling back to `DATABASE_URL`, and reads no env file itself. The buna-keeper role may read and write rows but has no DDL rights. The seed only inserts and updates: it never creates, alters, drops or deletes. Deploy this version first so the app creates the table; before that, the seed stops with "practice_sentences does not exist yet".

`~/.config/buna-keeper/db.env` (mode 600) sets `BUNA_KEEPER_DATABASE_URL`. Back up, preview, apply, and preview again:

```sh
set -a; . ~/.config/buna-keeper/db.env; set +a
DATABASE_URL="$BUNA_KEEPER_DATABASE_URL" npm run backup
node scripts/seed-practice-sentences.ts
node scripts/seed-practice-sentences.ts --apply
node scripts/seed-practice-sentences.ts
```

The backup connects without DDL and includes `practice_sentences`. If the role cannot read a table, it stops with a permission error and writes no file. The preview reports `target` (the database host), `entries`, `wouldInsert`, `wouldUpdate` and `unchanged`; the apply reports `inserted`, `updated` and `unchanged` in one transaction. A sentence whose text, also, meaning or position changed is updated in place. A sentence removed from the file stays in the table. The second preview must report `wouldInsert: 0` and `wouldUpdate: 0`.

## Accepted practice answers

A curated word may include an `acceptedAnswers` array with Hebrew translations or English synonyms. The sync stores these alternatives privately with the word's current spelling and meaning. Edits to either value disable the old alternatives. Existing edited meanings are not overwritten during sync.

For existing words, `scripts/set-practice-answers.ts` accepts a private JSON map from the Romanian spelling to `{ "meaning": "saved meaning", "answers": ["accepted alternative"] }`. It updates only exact spelling and meaning matches. Run it with the production environment file and the private input path. This changes accepted answers without changing vocabulary or review progress.

Each word also stores `alsoAccepted`: `{ "he": [...], "en": [...] }`, at most 50 answers per language and 500 characters per answer. Hebrew answers need a Hebrew letter. English answers follow the English meaning rule: at least one English letter and no Hebrew. Type meaning accepts the word's meaning, its English meaning, the private aliases above and every `alsoAccepted` answer, in Hebrew or English. The field belongs to the word's id. It survives saves from an older browser tab that drops the key, and it stays when the Romanian or the meaning is edited, because the answers are synonyms of the meaning and the word form carries them through every edit. `GET /api/export/words` lists it. There is no form field for it.

`scripts/add-practice-answers.ts` fills `alsoAccepted` from a private JSON array of `{ "id": "word id", "addHebrew": [...], "addEnglish": [...] }`. The file holds lesson vocabulary, so keep it under `data/` or outside the repository: the script refuses a path inside the repository that Git does not ignore, and any path inside it when Git cannot check (no git binary, or a copy without `.git`). Preview, apply and preview again:

```sh
set -a; . ~/.config/buna-keeper/db.env; set +a
DATABASE_URL="$BUNA_KEEPER_DATABASE_URL" node scripts/add-practice-answers.ts data/imports/practice-answers.json
DATABASE_URL="$BUNA_KEEPER_DATABASE_URL" node scripts/add-practice-answers.ts data/imports/practice-answers.json --apply
DATABASE_URL="$BUNA_KEEPER_DATABASE_URL" node scripts/add-practice-answers.ts data/imports/practice-answers.json
```

Like the sentence seed, it runs as the buna-keeper role: `configuration()` reads only `DATABASE_URL`, so each command maps `BUNA_KEEPER_DATABASE_URL` onto it. The script connects without DDL. The role needs `USAGE` on the schema and `SELECT`, `INSERT` and `UPDATE` on the `workspace` and `secrets` tables (plus read access to every table the backup copies, except `lesson_homework_attempts`, which a keeper backup leaves out and names; `import:backup` refuses to restore that file without `--allow-partial`), but no right to create or alter schemas or tables.

The script matches ids against the live workspace, never a saved revision, and skips unknown ids. It only adds: no stored answer, other field or other word changes. An answer the word already accepts exactly counts as `alreadyPresent`: any alternative of its meaning, English meaning, aliases or `alsoAccepted`, split as the matcher splits them (so a meaning "mother / mom" already has "mom"), ignoring case, accents, niqqud, final letters and articles. A typo of one is not a duplicate. An answer in the wrong language is `rejected` with reason `language`; one over 500 characters or past 50 per language is rejected with `length` or `limit`. The report lists `entries`, `matched`, `unmatched` (ids only), `wouldAdd` (or `added`) per language, `alreadyPresent`, `rejected`, `totalWords`, the live `revision` and `stillLacking`: the ids of words that, after this fill, still have no Hebrew or no English answer. A coverage line on stderr counts them. `--apply` first writes a backup with the same code as `npm run backup` (to `BACKUP_DIRECTORY`, default `data/backups`) and stops if it fails. It then re-reads the workspace and saves in one transaction with the revision guard: if a save lands in between, it fails with 409 and writes nothing, so run it again. A second run reports `wouldAdd` 0 for both languages.

### How typed answers are graded

Type meaning, Type Romanian and Sentence share one matcher, `checkPracticeAnswer` in `src/practice.ts`. It ignores case, extra spaces and punctuation, including quotes, dashes, geresh, gershayim and maqaf. Hebrew niqqud, final letter forms and a leading ה (when two letters remain) are ignored. So are a leading English "the", "a" or "an" and "to" before a verb. An entry's alternatives are split on `/`, `;`, `,` and new lines, never inside parentheses or a number such as 4,5. Romanian accents are optional: an answer that differs only in accents is correct, and the feedback shows the exact spelling. Each word allows typos by its length: none up to 3 letters, one up to 6, two from 7. A word with a digit and the short function words in the matcher's list must be exact, and a plural `s` is another word. An answer with typos is correct and shows the exact spelling. In Sentence mode, another form of the word stays Almost. A correct answer with an accent or typo difference rates Difficult, not Easy, so the word comes back tomorrow. Niqqud, final letter forms, a leading ה, case and punctuation are not differences, and an answer that differs only in them still rates Easy. The server compares the answer with the other words' answers in the same direction. An answer that is exactly another word's answer, or nearer to another word than to this one, is incorrect. That covers another word's exact accented spelling, such as `față` for `fată`.

`npm run verify:practice` drives the disposable teacher-preview server as the student and verifies written answers, retries, hints, overrides, reverse spelling, and persisted review progress. It blocks external requests.

`npm run verify:sections` drives a fresh preview server through section browsing, search, Unsorted, a section-scoped practice round, keyboard selection and a section edit. Set `SECTIONS_OUTPUT` to write its screenshots and recording outside the repository.

`npm run verify:shortcuts` drives a fresh preview server through Type-mode Esc and →, Flip mode with Space, Enter, 1 / 2 / 3 and the arrows, the ignore rules (answer field, section picker, open word form), and phone taps and swipes sent as CDP touch events, including short, edge-start, vertical and reduced-motion drags. It checks the status line and `/api/state`, runs axe on every captured Flip state at 1280 and 390 (failing on serious or critical violations), measures every practice-card button at 390 against the 44px target, and fails if a 24-move drag on a 4x-throttled CPU causes a long task or more than four React commits. It also prints cold-load FCP, LCP, CLS and blocking time for Type and Flip mode on a DevTools-throttled phone, without thresholds. Set `SHORTCUTS_OUTPUT` to write its screenshots and the `shortcuts-desktop.webm` and `swipes-phone.webm` recordings outside the repository. Synthetic touches do not prove iOS Safari's scroll and back-swipe behaviour; check on a real iPhone.

`npm run verify:english` drives a fresh preview server through the English meanings: the English line under a Hebrew meaning (and none when it repeats the meaning or is missing), search by English, and the word form's keyboard path with the empty and Hebrew errors shown under the English field and on screen, a saved gloss in `/api/state`, English filled from an English meaning, and a copied gloss that follows an edited meaning. It runs axe at 1280 and 390, failing on serious or critical violations, and checks the English field is at least 44px tall at 390. Set `ENGLISH_OUTPUT` to write its screenshots outside the repository.

## Topic assignments

`scripts/import-topic-packs.ts` inserts missing rows into `word_topics` from `TOPIC_PACKS_PATH` (default `data/topic-packs.json`). It is a dry run unless `--apply`, and it never updates or deletes a row. It refuses on conflict: if any id is stored with another spelling or sphere (`differed`), or a new id repeats a spelling its sphere already holds under another id (`conflicts`), it prints the JSON report, writes nothing, takes no backup and exits non-zero with `N differed and M conflicts. Nothing was written.` This holds for the dry run and for `--apply`, where the report's `mode` is `refused`. Fix the file and run it again. A clean `--apply` writes a backup first, then inserts.

Each row's `sphere` is one of 16 topic ids from `src/topics.ts`, which the **Topics** screen shows in two groups. The twelve B1 exam topics are `family`, `home`, `city`, `shopping`, `health`, `travel`, `work`, `education`, `leisure`, `food`, `weather` and `services`. The four everyday-language topics are `time`, `countries`, `people` and `basics`. A file with any other id is refused before anything is compared.
