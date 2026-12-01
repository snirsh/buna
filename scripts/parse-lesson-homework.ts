import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  blocksFromFile,
  formatHomeworkReport,
  HomeworkCopyMismatchError,
  homeworkManifestSchema,
  parseLessonHomework,
  type CopyMismatch,
  type CopyPick,
} from "../server/lesson-homework-parser.ts";
import { planKeySchema } from "../src/lesson-homework.ts";

// Parses private exports of the teacher's lesson-plan notebook into the
// homework import file. Reads nothing from the network and writes one file.
// Do not commit the manifest, the exports, or the output: `data/` is gitignored.
//
//   node scripts/parse-lesson-homework.ts [--copy-mismatch=refuse|first|last]
//                                         [--copy-mismatch-plan=06b:first,07:last]
//                                         [--skip-trailing-markdown]
//
// Manifest: LESSON_HOMEWORK_SOURCES, or data/lesson-homework/sources.json.
// Output:   LESSON_HOMEWORK_PATH, or data/lesson-homework/homework.json.
// Then import the output with `npm run import:lesson-homework`.
//
// {
//   "sources": [
//     { "file": "exports/booklet.docx", "kind": "booklet" },
//     { "file": "exports/plan-03.md", "kind": "lesson-plan", "planKey": "03" },
//     { "file": "exports/plan-06b.json", "kind": "lesson-plan" },
//     { "file": "exports/syllabus.md", "kind": "syllabus" }
//   ],
//   "titles": { "07": "Lesson 7: the red house" },             // optional
//   "matchers": {                                              // optional
//     "07": { "titleContains": ["lesson 7"], "titleRegex": null,
//             "lessonDates": ["2026-12-02"] }                  // dates optional
//   },
//   "revision": 1                                              // optional, default 1
// }
//
// File paths are relative to the manifest. The extension picks the reader:
// .md, .markdown and .txt are markdown, .json is { "blocks": [...] } (see
// blockSchema), .docx is read directly. A lesson-plan without planKey takes
// the key of its first "PLANURI DE LECȚIE 03" banner. A booklet takes its keys
// from its banners. A syllabus is always the plan "syllabus", even when it
// opens with a table of contents listing lessons 1-12.
//
// Titles: the manifest's "titles" first. Plans 06b-20 default to the English
// section labels in docs/VOCABULARY-SYNC.md, "syllabus" to "Course syllabus",
// and any other plan to "Lesson plan NN".
//
// What each line is (server/lesson-homework-parser.ts `classify`), first match wins:
//   banner             "PLANURI DE LECȚIE 07" in a paragraph or any table cell.
//                      Ț, Ţ or T, any case, the number may carry a letter (06b).
//   homework heading   After dropping a leading #/##/###, ■ and "1." and a
//                      trailing colon: exactly "שיעורי בית"; or "שיעורי בית – Temă"
//                      (– - or —); or "שיעור 4 – שיעורי בית"; or "חלק 9 – שיעורי בית";
//                      or a title of at most 45 characters that contains
//                      שיעורי בית and is not a list item. "1. שיעורי בית" is a
//                      heading, "1. לבדוק שיעורי בית במחברת" is an item.
//   lesson heading     "שיעור 4 – Culori" or "Lesson 4", at most 60 characters,
//                      not a list item, without שיעורי בית.
//   structural heading Heading level 1 or 2 (Word Heading1/Heading2/Title, or # / ##).
//   subhead            A "■ Vocabular:" line. It names the group of the items below it.
//   item               Word numbering, a typed "1." or "1)", or a typed bullet
//                      * - • · ▪ ◦ ●. The marker is dropped from the body.
//   plain              Anything else.
// A table that is not a banner gives one item per non-empty row, its
// non-empty cells joined with " · ".
//
// lesson-plan and syllabus: homework runs from a homework heading to the next
// homework heading, lesson heading, banner, or level 1/2 heading. It keeps
// numbered, bullet and plain lines and table rows. Every block in a source
// joins the same plan. A block under a typed "### שיעורי בית" heading that
// follows an already collected block and has more than 8 items may be a
// pasted copy. It is kept unless --skip-trailing-markdown, which skips and
// reports it.
//
// booklet: each banner starts a copy of the plan it names. Content before the
// first banner is plan 06b. Homework starts at the segment's first homework
// heading and ends at a lesson heading, a level 1/2 heading, or a second
// homework heading without ■; everything after that up to the next banner is
// reported as unattributed and never given to the plan. Inside the homework
// every ■ line is a group label, even "■ שיעורי בית לשבוע הבא:". It keeps
// numbered and bullet items and table rows; plain lines are skipped and counted.
//
// Copies: a lesson-plan or syllabus source is one copy of its plan, and so is
// each booklet segment. When a plan has several copies (the booklet's two
// pastes, or its 06b fragment and the 06b tab) their items are compared by
// style, body and group. Equal copies become one plan. Different copies are
// reported and the run stops with exit 1 and writes nothing, unless a flag
// picks a copy (still reported). --copy-mismatch-plan=KEY:first|last,... picks
// for the plans it names; it may repeat, and naming a plan both first and last
// is a usage error. --copy-mismatch=first|last picks for every other plan.
// First and last follow manifest order, and within a booklet, banner order.
//
// The report lists each plan, its copies, item counts by style, group count,
// skipped plain lines, skipped trailing blocks and unattributed blocks. It
// never prints item text.

