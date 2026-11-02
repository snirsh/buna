import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
const config = configuration(),
  store = await Store.open(config.databasePath, config.databaseUrl);
try {
  const token = await store.invite(config.ownerEmail, "student");
  process.stdout.write(
    `Open this private, one-use link to set Snir's password. It expires in 7 days.\n${config.origin}/#/claim?token=${token}\n`,
  );
} finally {
  await store.close();
}
