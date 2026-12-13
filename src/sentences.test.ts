import { test } from "node:test";
import assert from "node:assert/strict";
import { createWord } from "./model.ts";
import { startPracticeSession } from "./practice.ts";
import {
  blankForms,
  buildSentenceIndex,
  duplicateProblems,
  framePieces,
  sentenceEntrySchema,
  sentenceFor,
  sentenceHint,
  sentencesFor,
  sentenceProblems,
  sentenceText,
  splitSentence,
  roundScope,
  withSentences,
} from "./sentences.ts";
import { wordKey } from "./word-key.ts";
import { nextTurns, parseSentenceTurns } from "./sentence-turns.ts";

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

test("a frame with an inner gap blanks one of its pieces", () => {
  for (const [entry, pieces] of [
    ["Am … de ani.", ["am", "de ani"]],
    ["de la… până la…", ["de la", "până la"]],
    ["În … este…", ["în", "este"]],
    ["În … sunt…", ["în", "sunt"]],
  ] as const) {
    assert.deepEqual(framePieces(entry), pieces, entry);
    assert.deepEqual(blankForms(entry), pieces, entry);
  }
  for (const entry of ["mamă", "Sunt din…", "… și jumătate", "cum se spune…"])
    assert.deepEqual(framePieces(entry), [], entry);
});

