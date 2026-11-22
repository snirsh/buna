import assert from "node:assert/strict";
import test from "node:test";
import {
  englishGlossProblem,
  englishGlossSchema,
  englishLine,
} from "./english.ts";

test("an English gloss needs a Latin letter and no Hebrew", () => {
  const cases: [string, ReturnType<typeof englishGlossProblem>][] = [
    ["", "missing"],
    ["   ", "missing"],
    ["לרוץ", "hebrew"],
    ["to run לרוץ", "hebrew"],
    ["יש לכם Wi-Fi? מה הסיסמה", "hebrew"],
    ["24", "no-latin"],
    ["…", "no-latin"],
    ["to run", null],
    ["  to run  ", null],
    ["My name is…", null],
    ["Wi-Fi", null],
    ["café", null],
  ];
  for (const [text, problem] of cases)
    assert.equal(englishGlossProblem(text), problem, JSON.stringify(text));
});

test("the gloss schema trims and rejects with the form copy", () => {
  assert.equal(englishGlossSchema.parse("  to run "), "to run");
  const hebrew = englishGlossSchema.safeParse("לרוץ");
  assert.equal(hebrew.success, false);
  assert.match(hebrew.error?.issues[0]?.message ?? "", /Hebrew letters/);
  assert.equal(englishGlossSchema.safeParse("").success, false);
});

test("the English line shows only a gloss that differs from the meaning", () => {
  assert.equal(englishLine({ meaning: "לרוץ", english: "" }), null);
  assert.equal(englishLine({ meaning: "לרוץ", english: "  " }), null);
  assert.equal(englishLine({ meaning: "To  Run", english: "to run " }), null);
  assert.equal(englishLine({ meaning: "לרוץ", english: " to run " }), "to run");
  assert.equal(englishLine({ meaning: "run", english: "to run" }), "to run");
});
