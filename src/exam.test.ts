import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  checkExamAnswer,
  examContentProblems,
  examItemSchema,
  filterExamItems,
  recommendedInstruction,
  type ExamItem,
} from "./exam.ts";

const fixture = examItemSchema
  .array()
  .parse(
    JSON.parse(
      await readFile(
        fileURLToPath(new URL("../server/exam-items.fixture.json", import.meta.url)),
        "utf8",
      ),
    ),
  );

function item(id: string): ExamItem {
  const found = fixture.find((entry) => entry.id === id);
  assert.ok(found, id);
  return found;
}

test("the fixture is tiny, fake, and valid for every item type", () => {
  assert.deepEqual(examContentProblems(fixture), []);
  assert.deepEqual(
    fixture.map((entry) => entry.itemType).sort(),
    [
      "bracket_form",
      "gap_words",
      "mc",
      "mc",
      "mc",
      "open_cloze",
      "segment_insert",
      "tf",
      "word_bank",
      "word_formation",
    ],
  );
  const text = JSON.stringify(fixture);
  assert.match(text, /Testică/);
  assert.match(text, /inventat/);
  for (const entry of fixture)
    assert.equal(entry.payload.instruction, recommendedInstruction[entry.itemType]);
});

test("true/false accepts A or F, and the Romanian words, in either case", () => {
  const card = item("fixture-listen-a-1");
  for (const answer of ["F", "f", "fals", "Fals", "falsă"])
    assert.equal(checkExamAnswer(card, answer).verdict, "correct", answer);
  for (const answer of ["A", "adevărat", "adevarat", "verde"])
    assert.equal(checkExamAnswer(card, answer).verdict, "incorrect", answer);
  assert.equal(checkExamAnswer(card, "F").score, 1);
  assert.equal(checkExamAnswer(card, "A").missed, true);
});

test("multiple choice matches the letter or the option text, not a near miss", () => {
  const card = item("fixture-lang-a-1");
  assert.equal(checkExamAnswer(card, "a").verdict, "correct");
  assert.equal(checkExamAnswer(card, "bea").verdict, "correct");
  assert.equal(checkExamAnswer(card, "B").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "beau").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "bee").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "A").score, 0.4);
});

test("a gap of 1 to 3 words flags a spelling slip and rejects a fourth word", () => {
  const card = item("fixture-listen-b-1");
  assert.deepEqual(checkExamAnswer(card, "ceai albastru"), {
    verdict: "correct",
    slip: null,
    expected: "ceai albastru",
    match: null,
    score: 1,
    points: 1,
    missed: false,
  });
  const slipped = checkExamAnswer(card, "ceai albasrru");
  assert.equal(slipped.verdict, "close");
  assert.equal(slipped.slip, "spelling");
  assert.equal(slipped.score, 0);
  assert.equal(slipped.missed, true);
  assert.equal(checkExamAnswer(card, "ceai").verdict, "incorrect");
  assert.equal(
    checkExamAnswer(card, "ceai albastru foarte dulce").verdict,
    "incorrect",
  );
});

test("the bracket word left unchanged is a form slip, and a missing accent is close", () => {
  const card = item("fixture-lang-b-1");
  assert.equal(checkExamAnswer(card, "a băut").verdict, "correct");
  const accent = checkExamAnswer(card, "a baut");
  assert.equal(accent.verdict, "close");
  assert.equal(accent.slip, "accents");
  assert.equal(accent.score, 0);
  const form = checkExamAnswer(card, "a bea");
  assert.equal(form.verdict, "close");
  assert.equal(form.slip, "form");
  assert.equal(checkExamAnswer(card, "merge").verdict, "incorrect");
  const strict = checkExamAnswer(card, "a baut", true);
  assert.equal(strict.verdict, "incorrect");
  assert.equal(strict.slip, "accents");
  assert.equal(strict.score, 0);
});

test("open cloze flags a missing accent and rejects a different preposition", () => {
  const card = item("fixture-lang-c-1");
  assert.equal(checkExamAnswer(card, "într-o").verdict, "correct");
  const accent = checkExamAnswer(card, "intr-o");
  assert.equal(accent.verdict, "close");
  assert.equal(accent.slip, "accents");
  assert.equal(checkExamAnswer(card, "pe").verdict, "incorrect");
});

