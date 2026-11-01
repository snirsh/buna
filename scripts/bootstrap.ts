import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
const config = configuration(),
  store = new Store(config.databasePath);
try {
  const token = store.invite(config.ownerEmail, "student");
  process.stdout.write(
    `Open this private, one-use link to set Snir's password. It expires in 7 days.\n${config.origin}/#/claim?token=${token}\n`,
  );
} finally {
  store.close();
}
