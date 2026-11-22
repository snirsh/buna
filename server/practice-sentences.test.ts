import { test } from "node:test";
import assert from "node:assert/strict";
import data from "./practice-sentences.json" with { type: "json" };
import {
  duplicateProblems,
  sentenceFileSchema,
  sentenceProblems,
} from "../src/sentences.ts";

test("every checked-in sentence blanks a form of its word, once", () => {
  const broken = data
    .map((entry) => ({ key: entry.key, problems: sentenceProblems(entry) }))
    .filter(({ problems }) => problems.length);
  assert.deepEqual(broken, []);
});

test("the sentence file parses, and repeated keys are told apart by meaning", () => {
  const entries = sentenceFileSchema.parse(data);
  assert.ok(entries.length > 0);
  assert.deepEqual(duplicateProblems(entries), []);
});
