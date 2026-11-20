import { readFile } from "node:fs/promises";
import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
import {
  assignSections,
  sectionAssignmentInput,
  vocabularyLedger,
} from "../server/lesson-vocabulary.ts";

// Gives Unsorted words a section from a private map. Preview by default;
// only words whose section is empty change, and nothing else about them.
const [inputPath, mode] = process.argv.slice(2);
if (!inputPath || (mode !== undefined && mode !== "--apply"))
  throw new Error(
    "Usage: node scripts/assign-word-sections.ts INPUT.json [--apply]",
  );
const input = sectionAssignmentInput.parse(
  JSON.parse(await readFile(inputPath, "utf8")),
);
const config = configuration();
const store = await Store.open(config.databasePath, config.databaseUrl);
try {
  const report = await store.db.transaction(async () => {
    const current = await store.workspace();
    const savedLedger = input.documentId
      ? await store.getSecret(`lesson-vocabulary-source:${input.documentId}`)
      : null;
    if (input.documentId && !savedLedger && Object.keys(input.tabs).length)
      throw new Error(
        `No vocabulary source is stored for document ${input.documentId}; tab sections cannot be matched.`,
      );
    const ledger = savedLedger
      ? vocabularyLedger.parse(JSON.parse(savedLedger))
      : null;
    const result = assignSections(current.state, ledger, input);
    if (mode === "--apply" && result.assigned)
      await store.save(result.state, current.revision);
    return {
      mode: mode === "--apply" ? "applied" : "preview",
      assigned: result.assigned,
      alreadySet: result.alreadySet,
      unsorted: result.unsorted,
      totalWords: result.state.words.length,
      bySection: result.bySection,
    };
  });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await store.close();
}
