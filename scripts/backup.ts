import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
// Read-only: connect, not open, so a role without DDL rights can back up.
const config = configuration(),
  store = await Store.connect(config.databasePath, config.databaseUrl);
try {
  const directory = process.env.BACKUP_DIRECTORY ?? "./data/backups";
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const output = join(
    directory,
    `buna-${new Date().toISOString().replaceAll(":", "-")}.json`,
  );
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
    "writing_prompts",
    "phrase_bank",
  ];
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
  process.stdout.write(`Private database backup saved to ${output}\n`);
} finally {
  await store.close();
}
