import { readFile } from "node:fs/promises";
import { Store } from "../server/store.ts";
import {
  writingContentSchema,
  type WritingImportDiff,
} from "../src/writing.ts";

// Imports writing prompts and phrase-bank rows. Dry run unless --apply.
// Add-only: an id that already exists is skipped, even when the file differs.
// A correction ships as a new id. Nothing here deletes, drops or creates a
// table. Deploy the app first so Store.open creates writing_prompts and
// phrase_bank. Take a backup with `npm run backup` before --apply.
//
// File: WRITING_CONTENT_PATH, or data/writing/writing.json. `data/` is gitignored.
// The default stays out of data/exam/: the exam importer reads every JSON file there.
// Do not commit prompts, phrases, lesson-derived text, or official paper text.
//
// {
//   "prompts": [
//     {
//       "id": "city-letter-1",          // lowercase letters, numbers, hyphens
//       "task": "A",                    // A letter or B presentation/narration/essay
//       "sphere": "problems in the city",
//       "register": "semi-formal",      // A: informal | semi-formal
//                                       // B: presentation | narration | essay
//       "prompt": "The task, in Romanian or the language you want Snir to read.",
//       "supportPoints": ["every bullet the text must cover"],
//       "minWords": 70,                 // A is 70 and 80. B is 90 and 100.
//       "maxWords": 80,
//       "source": "generated",          // generated | public-domain | teacher
//       "teacherChecked": false
//     }
//   ],
//   "phrases": [
//     {
//       "id": "opening-informal-1",
//       "kind": "opening",              // opening | closing | connector | opinion
//                                       // | request | complaint | thanks
//       "register": "informal",         // informal | semi-formal | neutral
//                                       // neutral shows for every task
//       "romanian": "Dragă Ana,",
//       "gloss": "Dear Ana,",           // English gloss, required
//       "hebrew": "אנה היקרה,",          // optional
//       "tags": ["letter"]              // optional, default []
//     }
//   ]
// }
//
// Ids are unique within prompts and within phrases. The same id may exist in
// both lists. An empty list is valid. A second run that changes an existing
// id reports it under `differed` and leaves the stored row as it was.

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply"))
  throw new Error("Usage: node scripts/import-writing-content.ts [--apply]");
const apply = args.includes("--apply");
const file = process.env.WRITING_CONTENT_PATH ?? "data/writing/writing.json";
const url =
  process.env.BUNA_KEEPER_DATABASE_URL || process.env.DATABASE_URL || null;
const path = process.env.DATABASE_PATH;
if (!url && !path)
  throw new Error(
    "Set BUNA_KEEPER_DATABASE_URL (or DATABASE_URL), or DATABASE_PATH for a local database.",
  );

let text: string;
try {
  text = await readFile(file, "utf8");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === "ENOENT")
    throw new Error(`No writing content at ${file}. Nothing was written.`, {
      cause: error,
    });
  throw error;
}
let raw: unknown;
try {
  raw = JSON.parse(text);
} catch (error) {
  throw new Error(`${file} is not JSON. Nothing was written.`, {
    cause: error,
  });
}
const parsed = writingContentSchema.safeParse(raw);
if (!parsed.success) {
  console.error(JSON.stringify({ file, issues: parsed.error.issues }, null, 2));
  throw new Error(
    `${file} breaks the writing content rules. Nothing was written.`,
  );
}

function report(diff: WritingImportDiff, applied: boolean) {
  return {
    inFile: diff.inFile,
    [applied ? "inserted" : "wouldInsert"]: diff.insert,
    unchanged: diff.unchanged,
    differed: diff.differed,
    notInFile: diff.notInFile,
  };
}

const store = await Store.connect(path ?? "", url);
try {
  const plan = apply
    ? await store.applyWritingContent(parsed.data)
    : await store.planWritingContent(parsed.data);
  const differed = [...plan.prompts.differed, ...plan.phrases.differed];
  console.log(
    JSON.stringify(
      {
        mode: apply ? "applied" : "dry-run",
        target: url ? `remote ${new URL(url).host}` : `local ${path}`,
        file,
        deletes: 0,
        prompts: report(plan.prompts, apply),
        phrases: report(plan.phrases, apply),
        ...(differed.length
          ? {
              note: "Rows with the same id and different content were left unchanged. Publish a correction as a new id.",
            }
          : {}),
      },
      null,
      2,
    ),
  );
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "writing_prompts or phrase_bank does not exist yet. Deploy the app first; it creates the tables on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
