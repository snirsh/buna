import { readFile } from "node:fs/promises";
import { z } from "zod";
import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
import { practiceAliasesSchema } from "../src/practice.ts";
const path = process.argv[2];
if (!path)
  throw new Error(
    "Provide the private JSON file mapping Romanian words to accepted answers.",
  );
const input = z
  .record(
    z.string(),
    z.object({
      meaning: z.string(),
      answers: z.array(z.string().min(1).max(500)).max(50),
    }),
  )
  .parse(JSON.parse(await readFile(path, "utf8")));
const config = configuration();
const store = await Store.open(config.databasePath, config.databaseUrl);
try {
  const result = await store.db.transaction(async () => {
    const saved = await store.getSecret("practice-accepted-answers");
    const entries = saved ? practiceAliasesSchema.parse(JSON.parse(saved)) : {};
    const workspace = await store.workspace();
    let prepared = 0;
    for (const word of workspace.state.words) {
      const entry = input[word.romanian];
      if (!entry || entry.meaning !== word.meaning) continue;
      entries[word.id] = {
        romanian: word.romanian,
        meaning: word.meaning,
        answers: entry.answers,
      };
      prepared++;
    }
    await store.setSecret("practice-accepted-answers", JSON.stringify(entries));
    return { prepared, total: workspace.state.words.length };
  });
  console.log(JSON.stringify(result));
} finally {
  await store.close();
}
