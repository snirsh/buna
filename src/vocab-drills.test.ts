import { test } from "node:test";
import assert from "node:assert/strict";
import { rateWord, stateSchema } from "./model.ts";
import {
  choiceRating,
  matchDone,
  matchRatings,
  pairRating,
  reschedulable,
  startMatch,
  tapTile,
  vocabRoundSchema,
  worstRating,
  type ChoiceCard,
  type MatchCard,
  type MatchState,
  type Side,
} from "./vocab-drills.ts";

const card: MatchCard = {
  kind: "match",
  hebrew: [
    { id: "w-zalva", text: "פלורט", lang: "he" },
    { id: "w-brendu", text: "גמזוז", lang: "he" },
    { id: "w-toflí", text: "to zimper", lang: "en" },
    { id: "w-mirco", text: "דלמון", lang: "he" },
  ],
  romanian: [
    { id: "w-mirco", text: "mircó" },
    { id: "w-zalva", text: "zalvă" },
    { id: "w-toflí", text: "a toflí" },
    { id: "w-brendu", text: "brendu" },
  ],
};

const taps = (...steps: [Side, string][]) =>
  steps.reduce<MatchState>(
    (state, [side, id]) => tapTile(state, side, id),
    startMatch,
  );

test("tapping a Hebrew tile and then its Romanian tile finds the pair", () => {
  const state = taps(["he", "w-zalva"], ["ro", "w-zalva"]);
  assert.deepEqual([...state.matched], ["w-zalva"]);
  assert.equal(state.picked, null);
  assert.deepEqual(state.last, { kind: "pair", id: "w-zalva" });
  assert.equal(state.misses.size, 0);
});

test("a pair also counts when the Romanian tile is tapped first", () => {
  const state = taps(["ro", "w-brendu"], ["he", "w-brendu"]);
  assert.deepEqual([...state.matched], ["w-brendu"]);
});

test("a wrong pair is a miss charged to the first tile tapped, and clears the pick", () => {
  const fromHebrew = taps(["he", "w-zalva"], ["ro", "w-brendu"]);
  assert.deepEqual([...fromHebrew.misses], [["w-zalva", 1]]);
  assert.equal(fromHebrew.picked, null);
  assert.equal(fromHebrew.matched.size, 0);
  assert.deepEqual(fromHebrew.last, {
    kind: "miss",
    he: "w-zalva",
    ro: "w-brendu",
  });
  const fromRomanian = taps(["ro", "w-brendu"], ["he", "w-zalva"]);
  assert.deepEqual([...fromRomanian.misses], [["w-brendu", 1]]);
  assert.deepEqual(fromRomanian.last, {
    kind: "miss",
    he: "w-zalva",
    ro: "w-brendu",
  });
  const twice = taps(
    ["he", "w-zalva"],
    ["ro", "w-brendu"],
    ["he", "w-zalva"],
    ["ro", "w-mirco"],
  );
  assert.deepEqual([...twice.misses], [["w-zalva", 2]]);
});

test("tapping the picked tile again unpicks it", () => {
  const state = taps(["he", "w-zalva"], ["he", "w-zalva"]);
  assert.equal(state.picked, null);
  assert.equal(state.misses.size, 0);
  assert.equal(state.matched.size, 0);
});

test("tapping another tile on the same side moves the pick without a miss", () => {
  const state = taps(["he", "w-zalva"], ["he", "w-brendu"]);
  assert.deepEqual(state.picked, { side: "he", id: "w-brendu" });
  assert.equal(state.misses.size, 0);
  const paired = tapTile(state, "ro", "w-brendu");
  assert.deepEqual([...paired.matched], ["w-brendu"]);
});

test("tapping a matched tile on either side does nothing", () => {
  const matched = taps(["he", "w-zalva"], ["ro", "w-zalva"]);
  assert.equal(tapTile(matched, "he", "w-zalva"), matched);
  assert.equal(tapTile(matched, "ro", "w-zalva"), matched);
  const picked = tapTile(matched, "he", "w-brendu");
  assert.equal(tapTile(picked, "ro", "w-zalva"), picked);
  assert.deepEqual(picked.picked, { side: "he", id: "w-brendu" });
});

test("a pair is easy with no miss, difficult after one and forgot after two or more", () => {
  assert.equal(pairRating(0), "easy");
  assert.equal(pairRating(1), "difficult");
  assert.equal(pairRating(2), "forgot");
  assert.equal(pairRating(5), "forgot");
});

