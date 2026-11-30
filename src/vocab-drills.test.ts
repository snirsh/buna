import { test } from "node:test";
import assert from "node:assert/strict";
import {
  choiceRating,
  matchDone,
  matchRatings,
  pairRating,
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
    { id: "w-zalva", text: "פלורט" },
    { id: "w-brendu", text: "גמזוז" },
    { id: "w-toflí", text: "קרשוף" },
    { id: "w-mirco", text: "דלמון" },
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
      cards: [{ kind: "choice", wordId: "w-zalva", hebrew: "פלורט", options }],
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
