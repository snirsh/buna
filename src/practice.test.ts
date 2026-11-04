import { createWord } from "./model.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPracticeQueue, checkPracticeAnswer } from "./practice.ts";

test("written practice accepts English variants, Hebrew, and shared verb alternatives", () => {
  for (const [answer, expected, accepted] of [
    [" A DAUGHTER! ", "daughter", []],
    ["son", "boy; son", []],
    ["he has", "he / she has", []],
    ["she has", "he / she has", []],
    ["sisters", "sister / sisters", []],
    ["my", "my (forms agree with the noun)", []],
    ["mom", "mother", ["mom", "אמא"]],
    ["אִמָּא", "mother", ["אמא"]],
    ["יש לי", "I have", ["יש לי"]],
    ["I'm", "I am; they are", []],
  ] satisfies [string, string, string[]][]) {
    assert.equal(
      checkPracticeAnswer({ answer, expected, accepted }).verdict,
      "correct",
      answer,
    );
  }
});

test("wrong pronouns, negations, unrelated answers and blank answers do not pass", () => {
  for (const [answer, expected] of [
    ["he", "he / she has"],
    ["I have", "we have"],
    ["not small", "small"],
    ["father", "mother"],
    ["", "mother"],
    ["sister", "sisters"],
  ])
    assert.notEqual(
      checkPracticeAnswer({ answer: answer ?? "", expected: expected ?? "" })
        .verdict,
      "correct",
    );
});

test("small spelling errors and missing Romanian accents need another review", () => {
  assert.equal(
    checkPracticeAnswer({ answer: "mohter", expected: "mother" }).verdict,
    "close",
  );
  assert.equal(
    checkPracticeAnswer({ answer: "sora", expected: "soră", romanian: true })
      .verdict,
    "close",
  );
  assert.equal(
    checkPracticeAnswer({ answer: "soră", expected: "soră", romanian: true })
      .verdict,
    "correct",
  );
});

test("practice shuffles only due words, keeps each once, and preserves the vocabulary", () => {
  const words = ["first", "future", "third"].map((romanian) => ({
    ...createWord({
      romanian,
      meaning: romanian,
      example: "",
      connection: "a memory",
    }),
    due: romanian === "future" ? "2026-11-05" : "2026-11-03",
  }));
  const before = structuredClone(words);
  const queue = buildPracticeQueue({
    words,
    today: "2026-11-04",
    random: () => 0,
  });
  assert.deepEqual(
    queue.map((word) => word.romanian),
    ["third", "first"],
  );
  assert.equal(new Set(queue.map((word) => word.id)).size, 2);
  assert.deepEqual(words, before);
  const nextRound = buildPracticeQueue({
    words,
    today: "2026-11-04",
    random: () => 0.999,
  });
  assert.deepEqual(
    nextRound.map((word) => word.romanian),
    ["first", "third"],
  );
  assert.deepEqual(buildPracticeQueue({ words: [], today: "2026-11-04" }), []);
});
