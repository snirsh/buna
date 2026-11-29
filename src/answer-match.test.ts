import { test } from "node:test";
import assert from "node:assert/strict";
import { createWord, initialState, type Word } from "./model.ts";
import {
  answerLanguages,
  buildAnswerIndex,
  checkPracticeAnswer,
  meaningAnswers,
  type PracticeResult,
} from "./practice.ts";
import { checkSentenceAnswer } from "./sentences.ts";
import { previewAliases, previewWords } from "../scripts/preview-words.ts";

type Row = [
  answer: string,
  expected: string,
  verdict: PracticeResult["verdict"],
  slip?: PracticeResult["slip"],
  match?: string | null,
];

function expectRows(name: string, rows: Row[], accepted: string[] = []) {
  for (const [answer, expected, verdict, slip = null, match = null] of rows)
    assert.deepEqual(
      checkPracticeAnswer({ answer, expected, accepted }),
      { verdict, slip, expected, match },
      `${name}: ${JSON.stringify(answer)} for ${JSON.stringify(expected)}`,
    );
}

test("Romanian accents are optional both ways and name the saved spelling", () => {
  expectRows("accents", [
    ["mama", "mamă", "correct", "accents", "mamă"],
    ["Mama", "mamă", "correct", "accents", "mamă"],
    ["mamă", "mama", "correct", "accents", "mama"],
    ["maine", "mâine", "correct", "accents", "mâine"],
    ["scoala", "școală", "correct", "accents", "școală"],
    ["mamã", "mamă", "correct", "accents", "mamă"],
    ["māmă", "mamă", "correct", "accents", "mamă"],
    ["mamă", "mamă", "correct"],
    // Cedilla letters are the same letters as the comma-below ones.
    ["şcoală", "școală", "correct"],
    ["ţară", "țară", "correct"],
    ["scoala", "şcoală", "correct", "accents", "școală"],
    ["tată", "mamă", "incorrect"],
  ]);
});

test("Hebrew ignores niqqud, final letter forms, a leading ה and punctuation", () => {
  expectRows("hebrew", [
    ["אִמָּא", "אמא", "correct"],
    ["אמא", "אִמָּא", "correct"],
    ["שלומ", "שלום", "correct"],
    ["שלום", "שלומ", "correct"],
    ["הגשם", "גשם", "correct"],
    ["גשם", "הגשם", "correct"],
    ["צ׳יפס", "צ'יפס", "correct"],
    ["צה״ל", 'צה"ל', "correct"],
    ["בית־ספר", "בית ספר", "correct"],
    ["  מים!  ", "מים", "correct"],
    // The article is optional only while two letters remain.
    ["ר", "הר", "incorrect"],
    ["אבא", "אמא", "incorrect"],
  ]);
});

test("English ignores case, punctuation, a leading article and to before verbs", () => {
  expectRows("english", [
    [" The MOTHER! ", "mother", "correct"],
    ["mother", "the mother", "correct"],
    ["a cat", "cat", "correct"],
    ["an apple", "apple", "correct"],
    ["run", "to run", "correct"],
    ["to run", "run", "correct"],
    ["“mother”", "mother", "correct"],
    ["ice-cream", "ice cream", "correct"],
    ["ice — cream", "ice cream", "correct"],
    ["I'm", "I am", "correct"],
    ["I’m", "I am", "correct"],
    ["father", "mother", "incorrect"],
  ]);
});

test("typos are allowed per word: none up to 3 letters, 1 up to 6, 2 from 7", () => {
  expectRows("typos", [
    ["cta", "cat", "incorrect"],
    ["ct", "cat", "incorrect"],
    ["bopk", "book", "correct", "spelling", "book"],
    ["bxxk", "book", "incorrect"],
    ["mothre", "mother", "correct", "spelling", "mother"],
    ["mohter", "mother", "correct", "spelling", "mother"],
    ["mathir", "mother", "incorrect"],
    ["bruthar", "brother", "correct", "spelling", "brother"],
    ["brxthxx", "brother", "incorrect"],
    ["restaurnat", "restaurant", "correct", "spelling", "restaurant"],
    ["fratle", "frate", "correct", "spelling", "frate"],
    ["mănânk", "mănânc", "correct", "spelling", "mănânc"],
    ["manank", "mănânc", "correct", "spelling", "mănânc"],
    ["gasm", "גשם", "incorrect"],
    ["שלוש", "שלום", "correct", "spelling", "שלום"],
    // Plural and function words are other words, not typos.
    ["sisters", "sister", "incorrect"],
    ["this", "that", "incorrect"],
    ["she has", "he has", "incorrect"],
  ]);
});

test("numbers keep their decimals and are never typos", () => {
  expectRows("numbers", [
    ["4,5", "4.5", "correct"],
    ["4.5", "4,5", "correct"],
    ["4", "4.5", "incorrect"],
    ["5", "4.5", "incorrect"],
    ["1996", "1995", "incorrect"],
    ["4", "4 / 5", "correct"],
    ["5", "4 / 5", "correct"],
    ["6", "4 / 5", "incorrect"],
    ["5", "4; 5", "correct"],
  ]);
});

