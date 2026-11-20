# Refresh vocabulary from meeting notes

The source is [Teacher's lesson document](https://docs.google.com/document/d/BUNA_LESSON_DOC_ID/edit). Snir requested a sync on 4 November 2026 and chose to refresh again when asked. There is no daily job or additional Google authorization for Bună.

Read the document through the connected Google Drive tools when Snir asks for a refresh. Inspect the tab tree first. Use dated `מפגש` meeting tabs through the current date in Israel. The syllabus and `שיעור` lesson plans include future material and do not establish that a topic was covered.

If the connector times out, the supported signed-in browser export can read each meeting tab as Markdown. Capture tab IDs from the visible navigation. If a native revision is unavailable, use `browser-export-sha256:<digest>` as an explicitly labelled content fingerprint in `revisionId`.

Save a private input under `data/imports/` with the document ID, revision, retrieval time, meeting titles, dates, paragraphs, and curated words. Each word must name a meeting tab and paragraph. Add useful words, conjugated forms, and phrases from the actual notes. Normalize Romanian diacritics and obvious spelling errors. The initial sync uses English meanings, matching Snir's existing vocabulary. Examples may normalize the source sentence. Imported vocabulary is not marked as reviewed by Teacher.

Preview the import before applying it:

```sh
node --env-file=.env.vercel.production scripts/sync-lesson-vocabulary.ts data/imports/INPUT.json
```

Create a private backup, then apply the same input:

```sh
node --env-file=.env.vercel.production scripts/backup.ts
node --env-file=.env.vercel.production scripts/sync-lesson-vocabulary.ts data/imports/INPUT.json --apply
```

The importer adds missing entries with the Lesson source. Matching entries keep their meanings, examples, personal connections, teacher review, and practice progress. A repeat import adds no duplicates. Romanian accents remain significant, so `fată` and `față` remain separate words. Existing words are never removed because a document changes.

The workspace save and source record commit in one database transaction. The private source record is stored under `lesson-vocabulary-source:<documentId>` with the document revision, source paragraphs, and matching vocabulary IDs. Local source files and backups remain ignored by Git. Re-read the live workspace after importing and verify the old entries, lessons, and homework are intact.

## Sections

Sections are the 15 subject headings of the last tab of the lesson document, "חוברת מתכללת" (the booklet Snir studies by). A word's stored `section` is the Hebrew heading (at most 40 characters); the English label below is display only, shown as a quiet secondary line under the heading. Words that are not in the booklet stay under Unsorted. The picker lists booklet sections in booklet order (only those holding words), then any other section in first-appearance order, then Unsorted. Snir and Teacher can still change a word's section by hand in the word form, which suggests the 15 headings plus existing sections. A hand-picked section is never replaced by a sync or backfill.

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

## Accepted practice answers

A curated word may include an `acceptedAnswers` array with Hebrew translations or English synonyms. The sync stores these alternatives privately with the word's current spelling and meaning. Edits to either value disable the old alternatives. Existing edited meanings are not overwritten during sync.

For existing words, `scripts/set-practice-answers.ts` accepts a private JSON map from the Romanian spelling to `{ "meaning": "saved meaning", "answers": ["accepted alternative"] }`. It updates only exact spelling and meaning matches. Run it with the production environment file and the private input path. This changes accepted answers without changing vocabulary or review progress.

`npm run verify:practice` drives the disposable teacher-preview server as the student and verifies written answers, retries, hints, overrides, reverse spelling, and persisted review progress. It blocks external requests.

`npm run verify:sections` drives a fresh preview server through section browsing, search, Unsorted, a section-scoped practice round, keyboard selection and a section edit. Set `SECTIONS_OUTPUT` to write its screenshots and recording outside the repository.

`npm run verify:shortcuts` drives a fresh preview server through Type-mode Esc and →, Flip mode with Space, Enter, 1 / 2 / 3 and the arrows, the ignore rules (answer field, section picker, open word form), and phone taps and swipes sent as CDP touch events, including short, edge-start, vertical and reduced-motion drags. It checks the status line and `/api/state`, runs axe on every captured Flip state at 1280 and 390 (failing on serious or critical violations), measures every practice-card button at 390 against the 44px target, and fails if a 24-move drag on a 4x-throttled CPU causes a long task or more than four React commits. It also prints cold-load FCP, LCP, CLS and blocking time for Type and Flip mode on a DevTools-throttled phone, without thresholds. Set `SHORTCUTS_OUTPUT` to write its screenshots and the `shortcuts-desktop.webm` and `swipes-phone.webm` recordings outside the repository. Synthetic touches do not prove iOS Safari's scroll and back-swipe behaviour; check on a real iPhone.
