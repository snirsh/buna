import { test } from "node:test";
import assert from "node:assert/strict";
import { createWord, stateSchema, type Word } from "../src/model.ts";
import {
  assignSections,
  lessonVocabularyInput,
  mergeLessonVocabulary,
  sectionAssignmentInput,
  vocabularyLedger,
} from "./lesson-vocabulary.ts";

const input = lessonVocabularyInput.parse({
  documentId: "lesson-document",
  revisionId: "revision-1",
  title: "Lesson notes",
  retrievedAt: "2026-11-04T09:00:00Z",
  meetings: [
    {
      tabId: "meeting-1",
      title: "מפגש 1 - 1/11/26",
      date: "2026-11-01",
      paragraphs: ["Bună!", "Fată. Față."],
    },
  ],
  words: [
    {
      romanian: "Bună!",
      meaning: "Hello",
      english: "Hello",
      example: "Bună!",
      tabId: "meeting-1",
      paragraph: 0,
    },
    {
      romanian: "fată",
      meaning: "girl",
      english: "girl; daughter",
      example: "Am o fată.",
      tabId: "meeting-1",
      paragraph: 1,
    },
    {
      romanian: "față",
      meaning: "face",
      english: "face",
      example: "Față.",
      tabId: "meeting-1",
      paragraph: 1,
    },
  ],
});

test("meeting vocabulary sync adds missing words once and preserves personal edits and practice", () => {
  const personal = {
    ...createWord({
      romanian: "bună",
      meaning: "My translation",
      english: "My translation",
      example: "My example",
      connection: "My memory",
    }),
    stage: "familiar",
    successes: 8,
    due: "2027-01-01",
    reviewedByTeacher: true,
  };
  const state = stateSchema.parse({
    version: 1,
    words: [personal],
    lessons: [],
    homework: [],
    reviewCount: 17,
  });
  const result = mergeLessonVocabulary(state, input);
  assert.equal(result.added, 2);
  assert.equal(result.matched, 1);
  assert.deepEqual(result.state.words[0], personal);
  assert.deepEqual(
    result.state.words.map((word) => word.romanian),
    ["bună", "fată", "față"],
  );
  assert.equal(result.state.words[1]?.source, "lesson");
  assert.equal(result.state.words[1]?.reviewedByTeacher, false);
  assert.equal(result.state.reviewCount, 17);
  const replay = mergeLessonVocabulary(result.state, input);
  assert.equal(replay.added, 0);
  assert.deepEqual(replay.state, result.state);
  assert.equal(replay.sources[0]?.wordId, personal.id);
});

test("synced words need an English meaning; new words carry it and matched words keep theirs", () => {
  for (const english of [undefined, "", "ילדה"])
    assert.equal(
      lessonVocabularyInput.safeParse({
        ...input,
        words: [{ ...input.words[1], english }],
      }).success,
      false,
      `english ${JSON.stringify(english)} is refused`,
    );
  const legacy = { ...studied("bună"), english: "" };
  const result = mergeLessonVocabulary(
    stateSchema.parse({
      version: 1,
      words: [legacy],
      lessons: [],
      homework: [],
      reviewCount: 0,
    }),
    input,
  );
  assert.deepEqual(
    result.state.words.map((word) => [word.romanian, word.english]),
    [
      ["bună", ""],
      ["fată", "girl; daughter"],
      ["față", "face"],
    ],
  );
});

test("vocabulary imports reject lesson plans, future meetings, and missing source paragraphs", () => {
  assert.equal(
    lessonVocabularyInput.safeParse({
      ...input,
      meetings: [{ ...input.meetings[0], title: "שיעור 7" }],
    }).success,
    false,
  );
  assert.equal(
    lessonVocabularyInput.safeParse({
      ...input,
      meetings: [{ ...input.meetings[0], date: "2099-01-01" }],
    }).success,
    false,
  );
  assert.equal(
    lessonVocabularyInput.safeParse({
      ...input,
      words: [{ ...input.words[0], paragraph: 99 }],
    }).success,
    false,
  );
});