test("a frame's sentence holds every piece in order, and blanks one in place", () => {
  for (const [key, ro, problem] of [
    ["am … de ani", "Am douăzeci {de ani}.", null],
    ["am … de ani", "{Am} patruzeci de ani.", null],
    [
      "am … de ani",
      "— Câți ani ai?\n— Am treizeci {de ani}.",
      /occur again: ani/,
    ],
    ["am … de ani", "Sora mea are treizeci {de ani}.", /whole frame/],
    ["am … de ani", "Am {de ani} mulți.", /whole frame/],
    ["de la… până la", "Lucrez de la nouă {până la} cinci.", null],
    [
      "de la… până la",
      "Magazinul este deschis {de la} opt până la zece.",
      null,
    ],
    ["de la… până la", "Merg {până la} gară.", /whole frame/],
    ["de la… până la", "De la mine {de la} tine până la el.", /own piece/],
    ["în … este", "În bucătărie {este} un frigider.", null],
    ["în … sunt", "În cameră {sunt} două paturi.", null],
    ["în … sunt", "Copiii {sunt} în parc.", /whole frame/],
    ["în … sunt", "În parc {sunt} copii.", null],
    ["în … sunt", "În parc copiii {este} acolo.", /not a form/],
  ] as const) {
    const problems = sentenceProblems({ key, ro, en: "x" });
    if (problem)
      assert.ok(
        problems.some((text) => problem.test(text)),
        `${ro}: ${problems.join("; ")}`,
      );
    else assert.deepEqual(problems, [], ro);
  }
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

test("a sentence stored under a slash key still matches that word", () => {
  const index = buildSentenceIndex([
    {
      key: "mamă / ",
      ro: "Ea este o {mamă} bună.",
      en: "She is a good mother.",
    },
  ]);
  const word = createWord({
    romanian: "mamă/",
    meaning: "mother",
    english: "mother",
    connection: "",
    example: "",
  });
  assert.equal(wordKey(word.romanian), "mamă / ");
  assert.equal(sentencesFor(index, word)[0]?.en, "She is a good mother.");
});

test("sentenceFor resolves a word by its key, and each homonym by its meaning", () => {
  const word = (romanian: string, meaning: string) =>
    createWord({
      romanian,
      meaning,
      english: "gloss",
      connection: "",
      example: "",
    });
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

test("a word's sentences rotate by turn, and each homonym rotates through its own", () => {
  const word = (romanian: string, meaning: string) =>
    createWord({
      romanian,
      meaning,
      english: "gloss",
      connection: "",
      example: "",
    });
  const rotating = buildSentenceIndex([
    { key: "mamă", ro: "Ea este o {mamă} bună.", en: "x" },
    { key: "mai", meaning: "a", ro: "Vreau {mai} multă apă.", en: "x" },
    { key: "mamă", ro: "Am o {mamă} veselă.", en: "x" },
    { key: "mai", meaning: "b", ro: "În {mai} este cald.", en: "x" },
    { key: "mamă", ro: "— Unde e {mama}?\n— Acasă.", en: "x" },
    { key: "mai", meaning: "a", ro: "Ai {mai} mult timp?", en: "x" },
    { key: "mai", meaning: "b", ro: "Ziua mea este în {mai}.", en: "x" },
    { key: "tată", ro: "El este {tată} acum.", en: "x" },
  ]);
  const mother = word("Mamă", "mother");
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((turn) => sentenceFor(rotating, mother, turn)?.ro),
    [
      "Ea este o {mamă} bună.",
      "Am o {mamă} veselă.",
      "— Unde e {mama}?\n— Acasă.",
      "Ea este o {mamă} bună.",
      "Am o {mamă} veselă.",
    ],
  );
  assert.equal(sentenceFor(rotating, mother)?.ro, "Ea este o {mamă} bună.");
  for (const turn of [0, 1, 7])
    assert.equal(
      sentenceFor(rotating, word("tată", "father"), turn)?.ro,
      "El este {tată} acum.",
    );
  assert.equal(sentenceFor(rotating, word("frate", "brother"), 3), null);
  assert.deepEqual(sentencesFor(rotating, word("frate", "brother")), []);
  for (const [meaning, own] of [
    ["a", ["Vreau {mai} multă apă.", "Ai {mai} mult timp?"]],
    [" b ", ["În {mai} este cald.", "Ziua mea este în {mai}."]],
  ] as const) {
    const homonym = word("mai", meaning);
    assert.deepEqual(
      sentencesFor(rotating, homonym).map(({ ro }) => ro),
      own,
    );
    assert.deepEqual(
      [0, 1, 2].map((turn) => sentenceFor(rotating, homonym, turn)?.ro),
      [own[0], own[1], own[0]],
    );
  }
});

test("a retry after a miss shows the word's next sentence when it has another", () => {
  const rotating = buildSentenceIndex([
    { key: "mamă", ro: "Ea este o {mamă} bună.", en: "x" },
    { key: "mamă", ro: "Am o {mamă} veselă.", en: "x" },
    { key: "tată", ro: "El este {tată} acum.", en: "x" },
  ]);
  for (const [romanian, differs] of [
    ["mamă", true],
    ["tată", false],
  ] as const) {
    const target = createWord({
      romanian,
      meaning: "x",
      english: "x",
      connection: "",
      example: "",
    });
    const before = parseSentenceTurns(null);
    const first = sentenceFor(rotating, target, before[target.id]);
    const retry = sentenceFor(
      rotating,
      target,
      nextTurns(before, target.id)[target.id],
    );
    assert.equal(first?.ro !== retry?.ro, differs, romanian);
  }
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
    [{ key: "(x)", ro: "Eu {am} zece ani." }, /no blank form/],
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

test("a key may have many sentences; a homonym key needs meaning on each", () => {
  const entry = (key: string, ro: string, meaning?: string) => ({
    key,
    ro,
    en: "x",
    ...(meaning ? { meaning } : {}),
  });
  assert.deepEqual(
    duplicateProblems([
      entry("mamă", "Ea este o {mamă} bună."),
      entry("mamă", "Mama mea are o {mamă} bătrână."),
      entry("mamă", "— Unde este {mama}?\n— Acasă."),
    ]),
    [],
  );
  assert.deepEqual(
    duplicateProblems([
      ...[
        "Vreau {mai} multă apă.",
        "Ai {mai} mult timp?",
        "Ea {mai} doarme.",
      ].map((ro) => entry("mai", ro, "a")),
      ...[
        "Ziua mea este în {mai}.",
        "În {mai} este cald.",
        "{Mai} are flori.",
      ].map((ro) => entry("mai", ro, "b")),
    ]),
    [],
  );
  assert.deepEqual(
    duplicateProblems([
      entry("mai", "Vreau {mai} multă apă.", "a"),
      entry("mai", "În {mai} este cald."),
    ]).map(({ key }) => key),
    ["mai"],
  );
});

test("a sentence may not be written twice, whatever its key or blank", () => {
  assert.equal(sentenceText("— Ea este o {Mamă} bună!"), "ea este o mamă bună");
  const mother = { key: "mamă", ro: "Ea este o {mamă} bună.", en: "x" };
  for (const [other, also] of [
    [mother, "mamă"],
    [{ ...mother, ro: "ea este o {mamă} bună!" }, "mamă"],
    [{ key: "bun", ro: "Ea este o mamă {bună}.", en: "x" }, "mamă"],
  ] as const) {
    const problems = duplicateProblems([mother, other]);
    assert.equal(problems.length, 1, other.ro);
    assert.match(
      problems[0]!.problem,
      new RegExp(`twice \\(also under ${also}\\)`),
    );
    assert.equal(problems[0]!.key, other.key);
  }
});

test("a Sentence round holds every due word that has a sentence, and only those", () => {
  const today = "2026-11-22";
  const word = (romanian: string, due: string) => ({
    ...createWord({
      romanian,
      meaning: "x",
      english: "x",
      connection: "",
      example: "",
    }),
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
  assert.equal(romanian.length, 11);
  assert.deepEqual(
    new Set(romanian),
    new Set(Array.from({ length: 11 }, (_, n) => `cuvânt${n}`)),
  );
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

test("the hint is the English gloss, with the saved meaning as its fallback", () => {
  const english = (text: string, hebrew: string | null) => ({
    text,
    lang: "en",
    dir: "ltr",
    hebrew,
  });
  const fallback = (text: string) => ({
    text,
    lang: "he",
    dir: "rtl",
    hebrew: null,
  });
  for (const [meaning, gloss, hint] of [
    ["לרוץ", "to run", english("to run", "לרוץ")],
    [" לרוץ ", " to run ", english("to run", "לרוץ")],
    ["mother", "mother", english("mother", null)],
    ["Verbs (פעלים)", "verbs", english("verbs", null)],
    ["לקרוא", "", fallback("לקרוא")],
    ["לקרוא", "לקרוא", fallback("לקרוא")],
    ["שתיים", "2", fallback("שתיים")],
    ["to read", "  ", english("to read", null)],
  ] as const)
    assert.deepEqual(
      sentenceHint({ meaning, english: gloss }),
      hint,
      `${meaning} / ${gloss}`,
    );
});
