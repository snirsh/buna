import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { wordKey } from "./word-key.ts";
import {
  normalizeTopicAssignment,
  planTopicImport,
  topicCoverage,
  topicFileProblems,
  topicPackFileSchema,
  weakestTopic,
  wordsInTopic,
  type TopicAssignment,
  type CoverageWord,
} from "./topics.ts";

const today = "2026-11-29";

function word(
  romanian: string,
  stage: CoverageWord["stage"],
  due: string,
  successes = stage === "new" ? 0 : stage === "familiar" ? 3 : 1,
): CoverageWord {
  return { romanian, stage, due, successes };
}

const family: TopicAssignment = {
  id: "family-mama",
  wordKey: "mamă",
  sphere: "family",
};
const food: TopicAssignment = {
  id: "food-paine",
  wordKey: "pâine",
  sphere: "food",
};

test("coverage counts known, learning, new, practice, and due once per sphere", () => {
  const report = topicCoverage(
    [
      word("Mamă", "familiar", "2026-12-20"),
      word("tată", "learning", today, 0),
      word("soră", "new", today),
      word("pâine", "new", "2026-12-01"),
      word("împreună", "learning", today, 1),
    ],
    [
      family,
      { id: "family-tata", wordKey: " tată ", sphere: "family" },
      { id: "family-sora", wordKey: "soră", sphere: "family" },
      { id: "family-mama-again", wordKey: "mamă", sphere: "family" },
      food,
      { id: "home-mama", wordKey: "mamă", sphere: "home" },
      { id: "health-missing", wordKey: "durere", sphere: "health" },
    ],
    today,
  );
  const bySphere = Object.fromEntries(
    report.topics.map((topic) => [topic.sphere, topic]),
  );
  assert.deepEqual(bySphere.family, {
    sphere: "family",
    words: 3,
    known: 1,
    learning: 1,
    new: 1,
    practiceDone: 2,
    due: 2,
    missing: 0,
  });
  assert.deepEqual(bySphere.food, {
    sphere: "food",
    words: 1,
    known: 0,
    learning: 0,
    new: 1,
    practiceDone: 0,
    due: 0,
    missing: 0,
  });
  assert.deepEqual(bySphere.home, {
    sphere: "home",
    words: 1,
    known: 1,
    learning: 0,
    new: 0,
    practiceDone: 1,
    due: 0,
    missing: 0,
  });
  assert.equal(bySphere.health.words, 0);
  assert.equal(bySphere.health.missing, 1);
  assert.equal(bySphere.city.words, 0);
  assert.equal(report.unassigned, 1);
  assert.equal(report.topics.length, 12);
});

test("a forgotten word still counts as practice done, and accents do not fold", () => {
  const report = topicCoverage(
    [
      word("mamă", "learning", "2026-12-02", 0),
      word("mama", "new", today),
    ],
    [family],
    today,
  );
  const covered = report.topics.find((topic) => topic.sphere === "family");
  assert.equal(covered?.words, 1);
  assert.equal(covered?.learning, 1);
  assert.equal(covered?.practiceDone, 1);
  assert.equal(covered?.due, 0);
  assert.equal(report.unassigned, 1);
});

test("the weakest sphere is the one with the smallest share of known words", () => {
  const report = topicCoverage(
    [
      word("mamă", "familiar", "2026-12-01"),
      word("tată", "new", today),
      word("casă", "familiar", "2026-12-01"),
      word("cameră", "familiar", "2026-12-01"),
    ],
    [
      family,
      { id: "family-tata", wordKey: "tată", sphere: "family" },
      { id: "home-casa", wordKey: "casă", sphere: "home" },
      { id: "home-camera", wordKey: "cameră", sphere: "home" },
    ],
    today,
  );
  assert.equal(weakestTopic(report)?.sphere, "family");
  const mastered = topicCoverage(
    [word("casă", "familiar", "2026-12-01")],
    [{ wordKey: "casă", sphere: "home" }],
    today,
  );
  assert.equal(weakestTopic(mastered), null);
  assert.equal(weakestTopic(topicCoverage([], [], today)), null);
});

