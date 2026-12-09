import { createWord } from "./model.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advancePracticeSession,
  buildPracticeQueue,
  checkPracticeAnswer,
  markDifferences,
  ratingFor,
  ratingReschedules,
  startPracticeSession,
  scorePracticeSession,
} from "./practice.ts";

test("going over a word early keeps its date when remembered, not when missed", () => {
  const today = "2026-11-20";
  const early = { due: "2026-11-23" };
  const due = { due: "2026-11-20" };
  assert.equal(ratingReschedules(early, "easy", today), false);
  assert.equal(ratingReschedules(early, "difficult", today), true);
  assert.equal(ratingReschedules(early, "forgot", today), true);
  assert.equal(ratingReschedules(due, "easy", today), true);
});
import { UNSORTED, wordsInSection } from "./sections.ts";
import { flipRatings } from "./practice-input.ts";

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

test("Romanian answers missing accents or with a small slip are correct and name the saved spelling", () => {
  assert.deepEqual(checkPracticeAnswer({ answer: "sora", expected: "soră" }), {
    verdict: "correct",
    slip: "accents",
    expected: "soră",
    match: "soră",
  });
  assert.deepEqual(
    checkPracticeAnswer({ answer: "fratle", expected: "frate" }),
    {
      verdict: "correct",
      slip: "spelling",
      expected: "frate",
      match: "frate",
    },
  );
  assert.deepEqual(checkPracticeAnswer({ answer: "soră", expected: "soră" }), {
    verdict: "correct",
    slip: null,
    expected: "soră",
    match: null,
  });
  assert.equal(
    checkPracticeAnswer({ answer: "tată", expected: "mamă" }).verdict,
    "incorrect",
  );
});

function rate(
  answer: string,
  expected: string,
  { hint = false, miss = false, overridden = false } = {},
) {
  const result = checkPracticeAnswer({ answer, expected });
  const missed = checkPracticeAnswer({ answer: "x", expected });
  return ratingFor(
    {
      kind: "done",
      text: answer,
      miss: miss ? { text: "x", result: missed } : null,
      result,
      overridden,
    },
    hint,
  );
}

test("an accepted answer with a slip rates Difficult, an exact one Easy", () => {
  assert.equal(rate("mamă", "mamă"), "easy");
  assert.equal(rate("mama", "mamă"), "difficult");
  assert.equal(rate("pisca", "pisică"), "difficult");
  assert.equal(rate("brohter", "brother"), "difficult");
  assert.equal(rate("mama", "mamă", { hint: true }), "difficult");
  assert.equal(rate("mama", "mamă", { miss: true }), "difficult");
  assert.equal(rate("mamă", "mamă", { hint: true }), "difficult");
  assert.equal(rate("mamă", "mamă", { miss: true }), "difficult");
  assert.equal(rate("tată", "mamă"), "forgot");
});

test("niqqud, Hebrew final letters and a leading ה still rate Easy", () => {
  assert.equal(rate("אִמָּא", "אמא"), "easy");
  assert.equal(rate("שלומ", "שלום"), "easy");
  assert.equal(rate("הגשם", "גשם"), "easy");
});

