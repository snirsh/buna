import { readFile } from "node:fs/promises";
import { z } from "zod";
import { Store } from "../server/store.ts";
import { configuration } from "../server/index.ts";
import { stateSchema } from "../src/model.ts";

const row = z.record(
  z.string().regex(/^[a-z_]+$/),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
const snapshotSchema = z.object({
  format: z.literal("buna-postgres-v1"),
  tables: z.object({
    users: z.array(row),
    sessions: z.array(row),
    invitations: z.array(row),
    workspace: z.array(row).length(1),
    secrets: z.array(row),
    oauth: z.array(row),
    bookings: z.array(row),
    auth_attempts: z.array(row),
    reschedule_proposals: z.array(row).default([]),
    booking_requests: z.array(row).default([]),
    lesson_cancellations: z.array(row).default([]),
    practice_sentences: z.array(row).default([]),
    study_events: z.array(row).default([]),
    study_days: z.array(row).default([]),
    writing_prompts: z.array(row).default([]),
    phrase_bank: z.array(row).default([]),
    exam_items: z.array(row).default([]),
    exam_attempts: z.array(row).default([]),
    word_topics: z.array(row).default([]),
  }),
});
const file = process.argv[2];
if (!file) throw Error("Provide the path to a private Bună PostgreSQL backup.");
const snapshot = snapshotSchema.parse(JSON.parse(await readFile(file, "utf8")));
const workspaceRow = z
  .object({
    id: z.literal(1),
    body: z.string(),
    revision: z.number().int().nonnegative(),
  })
  .parse(snapshot.tables.workspace[0]);
stateSchema.parse(JSON.parse(workspaceRow.body));
const config = configuration();
if (!config.databaseUrl)
  throw Error("Backup import requires an explicit remote DATABASE_URL.");
const store = await Store.open(config.databasePath, config.databaseUrl);
try {
  await store.db.bookingLock(async () => {
    const current = await store.workspace();
    const users = await store.db.query("SELECT email FROM users LIMIT 1");
    if (
      current.revision !== 0 ||
      current.state.words.length ||
      current.state.homework.length ||
      users.rows.length ||
      (await store.getSecret("postgres-backup-imported"))
    )
      throw Error(
        "Destination already contains data or was imported. No records replaced.",
      );
    await store.db.query("DELETE FROM workspace");
    for (const [table, rows] of Object.entries(snapshot.tables)) {
      for (const record of rows) {
        const columns = Object.keys(record);
        await store.db.query(
          `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(",")})`,
          Object.values(record),
        );
      }
    }
    await store.setSecret("postgres-backup-imported", new Date().toISOString());
  });
  process.stdout.write(
    "Imported the private snapshot transactionally. Source retained.\n",
  );
} finally {
  await store.close();
}
