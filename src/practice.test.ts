import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPracticeAnswer } from "./practice.ts";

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