test("a topic pack keeps list order and ignores other spheres", () => {
  const words = [
    { romanian: "pâine" },
    { romanian: "Mamă" },
    { romanian: "tată" },
  ];
  assert.deepEqual(
    wordsInTopic(
      words,
      [family, { wordKey: "tată", sphere: "family" }, food],
      "family",
    ).map((word) => word.romanian),
    ["Mamă", "tată"],
  );
  assert.deepEqual(wordsInTopic(words, [family], "food"), []);
});

test("the import plans inserts, skips unchanged ids, and never rewrites a differ or a pair", () => {
  const plan = planTopicImport(
    [family],
    [
      family,
      { id: "family-mama", wordKey: "tată", sphere: "family" },
      { id: "family-tata", wordKey: " mamă ", sphere: "family" },
      food,
    ],
  );
  assert.equal(plan.unchanged, 1);
  assert.deepEqual(plan.differed, [
    {
      id: "family-mama",
      stored: { wordKey: "mamă", sphere: "family" },
      incoming: { wordKey: "tată", sphere: "family" },
    },
  ]);
  assert.deepEqual(plan.conflicts, [
    {
      id: "family-tata",
      wordKey: "mamă",
      sphere: "family",
      existingId: "family-mama",
    },
  ]);
  assert.deepEqual(plan.insert, [food]);
});

test("the fixture is three invented assignments and has no file problems", async () => {
  const file = topicPackFileSchema.parse(
    JSON.parse(
      await readFile(
        new URL("../server/topic-packs.fixture.json", import.meta.url),
        "utf8",
      ),
    ),
  );
  assert.equal(file.assignments.length, 3);
  assert.deepEqual(topicFileProblems(file), []);
  assert.deepEqual(
    topicFileProblems({
      assignments: [
        family,
        { ...food, id: family.id },
        { id: "family-again", wordKey: "Mamă", sphere: "family" },
        { id: "blank", wordKey: "...", sphere: "city" },
      ],
    }),
    [
      "Duplicate id family-mama.",
      "family-again repeats family-mama for family.",
      "blank has an empty word key.",
    ],
  );
});

test("a spelling key stays the same when normalised again", () => {
  const once = wordKey("mamă !");
  assert.equal(once, "mamă");
  assert.equal(wordKey(once), once);
  assert.equal(wordKey("mamă/"), "mamă / ");
  assert.equal(wordKey(wordKey("mamă/")), "mamă / ");
  assert.equal(wordKey("azi / astăzi"), "azi / astăzi");
  const assignment = normalizeTopicAssignment({
    id: "family-mama",
    wordKey: "mamă !",
    sphere: "family",
  });
  const again = planTopicImport([], [assignment]).insert[0];
  assert.equal(again?.wordKey, "mamă");
  assert.deepEqual(
    wordsInTopic(
      [{ romanian: "mamă !" }, { romanian: "tată" }],
      [assignment],
      "family",
    ).map((row) => row.romanian),
    ["mamă !"],
  );
});

test("a word key that grows past 200 characters during normalisation is refused", () => {
  const spelling = `${"a/".repeat(67)}a`;
  assert.ok(spelling.length <= 200);
  const [problem] = topicFileProblems(
    topicPackFileSchema.parse({
      assignments: [{ id: "long-key", wordKey: spelling, sphere: "health" }],
    }),
  );
  assert.equal(
    problem,
    "long-key has a word key longer than 200 characters after normalisation.",
  );
  assert.throws(
    () =>
      normalizeTopicAssignment({
        id: "long-key",
        wordKey: spelling,
        sphere: "health",
      }),
    /longer than 200 characters after normalisation/,
  );
});
