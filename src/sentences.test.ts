import { test } from "node:test";
import assert from "node:assert/strict";
import { createWord } from "./model.ts";
import { startPracticeSession } from "./practice.ts";
import {
  blankForms,
  buildSentenceIndex,
  duplicateProblems,
  sentenceEntrySchema,
  sentenceFor,
  sentenceProblems,
  splitSentence,
  roundScope,
  withSentences,
} from "./sentences.ts";
import { wordKey } from "./word-key.ts";

test("blankForms lists each surface form a blank may take", () => {
  for (const [entry, forms] of [
    ["mamă", ["mamă"]],
    ["ploaia", ["ploaia"]],
    ["o cameră", ["o cameră"]],
    ["alb / albă", ["alb", "albă"]],
    ["mult / multă / mulți / multe", ["mult", "multă", "mulți", "multe"]],
    ["America / SUA", ["america", "sua"]],
    ["a mânca – mănânc", ["mânca", "mănânc"]],
    ["a se trezi – mă trezesc", ["se trezi", "trezi", "mă trezesc"]],
    ["a merge la serviciu", ["merge la serviciu"]],
    ["a citi", ["citi"]],
    ["în fața (+ -ului / -ei)", ["în fața"]],
    ["Bună idee!", ["bună idee"]],
    ["Sunt din…", ["sunt din"]],
    ["… și jumătate", ["și jumătate"]],
    ["Unde este…?", ["unde este"]],
    ["Mă simt rău / bine.", ["mă simt rău", "bine"]],
    ["E soare. / Este însorit.", ["e soare", "este însorit"]],
    ["Aveți Wi-Fi? Care este parola?", ["aveți wi-fi care este parola"]],
  ] as const)
    assert.deepEqual(blankForms(entry), forms, entry);
});

test("blankForms has no form for a frame with an inner gap", () => {
  for (const entry of [
    "Am … de ani.",
    "de la… până la…",
    "În … este…",
    "În … sunt…",
  ])
    assert.deepEqual(blankForms(entry), [], entry);
});

test("blankForms gives the same forms for a word and its key", () => {
  for (const entry of [
    "Bună idee!",
    "America / SUA",
    "E soare. / Este însorit.",
    "Sunt din…",
    "Am … de ani.",
    "A se trezi – mă trezesc",
  ])
    assert.deepEqual(blankForms(wordKey(entry)), blankForms(entry), entry);
});

test("splitSentence returns the parts, and the schema needs exactly one blank", () => {
  assert.deepEqual(splitSentence("Eu {mănânc} o supă."), {
    before: "Eu ",
    blank: "mănânc",
    after: " o supă.",
  });
  const entry = { key: "mamă", en: "Ana is a mother." };
  assert.equal(
    sentenceEntrySchema.safeParse({ ...entry, ro: "Ana este {mamă}." }).success,
    true,
  );
  for (const ro of ["Ana este mamă.", "{Ana} este {mamă}.", "Ana este {}."])
    assert.equal(
      sentenceEntrySchema.safeParse({ ...entry, ro }).success,
      false,
      ro,
    );
});

const index = buildSentenceIndex([
  { key: "mamă", ro: "Ea este o {mamă} bună.", en: "She is a good mother." },
  {
    key: "mai",
    meaning: "more; still",
    ro: "Vreau {mai} multă apă.",
    en: "I want more water.",
  },
  {
    key: "mai",
    meaning: "מאי",
    ro: "În {mai} este cald.",
    en: "It is warm in May.",
  },
]);

test("sentenceFor resolves a word by its key, and each homonym by its meaning", () => {
  const word = (romanian: string, meaning: string) =>
    createWord({ romanian, meaning, english: "gloss", connection: "", example: "" });
  assert.equal(sentenceFor(index, word("Mamă", "mother"))?.blank, "mamă");
  assert.equal(sentenceFor(index, word("tată", "father")), null);
  assert.equal(sentenceFor(index, word("mama mea", "mother")), null);
  assert.equal(
    sentenceFor(index, word("mai", "more; still"))?.ro,
    "Vreau {mai} multă apă.",
  );
  assert.equal(
    sentenceFor(index, word("mai", " מאי "))?.ro,
    "În {mai} este cald.",
  );
  assert.equal(sentenceFor(index, word("mai", "again")), null);
});

