import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { backupDatabase } from "../server/backup.ts";
import { configuration } from "../server/index.ts";
import {
  addPracticeAnswers,
  answerFillSchema,
  requirePrivatePath,
} from "../server/practice-answers.ts";
import { Store } from "../server/store.ts";
import { practiceAliasesSchema } from "../src/practice.ts";

// Adds Hebrew and English answers to words' alsoAccepted from a private
// file. Preview by default; --apply backs up first and only ever adds.
const [path, mode] = process.argv.slice(2);
if (!path || (mode !== undefined && mode !== "--apply"))
  throw new Error(
    "Usage: node scripts/add-practice-answers.ts FILL.json [--apply]",
  );
requirePrivatePath(path, fileURLToPath(new URL("..", import.meta.url)));
const fill = answerFillSchema.parse(JSON.parse(await readFile(path, "utf8")));
const apply = mode === "--apply";
const config = configuration();
// Connect, not open, so the buna-keeper role can run without DDL rights.
const store = await Store.connect(config.databasePath, config.databaseUrl);
try {
  const backup = apply ? await backupDatabase(store) : null;
  const report = await store.db.transaction(async () => {
    const current = await store.workspace();
    const saved = await store.getSecret("practice-accepted-answers");
    const aliases = saved ? practiceAliasesSchema.parse(JSON.parse(saved)) : {};
    const result = addPracticeAnswers(current.state, fill, aliases);
    const changed = result.add.he + result.add.en > 0;
    const written =
      apply && changed
        ? await store.save(result.state, current.revision)
        : current;
    return {
      mode: apply ? "applied" : "preview",
      ...(backup ? { backup } : {}),
      entries: fill.length,
      matched: result.matched,
      unmatched: result.unmatched,
      [apply ? "added" : "wouldAdd"]: result.add,
      alreadyPresent: result.alreadyPresent,
      rejected: result.rejected,
      totalWords: current.state.words.length,
      revision: written.revision,
      stillLacking: result.lacking,
    };
  });
  console.log(JSON.stringify(report, null, 2));
  console.error(
    `Coverage: ${report.stillLacking.he.length} words lack a Hebrew answer and ${report.stillLacking.en.length} lack an English one${apply ? "" : " after this fill"}.`,
  );
} finally {
  await store.close();
}
