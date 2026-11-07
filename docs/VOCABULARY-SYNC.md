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

## Accepted practice answers

A curated word may include an `acceptedAnswers` array with Hebrew translations or English synonyms. The sync stores these alternatives privately with the word's current spelling and meaning. Edits to either value disable the old alternatives. Existing edited meanings are not overwritten during sync.

For existing words, `scripts/set-practice-answers.ts` accepts a private JSON map from the Romanian spelling to `{ "meaning": "saved meaning", "answers": ["accepted alternative"] }`. It updates only exact spelling and meaning matches. Run it with the production environment file and the private input path. This changes accepted answers without changing vocabulary or review progress.

`npm run verify:practice` drives the disposable teacher-preview server as the student and verifies written answers, retries, hints, overrides, reverse spelling, and persisted review progress. It blocks external requests.
