import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { Store } from "../server/store.ts";
import { configuration } from "../server/index.ts";
import { readSnapshot, restoreSnapshot } from "../server/restore.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "allow-partial": { type: "boolean", default: false } },
});
const file = positionals[0];
if (!file) throw Error("Provide the path to a private Bună PostgreSQL backup.");
const snapshot = readSnapshot(
  await readFile(file, "utf8"),
  values["allow-partial"],
);
const config = configuration();
if (!config.databaseUrl)
  throw Error("Backup import requires an explicit remote DATABASE_URL.");
const store = await Store.open(config.databasePath, config.databaseUrl);
try {
  await restoreSnapshot(store, snapshot);
  process.stdout.write(
    "Imported the private snapshot transactionally. Source retained.\n",
  );
} finally {
  await store.close();
}