test("vocabulary multiple choice is still a letter", () => {
  const card = item("fixture-lang-d-1");
  assert.equal(checkExamAnswer(card, "A").verdict, "correct");
  assert.equal(checkExamAnswer(card, "dulce").verdict, "correct");
  assert.equal(checkExamAnswer(card, "dulcețe").verdict, "incorrect");
});

test("a word-bank distractor is wrong even when it is one edit from the answer", () => {
  const card = item("fixture-lang-e-1");
  assert.equal(checkExamAnswer(card, "pălărie").verdict, "correct");
  assert.equal(checkExamAnswer(card, "Palarie").slip, "accents");
  assert.equal(checkExamAnswer(card, "Palarie").verdict, "close");
  assert.equal(checkExamAnswer(card, "tren").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "nor").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "tren").slip, null);
});

test("word formation flags the unchanged base as the wrong form", () => {
  const card = item("fixture-lang-f-1");
  assert.equal(checkExamAnswer(card, "mică").verdict, "correct");
  assert.equal(checkExamAnswer(card, "mica").slip, "accents");
  const form = checkExamAnswer(card, "mic");
  assert.equal(form.verdict, "close");
  assert.equal(form.slip, "form");
  assert.equal(checkExamAnswer(card, "mare").verdict, "incorrect");
  const strict = checkExamAnswer(card, "mic", true);
  assert.equal(strict.verdict, "incorrect");
  assert.equal(strict.slip, "form");
});

test("segment insert accepts the letter or the fragment text", () => {
  const card = item("fixture-read-c-1");
  assert.equal(checkExamAnswer(card, "b").verdict, "correct");
  assert.equal(checkExamAnswer(card, "Înăuntru găsește o ceașcă.").verdict, "correct");
  assert.equal(checkExamAnswer(card, "A").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "B").score, 1);
});

test("language elements come first and a shared group stays together", () => {
  const queue = filterExamItems(fixture, {
    skill: "language",
    part: null,
    grammarPoint: null,
    missedOnly: false,
    missedIds: new Set(),
  });
  assert.deepEqual(
    queue.map((entry) => entry.id),
    [
      "fixture-lang-a-1",
      "fixture-lang-a-2",
      "fixture-lang-b-1",
      "fixture-lang-c-1",
      "fixture-lang-d-1",
      "fixture-lang-e-1",
      "fixture-lang-f-1",
    ],
  );
  const missed = filterExamItems(fixture, {
    skill: "language",
    part: "B",
    grammarPoint: "test-past",
    missedOnly: true,
    missedIds: new Set(["fixture-lang-b-1"]),
  });
  assert.deepEqual(missed.map((entry) => entry.id), ["fixture-lang-b-1"]);
  assert.deepEqual(
    filterExamItems(fixture, {
      skill: "listening",
      part: "A",
      grammarPoint: null,
      missedOnly: false,
      missedIds: new Set(),
    }).map((entry) => entry.itemType),
    ["tf"],
  );
});

test("a repeated id, a mismatched passage and a bad part are refused", () => {
  const [first, second] = fixture;
  assert.ok(first && second);
  assert.deepEqual(examContentProblems([first, { ...first }]), [
    {
      id: first.id,
      problem: "This id is listed twice. A correction needs a new id.",
    },
    {
      id: first.id,
      problem: "Position 0 is repeated in group fixture-lang-a.",
    },
  ]);
  assert.ok(second.itemType === "mc");
  const drifted = {
    ...second,
    id: "fixture-lang-a-3",
    position: 2,
    payload: { ...second.payload, passage: "Alt text inventat pentru teste." },
  };
  assert.deepEqual(examContentProblems([first, drifted]), [
    {
      id: drifted.id,
      problem: "Group fixture-lang-a must share one passage.",
    },
  ]);
  const broken = examItemSchema.safeParse({
    ...first,
    itemType: "tf",
    skill: "language",
    part: "A",
    points: 0.4,
    payload: {
      instruction: recommendedInstruction.tf,
      statement: "Testică zboară.",
    },
    answerKey: { choice: "F" },
  });
  assert.equal(broken.success, false);
  if (!broken.success)
    assert.match(broken.error.issues[0]?.message ?? "", /language part A is mc/);
});
