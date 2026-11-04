import { test } from "node:test";
import assert from "node:assert/strict";
import { createWord, stateSchema } from "../src/model.ts";
import {
  lessonVocabularyInput,
  mergeLessonVocabulary,
} from "./lesson-vocabulary.ts";

const input = lessonVocabularyInput.parse({
  documentId: "lesson-document",
  revisionId: "revision-1",
  title: "Lesson notes",
  retrievedAt: "2026-11-04T09:00:00Z",
  meetings: [
    {
      tabId: "meeting-1",
      title: "מפגש 1 - 1/11/26",
      date: "2026-11-01",
      paragraphs: ["Bună!", "Fată. Față."],
    },
  ],
  words: [
    {
      romanian: "Bună!",
      meaning: "Hello",
      example: "Bună!",
      tabId: "meeting-1",
      paragraph: 0,
    },
    {
      romanian: "fată",
      meaning: "girl",
      example: "Am o fată.",
      tabId: "meeting-1",
      paragraph: 1,
    },
    {
      romanian: "față",
      meaning: "face",
      example: "Față.",
      tabId: "meeting-1",
      paragraph: 1,
    },
  ],
});

test("meeting vocabulary sync adds missing words once and preserves personal edits and practice", () => {
  const personal = {
    ...createWord({
      romanian: "bună",
      meaning: "My translation",
      example: "My example",
      connection: "My memory",
    }),
    stage: "familiar",
    successes: 8,
    due: "2027-01-01",
    reviewedByTeacher: true,
  };
  const state = stateSchema.parse({
    version: 1,
    words: [personal],
    lessons: [],
    homework: [],
    reviewCount: 17,
  });
  const result = mergeLessonVocabulary(state, input);
  assert.equal(result.added, 2);
  assert.equal(result.matched, 1);
  assert.deepEqual(result.state.words[0], personal);
  assert.deepEqual(
    result.state.words.map((word) => word.romanian),
    ["bună", "fată", "față"],
  );
  assert.equal(result.state.words[1]?.source, "lesson");
  assert.equal(result.state.words[1]?.reviewedByTeacher, false);
  assert.equal(result.state.reviewCount, 17);
  const replay = mergeLessonVocabulary(result.state, input);
  assert.equal(replay.added, 0);
  assert.deepEqual(replay.state, result.state);
  assert.equal(replay.sources[0]?.wordId, personal.id);
});

test("vocabulary imports reject lesson plans, future meetings, and missing source paragraphs", () => {
  assert.equal(
    lessonVocabularyInput.safeParse({
      ...input,
      meetings: [{ ...input.meetings[0], title: "שיעור 7" }],
    }).success,
    false,
  );
  assert.equal(
    lessonVocabularyInput.safeParse({
      ...input,
      meetings: [{ ...input.meetings[0], date: "2099-01-01" }],
    }).success,
    false,
  );
  assert.equal(
    lessonVocabularyInput.safeParse({
      ...input,
      words: [{ ...input.words[0], paragraph: 99 }],
    }).success,
    false,
  );
});
