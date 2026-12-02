import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { Store } from "../server/store.ts";
import type { HomeworkV2Report } from "../server/lesson-homework.ts";
import { homeworkV2FileSchema } from "../src/lesson-homework.ts";

// Imports lesson plan revisions that hold exercises (v2 homework). Dry run
// unless --apply. Insert-only: a missing revision is inserted, a stored one
// with the same title, matchers, source and exercises is left alone, and
// nothing is updated or deleted. The whole run is refused, in dry run and
// --apply alike, when a stored revision holds different content, a new
// revision does not come after every stored one of its plan, an item id is
// not a lesson_homework item of its plan, a plan's exercises name another
// plan, or a revision appears twice. Refusals and output name plan keys,
// revisions, ids and counts, never text. A clean --apply with revisions to
// insert takes a backup first.
// Deploy the app first so Store.open adds lesson_homework_plans.exercises,
// and import the homework itself first so every item id exists.
//
// File: --file <path> or one path argument, else LESSON_HOMEWORK_V2_PATH,
// else data/lesson-homework/exercises.json. `data/` is gitignored.
//
// { "plans": [{ "planKey": "07", "revision": 2, "title": "…",
//   "matchers": { … }, "source": "booklet", "exercises": { "v": 2, … } }] }
//
// `exercises` follows src/homework-v2.ts. Its `hasKey` flags are advisory:
// the app reads them from lesson_homework_keys.
// scripts/lesson-homework-v2.example.json is an invented example.

const usage =
  "Usage: node scripts/import-lesson-homework-v2.ts [--dry-run | --apply] [--file <path> | <path>]";
let options: { apply?: boolean; "dry-run"?: boolean; file?: string };
let positionals: string[];
try {
  ({ values: options, positionals } = parseArgs({
    options: {
      apply: { type: "boolean" },
      "dry-run": { type: "boolean" },
      file: { type: "string" },
    },
    allowPositionals: true,
  }));
} catch {
  throw new Error(usage);
}
if (
  (options.apply && options["dry-run"]) ||
  positionals.length > 1 ||
  (options.file !== undefined && positionals.length > 0)
)
  throw new Error(usage);
const apply = options.apply === true;
const file =
  options.file ??
  positionals[0] ??
  process.env.LESSON_HOMEWORK_V2_PATH ??
  "data/lesson-homework/exercises.json";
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
    throw new Error(
      `No lesson homework exercises at ${file}. Nothing was written.`,
      { cause: error },
    );
  throw error;
}
// No cause: JSON.parse quotes the text around the error, which can be lesson text.
let raw: unknown;
try {
  raw = JSON.parse(text);
} catch {
  throw new Error(`${file} is not JSON. Nothing was written.`);
}
const parsed = homeworkV2FileSchema.safeParse(raw);
if (!parsed.success) {
  console.error(
    JSON.stringify(
      {
        file,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          code: issue.code,
        })),
      },
      null,
      2,
    ),
  );
  throw new Error(
    `${file} breaks the lesson homework exercises rules. Nothing was written.`,
  );
}
const { plans } = parsed.data;

const execute = promisify(execFile);
/** backup.ts reads DATABASE_URL, and refuses a local file on a Vercel build. */
function backupChildEnv(databaseUrl: string | null): NodeJS.ProcessEnv {
  if (databaseUrl) return { ...process.env, DATABASE_URL: databaseUrl };
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: "" };
  delete env.VERCEL;
  delete env.VERCEL_ENV;
  delete env.VERCEL_PROJECT_PRODUCTION_URL;
  if (env.NODE_ENV === "production") env.NODE_ENV = "test";
  return env;
}
async function backupFirst(): Promise<string> {
  const script = fileURLToPath(new URL("./backup.ts", import.meta.url));
  const { stdout, stderr } = await execute(process.execPath, [script], {
    env: backupChildEnv(url),
  });
  process.stderr.write(stderr);
  const saved = stdout.match(/saved to (.+)\n/u);
  if (!saved)
    throw new Error("Backup did not report a file. Nothing was written.");
  return saved[1] ?? "";
}

const output = (report: HomeworkV2Report) => ({
  mode: apply ? "apply" : "dry-run",
  plans: {
    inFile: report.plans.inFile,
    [apply ? "inserted" : "wouldInsert"]: report.plans.insert,
    unchanged: report.plans.unchanged,
    conflicts: report.conflicts.length,
  },
  items: {
    total: report.items.total,
    unknownIds: report.unknownIds.length,
    keyed: report.items.keyed,
  },
  updates: 0,
  deletes: 0,
});

process.stderr.write(
  `Target: ${url ? `remote ${new URL(url).host}` : `local ${path}`}\n`,
);
const store = await Store.connect(path ?? "", url);
try {
  let report = await store.compareLessonHomeworkV2(plans);
  if (apply && report.plans.insert > 0) {
    await store.close();
    process.stderr.write(`Backup: ${await backupFirst()}\n`);
    const writing = await Store.connect(path ?? "", url);
    try {
      report = await writing.addLessonHomeworkV2(plans);
    } finally {
      await writing.close();
    }
  }
  console.log(JSON.stringify(output(report), null, 2));
} catch (error) {
  const code = (error as { code?: unknown }).code;
  if (code === "42P01" || code === "42703")
    throw new Error(
      "lesson_homework_plans.exercises or a lesson homework table does not exist yet. Deploy the app first; it adds them on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
