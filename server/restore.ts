import { z } from "zod";
import { stateSchema } from "../src/model.ts";
import type { Store } from "./store.ts";

const row = z.record(
  z.string().regex(/^[a-z_]+$/),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
const snapshotSchema = z.object({
  format: z.literal("buna-postgres-v1"),
  skippedTables: z.array(z.string()).default([]),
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
    lesson_homework_plans: z.array(row).default([]),
    lesson_homework: z.array(row).default([]),
    lesson_plan_dates: z.array(row).default([]),
    lesson_homework_keys: z.array(row).default([]),
    lesson_homework_attempts: z.array(row).default([]),
    word_enrichment: z.array(row).default([]),
  }),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

/** Parses a backup file. Refuses one that left tables out unless `allowPartial`. */
export function readSnapshot(text: string, allowPartial: boolean): Snapshot {
  const snapshot = snapshotSchema.parse(JSON.parse(text));
  const workspaceRow = z
    .object({
      id: z.literal(1),
      body: z.string(),
      revision: z.number().int().nonnegative(),
    })
    .parse(snapshot.tables.workspace[0]);
  stateSchema.parse(JSON.parse(workspaceRow.body));
  if (snapshot.skippedTables.length > 0 && !allowPartial)
    throw Error(
      `This backup left out: ${snapshot.skippedTables.join(", ")}. Restoring it leaves those tables empty. Take a backup with the app's DATABASE_URL, or pass --allow-partial to restore without them. Nothing was imported.`,
    );
  return snapshot;
}

/** Inserts every row into an empty destination in one transaction. */
export async function restoreSnapshot(store: Store, snapshot: Snapshot) {
  await store.db.bookingLock(async () => {
    if (await store.blocksBackupImport())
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
    if ((snapshot.tables.lesson_homework_attempts?.length ?? 0) > 0) {
      await store.db.query(
        `SELECT setval(
          pg_get_serial_sequence('lesson_homework_attempts', 'seq'),
          GREATEST((SELECT COALESCE(MAX(seq), 0) FROM lesson_homework_attempts), 1)
        )`,
      );
    }
    await store.setSecret("postgres-backup-imported", new Date().toISOString());
  });
  if (snapshot.skippedTables.length > 0)
    process.stderr.write(
      `Restored without: ${snapshot.skippedTables.join(", ")}. Those tables are empty.\n`,
    );
}
