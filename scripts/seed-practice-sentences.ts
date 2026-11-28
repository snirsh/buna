import { readFile } from "node:fs/promises";
import {
  duplicateProblems,
  sentenceFileSchema,
  sentenceProblems,
} from "../src/sentences.ts";
import { Store } from "../server/store.ts";

// Upserts the practice sentences into practice_sentences. A dry run unless
// --apply. It only inserts and updates rows: the app creates the table, and
// nothing here deletes, drops or creates anything.
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply"))
  throw new Error("Usage: node scripts/seed-practice-sentences.ts [--apply]");
const apply = args.includes("--apply");
const file =
  process.env.PRACTICE_SENTENCES_PATH ?? "server/practice-sentences.json";
const url =
  process.env.BUNA_KEEPER_DATABASE_URL || process.env.DATABASE_URL || null;
const path = process.env.DATABASE_PATH;
if (!url && !path)
  throw new Error(
    "Set BUNA_KEEPER_DATABASE_URL (or DATABASE_URL), or DATABASE_PATH for a local database.",
  );

const entries = sentenceFileSchema.parse(
  JSON.parse(await readFile(file, "utf8")),
);
const problems = [
  ...entries.flatMap((entry) =>
    sentenceProblems(entry).map((problem) => ({ key: entry.key, problem })),
  ),
  ...duplicateProblems(entries),
];
if (problems.length) {
  console.error(JSON.stringify({ file, problems }, null, 2));
  throw new Error(`${file} breaks the sentence rules. Nothing was written.`);
}

const store = await Store.connect(path ?? "", url);
try {
  const seed = apply
    ? await store.upsertPracticeSentences(entries)
    : await store.comparePracticeSentences(entries);
  console.log(
    JSON.stringify(
      {
        mode: apply ? "applied" : "dry-run",
        target: url ? `remote ${new URL(url).host}` : `local ${path}`,
        file,
        entries: entries.length,
        [apply ? "inserted" : "wouldInsert"]: seed.inserted,
        [apply ? "updated" : "wouldUpdate"]: seed.updated,
        unchanged: seed.unchanged,
      },
      null,
      2,
    ),
  );
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "practice_sentences does not exist yet. Deploy the app first; it creates the table on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
