import { DatabaseSync, backup } from "node:sqlite";
import { mkdir, chmod } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
import { stateSchema } from "../src/model.ts";
const source = process.env.SQLITE_SOURCE ?? "./data/buna.sqlite";
const sqlite = new DatabaseSync(source, { readOnly: true });
const backupDirectory = join(dirname(source), "backups");
await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
const backupPath = join(
  backupDirectory,
  `before-postgres-${new Date().toISOString().replaceAll(":", "-")}.sqlite`,
);
await backup(sqlite, backupPath);
await chmod(backupPath, 0o600);
const config = configuration();
if (config.databasePath === source)
  throw Error(
    "Set DATABASE_PATH=./data/postgres for local migration. The SQLite source must stay separate.",
  );
const store = await Store.open(config.databasePath, config.databaseUrl);
const tables = [
  "users",
  "sessions",
  "invitations",
  "workspace",
  "secrets",
  "oauth",
  "bookings",
];
const rowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.null()]),
);
try {
  await store.db.bookingLock(async () => {
    const current = await store.workspace();
    const owner = await store.db.query("SELECT email FROM users LIMIT 1");
    if (
      current.revision !== 0 ||
      current.state.words.length ||
      current.state.homework.length ||
      owner.rows.length
    )
      throw Error(
        "Destination already contains user data. Migration stopped without replacing it.",
      );
    const existingMarker = await store.getSecret("sqlite-migrated");
    if (existingMarker)
      throw Error(
        "This destination has already been migrated. No changes made.",
      );
    const rows = new Map(
      tables.map((table) => [
        table,
        z
          .array(rowSchema)
          .parse(sqlite.prepare(`SELECT * FROM ${table}`).all()),
      ]),
    );
    const sourceWorkspace = z
      .object({ body: z.string() })
      .parse(rows.get("workspace")?.[0]);
    stateSchema.parse(JSON.parse(sourceWorkspace.body));
    await store.db.query("DELETE FROM workspace");
    for (const table of tables) {
      for (const row of rows.get(table) ?? []) {
        const columns = Object.keys(row);
        if (!columns.every((c) => /^[a-z_]+$/.test(c)))
          throw Error("Unexpected source column");
        await store.db.query(
          `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(",")})`,
          Object.values(row),
        );
      }
    }
    await store.setSecret("sqlite-migrated", new Date().toISOString());
  });
  process.stdout.write(
    `Migrated existing SQLite records into PostgreSQL. Original retained; backup: ${backupPath}\n`,
  );
} finally {
  sqlite.close();
  await store.close();
}