function studied(romanian: string, overrides: Partial<Word> = {}): Word {
  return {
    ...createWord({
      romanian,
      meaning: romanian,
      english: romanian,
      example: "",
      connection: "",
    }),
    source: "lesson",
    stage: "learning",
    successes: 2,
    due: "2026-11-10",
    ...overrides,
  };
}
const withoutSection = (words: Word[]) =>
  words.map(({ section: _section, ...word }) => word);

test("backfill: a word override beats its meeting, the earliest meeting wins, and set sections stay", () => {
  const verb = studied("a avea");
  const mother = studied("mamă");
  const twice = studied("frate");
  const tied = studied("pisică");
  const chosen = studied("tată", { section: "My own pick" });
  const selfAdded = studied("uneori", { source: "self" });
  const state = stateSchema.parse({
    version: 1,
    words: [verb, mother, twice, tied, chosen, selfAdded],
    lessons: [],
    homework: [],
    reviewCount: 9,
  });
  const ledger = vocabularyLedger.parse({
    meetings: [
      { tabId: "t.late", date: "2026-11-12", title: "מפגש 3" },
      { tabId: "t.early", date: "2026-11-01", title: "מפגש 1" },
      { tabId: "t.sameday", date: "2026-11-01", title: "מפגש 2" },
    ],
    sources: [
      { wordId: verb.id, tabId: "t.late" },
      { wordId: mother.id, tabId: "t.late" },
      { wordId: twice.id, tabId: "t.late" },
      { wordId: twice.id, tabId: "t.early" },
      { wordId: tied.id, tabId: "t.sameday" },
      { wordId: tied.id, tabId: "t.early" },
      { wordId: chosen.id, tabId: "t.early" },
    ],
  });
  const input = sectionAssignmentInput.parse({
    documentId: "doc",
    tabs: {
      "t.late": "Daily routine",
      "t.early": "Family",
      "t.sameday": "Greetings",
    },
    words: { "A avea!": "Verbs" },
  });
  const result = assignSections(state, ledger, input);
  assert.deepEqual(
    result.state.words.map((word) => [word.romanian, word.section]),
    [
      ["a avea", "Verbs"],
      ["mamă", "Daily routine"],
      ["frate", "Family"],
      ["pisică", "Family"],
      ["tată", "My own pick"],
      ["uneori", null],
    ],
  );
  assert.deepEqual(
    {
      assigned: result.assigned,
      alreadySet: result.alreadySet,
      unsorted: result.unsorted,
      bySection: result.bySection,
    },
    {
      assigned: 4,
      alreadySet: 1,
      unsorted: 1,
      bySection: { Verbs: 1, "Daily routine": 1, Family: 2 },
    },
  );
  // Same count, same order, every other field identical.
  assert.deepEqual(
    withoutSection(result.state.words),
    withoutSection(state.words),
  );
  assert.deepEqual({ ...result.state, words: [] }, { ...state, words: [] });
  const replay = assignSections(result.state, ledger, input);
  assert.equal(replay.assigned, 0);
  assert.equal(replay.alreadySet, 5);
  assert.deepEqual(replay.state, result.state);
});

test("backfill works from word overrides alone and rejects unusable inputs", () => {
  const state = stateSchema.parse({
    version: 1,
    words: [studied("bună"), studied("zece")],
    lessons: [],
    homework: [],
    reviewCount: 0,
  });
  // The shape of a words-only map; extra keys such as notes are ignored.
  const input = sectionAssignmentInput.parse({
    note: "private",
    words: { bună: "Greetings & introductions" },
  });
  const result = assignSections(state, null, input);
  assert.deepEqual(
    result.state.words.map((word) => word.section),
    ["Greetings & introductions", null],
  );
  assert.equal(result.unsorted, 1);
  for (const bad of [
    { tabs: { "t.1": "Family" } },
    { words: { bună: "" } },
    { words: { bună: "x".repeat(41) } },
    { words: { bună: "Unsorted" } },
  ])
    assert.equal(sectionAssignmentInput.safeParse(bad).success, false);
});

const bookletFixture = {
  note: "tiny made-up fixture",
  sections: [
    {
      he: "ימים, חודשים ושעות",
      en: "Days, months & time",
      order: 1,
      count: 2,
      plan: "x",
    },
    {
      he: "התמצאות בעיר, תחבורה והנחיות",
      en: "Getting around town, transport & directions",
      order: 2,
    },
    { he: "תוכניות לעתיד", en: "Future plans", order: 3 },
  ],
  words: {
    alfa: "Days, months & time",
    beta: "Getting around town, transport & directions",
  },
  words_he: {
    alfa: "ימים, חודשים ושעות",
    beta: "התמצאות בעיר, תחבורה והנחיות",
    gamma: "תוכניות לעתיד",
  },
};

