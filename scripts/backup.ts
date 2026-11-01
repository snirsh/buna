import { DatabaseSync, backup } from "node:sqlite";
import { mkdir, chmod } from "node:fs/promises";
import { dirname, join } from "node:path";
const source = process.env.DATABASE_PATH ?? "./data/buna.sqlite";
const directory = join(dirname(source), "backups");
await mkdir(directory, { recursive: true, mode: 0o700 });
const destination = join(
  directory,
  `buna-${new Date().toISOString().replaceAll(":", "-")}.sqlite`,
);
const database = new DatabaseSync(source, { readOnly: true });
try {
  await backup(database, destination);
  await chmod(destination, 0o600);
  process.stdout.write(`Database backup saved to ${destination}\n`);
} finally {
  database.close();
}
