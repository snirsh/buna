import { test } from "node:test";
import assert from "node:assert/strict";
import {
  entryIdFits,
  findCedilla,
  isWordEntryId,
  notesFor,
  parseEnrichment,
  wordEntryId,
  type EnrichmentBody,
} from "./enrichment.ts";
import { wordKey } from "./word-key.ts";

// Invented, obviously synthetic content: the words are real, the notes are not
// lesson material.
const body: EnrichmentBody = {
  examples: [
    { ro: "Fixture: pisica doarme.", he: "פיקסצ'ר: החתולה ישנה.", en: "Fixture: the cat sleeps." },
    { ro: "Fixture: o pisică mică.", he: "פיקסצ'ר: חתולה קטנה.", en: "Fixture: a small cat." },
  ],
  related: [
    { ro: "pisoi", rel: "same_family", he: "גור חתולים (פיקסצ'ר)", en: "kitten (fixture)" },
  ],
  usage: {
    en: "Fixture usage note.",
    he: "הערת שימוש לבדיקה.",
    grammar: ["fixture: pl. pisici"],
  },
  review_notes: [
    { when: "after_correct", en: "Fixture: correct note.", he: "פיקסצ'ר: נכון." },
    { when: "after_near_miss", en: "Fixture: near-miss note.", he: "פיקסצ'ר: כמעט." },
    { when: "always", en: "Fixture: always note.", he: "פיקסצ'ר: תמיד." },
  ],
};
const text = (value: unknown) => JSON.stringify(value);

test("a well-formed body parses to the same value", () => {
  assert.deepEqual(parseEnrichment(text(body)), body);
});

test("parseEnrichment returns null, never throws, on bad input", () => {
  const bad: unknown[] = [
    "not json",
    null,
    [],
    { ...body, examples: body.examples.slice(0, 1) },
    { ...body, examples: [...body.examples, ...body.examples] },
    { ...body, related: [] },
    { ...body, related: Array(6).fill(body.related[0]) },
    { ...body, review_notes: [] },
    { ...body, review_notes: Array(4).fill(body.review_notes[0]) },
    { ...body, usage: { ...body.usage, grammar: Array(5).fill("x") } },
    { ...body, related: [{ ...body.related[0], rel: "cousin" }] },
    { ...body, review_notes: [{ ...body.review_notes[0], when: "sometimes" }] },
    { ...body, extra: true },
    { ...body, usage: { ...body.usage, en: "   " } },
    { ...body, examples: [{ ...body.examples[0], ro: "" }, body.examples[1]] },
    { ...body, examples: [{ ...body.examples[0], ro: "Fixture: ţară." }, body.examples[1]] },
  ];
  for (const value of bad) {
    const input = typeof value === "string" ? value : text(value);
    assert.equal(parseEnrichment(input), null, input.slice(0, 80));
  }
});

test("notesFor keeps the result's notes and the always notes", () => {
  const whens = (result: Parameters<typeof notesFor>[1]) =>
    notesFor(body, result).map((note) => note.when);
  assert.deepEqual(whens("correct"), ["after_correct", "always"]);
  assert.deepEqual(whens("near_miss"), ["after_near_miss", "always"]);
  assert.deepEqual(whens("wrong"), ["always"]);
  assert.deepEqual(whens(null), ["always"]);
});

test("findCedilla names the path of a cedilla letter and nothing else", () => {
  assert.equal(findCedilla(body), null);
  assert.equal(findCedilla("Fixture: ș ț Ș Ț"), null);
  for (const letter of ["ş", "ţ", "Ş", "Ţ"])
    assert.equal(
      findCedilla({ entries: [{ body: { examples: [{ ro: `a${letter}` }] } }] }),
      "entries.0.body.examples.0.ro",
    );
  assert.equal(findCedilla({ entries: [{ "ţ": 1 }] }), "entries.0.(key)");
  assert.equal(findCedilla("ş"), "");
});

test("word entry ids are w: and a normalized word key", () => {
  assert.equal(wordEntryId(" Pisică. "), "w:pisică");
  assert.equal(wordEntryId("Ţară"), "w:țară");
  assert.equal(isWordEntryId("w:pisică"), true);
  assert.equal(isWordEntryId("w:bună dimineața"), true);
  for (const id of ["w:", "pisică", "w:Pisică", "w: pisică", "w:pisică.", "w:ţară"])
    assert.equal(isWordEntryId(id), false, id);
  assert.equal(isWordEntryId(`w:${"a".repeat(201)}`), false);
});

/** Every string of up to five of these: letters, spaces and key punctuation. */
function spellings() {
  const parts = ["a", "Ă", " ", "\t", ".", "…", "!", "/"];
  let level = [""];
  const all: string[] = [];
  for (let length = 1; length <= 5; length++) {
    level = level.flatMap((start) => parts.map((part) => start + part));
    all.push(...level);
  }
  return all;
}

/** wordKey before it stripped a mixed run such as ". …"; practice sentences store its keys. */
function earlierWordKey(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("ro")
    .replaceAll("ş", "ș")
    .replaceAll("ţ", "ț")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[.!?…]+$/u, "")
    .trim()
    .replace(/\s*\/\s*/gu, " / ");
}

test("every word gets an id the enrichment API accepts", () => {
  assert.equal(wordEntryId("Da. …"), "w:da");
  assert.equal(wordEntryId("Bine ! ?"), "w:bine");
  for (const spelling of spellings()) {
    const id = wordEntryId(spelling);
    if (id !== "w:") assert.equal(isWordEntryId(id), true, JSON.stringify(spelling));
    assert.equal(wordKey(wordKey(spelling)), wordKey(spelling));
  }
});

test("a key that did not end in punctuation is the key it was", () => {
  for (const spelling of spellings()) {
    const earlier = earlierWordKey(spelling);
    if (!/[.!?…]$/u.test(earlier))
      assert.equal(wordKey(spelling), earlier, JSON.stringify(spelling));
  }
});

test("each kind takes its own id form", () => {
  assert.equal(entryIdFits("word", "w:pisică"), true);
  assert.equal(entryIdFits("phrase", "w:la revedere"), true);
  assert.equal(entryIdFits("homework", "hw:07:0123456789"), true);
  assert.equal(entryIdFits("homework", "w:pisică"), false);
  assert.equal(entryIdFits("word", "hw:07:0123456789"), false);
  assert.equal(entryIdFits("homework", "hw:07:xyz"), false);
});
