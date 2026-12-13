import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkExamAnswer,
  examContentProblems,
  examItemSchema,
  filterExamItems,
  rivalForms,
  toPublicExamItem,
  type ExamItem,
} from "../src/exam.ts";
import { b1GrammarPoint, ruleCardFor } from "../src/grammar-rules.ts";
import { normalizeAnswer } from "../src/practice.ts";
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

const b1Points: string[] = Object.values(b1GrammarPoint);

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
      .map((item) => item.grammarPoint)
      .filter((point) => !b1Points.includes(point!)),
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
  for (const grammarPoint of ["Question words", "Connection words", ...b1Points]) {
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

const b1 = typed.filter((item) => b1Points.includes(item.grammarPoint!));
const keyOf = (item: Typed) => item.answerKey.accept[0]!;
const fold = (value: string) => normalizeAnswer(value);

test("the B1 pack has nine sets of at least 24 items, at least 220 in all", () => {
  assert.ok(b1.length >= 220, `${b1.length} items`);
  for (const point of b1Points)
    assert.ok(inSet(point).length >= 24, `${point}: ${inSet(point).length}`);
});

test("every B1 answer key is the answer of at least three sentences, evenly", () => {
  for (const point of b1Points) {
    for (const itemType of ["word_bank", "bracket_form"] as const) {
      const items = inSet(point).filter((item) => item.itemType === itemType);
      if (!items.length) continue;
      const counts = new Map<string, number>();
      for (const item of items) {
        const key =
          itemType === "word_bank" ? keyOf(item) : item.id.replace(/^.*-\d{2}-/u, "");
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      if (itemType === "bracket_form")
        assert.deepEqual([...counts.keys()].sort(), [...persons].sort(), point);
      for (const [key, count] of counts)
        assert.ok(count >= 3, `${point} ${itemType} ${key}: ${count}`);
      assert.equal(new Set(counts.values()).size, 1, `${point} ${itemType} counts differ`);
    }
  }
});

test("B1 connectors extend the connection words without repeating an answer key", () => {
  const old = new Set(connectionWords.map(fold));
  const keys = new Set(inSet(b1GrammarPoint.connectors).map(keyOf));
  assert.ok(keys.size >= 12, `${keys.size} connectors`);
  for (const key of keys) assert.ok(!old.has(fold(key)), key);
});

test("each B1 word bank offers four distinct choices plus any listed alternative", () => {
  for (const item of b1) {
    if (item.itemType !== "word_bank") continue;
    const bank = item.payload.bank.map(fold);
    assert.equal(new Set(bank).size, bank.length, item.id);
    assert.equal(bank.length, 3 + item.answerKey.accept.length, item.id);
  }
});

test("no sentence appears twice across the built-in sets", () => {
  const seen = new Map<string, string>();
  for (const item of typed) {
    const text = fold(item.payload.text.replace(/___ \([^)]*\)/u, "___"));
    assert.ok(!seen.has(text), `${item.id} repeats ${seen.get(text)}`);
    seen.set(text, item.id);
  }
});

test("B1 ids follow builtin-<set>-<round>-<key> with rounds counting from 01", () => {
  const rounds = new Map<string, number[]>();
  for (const item of b1) {
    const match = /^builtin-(b1-[a-z]+(?:-forms)?)-(\d{2})-([a-z0-9-]+)$/u.exec(item.id);
    assert.ok(match, item.id);
    const [, set, round, key] = match;
    const list = rounds.get(`${set}/${key}`) ?? [];
    list.push(Number(round));
    rounds.set(`${set}/${key}`, list);
  }
  for (const [key, list] of rounds)
    assert.deepEqual(list, list.map((_, index) => index + 1), key);
});

test("B1 text uses current spelling: no sînt or romîn", () => {
  for (const item of b1) {
    const words = [
      item.payload.text,
      ...item.answerKey.accept,
      ...(item.itemType === "word_bank" ? item.payload.bank : []),
    ].join(" ");
    assert.doesNotMatch(words, /\bsînt|\bromîn|\bRomîn/u, item.id);
  }
});

test("every B1 grammar point has its rule card and no other set has one", () => {
  const points = new Set(typed.map((item) => item.grammarPoint));
  for (const point of b1Points) {
    assert.ok(points.has(point), point);
    assert.ok(ruleCardFor(point), point);
  }
  for (const point of points)
    if (!b1Points.includes(point!)) assert.equal(ruleCardFor(point), null, point!);
});

const stripped = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
const rivals = rivalForms(grammarSetItems);
const othersOf = (item: Typed) =>
  item.itemType === "word_bank" ? item.payload.bank : (rivals.get(item.id) ?? []);
const grade = (item: Typed, answer: string) =>
  checkExamAnswer(item, answer, false, rivals.get(item.id));

test("a wrong bank word or another form of the set is incorrect even without accents", () => {
  for (const item of typed) {
    const accepted = item.answerKey.accept.map(stripped);
    for (const other of othersOf(item)) {
      if (accepted.includes(stripped(other))) continue;
      for (const answer of [other, stripped(other)])
        assert.equal(grade(item, answer).verdict, "incorrect", `${item.id}: ${answer}`);
    }
  }
});

test("wrong forms the review found grade incorrect, not as a spelling slip", () => {
  const byId = new Map(typed.map((item) => [item.id, item]));
  const cases: [string, string][] = [
    ["builtin-b1-pluperfect-forms-01-eu", "scriseseră"],
    ["builtin-b1-passive-01-vandute", "vanduta"],
    ["builtin-b1-relative-01-al-caarui", "al carei"],
    ["builtin-b1-subjunctive-01-saa-vinaa", "sa vine"],
  ];
  for (const [id, answer] of cases) {
    const item = byId.get(id);
    assert.ok(item, id);
    const check = grade(item, answer);
    assert.equal(check.verdict, "incorrect", `${id}: ${answer}`);
    assert.equal(check.slip, null, id);
  }
});

test("the right answer typed without accents is still an accent slip", () => {
  for (const item of typed) {
    const [answer] = item.answerKey.accept;
    const bare = stripped(answer!);
    if (bare === answer || othersOf(item).some((other) => fold(other) === fold(bare)))
      continue;
    const check = grade(item, bare);
    assert.equal(check.verdict, "close", `${item.id}: ${bare}`);
    assert.equal(check.slip, "accents", item.id);
  }
});