test("an answer marked correct rates Easy, or Difficult after a hint", () => {
  assert.equal(rate("kitten", "kitty cat", { overridden: true }), "easy");
  assert.equal(
    rate("kitten", "kitty cat", { overridden: true, hint: true }),
    "difficult",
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
      english: romanian,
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
    createWord({
      romanian,
      meaning: romanian,
      english: romanian,
      example: "",
      connection: "",
    }),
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

test("rounds cap a large backlog at ten due words without changing the vocabulary", () => {
  const words = Array.from({ length: 23 }, (_, index) =>
    createWord({
      romanian: `word ${index}`,
      meaning: `meaning ${index}`,
      english: `meaning ${index}`,
      example: "",
      connection: "",
    }),
  );
  const before = structuredClone(words);
  const session = startPracticeSession(words, () => 0.999);
  assert.deepEqual(
    session.items.map((item) => item.word.romanian),
    [
      "word 0",
      "word 1",
      "word 2",
      "word 3",
      "word 4",
      "word 5",
      "word 6",
      "word 7",
      "word 8",
      "word 9",
    ],
  );
  assert.deepEqual(words, before);
  assert.equal(buildPracticeQueue({ words }).length, 23);
});

test("session XP follows recall, help, and recovery with no reward after completion", () => {
  const words = ["unu", "doi", "trei", "patru", "cinci"].map((romanian) =>
    createWord({
      romanian,
      meaning: romanian,
      english: romanian,
      example: "",
      connection: "",
    }),
  );
  let session = startPracticeSession(words, () => 0.999);
  assert.deepEqual(scorePracticeSession(session), {
    xp: 0,
    streak: 0,
    bestStreak: 0,
    recovered: 0,
  });
  session = advancePracticeSession(session, "easy");
  session = advancePracticeSession(session, "easy");
  assert.deepEqual(scorePracticeSession(session), {
    xp: 20,
    streak: 2,
    bestStreak: 2,
    recovered: 0,
  });
  session = advancePracticeSession(session, "difficult");
  assert.deepEqual(scorePracticeSession(session), {
    xp: 25,
    streak: 0,
    bestStreak: 2,
    recovered: 0,
  });
  session = advancePracticeSession(session, "forgot");
  session = advancePracticeSession(session, "easy");
  session = advancePracticeSession(session, "easy");
  assert.deepEqual(scorePracticeSession(session), {
    xp: 45,
    streak: 2,
    bestStreak: 2,
    recovered: 1,
  });
  assert.equal(session.outcomes.get(words[3]!.id), "easy");
  assert.equal(advancePracticeSession(session, "easy"), session);
  assert.deepEqual(
    scorePracticeSession(advancePracticeSession(session, "easy")),
    { xp: 45, streak: 2, bestStreak: 2, recovered: 1 },
  );
});

test("a section round practices only that section's due words", () => {
  const words = [
    ["mamă", "Family", "2026-11-03"],
    ["a avea", "Verbs", "2026-11-03"],
    ["tată", "Family", "2026-11-04"],
    ["frate", "Family", "2026-11-09"],
    ["pisică", null, "2026-11-01"],
  ].map(([romanian, section, due]) => ({
    ...createWord({
      romanian: romanian!,
      meaning: romanian!,
      english: romanian!,
      example: "",
      connection: "",
      section,
    }),
    due: due!,
  }));
  const queue = buildPracticeQueue({
    words: wordsInSection(words, "Family"),
    today: "2026-11-04",
    random: () => 0.999,
  });
  assert.deepEqual(
    queue.map((word) => word.romanian),
    ["mamă", "tată"],
  );
  assert.deepEqual(
    buildPracticeQueue({
      words: wordsInSection(words, UNSORTED),
      today: "2026-11-04",
    }).map((word) => word.romanian),
    ["pisică"],
  );
});

test("going over a section anyway takes earliest due first, includes future words, and caps at ten", () => {
  const words = Array.from({ length: 14 }, (_, index) => ({
    ...createWord({
      romanian: `word ${index}`,
      meaning: `meaning ${index}`,
      english: `meaning ${index}`,
      example: "",
      connection: "",
      section: "Travel",
    }),
    // Spread over December out of order, with one shared date.
    due: `2026-12-${String(((index * 7) % 13) + 10).padStart(2, "0")}`,
  }));
  const before = structuredClone(words);
  const queue = buildPracticeQueue({
    words,
    today: "2026-11-04",
    includeNotDue: true,
    random: () => {
      throw new Error("going over a section is not shuffled");
    },
  });
  assert.equal(queue.length, 14);
  assert.deepEqual(
    queue.map((word) => word.due),
    words.map((word) => word.due).sort(),
  );
  // word 0 and word 13 share the earliest date; ties keep vocabulary order.
  assert.deepEqual(
    queue.slice(0, 4).map((word) => word.romanian),
    ["word 0", "word 13", "word 2", "word 4"],
  );
  const session = startPracticeSession(words, Math.random, {
    includeNotDue: true,
  });
  assert.equal(session.items.length, 10);
  assert.deepEqual(
    session.items.map((item) => item.word.id),
    queue.slice(0, 10).map((word) => word.id),
  );
  assert.equal(
    buildPracticeQueue({ words, today: "2026-11-04" }).length,
    0,
    "nothing is due without includeNotDue",
  );
  assert.deepEqual(words, before);
});

test("a Flip round of Again, Almost and Got it matches the same typed ratings", () => {
  const words = ["unu", "doi", "trei", "patru"].map((romanian) =>
    createWord({
      romanian,
      meaning: romanian,
      english: romanian,
      example: "",
      connection: "",
    }),
  );
  const grades = ["gotIt", "again", "almost", "gotIt", "again"] as const;
  const ratings = ["easy", "forgot", "difficult", "easy", "forgot"] as const;
  assert.deepEqual(
    grades.map((grade) => flipRatings[grade]),
    ratings,
  );
  let flipped = startPracticeSession(words, () => 0.999);
  let typed = startPracticeSession(words, () => 0.999);
  for (const [index, grade] of grades.entries()) {
    flipped = advancePracticeSession(flipped, flipRatings[grade], () => 0);
    typed = advancePracticeSession(typed, ratings[index]!, () => 0);
  }
  assert.deepEqual(flipped, typed);
  assert.deepEqual(
    flipped.items.map(
      (item) => `${item.word.romanian}${item.again ? "*" : ""}`,
    ),
    ["unu", "doi", "trei", "patru", "doi*"],
  );
  assert.equal(flipped.index, 5);
  assert.deepEqual(scorePracticeSession(flipped), scorePracticeSession(typed));
  assert.deepEqual(scorePracticeSession(flipped), {
    xp: 25,
    streak: 0,
    bestStreak: 1,
    recovered: 0,
  });
});

test("the matcher drops a leading article by default and keeps it on request", () => {
  assert.equal(
    checkPracticeAnswer({ answer: "the cat", expected: "cat" }).verdict,
    "correct",
  );
  assert.equal(
    checkPracticeAnswer({ answer: "fost", expected: "a fost" }).verdict,
    "correct",
  );
  assert.equal(
    checkPracticeAnswer({ answer: "fost", expected: "a fost", keepArticles: true })
      .verdict,
    "incorrect",
  );
  assert.equal(
    checkPracticeAnswer({ answer: "a fost", expected: "a fost", keepArticles: true })
      .verdict,
    "correct",
  );
});
