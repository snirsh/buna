import { readFile } from "node:fs/promises";
import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
import {
  backfillEnglishGlosses,
  glossPlanSchema,
} from "../server/english-glosses.ts";

// Adds English meanings from a local plan file. Preview by default; only
// words whose English is empty and whose text still matches the plan change.
const [planPath, mode] = process.argv.slice(2);
if (!planPath || (mode !== undefined && mode !== "--apply"))
  throw new Error(
    "Usage: node scripts/backfill-english-glosses.ts PLAN.json [--apply]",
  );
const plan = glossPlanSchema.parse(
  JSON.parse(await readFile(planPath, "utf8")),
);
const config = configuration();
const store = await Store.open(config.databasePath, config.databaseUrl);
try {
  const report = await store.db.transaction(async () => {
    const current = await store.workspace();
    const result = backfillEnglishGlosses(current.state, plan);
    const apply = mode === "--apply";
    const saved =
      apply && result.set
        ? await store.save(result.state, current.revision)
        : current;
    return {
      mode: apply ? "applied" : "preview",
      planned: plan.words.length,
      [apply ? "set" : "wouldSet"]: result.set,
      byOrigin: result.byOrigin,
      alreadySet: result.alreadySet,
      mismatched: result.mismatched,
      missingBefore: result.missingBefore,
      stillMissing: result.stillMissing,
      totalWords: result.state.words.length,
      revision: saved.revision,
    };
  });
  console.log(JSON.stringify(report, null, 2));
  if (report.mode === "applied" && report.stillMissing.length)
    process.exitCode = 1;
} finally {
  await store.close();
}