test("any listed alternative counts, split outside parentheses", () => {
  expectRows("synonyms", [
    ["large", "big, large", "correct"],
    ["walk", "to go; to walk", "correct"],
    ["mom", "mother / mom", "correct"],
    ["mom", "mother\nmom", "correct"],
    ["romanian person", "Romanian person (man / woman)", "correct"],
    [
      "Romanian person (man / woman)",
      "Romanian person (man / woman)",
      "correct",
    ],
    ["woman", "Romanian person (man / woman)", "incorrect"],
    ["man", "Romanian person (man / woman)", "incorrect"],
    ["he has", "he / she has", "correct"],
    ["she has", "he, she has", "correct"],
    ["he has", "he, she has", "correct"],
    ["he", "he / she has", "incorrect"],
    ["he", "he, she has", "incorrect"],
    ["he", "she has / he", "incorrect"],
    ["el", "el / ea", "correct"],
    ["sisters", "sister / sisters", "correct"],
    ["a", "water / a", "incorrect"],
    ["ה", "מים / ה", "incorrect"],
    ["my", "my (forms agree with the noun)", "correct"],
  ]);
  expectRows("accepted", [["אמא", "mother", "correct"]], ["mom", "אמא"]);
});

const word = (
  romanian: string,
  meaning: string,
  english: string,
  alsoAccepted = { he: [] as string[], en: [] as string[] },
): Word => ({
  ...createWord({
    romanian,
    meaning,
    english: english || "gloss",
    example: "",
    connection: "",
  }),
  english,
  alsoAccepted,
});

test("Type meaning accepts the meaning, the English gloss and every other answer", () => {
  const mother = word("mamă", "אמא", "mother", { he: ["אימא"], en: ["mom"] });
  const aliases = {
    [mother.id]: { romanian: "mamă", meaning: "אמא", answers: ["mum"] },
  };
  const [expected, ...accepted] = meaningAnswers(mother, aliases);
  for (const answer of ["אמא", "mother", "אימא", "mom", "mum", "Mothre"])
    assert.equal(
      checkPracticeAnswer({ answer, expected: expected!, accepted }).verdict,
      "correct",
      answer,
    );
  assert.deepEqual(
    meaningAnswers({ ...mother, meaning: "אם" }, aliases),
    ["אם", "mother", "אימא", "mom"],
    "aliases apply only while the word's text matches",
  );
});

test("an answer that belongs to another word is not a typo of this one", () => {
  const house = word("casă", "בית", "house"),
    horse = word("cal", "סוס", "horse"),
    weather = word("vremea", "מזג אוויר", "weather"),
    feather = word("pană", "נוצה", "feather"),
    mother = word("mamă", "אמא", "mother"),
    mom = word("mama", "אמא", "mother"),
    daughter = word("fată", "בת", "daughter"),
    face = word("față", "פנים", "face"),
    more = word("mai", "more", "more"),
    may = word("mai", "מאי", "May");
  const words = [house, horse, weather, feather, mother, mom, daughter, face];
  const meanings = buildAnswerIndex(
    [...words, more, may].map((w) => ({
      wordId: w.id,
      answers: meaningAnswers(w, {}),
    })),
  );
  const romanian = buildAnswerIndex(
    [...words, more, may].map((w) => ({ wordId: w.id, answers: [w.romanian] })),
  );
  const verdict = (
    target: Word,
    answer: string,
    reverse = false,
    index = reverse ? romanian : meanings,
  ) => {
    const [expected, ...accepted] = reverse
      ? [target.romanian]
      : meaningAnswers(target, {});
    return checkPracticeAnswer({
      answer,
      expected: expected!,
      accepted,
      others: { index, wordId: target.id },
    });
  };
  for (const [target, answer, reverse, expected, name] of [
    [house, "horse", false, "incorrect", "another word's exact answer"],
    [house, "hous", false, "correct", "a typo nearest this word"],
    [weather, "feathr", false, "incorrect", "nearer another word"],
    [weather, "weathr", false, "correct", "nearer this word"],
    [mother, "mother", false, "correct", "a meaning two words share"],
    [mom, "mother", false, "correct", "a meaning two words share"],
    [daughter, "fata", true, "correct", "accents left out"],
    [daughter, "față", true, "incorrect", "another word's spelling"],
    [face, "fata", true, "correct", "accents left out"],
    [more, "mai", true, "correct", "a homonym"],
    [may, "mai", true, "correct", "a homonym"],
  ] as const)
    assert.equal(verdict(target, answer, reverse).verdict, expected, name);
  assert.deepEqual(
    checkPracticeAnswer({ answer: "horse", expected: "house" }),
    {
      verdict: "correct",
      slip: "spelling",
      expected: "house",
      match: "house",
    },
    "without the other words, the same answer reads as a typo",
  );
  assert.deepEqual(verdict(daughter, "fata", true), {
    verdict: "correct",
    slip: "accents",
    expected: "fată",
    match: "fată",
  });
});

