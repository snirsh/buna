import { test } from "node:test";
import assert from "node:assert/strict";
import data from "./practice-sentences.json" with { type: "json" };
import list from "../vocabulary/english-glosses-2026-11-22.json" with { type: "json" };
import { glossPlanSchema } from "./english-glosses.ts";
import {
  buildSentenceIndex,
  duplicateProblems,
  sentenceFileSchema,
  sentenceProblems,
  sentencesFor,
} from "../src/sentences.ts";
import { wordKey } from "../src/word-key.ts";

test("every checked-in sentence blanks a form of its word, once", () => {
  const broken = data
    .map((entry) => ({ key: entry.key, problems: sentenceProblems(entry) }))
    .filter(({ problems }) => problems.length);
  assert.deepEqual(broken, []);
});

test("the sentence file parses, and no sentence is written twice", () => {
  const entries = sentenceFileSchema.parse(data);
  assert.ok(entries.length > 0);
  assert.deepEqual(duplicateProblems(entries), []);
});

// Coverage of Snir's word list. The data is authored in stages, so these may
// fail until every word has its sentences; make them pass, never relax them.

const entries = sentenceFileSchema.parse(data);
const words = glossPlanSchema.parse(list).words;
/** Words whose sentences are written under another key, with the reason. */
const exceptions: readonly {
  romanian: string;
  writtenAs: string;
  reason: string;
}[] = [
  {
    romanian: "Unchî",
    writtenAs: "unchi",
    reason: "the entry is misspelled; a sentence would drill the typo",
  },
];
const writtenAs = (romanian: string) =>
  exceptions.find((exception) => exception.romanian === romanian)?.writtenAs ??
  romanian;
const valid = buildSentenceIndex(
  entries.filter((entry) => !sentenceProblems(entry).length),
);
const meaningsByKey = new Map<string, Set<string>>();
for (const word of words) {
  const key = wordKey(writtenAs(word.romanian));
  meaningsByKey.set(
    key,
    (meaningsByKey.get(key) ?? new Set()).add(word.meaning.trim()),
  );
}

test("every list word has at least three practice sentences", () => {
  const short = words
    .map((word) => ({
      romanian: word.romanian,
      meaning: word.meaning,
      sentences: sentencesFor(valid, {
        romanian: writtenAs(word.romanian),
        meaning: word.meaning,
      }).length,
    }))
    .filter(({ sentences }) => sentences < 3);
  assert.deepEqual(short, []);
});

test("every sentence belongs to a list word, and a homonym's names its meaning", () => {
  const stray = entries.filter(({ key, meaning }) => {
    const meanings = meaningsByKey.get(key);
    if (!meanings) return true;
    if (meanings.size > 1) return !meaning || !meanings.has(meaning);
    return meaning !== undefined;
  });
  assert.deepEqual(stray, []);
});

test("each exception is still needed", () => {
  for (const { romanian, writtenAs } of exceptions) {
    const word = words.find((word) => word.romanian === romanian);
    assert.ok(word, `${romanian} is still in the list`);
    assert.ok(
      sentencesFor(valid, word).length < 3,
      `${romanian} has its own sentences now; drop the exception`,
    );
    assert.notEqual(wordKey(romanian), wordKey(writtenAs));
  }
});
