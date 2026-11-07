import { createWord } from "./model.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advancePracticeSession,
  buildPracticeQueue,
  checkPracticeAnswer,
  markDifferences,
  startPracticeSession,
} from "./practice.ts";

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

test("small typos in English count as correct and name the matched spelling", () => {
  for (const [answer, expected, match] of [
    ["mohter", "mother", "mother"],
    ["hous", "house", "house"],
    ["restaurnat", "restaurant", "restaurant"],
    ["beutifull", "beautiful", "beautiful"],
    ["brohter", "brother", "brother"],
  ])
    assert.deepEqual(
      checkPracticeAnswer({ answer: answer!, expected: expected! }),
      { verdict: "correct", slip: "spelling", expected, match },
      answer,
    );
  assert.deepEqual(
    checkPracticeAnswer({ answer: "mother", expected: "mother" }),
    {
      verdict: "correct",
      slip: null,
      expected: "mother",
      match: null,
    },
  );
});

test("different words stay wrong even when they are one letter apart", () => {
  for (const [answer, expected] of [
    ["father", "mother"],
    ["cat", "car"],
    ["she has", "he has"],
    ["sister", "sisters"],
    ["sisters", "sister"],
    ["I have", "we have"],
    ["this", "that"],
  ])
    assert.equal(
      checkPracticeAnswer({ answer: answer!, expected: expected! }).verdict,
      "incorrect",
      answer,
    );
});

test("Romanian answers missing accents or with a small slip are almost, not correct", () => {
  assert.deepEqual(
    checkPracticeAnswer({ answer: "sora", expected: "soră", romanian: true }),
    { verdict: "close", slip: "accents", expected: "soră", match: "soră" },
  );
  assert.deepEqual(
    checkPracticeAnswer({
      answer: "fratle",
      expected: "frate",
      romanian: true,
    }),
    { verdict: "close", slip: "spelling", expected: "frate", match: "frate" },
  );
  assert.equal(
    checkPracticeAnswer({ answer: "soră", expected: "soră", romanian: true })
      .verdict,
    "correct",
  );
  assert.equal(
    checkPracticeAnswer({ answer: "tată", expected: "mamă", romanian: true })
      .verdict,
    "incorrect",
  );
});

test("differences mark the letters of the saved spelling that the answer missed", () => {
  assert.deepEqual(markDifferences("sora", "soră"), [
    { text: "sor", changed: false },
    { text: "ă", changed: true },
  ]);
  assert.deepEqual(markDifferences("Mohter", "mother"), [
    { text: "mo", changed: false },
    { text: "th", changed: true },
    { text: "er", changed: false },
  ]);
  assert.deepEqual(markDifferences("mother", "mother"), [
    { text: "mother", changed: false },
  ]);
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

test("forgotten words come back once after the first pass, then the session ends", () => {
  const words = ["unu", "doi", "trei"].map((romanian) =>
    createWord({ romanian, meaning: romanian, example: "", connection: "" }),
  );
  let session = startPracticeSession(words, () => 0.999);
  const order = () =>
    session.items.map(
      (item) => `${item.word.romanian}${item.again ? "*" : ""}`,
    );
  assert.deepEqual(order(), ["unu", "doi", "trei"]);
  session = advancePracticeSession(session, "forgot", () => 0);
  session = advancePracticeSession(session, "easy");
  session = advancePracticeSession(session, "forgot", () => 0);
  assert.deepEqual(order(), ["unu", "doi", "trei", "trei*", "unu*"]);
  session = advancePracticeSession(session, "forgot");
  session = advancePracticeSession(session, "difficult");
  assert.equal(session.index, 5);
  assert.equal(session.items.length, 5);
  assert.deepEqual(
    [...session.outcomes],
    [
      [words[0]!.id, "difficult"],
      [words[1]!.id, "easy"],
      [words[2]!.id, "forgot"],
    ],
  );
});
