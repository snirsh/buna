import { readFile } from "node:fs/promises";
import { configuration } from "../server/index.ts";
import { Store } from "../server/store.ts";
import {
  lessonVocabularyInput,
  mergeLessonVocabulary,
} from "../server/lesson-vocabulary.ts";

const [inputPath, mode] = process.argv.slice(2);
if (!inputPath || (mode !== undefined && mode !== "--apply"))
  throw new Error(
    "Usage: node scripts/sync-lesson-vocabulary.ts INPUT.json [--apply]",
  );
const input = lessonVocabularyInput.parse(
  JSON.parse(await readFile(inputPath, "utf8")),
);
const config = configuration();
const store = await Store.open(config.databasePath, config.databaseUrl);
try {
  const report = await store.db.transaction(async () => {
    const current = await store.workspace();
    const merged = mergeLessonVocabulary(current.state, input);
    if (mode === "--apply") {
      if (merged.added) await store.save(merged.state, current.revision);
      await store.setSecret(
        `lesson-vocabulary-source:${input.documentId}`,
        JSON.stringify({
          ...input,
          syncedAt: new Date().toISOString(),
          sources: merged.sources,
        }),
      );
    }
    return {
      mode: mode === "--apply" ? "applied" : "preview",
      meetings: input.meetings.length,
      added: merged.added,
      matched: merged.matched,
      totalWords: merged.state.words.length,
    };
  });
  console.log(JSON.stringify(report));
} finally {
  await store.close();
}