const usage =
  "Usage: node scripts/parse-lesson-homework.ts [--copy-mismatch=refuse|first|last] [--copy-mismatch-plan=06b:first,07:last] [--skip-trailing-markdown]";
let copyMismatch: CopyMismatch = "refuse";
const copyMismatchByPlan: Record<string, CopyPick> = {};
let skipTrailingMarkdown = false;
for (const arg of process.argv.slice(2)) {
  const mismatch = /^--copy-mismatch=(refuse|first|last)$/u.exec(arg)?.[1];
  const picks = /^--copy-mismatch-plan=(.+)$/u.exec(arg)?.[1];
  if (mismatch) copyMismatch = mismatch as CopyMismatch;
  else if (picks)
    for (const entry of picks.split(",")) {
      const [, planKey, pick] = /^([^:]+):(first|last)$/u.exec(entry) ?? [];
      if (!pick || !planKeySchema.safeParse(planKey).success)
        throw new Error(`Bad --copy-mismatch-plan entry "${entry}". ${usage}`);
      if (
        Object.hasOwn(copyMismatchByPlan, planKey) &&
        copyMismatchByPlan[planKey] !== pick
      )
        throw new Error(
          `--copy-mismatch-plan names plan ${planKey} both first and last. ${usage}`,
        );
      copyMismatchByPlan[planKey] = pick as CopyPick;
    }
  else if (arg === "--skip-trailing-markdown") skipTrailingMarkdown = true;
  else throw new Error(usage);
}

const manifestPath = resolve(
  process.env.LESSON_HOMEWORK_SOURCES ?? "data/lesson-homework/sources.json",
);
const outputPath = resolve(
  process.env.LESSON_HOMEWORK_PATH ?? "data/lesson-homework/homework.json",
);

const manifest = homeworkManifestSchema.parse(
  JSON.parse(await readFile(manifestPath, "utf8")),
);
const sources = await Promise.all(
  manifest.sources.map(async (source) => {
    const path = resolve(dirname(manifestPath), source.file);
    try {
      return {
        ...source,
        name: source.file,
        blocks: blocksFromFile(path, await readFile(path)),
      };
    } catch (error) {
      throw new Error(`Could not read ${source.file}.`, { cause: error });
    }
  }),
);

let result;
try {
  result = parseLessonHomework(sources, {
    titles: manifest.titles,
    matchers: manifest.matchers,
    revision: manifest.revision,
    copyMismatch,
    copyMismatchByPlan,
    skipTrailingMarkdown,
  });
} catch (error) {
  if (!(error instanceof HomeworkCopyMismatchError)) throw error;
  console.log(formatHomeworkReport(error.report));
  console.error(
    `${error.message} Nothing was written. Rerun with --copy-mismatch-plan=KEY:first or KEY:last for each plan, or --copy-mismatch=first or --copy-mismatch=last for every plan without a pick.`,
  );
  process.exitCode = 1;
}

if (result) {
  await mkdir(dirname(outputPath), { recursive: true });
  const temporary = `${outputPath}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(result.content, null, 2)}\n`);
    await rename(temporary, outputPath);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  console.log(formatHomeworkReport(result.report));
  console.log(
    `Wrote ${result.content.plans.length} plans and ${result.content.items.length} items to ${outputPath}.`,
  );
}
