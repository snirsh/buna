import { readFile } from "node:fs/promises";
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
for (const [name, item] of Object.entries(lock.packages)) {
  if (item.resolved && new URL(item.resolved).hostname !== "registry.npmjs.org")
    throw Error(
      `Dependency ${name} uses a non-public registry. Update its lockfile URL before deploying.`,
    );
}
process.stdout.write(
  "Verified: dependency tarballs use the public npm registry.\n",
);
