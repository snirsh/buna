import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Store } from "./store.ts";

const tables = [
  "users",
  "sessions",
  "invitations",
  "workspace",
  "secrets",
  "oauth",
  "bookings",
  "auth_attempts",
  "reschedule_proposals",
  "booking_requests",
  "lesson_cancellations",
  "practice_sentences",
  "study_events",
  "study_days",
  "writing_prompts",
  "phrase_bank",
  "exam_items",
  "exam_attempts",
  "word_topics",
  "lesson_homework_plans",
  "lesson_homework",
  "lesson_plan_dates",
  "lesson_homework_keys",
  "lesson_homework_attempts",
  "word_enrichment",
];

/** Added after existing databases were already in use. A read-only backup of a
 * database that has not yet run the new Store.open records these as []. */
const optionalTables = new Set([
  "study_events",
  "study_days",
  "writing_prompts",
  "phrase_bank",
  "exam_items",
  "exam_attempts",
  "word_topics",
  "lesson_homework_plans",
  "lesson_homework",
  "lesson_plan_dates",
  "lesson_homework_keys",
  "lesson_homework_attempts",
  "word_enrichment",
]);

/** The keeper role may have no grant on these, so a keeper backup leaves them out. */
const restrictedTables = new Set([
  "lesson_homework_attempts",
  "word_enrichment",
]);

/** Each of `names` that exists, and whether this role may read it. */
async function presentTables(store: Store, names: string[]) {
  const found = await store.db.query(
    `SELECT c.relname AS name, has_table_privilege(c.oid, 'SELECT') AS readable
       FROM pg_catalog.pg_class AS c
       JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
        AND c.relkind = 'r'
        AND c.relname = ANY($1)`,
    [names],
  );
  return new Map(
    (found.rows as { name: string; readable: boolean }[]).map((row) => [
      row.name,
      row.readable,
    ]),
  );
}

/**
 * Writes the tables above to a new private JSON file in `directory`, read in
 * one repeatable-read transaction, and returns its path. One-use password
 * reset links are left out. Throws, writing no file, when a required table
 * cannot be read. If a study, writing, exam, topic, lesson homework, lesson
 * plan date, homework key, homework answer or word enrichment table is
 * missing, it is recorded as an empty array so a backup taken before
 * Store.open creates them still succeeds and stays read-only. A restricted
 * table that this role may not read is left out, listed under
 * `skippedTables`, and named on stderr. Any other table it may not read stops
 * the backup.
 */
export async function backupDatabase(
  store: Store,
  directory = process.env.BACKUP_DIRECTORY ?? "./data/backups",
) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const output = join(
    directory,
    `buna-${new Date().toISOString().replaceAll(":", "-")}.json`,
  );
  const snapshot: Record<string, unknown[]> = {};
  const skippedTables: string[] = [];
  await store.db.transaction(async () => {
    await store.db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const optionalPresent = await presentTables(store, [...optionalTables]);
    for (const table of tables) {
      const readable = optionalPresent.get(table);
      if (optionalTables.has(table) && readable === undefined) {
        snapshot[table] = [];
        continue;
      }
      if (restrictedTables.has(table) && readable === false) {
        skippedTables.push(table);
        continue;
      }
      snapshot[table] = (await store.db.query(`SELECT * FROM ${table}`)).rows;
    }
  });
  if (skippedTables.length > 0)
    process.stderr.write(
      `Skipped, this role cannot read: ${skippedTables.join(", ")}\n`,
    );
  await writeFile(
    output,
    JSON.stringify(
      {
        format: "buna-postgres-v1",
        createdAt: new Date().toISOString(),
        ...(skippedTables.length > 0 ? { skippedTables } : {}),
        tables: snapshot,
      },
      null,
      2,
    ),
    { mode: 0o600, flag: "wx" },
  );
  return output;
}
