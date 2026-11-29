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
];

/**
 * Writes the tables above to a new private JSON file in `directory`, read in
 * one repeatable-read transaction, and returns its path. One-use password
 * reset links are left out. Throws, writing no file, when a table cannot be
 * read.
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
  await store.db.transaction(async () => {
    await store.db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    for (const table of tables)
      snapshot[table] = (await store.db.query(`SELECT * FROM ${table}`)).rows;
  });
  await writeFile(
    output,
    JSON.stringify(
      {
        format: "buna-postgres-v1",
        createdAt: new Date().toISOString(),
        tables: snapshot,
      },
      null,
      2,
    ),
    { mode: 0o600, flag: "wx" },
  );
  return output;
}
