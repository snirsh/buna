import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { examContentProblems, examItemSchema } from "../src/exam.ts";
import { Store } from "../server/store.ts";

// Adds exam items from data/exam/*.json. A dry run unless --apply. It inserts
// ids that are missing, skips ids that already exist, and reports ids whose
// stored row differs. A correction ships as a new id. Nothing here deletes,
// updates, or creates a table. Official papers and lesson text do not belong
// in these files.
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply"))
  throw new Error("Usage: node scripts/import-exam-content.ts [--apply]");
const apply = args.includes("--apply");
const target = process.env.EXAM_CONTENT_PATH ?? "data/exam";
const url =
  process.env.BUNA_KEEPER_DATABASE_URL || process.env.DATABASE_URL || null;
const path = process.env.DATABASE_PATH;
if (!url && !path)
  throw new Error(
    "Set BUNA_KEEPER_DATABASE_URL (or DATABASE_URL), or DATABASE_PATH for a local database.",
  );

const files = await contentFiles(target);
const loaded: unknown[] = [];
const invalid: { file: string; problems: unknown }[] = [];
for (const file of files) {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    invalid.push({
      file,
      problems: error instanceof Error ? error.message : "Unreadable JSON.",
    });
    continue;
  }
  const parsed = z.array(examItemSchema).safeParse(json);
  if (!parsed.success) {
    invalid.push({
      file,
      problems: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
    continue;
  }
  loaded.push(...parsed.data);
}
const items = z.array(examItemSchema).parse(loaded);
const problems = examContentProblems(items);
if (invalid.length || problems.length) {
  console.error(JSON.stringify({ invalid, problems }, null, 2));
  throw new Error("Exam content breaks the item rules. Nothing was written.");
}

if (!items.length) {
  console.log(
    JSON.stringify(
      {
        mode: apply ? "applied" : "dry-run",
        target: url ? `remote ${new URL(url).host}` : `local ${path}`,
        directory: target,
        files,
        items: 0,
        note: "No exam JSON files. Nothing was written.",
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const store = await Store.connect(path ?? "", url);
try {
  const present = z
    .object({
      items: z.string().nullable(),
      attempts: z.string().nullable(),
    })
    .parse(
      (
        await store.db.query(
          "SELECT to_regclass('exam_items') AS items, to_regclass('exam_attempts') AS attempts",
        )
      ).rows[0],
    );
  if (!present.items || !present.attempts)
    throw new Error(
      "exam_items does not exist yet. Deploy the app first; it creates the table on startup.",
    );
  let backup: string | null = null;
  if (apply) backup = await takeBackup(url);
  const report = apply
    ? await store.addExamItems(items)
    : await store.compareExamItems(items);
  console.log(
    JSON.stringify(
      {
        mode: apply ? "applied" : "dry-run",
        target: url ? `remote ${new URL(url).host}` : `local ${path}`,
        directory: target,
        files,
        items: items.length,
        [apply ? "inserted" : "wouldInsert"]: report.inserted,
        unchanged: report.unchanged,
        differed: report.differed,
        ...(backup ? { backup } : {}),
      },
      null,
      2,
    ),
  );
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "exam_items does not exist yet. Deploy the app first; it creates the table on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}

async function contentFiles(directory: string): Promise<string[]> {
  const info = await stat(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) return [];
  if (info.isFile()) return [directory];
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".json"))
    .sort();
  return names.map((name) => join(directory, name));
}

async function takeBackup(databaseUrl: string | null): Promise<string> {
  const script = fileURLToPath(new URL("./backup.ts", import.meta.url));
  const env = databaseUrl
    ? { ...process.env, DATABASE_URL: databaseUrl }
    : process.env;
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [script], {
      env,
    });
    return stdout.trim();
  } catch (error) {
    const failed = error as { stderr?: string; stdout?: string };
    throw new Error(
      `Backup failed, so nothing was written. ${failed.stderr ?? failed.stdout ?? ""}`.trim(),
      { cause: error },
    );
  }
}
