import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { z } from "zod";
import { Store } from "../server/store.ts";
import type { HomeworkKeysReport } from "../server/lesson-homework.ts";
import {
  homeworkItemIdPattern,
  homeworkKeysFileSchema,
} from "../src/lesson-homework.ts";

// Imports book answer keys for lesson homework items. Dry run unless --apply.
// Insert-only: a missing key is inserted, a stored key with the same answers
// is left alone, and nothing is updated or deleted. The whole run is refused,
// in dry run and --apply alike, when a stored key holds different answers
// (order counts) or an item id is not in lesson_homework. Refusals and output
// name ids and counts, never answer text. A clean --apply with keys to insert
// takes a backup first.
// Deploy the app first so Store.open creates lesson_homework_keys, and import
// the homework itself first so every item id exists.
//
// File: --file <path> or one path argument, else LESSON_HOMEWORK_KEYS_PATH,
// else data/lesson-homework/keys.json. `data/` is gitignored. Do not commit
// the file: it holds the book's answers.
//
// {
//   "keys": [
//     {
//       "itemId": "hw:07:0123456789",   // an id from the homework import
//       "answers": [                    // 1 to 50, each checked the same way
//         "Zuzu are o pălărie albastră.",
//         "Pălăria lui Zuzu este albastră."
//       ]
//     }
//   ]
// }
//
// An answer matches ignoring case, diacritics, niqqud, extra spaces, and
// punctuation or quotes at the end. Punctuation inside an answer counts.
// scripts/lesson-homework-keys.example.json is an invented example.

const usage =
  "Usage: node scripts/import-lesson-homework-keys.ts [--dry-run | --apply] [--file <path> | <path>]";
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
  process.env.LESSON_HOMEWORK_KEYS_PATH ??
  "data/lesson-homework/keys.json";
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
      `No lesson homework keys at ${file}. Nothing was written.`,
      {
        cause: error,
      },
    );
  throw error;
}
// No cause: JSON.parse quotes the text around the error, which can be an answer.
let raw: unknown;
try {
  raw = JSON.parse(text);
} catch {
  throw new Error(`${file} is not JSON. Nothing was written.`);
}
const parsed = homeworkKeysFileSchema.safeParse(raw);
if (!parsed.success) {
  const keysInFile =
    z.object({ keys: z.array(z.unknown()) }).safeParse(raw).data?.keys ?? [];
  /** The id of the key an issue sits in, when the file gives a valid one. */
  const itemIdAt = ([top, index]: readonly PropertyKey[]) => {
    const key = z
      .object({ itemId: z.string().regex(homeworkItemIdPattern) })
      .safeParse(
        top === "keys" && typeof index === "number"
          ? keysInFile[index]
          : undefined,
      );
    return key.success ? { itemId: key.data.itemId } : {};
  };
  console.error(
    JSON.stringify(
      {
        file,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          ...itemIdAt(issue.path),
          code: issue.code,
        })),
      },
      null,
      2,
    ),
  );
  throw new Error(
    `${file} breaks the lesson homework key rules. Nothing was written.`,
  );
}
const { keys } = parsed.data;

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

function output(report: HomeworkKeysReport, backup: string | null) {
  return {
    mode: apply ? "applied" : "dry-run",
    target: url ? `remote ${new URL(url).host}` : `local ${path}`,
    file,
    deletes: 0,
    updates: 0,
    keys: {
      inFile: report.inFile,
      [apply ? "inserted" : "wouldInsert"]: report.insert,
      unchanged: report.unchanged,
      conflicts: report.conflicts.length,
      unknownItems: report.unknownItems.length,
    },
    ...(apply ? { backup } : {}),
  };
}

const store = await Store.connect(path ?? "", url);
try {
  let report = await store.compareLessonHomeworkKeys(keys);
  let backup: string | null = null;
  if (apply && report.insert > 0) {
    await store.close();
    backup = await backupFirst();
    const writing = await Store.connect(path ?? "", url);
    try {
      report = await writing.addLessonHomeworkKeys(keys);
    } finally {
      await writing.close();
    }
  }
  console.log(JSON.stringify(output(report, backup), null, 2));
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "lesson_homework_keys or lesson_homework does not exist yet. Deploy the app first; it creates the tables on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
