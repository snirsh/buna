import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkExamAnswer,
  examContentProblems,
  examItemSchema,
  filterExamItems,
  toPublicExamItem,
  type ExamItem,
} from "../src/exam.ts";
import { grammarSetItems } from "./grammar-sets.ts";

const questionWords = [
  "cine", "ce", "unde", "când", "cum", "de ce", "cât", "câtă", "câți",
  "câte", "care", "ce fel de", "al cui", "a cui", "ai cui", "ale cui", "cui",
  "pe cine", "cu cine", "cu ce", "pentru ce", "pentru cine", "încotro",
  "de unde", "de când", "până când",
];
const connectionWords = [
  "pe", "la", "de", "în", "cu", "din", "pentru", "până", "despre", "fără",
  "lângă", "după", "înainte de", "este", "ce", "care", "și", "sau", "dar",
  "însă", "ci", "că", "ca", "să", "dacă", "când", "pentru că", "fiindcă",
  "deci", "iar", "decât", "numai", "doar", "nici", "chiar", "tot", "apoi",
  "atunci",
];
const persons = ["eu", "tu", "el-ea", "noi", "voi", "ei-ele"];
const paradigms: Record<string, string[][]> = {
  "a fi — present (sunt)": [["sunt"], ["ești"], ["este", "e"], ["suntem"], ["sunteți"], ["sunt"]],
  "a fi — past (am fost)": [["am fost"], ["ai fost"], ["a fost"], ["am fost"], ["ați fost"], ["au fost"]],
  "a fi — imperfect (eram)": [["eram"], ["erai"], ["era"], ["eram"], ["erați"], ["erau"]],
  "a fi — future (voi fi)": [["voi fi", "o să fiu", "am să fiu"], ["vei fi", "o să fii", "ai să fii"], ["va fi", "o să fie", "are să fie"], ["vom fi", "o să fim", "avem să fim"], ["veți fi", "o să fiți", "aveți să fiți"], ["vor fi", "o să fie", "au să fie"]],
  "a avea — present (am)": [["am"], ["ai"], ["are"], ["avem"], ["aveți"], ["au"]],
  "a avea — past (am avut)": [["am avut"], ["ai avut"], ["a avut"], ["am avut"], ["ați avut"], ["au avut"]],
  "a avea — imperfect (aveam)": [["aveam"], ["aveai"], ["avea"], ["aveam"], ["aveați"], ["aveau"]],
  "a avea — future (voi avea)": [["voi avea", "o să am"], ["vei avea", "o să ai"], ["va avea", "o să aibă"], ["vom avea", "o să avem"], ["veți avea", "o să aveți"], ["vor avea", "o să aibă"]],
};

type Typed = Extract<ExamItem, { itemType: "word_bank" | "bracket_form" }>;
const typed = grammarSetItems.filter(
  (item): item is Typed =>
    item.itemType === "word_bank" || item.itemType === "bracket_form",
);
const inSet = (point: string) =>
  typed.filter((item) => item.grammarPoint === point);
const answers = (point: string, word: string) =>
  inSet(point).filter((item) => item.answerKey.accept[0] === word);

test("every built-in item passes the import rules with a builtin- id", () => {
  assert.equal(typed.length, grammarSetItems.length);
  for (const item of grammarSetItems) {
    assert.ok(examItemSchema.safeParse(item).success, item.id);
    assert.match(item.id, /^builtin-/u);
  }
  assert.deepEqual(examContentProblems(grammarSetItems), []);
  assert.equal(
    new Set(grammarSetItems.map((item) => item.id)).size,
    grammarSetItems.length,
  );
});

test("every question word is the answer of at least three sentences", () => {
  for (const word of questionWords)
    assert.ok(answers("Question words", word).length >= 3, word);
});

test("every connection word is the answer of at least three sentences", () => {
  for (const word of connectionWords)
    assert.ok(answers("Connection words", word).length >= 3, word);
  const deoarece = inSet("Connection words").filter((item) =>
    item.answerKey.accept.includes("deoarece"),
  );
  assert.ok(deoarece.length >= 3);
});

test("each a fi and a avea tense drills every person three times with the right forms", () => {
  const sets = new Set(
    typed
      .filter((item) => item.itemType === "bracket_form")
      .map((item) => item.grammarPoint),
  );
  assert.deepEqual([...sets].sort(), Object.keys(paradigms).sort());
  for (const [point, forms] of Object.entries(paradigms))
    persons.forEach((person, index) => {
      const items = inSet(point).filter((item) =>
        item.id.endsWith(`-${person}`),
      );
      assert.ok(items.length >= 3, `${point} ${person}`);
      for (const item of items)
        assert.deepEqual(item.answerKey.accept, forms[index], item.id);
    });
});

test("every sentence has one blank, an English hint, and comma-below diacritics", () => {
  for (const item of typed) {
    const { text, english } = item.payload;
    assert.equal(text.split("___").length, 2, item.id);
    assert.ok(english && /[a-z]/iu.test(english), item.id);
    const words = [
      text,
      ...item.answerKey.accept,
      ...(item.itemType === "word_bank" ? item.payload.bank : []),
    ].join(" ");
    assert.doesNotMatch(words, /[şţŞŢãÃ]/u, item.id);
  }
});

test("each accepted answer grades correct and every other bank word grades incorrect", () => {
  for (const item of typed) {
    for (const answer of item.answerKey.accept)
      assert.equal(checkExamAnswer(item, answer).verdict, "correct", item.id);
    if (item.itemType !== "word_bank") continue;
    for (const word of item.payload.bank)
      if (!item.answerKey.accept.includes(word))
        assert.equal(checkExamAnswer(item, word).verdict, "incorrect", item.id);
  }
});

test("no item accepts another word or another person's form from its own set", () => {
  for (const point of new Set(typed.map((item) => item.grammarPoint))) {
    const items = inSet(point!);
    const answersInSet = new Set(items.flatMap((item) => item.answerKey.accept));
    for (const item of items)
      for (const other of answersInSet)
        if (!item.answerKey.accept.includes(other))
          assert.notEqual(
            checkExamAnswer(item, other).verdict,
            "correct",
            `${item.id} accepts ${other}`,
          );
  }
});

test("a word set never asks for the same word twice in a row", () => {
  for (const grammarPoint of ["Question words", "Connection words"]) {
    const queue = filterExamItems(grammarSetItems.map(toPublicExamItem), {
      skill: "language",
      part: null,
      grammarPoint,
      missedOnly: false,
      missedIds: new Set(),
    });
    const byId = new Map(typed.map((item) => [item.id, item]));
    const words = queue.map((item) => byId.get(item.id)?.answerKey.accept[0]);
    words.slice(1).forEach((word, index) =>
      assert.notEqual(word, words[index], `${grammarPoint} at ${index + 1}`),
    );
  }
});