test("a finished match grades each word by its own misses, and the card by the worst pair", () => {
  const steps: [Side, string][] = [
    ["he", "w-zalva"],
    ["ro", "w-brendu"],
    ["he", "w-zalva"],
    ["ro", "w-zalva"],
    ["ro", "w-mirco"],
    ["he", "w-toflí"],
    ["ro", "w-mirco"],
    ["he", "w-brendu"],
    ["he", "w-mirco"],
    ["ro", "w-mirco"],
    ["he", "w-brendu"],
    ["ro", "w-brendu"],
  ];
  const before = taps(...steps);
  assert.equal(matchDone(card, before), false);
  const done = taps(...steps, ["he", "w-toflí"], ["ro", "w-toflí"]);
  assert.equal(matchDone(card, done), true);
  const ratings = matchRatings(card, done);
  assert.deepEqual(ratings, [
    { wordId: "w-zalva", rating: "difficult" },
    { wordId: "w-brendu", rating: "easy" },
    { wordId: "w-toflí", rating: "easy" },
    { wordId: "w-mirco", rating: "forgot" },
  ]);
  assert.equal(worstRating(ratings.map(({ rating }) => rating)), "forgot");
  assert.equal(worstRating(["easy", "difficult", "easy"]), "difficult");
  assert.equal(worstRating(["easy", "easy", "easy", "easy"]), "easy");
});

test("a choice is easy when the option is the prompt's word and forgot otherwise", () => {
  const choice: ChoiceCard = {
    kind: "choice",
    wordId: "w-zalva",
    hebrew: "פלורט",
    lang: "he",
    options: [
      { id: "w-brendu", text: "brendu" },
      { id: "w-zalva", text: "zalvă" },
      { id: "w-mirco", text: "mircó" },
      { id: "w-toflí", text: "a toflí" },
    ],
  };
  assert.equal(choiceRating(choice, "w-zalva"), "easy");
  assert.equal(choiceRating(choice, "w-brendu"), "forgot");
});

test("a round refuses a choice card without four options and a match without four pairs", () => {
  const options = [
    { id: "w-zalva", text: "zalvă" },
    { id: "w-brendu", text: "brendu" },
    { id: "w-mirco", text: "mircó" },
  ];
  assert.equal(
    vocabRoundSchema.safeParse({
      eligible: 3,
      cards: [
        { kind: "choice", wordId: "w-zalva", hebrew: "פלורט", lang: "he", options },
      ],
    }).success,
    false,
  );
  assert.equal(
    vocabRoundSchema.safeParse({
      eligible: 4,
      cards: [{ ...card, romanian: card.romanian.slice(0, 3) }],
    }).success,
    false,
  );
  assert.equal(
    vocabRoundSchema.safeParse({ eligible: 4, cards: [card] }).success,
    true,
  );
});

test("a round refuses a prompt or meaning tile whose language is not he or en", () => {
  const options = card.romanian;
  const choice = { kind: "choice", wordId: "w-zalva", hebrew: "zorbit", options };
  const parses = (cards: unknown[]) =>
    vocabRoundSchema.safeParse({ eligible: 4, cards }).success;
  assert.equal(parses([{ ...choice, lang: "en" }]), true);
  assert.equal(parses([{ ...choice, lang: "he" }]), true);
  assert.equal(parses([choice]), false);
  assert.equal(parses([{ ...choice, lang: "ro" }]), false);
  const [first, ...rest] = card.hebrew;
  assert.equal(parses([{ ...card, hebrew: [{ ...first, lang: "ro" }, ...rest] }]), false);
  assert.equal(parses([{ ...card, hebrew: [{ id: first!.id, text: first!.text }, ...rest] }]), false);
});

test("graded words reschedule as in Type practice: an easy word not due yet keeps its date", () => {
  const today = "2026-11-30";
  const word = (id: string, due: string) =>
    stateSchema.shape.words.element.parse({
      id,
      romanian: id,
      meaning: "פלורט",
      example: "",
      source: "self",
      reviewedByTeacher: false,
      stage: "learning",
      due,
      successes: 1,
    });
  const words = [
    word("w-due", "2026-11-30"),
    word("w-overdue", "2026-11-20"),
    word("w-early", "2026-12-03"),
    word("w-early-slip", "2026-12-03"),
    word("w-early-miss", "2026-12-03"),
  ];
  const marks = [
    { wordId: "w-due", rating: "easy" },
    { wordId: "w-overdue", rating: "easy" },
    { wordId: "w-early", rating: "easy" },
    { wordId: "w-early-slip", rating: "difficult" },
    { wordId: "w-early-miss", rating: "forgot" },
    { wordId: "w-deleted", rating: "forgot" },
  ] as const;
  const moved = reschedulable(marks, words, today);
  assert.deepEqual(
    moved.map(({ wordId }) => wordId),
    ["w-due", "w-overdue", "w-early-slip", "w-early-miss"],
  );
  const after = (id: string) => {
    const item = words.find((entry) => entry.id === id)!;
    const mark = moved.find(({ wordId }) => wordId === id);
    return mark ? rateWord(item, mark.rating, today) : item;
  };
  assert.equal(after("w-early").due, "2026-12-03");
  assert.equal(after("w-early-slip").due, "2026-12-01");
  assert.equal(after("w-early-miss").due, today);
  assert.equal(after("w-due").successes, 2);
});
