import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { Store } from "../server/store.ts";
import {
  normalizeTopicAssignment,
  topicFileProblems,
  topicPackFileSchema,
} from "../src/topics.ts";

// Inserts missing topic assignments into word_topics. A dry run unless
// --apply. It never updates or deletes a row: a changed id is reported and
// left as stored, and a correction ships as a new id. The app creates the
// table. Take a backup before the first insert.
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply"))
  throw new Error("Usage: node scripts/import-topic-packs.ts [--apply]");
const apply = args.includes("--apply");
const file = process.env.TOPIC_PACKS_PATH ?? "data/topic-packs.json";
const url =
  process.env.BUNA_KEEPER_DATABASE_URL || process.env.DATABASE_URL || null;
const path = process.env.DATABASE_PATH;
if (!url && !path)
  throw new Error(
    "Set BUNA_KEEPER_DATABASE_URL (or DATABASE_URL), or DATABASE_PATH for a local database.",
  );

const parsed = topicPackFileSchema.parse(
  JSON.parse(await readFile(file, "utf8")),
);
const problems = topicFileProblems(parsed);
if (problems.length) {
  console.error(JSON.stringify({ file, problems }, null, 2));
  throw new Error(`${file} breaks the topic-pack rules. Nothing was written.`);
}
const assignments = parsed.assignments.map((row) =>
  normalizeTopicAssignment(row),
);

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
  const { stdout } = await execute(process.execPath, [script], {
    env: backupChildEnv(url),
  });
  const saved = stdout.match(/saved to (.+)\n/u);
  if (!saved)
    throw new Error("Backup did not report a file. Nothing was written.");
  return saved[1] ?? "";
}

const store = await Store.connect(path ?? "", url);
try {
  const plan = await store.compareTopicAssignments(assignments);
  let inserted = 0;
  let backup: string | null = null;
  if (apply && plan.insert.length) {
    await store.close();
    backup = await backupFirst();
    const writing = await Store.connect(path ?? "", url);
    try {
      inserted = await writing.insertTopicAssignments(plan.insert);
    } finally {
      await writing.close();
    }
  }
  const report = {
    mode: apply ? "applied" : "dry-run",
    target: url ? `remote ${new URL(url).host}` : `local ${path}`,
    file,
    assignments: assignments.length,
    [apply ? "inserted" : "wouldInsert"]: apply ? inserted : plan.insert.length,
    unchanged: plan.unchanged,
    differed: plan.differed,
    conflicts: plan.conflicts,
    backup,
  };
  console.log(JSON.stringify(report, null, 2));
  if (plan.differed.length || plan.conflicts.length)
    console.error(
      `${plan.differed.length} differed and ${plan.conflicts.length} conflicts were left unchanged.`,
    );
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "word_topics does not exist yet. Deploy the app first; it creates the table on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