test("sentenceProblems passes a good entry and names each broken rule", () => {
  const good = {
    key: "mamă",
    ro: "Ea este o {mamă} bună.",
    en: "She is a good mother.",
  };
  assert.deepEqual(sentenceProblems(good), []);
  for (const [change, problem] of [
    [{ ro: "Ea este mamă." }, /ro:/],
    [{ key: "Mamă" }, /not canonical/],
    [{ ro: "Ea este o {mama} bună." }, /not a form/],
    [{ key: "am … de ani", ro: "Eu {am} zece ani." }, /no blank form/],
    [{ key: "alb / albă", ro: "Este {alb / albă}." }, /slash/],
    [{ ro: "O {mamă} este mamă." }, /occur again/],
    [{ ro: "O {mamă}." }, /fewer than two/],
    [{ ro: "Ea este o {mamă} bună." }, /NFC/],
    [{ key: "țară", ro: "Este o {ţară} mare." }, /cedilla/],
    [
      { key: "azi / astăzi", ro: "{Azi} e luni.", also: ["ieri"] },
      /not a form/,
    ],
    [{ key: "azi / astăzi", ro: "{Azi} e luni.", also: ["azi"] }, /repeats/],
    [
      { key: "azi / astăzi", ro: "{Azi} e luni.", also: ["astăzi", "Astăzi"] },
      /twice/,
    ],
    [{ ro: "Ea este  o {mamă} bună." }, /double space/],
    [{ ro: "Ea este o {mamă} bună. " }, /trailing space/],
    [{ ro: "Ea\neste\no {mamă} bună." }, /line break/],
    [
      {
        ro: "Ea este o {mamă} bună și ea are un frate și o soră și un tată mare.",
      },
      /words/,
    ],
    [{ ro: "Ea este o {mamă} bună" }, /does not end/],
    [{ en: "She is a {good} mother." }, /braces/],
    [{ en: " She is a good mother." }, /en has/],
  ] as const) {
    const problems = sentenceProblems({ ...good, ...change });
    assert.ok(
      problems.some((text) => problem.test(text)),
      `${JSON.stringify(change)}: ${problems.join("; ")}`,
    );
  }
});

test("a repeated key needs a distinct meaning on every entry", () => {
  const sentence = { ro: "Vreau {mai} multă apă.", en: "I want more water." };
  assert.deepEqual(
    duplicateProblems([
      { key: "mai", meaning: "a", ...sentence },
      { key: "mai", meaning: "b", ...sentence },
    ]),
    [],
  );
  assert.equal(
    duplicateProblems([
      { key: "mai", ...sentence },
      { key: "mai", meaning: "b", ...sentence },
    ]).length,
    1,
  );
  assert.equal(
    duplicateProblems([
      { key: "mai", meaning: "a", ...sentence },
      { key: "mai", meaning: "a", ...sentence },
    ]).length,
    1,
  );
});

test("a Sentence round holds only due words that have a sentence, ten at most", () => {
  const today = "2026-11-22";
  const word = (romanian: string, due: string) => ({
    ...createWord({ romanian, meaning: "x", english: "x", connection: "", example: "" }),
    due,
  });
  const many = buildSentenceIndex(
    Array.from({ length: 12 }, (_, n) => ({
      key: `cuvânt${n}`,
      ro: `Am un {cuvânt${n}} nou.`,
      en: "I have a new word.",
    })),
  );
  const words = [
    ...Array.from({ length: 12 }, (_, n) =>
      word(`cuvânt${n}`, n === 11 ? "2026-12-01" : today),
    ),
    word("fără", today),
  ];
  assert.equal(roundScope(words, "type", many), words);
  assert.equal(roundScope(words, "flip", null), words);
  assert.deepEqual(roundScope(words, "sentence", null), []);
  const session = startPracticeSession(
    roundScope(words, "sentence", many),
    () => 0,
    { today },
  );
  const romanian = session.items.map((item) => item.word.romanian);
  assert.equal(romanian.length, 10);
  assert.ok(
    !romanian.includes("fără"),
    "a word without a sentence is left out",
  );
  assert.ok(
    !romanian.includes("cuvânt11"),
    "a word that is not due is left out",
  );
  assert.deepEqual(withSentences([word("fără", today)], many), []);
});
