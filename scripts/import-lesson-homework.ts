import { readFile } from "node:fs/promises";
import { Store } from "../server/store.ts";
import type { HomeworkImportReport } from "../server/lesson-homework.ts";
import { homeworkContentSchema } from "../src/lesson-homework.ts";

// Imports the lesson-plan homework catalog. Dry run unless --apply.
// Insert-only: a missing plan revision or item id is inserted, a stored one
// that matches is left alone, and nothing is updated or deleted. A stored id
// or plan revision whose content differs refuses the whole run, in dry run
// and --apply alike, and so does an item id that does not come from its body.
// To change a plan's title or matchers, import the plan again with a higher
// revision; the catalog shows each plan's highest revision.
// Deploy the app first so Store.open creates lesson_homework_plans and
// lesson_homework. Take a backup with `npm run backup` before --apply.
//
// File: LESSON_HOMEWORK_PATH, or data/lesson-homework/homework.json, which
// `npm run parse:lesson-homework` writes. `data/` is gitignored. Do not commit
// the file: it holds the teacher's lesson-plan text.
//
// {
//   "plans": [
//     {
//       "planKey": "07",                // two digits, optional letter (06b), or a word key (syllabus)
//       "revision": 1,                  // the highest stored revision is shown
//       "title": "Lesson 7: Zuzu's blue hat",
//       "matchers": {
//         "titleContains": ["lesson 7", "שיעור 7"],  // whole words, any case
//         "titleRegex": null,           // or a pattern, matched with flags "iu"
//         "lessonDates": ["2026-12-02"] // optional: lessons on these dates (Israel time)
//       },
//       "source": "booklet"             // lesson-plan | booklet | syllabus
//     }
//   ],
//   "items": [
//     {
//       "id": "hw:07:0123456789",       // homeworkItemIds(planKey, bodies); a repeat body gets -2
//       "planKey": "07",
//       "position": 0,                  // order within the plan
//       "body": "Scrie trei propoziții despre pălăria albastră.",
//       "style": "numbered",            // numbered | bullet | plain | table
//       "groupLabel": "Pălării",        // nearest ■ subhead, or null
//       "source": "booklet"
//     }
//   ]
// }
//
// A stored item whose only change is its position is reported under `moved`
// and keeps its stored position.

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply"))
  throw new Error("Usage: node scripts/import-lesson-homework.ts [--apply]");
const apply = args.includes("--apply");
const file =
  process.env.LESSON_HOMEWORK_PATH ?? "data/lesson-homework/homework.json";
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
    throw new Error(`No lesson homework at ${file}. Nothing was written.`, {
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
const parsed = homeworkContentSchema.safeParse(raw);
if (!parsed.success) {
  console.error(JSON.stringify({ file, issues: parsed.error.issues }, null, 2));
  throw new Error(
    `${file} breaks the lesson homework rules. Nothing was written.`,
  );
}

const inserted = apply ? "inserted" : "wouldInsert";
function output(report: HomeworkImportReport) {
  return {
    mode: apply ? "applied" : "dry-run",
    target: url ? `remote ${new URL(url).host}` : `local ${path}`,
    file,
    deletes: 0,
    updates: 0,
    plans: {
      inFile: report.plans.inFile,
      [inserted]: report.plans.insert,
      unchanged: report.plans.unchanged,
    },
    items: {
      inFile: report.items.inFile,
      [inserted]: report.items.insert,
      unchanged: report.items.unchanged,
      moved: report.items.moved,
    },
  };
}

const store = await Store.connect(path ?? "", url);
try {
  const report = apply
    ? await store.addLessonHomework(parsed.data)
    : await store.compareLessonHomework(parsed.data);
  console.log(JSON.stringify(output(report), null, 2));
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "lesson_homework_plans or lesson_homework does not exist yet. Deploy the app first; it creates the tables on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
