import { practiceAliasesSchema } from "../src/practice.ts";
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
      if (merged.added || merged.sectioned)
        await store.save(merged.state, current.revision);
      const savedAliases = await store.getSecret("practice-accepted-answers");
      const aliases = savedAliases
        ? practiceAliasesSchema.parse(JSON.parse(savedAliases))
        : {};
      for (const [index, candidate] of input.words.entries()) {
        const reference = merged.sources[index];
        const word = merged.state.words.find(
          (word) => word.id === reference?.wordId,
        );
        if (
          word &&
          candidate.acceptedAnswers.length &&
          word.meaning === candidate.meaning
        )
          aliases[word.id] = {
            romanian: word.romanian,
            meaning: word.meaning,
            answers: candidate.acceptedAnswers,
          };
      }
      await store.setSecret(
        "practice-accepted-answers",
        JSON.stringify(aliases),
      );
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
      sectioned: merged.sectioned,
      matched: merged.matched,
      totalWords: merged.state.words.length,
    };
  });
  console.log(JSON.stringify(report));
} finally {
  await store.close();
}