test("the booklet shape uses the Hebrew per-word map and ignores long English labels", () => {
  const parsed = sectionAssignmentInput.parse(bookletFixture);
  assert.deepEqual(parsed.words, bookletFixture.words_he);
  assert.equal(parsed.sections?.length, 3);
  // The 43-character English label is fine because words_he is present.
  assert.ok(bookletFixture.words.beta.length > 40);
  // Without words_he the English map is validated as before.
  const { words_he: _unused, ...english } = bookletFixture;
  assert.equal(sectionAssignmentInput.safeParse(english).success, false);
  // A words_he label that no section lists is rejected.
  assert.equal(
    sectionAssignmentInput.safeParse({
      ...bookletFixture,
      words_he: { alfa: "נושא שלא ברשימה" },
    }).success,
    false,
  );
  assert.equal(
    sectionAssignmentInput.safeParse({
      ...bookletFixture,
      sections: [{ he: "ללא סדר", en: "x" }],
    }).success,
    false,
    "sections need order numbers",
  );
  // The old shape keeps working.
  assert.deepEqual(
    sectionAssignmentInput.parse({ words: { bună: "Greetings" } }).words,
    { bună: "Greetings" },
  );
});

test("Hebrew labels fill only empty sections", () => {
  const state = stateSchema.parse({
    version: 1,
    words: [
      studied("alfa"),
      studied("beta", { section: "Picked by hand" }),
      studied("gamma"),
      studied("delta"),
    ],
    lessons: [],
    homework: [],
    reviewCount: 0,
  });
  const result = assignSections(
    state,
    null,
    sectionAssignmentInput.parse(bookletFixture),
  );
  assert.deepEqual(
    result.state.words.map((word) => word.section),
    ["ימים, חודשים ושעות", "Picked by hand", "תוכניות לעתיד", null],
  );
  assert.deepEqual(
    {
      assigned: result.assigned,
      alreadySet: result.alreadySet,
      unsorted: result.unsorted,
    },
    { assigned: 2, alreadySet: 1, unsorted: 1 },
  );
  assert.deepEqual(result.bySection, {
    "ימים, חודשים ושעות": 1,
    "תוכניות לעתיד": 1,
  });
});

test("sync sets sections on new words and fills only empty ones on known words", () => {
  const known = studied("bună");
  const chosen = studied("fată", { section: "Picked by hand" });
  const state = stateSchema.parse({
    version: 1,
    words: [known, chosen],
    lessons: [],
    homework: [],
    reviewCount: 3,
  });
  const sectionedInput = lessonVocabularyInput.parse({
    ...input,
    meetings: [{ ...input.meetings[0], section: "Greetings" }],
    words: input.words.map((word) =>
      word.romanian === "față" ? { ...word, section: "Body" } : word,
    ),
  });
  const result = mergeLessonVocabulary(state, sectionedInput);
  assert.equal(result.added, 1);
  assert.equal(result.sectioned, 1);
  assert.deepEqual(
    result.state.words.map((word) => [word.romanian, word.section]),
    [
      ["bună", "Greetings"],
      ["fată", "Picked by hand"],
      ["față", "Body"],
    ],
  );
  assert.deepEqual(
    withoutSection(result.state.words.slice(0, 2)),
    withoutSection(state.words),
  );
  const replay = mergeLessonVocabulary(result.state, sectionedInput);
  assert.equal(replay.added, 0);
  assert.equal(replay.sectioned, 0);
  assert.deepEqual(replay.state, result.state);
  // Inputs written before sections existed still parse and add no sections.
  const plain = mergeLessonVocabulary(state, input);
  assert.equal(plain.sectioned, 0);
  assert.equal(plain.state.words.at(-1)?.section, null);
  assert.equal(
    lessonVocabularyInput.safeParse({
      ...input,
      meetings: [{ ...input.meetings[0], section: "Unsorted" }],
    }).success,
    false,
  );
});
