import { readFile } from "node:fs/promises";
import { Store } from "../server/store.ts";
import {
  parseLessonPlanDatesCsv,
  type LessonPlanDatesReport,
} from "../server/lesson-plan-dates.ts";

// Imports which lesson plan each calendar lesson date used. Dry run unless
// --apply. Synced lessons share one generic title, so a lesson finds its
// plan's homework by its date.
// Insert-only: a missing date is inserted, a stored date with the same plan
// is left alone, and nothing is updated or deleted. A date stored with a
// different plan refuses the whole run, in dry run and --apply alike.
// Deploy the app first so Store.open creates lesson_plan_dates. Take a backup
// with `npm run backup` before --apply.
//
// File: LESSON_PLAN_DATES_PATH, or data/lesson-homework/dates.csv. `data/` is
// gitignored. Do not commit the file: it records the real lesson dates.
// scripts/lesson-plan-dates.example.csv is an invented template:
//
//   date,plan
//   2030-01-06,07
//   2030-01-13,08
//
// The header is exactly `date,plan`. Each row is a lesson date (YYYY-MM-DD,
// Israel time) and a numbered lesson plan (07, or 06b). A row with no plan is
// skipped and counted. The file is refused before any database connection
// when a row has a date that does not exist, a plan that is not a number
// (`syllabus` included: it belongs to no lesson), other than two cells, or a
// date already given another plan. A refusal names the line, its date cell
// and its plan cell, never other cells. A date may name a plan that is not
// imported yet; that lesson shows no homework until the plan is imported.
// The output holds counts, never the mapping.

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply"))
  throw new Error("Usage: node scripts/import-lesson-plan-dates.ts [--apply]");
const apply = args.includes("--apply");
const file =
  process.env.LESSON_PLAN_DATES_PATH ?? "data/lesson-homework/dates.csv";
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
    throw new Error(`No lesson plan dates at ${file}. Nothing was written.`, {
      cause: error,
    });
  throw error;
}
const parsed = parseLessonPlanDatesCsv(text);
if (parsed.refused.length)
  throw new Error(
    [`${file} was refused. Nothing was written.`, ...parsed.refused].join("\n"),
  );

function output(report: LessonPlanDatesReport) {
  return {
    mode: apply ? "applied" : "dry-run",
    target: url ? `remote ${new URL(url).host}` : `local ${path}`,
    file,
    deletes: 0,
    updates: 0,
    dates: {
      inFile: report.inFile,
      [apply ? "inserted" : "wouldInsert"]: report.insert,
      unchanged: report.unchanged,
      skippedBlank: parsed.skippedBlank,
    },
  };
}

const store = await Store.connect(path ?? "", url);
try {
  const report = apply
    ? await store.addLessonPlanDates(parsed.rows)
    : await store.compareLessonPlanDates(parsed.rows);
  console.log(JSON.stringify(output(report), null, 2));
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "lesson_plan_dates does not exist yet. Deploy the app first; it creates the table on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
