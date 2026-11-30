import { configuration } from "../server/index.ts";
import { backupDatabase } from "../server/backup.ts";
import { Store } from "../server/store.ts";
// Read-only: connect, not open, so a role without DDL rights can back up.
const config = configuration(),
  store = await Store.connect(config.databasePath, config.databaseUrl);
try {
  const output = await backupDatabase(store);
  process.stdout.write(`Private database backup saved to ${output}\n`);
} finally {
  await store.close();
}
