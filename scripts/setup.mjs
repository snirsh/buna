import { writeFile, mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
await mkdir("data", { recursive: true, mode: 0o700 });
try {
  await writeFile(
    ".env",
    `APP_ORIGIN=http://127.0.0.1:3000\nPORT=3000\nDATABASE_PATH=./data/postgres\nDATABASE_URL=\nOWNER_EMAIL=owner@example.com\nTEACHER_EMAIL=\nTOKEN_ENCRYPTION_KEY=${randomBytes(32).toString("base64")}\nGOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=\n`,
    { flag: "wx", mode: 0o600 },
  );
  process.stdout.write(
    "Created private .env and data directory. Run npm run build, npm run bootstrap, and npm start.\n",
  );
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  process.stdout.write(".env already exists; no secrets were changed.\n");
}
