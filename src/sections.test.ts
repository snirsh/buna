import { test } from "node:test";
import assert from "node:assert/strict";
import { createWord, type Word } from "./model.ts";
import {
  BOOKLET_SECTIONS,
  UNSORTED,
  bookletEnglish,
  optionName,
  sectionSuggestions,
  listSections,
  normalizeSection,
  sectionOf,
  wordsInSection,
} from "./sections.ts";

const today = "2026-11-20";
function word(romanian: string, section: string | null, due = today): Word {
  return {
    ...createWord({
      romanian,
      meaning: romanian,
      english: romanian,
      example: "",
      connection: "",
    }),
    section,
    due,
  };
}
const words = [
  word("mamă", "Family"),
  word("a avea", "Verbs", "2026-12-01"),
  word("pisică", null),
  word("tată", "Family", "2026-11-19"),
  word("frate", "Family", "2026-12-24"),
  word("a fi", "Verbs"),
  word("astăzi", null, "2027-01-01"),
];

test("sections keep first-appearance order with counts, due counts and Unsorted last", () => {
  assert.deepEqual(listSections(words, today), [
    { label: "Family", section: "Family", count: 3, due: 2 },
    { label: "Verbs", section: "Verbs", count: 2, due: 1 },
    { label: UNSORTED, section: null, count: 2, due: 1 },
  ]);
  assert.deepEqual(
    listSections(
      words.filter((item) => item.section),
      today,
    ).map((summary) => summary.label),
    ["Family", "Verbs"],
    "Unsorted is omitted when every word has a section",
  );
  assert.deepEqual(listSections([], today), []);
});

test("null selects all words, a label selects one section, Unsorted selects words without one", () => {
  assert.deepEqual(wordsInSection(words, null), words);
  assert.notEqual(wordsInSection(words, null), words, "returns a copy");
  assert.deepEqual(
    wordsInSection(words, "Family").map((item) => item.romanian),
    ["mamă", "tată", "frate"],
  );
  assert.deepEqual(
    wordsInSection(words, UNSORTED).map((item) => item.romanian),
    ["pisică", "astăzi"],
  );
  assert.deepEqual(wordsInSection(words, "Travel"), []);
  assert.equal(sectionOf(words[2]!), UNSORTED);
  assert.equal(sectionOf(words[0]!), "Family");
});

test("form text becomes a stored section, with blank and Unsorted meaning none", () => {
  assert.equal(normalizeSection("  Food   & drink "), "Food & drink");
  assert.equal(normalizeSection(""), null);
  assert.equal(normalizeSection("   "), null);
  assert.equal(normalizeSection("unsorted"), null);
  assert.equal(normalizeSection(undefined), null);
  assert.equal(normalizeSection("x".repeat(50))?.length, 40);
  // A cap that lands inside an emoji drops the half pair.
  assert.equal(normalizeSection(`${"x".repeat(39)}📚`), "x".repeat(39));
});

test("Hebrew headings stay intact and every booklet heading fits the limit", () => {
  assert.equal(BOOKLET_SECTIONS.length, 15);
  for (const { he } of BOOKLET_SECTIONS) {
    assert.equal(normalizeSection(`  ${he} `), he);
    assert.ok(he.length <= 40, he);
  }
  assert.equal(
    normalizeSection("מה עשית אתמול? זמן עבר"),
    "מה עשית אתמול? זמן עבר",
  );
  assert.equal(normalizeSection("café"), "café");
  assert.equal(normalizeSection("unsorted"), null);
});

test("booklet sections come in booklet order, then others, then Unsorted", () => {
  const [a, b, c] = BOOKLET_SECTIONS.map((item) => item.he) as [
    string,
    string,
    string,
  ];
  const mixed = [
    word("x1", "Zebra"),
    word("x2", c),
    word("x3", null),
    word("x4", a),
    word("x5", "Alpha"),
    word("x6", b, "2027-01-01"),
    word("x7", c),
  ];
  assert.deepEqual(
    listSections(mixed, today).map((item) => [item.label, item.count]),
    [
      [a, 1],
      [b, 1],
      [c, 2],
      ["Zebra", 1],
      ["Alpha", 1],
      [UNSORTED, 1],
    ],
  );
});

test("English labels exist for booklet headings only; suggestions dedupe", () => {
  assert.equal(bookletEnglish("זמן פנוי ותחביבים"), "Free time & hobbies");
  assert.equal(bookletEnglish("Family"), undefined);
  assert.equal(bookletEnglish(null), undefined);
  const suggestions = sectionSuggestions(["Family", "תוכניות לעתיד"]);
  assert.equal(suggestions.length, 16);
  assert.equal(suggestions[0], BOOKLET_SECTIONS[0]!.he);
  assert.equal(suggestions.at(-1), "Family");
});

test("optionName ends a label with a left-to-right mark and keeps it first", () => {
  assert.equal(optionName("תיאור אנשים ומקומות"), "תיאור אנשים ומקומות\u200E");
  assert.ok(`${optionName("Unsorted")} (2)`.startsWith("Unsorted"));
  assert.equal(optionName("x").replace(/\u200E/gu, ""), "x");
});