test("Sentence mode accepts accents and typos of the blank, not another form", () => {
  const rows: [
    answer: string,
    sentence: { blank: string; also: string[] },
    entry: string,
    result: Omit<PracticeResult, "expected">,
  ][] = [
    [
      "mama",
      { blank: "mamă", also: [] },
      "mamă",
      { verdict: "correct", slip: "accents", match: "mamă" },
    ],
    [
      "mănânk",
      { blank: "mănânc", also: [] },
      "a mânca – mănânc",
      { verdict: "correct", slip: "spelling", match: "mănânc" },
    ],
    [
      "a manca – manânc",
      { blank: "mănânc", also: [] },
      "a mânca – mănânc",
      { verdict: "correct", slip: "accents", match: "mânca mănânc" },
    ],
    [
      "alb",
      { blank: "albă", also: [] },
      "alb / albă",
      { verdict: "close", slip: "form", match: "albă" },
    ],
    [
      "el",
      { blank: "Ea", also: [] },
      "el / ea",
      { verdict: "close", slip: "form", match: "ea" },
    ],
    [
      "mare",
      { blank: "mic", also: [] },
      "mare / mic",
      { verdict: "close", slip: "form", match: "mic" },
    ],
    [
      "azi",
      { blank: "Astăzi", also: ["azi"] },
      "azi / astăzi",
      { verdict: "correct", slip: null, match: null },
    ],
    [
      "astazi",
      { blank: "Astăzi", also: ["azi"] },
      "azi / astăzi",
      { verdict: "correct", slip: "accents", match: "astăzi" },
    ],
    [
      "tată",
      { blank: "mamă", also: [] },
      "mamă",
      { verdict: "incorrect", slip: null, match: null },
    ],
  ];
  for (const [answer, sentence, entry, result] of rows)
    assert.deepEqual(
      checkSentenceAnswer(answer, sentence, entry),
      { ...result, expected: sentence.blank },
      answer,
    );
  const daughter = word("fată", "בת", "daughter"),
    face = word("față", "פנים", "face");
  const index = buildAnswerIndex(
    [daughter, face].map((w) => ({ wordId: w.id, answers: [w.romanian] })),
  );
  const blank = { blank: "fată", also: [] };
  assert.equal(
    checkSentenceAnswer("față", blank, "fată", {
      index,
      wordId: daughter.id,
    }).verdict,
    "incorrect",
  );
  assert.equal(
    checkSentenceAnswer("fata", blank, "fată", { index, wordId: daughter.id })
      .verdict,
    "correct",
  );
});

test("every starter and preview word has a Hebrew and an English answer", () => {
  for (const starter of initialState.words)
    assert.deepEqual(
      answerLanguages(starter, {}),
      { he: true, en: true },
      starter.romanian,
    );
  const preview = previewWords("2026-11-29");
  const aliases = previewAliases(preview);
  for (const seeded of preview)
    assert.deepEqual(
      answerLanguages(seeded, aliases),
      { he: true, en: true },
      seeded.romanian,
    );
  assert.deepEqual(answerLanguages(word("apă", "מים", ""), {}), {
    he: true,
    en: false,
  });
  assert.deepEqual(answerLanguages(word("apă", "water", "water"), {}), {
    he: false,
    en: true,
  });
});

test("a check against 800 words stays under 20ms, and the index builds fast", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const letters = "abcdefghijlmnoprstuvăîșț";
  const text = (length: number) =>
    Array.from(
      { length },
      () => letters[Math.floor(random() * letters.length)],
    ).join("");
  const entries = Array.from({ length: 800 }, (_, index) => ({
    wordId: `w${index}`,
    answers: [
      `${text(4 + (index % 6))} ${text(5)}`,
      `${text(6)}, ${text(8)}`,
      text(7),
    ],
  }));
  const median = (run: () => void) => {
    const times = Array.from({ length: 31 }, () => {
      const start = performance.now();
      run();
      return performance.now() - start;
    }).sort((a, b) => a - b);
    return times[15]!;
  };
  let index = buildAnswerIndex(entries);
  const build = median(() => {
    index = buildAnswerIndex(entries);
  });
  const target = entries[400]!.answers[2]!;
  // A two-letter slip goes down the typo path and scans every other word.
  const typo = `${target.slice(0, 2)}${target[3]}${target[2]}${target.slice(4, -1)}x`;
  const check = median(() => {
    checkPracticeAnswer({
      answer: typo,
      expected: target,
      others: { index, wordId: "w400" },
    });
  });
  // Shared CI builders run several times slower than a laptop, so the
  // default limits only catch a regression in kind; BUNA_BENCH=1 holds the
  // index build to the 20ms budget too. The server caches the index per
  // workspace revision, so a check normally pays only the typo path.
  const limits =
    process.env.BUNA_BENCH === "1"
      ? { build: 20, check: 20 }
      : { build: 250, check: 20 };
  assert.ok(build < limits.build, `index build ${build.toFixed(2)}ms`);
  assert.ok(check < limits.check, `typo check ${check.toFixed(2)}ms`);
  console.log(
    `answer index of 800 words: build ${build.toFixed(2)}ms, typo check ${check.toFixed(2)}ms (median of 31)`,
  );
});
