import { test } from "node:test";
import assert from "node:assert/strict";
import { b1GrammarPoint, ruleCardFor, ruleCards, ruleText } from "./grammar-rules.ts";

const cards = Object.values(ruleCards);
const textOf = (card: (typeof cards)[number]) =>
  [
    card.form,
    card.use,
    ...card.examples.flatMap((example) => (example ? [example.ro, example.en] : [])),
    ...card.traps.flatMap((trap) => (trap ? [trap.wrong, trap.right, trap.why] : [])),
  ].join("\n");

test("each B1 grammar point has exactly one card, found by its name", () => {
  const points = Object.values(b1GrammarPoint);
  assert.equal(new Set(points).size, points.length);
  assert.equal(cards.length, points.length);
  for (const [topic, point] of Object.entries(b1GrammarPoint))
    assert.equal(ruleCardFor(point), ruleCards[topic as keyof typeof ruleCards]);
  assert.equal(ruleCardFor("Question words"), null);
  assert.equal(ruleCardFor(null), null);
});

test("B1 grammar points sort together in the grammar-point list", () => {
  for (const point of Object.values(b1GrammarPoint)) assert.match(point, /^B1 · /u);
});

test("cards stay short: two or three examples, one or two traps", () => {
  for (const card of cards) {
    const examples = card.examples.filter(Boolean).length;
    const traps = card.traps.filter(Boolean).length;
    assert.ok(examples >= 2 && examples <= 3, card.form);
    assert.ok(traps >= 1 && traps <= 2, card.form);
    assert.ok(card.use.length <= 240, card.form);
    for (const trap of card.traps) if (trap) assert.notEqual(trap.wrong, trap.right);
  }
});

test("card text uses comma-below ș and ț and current spelling", () => {
  for (const card of cards) {
    const text = textOf(card);
    assert.doesNotMatch(text, /[şţŞŢãÃ]/u, card.form);
    assert.doesNotMatch(text, /\bsînt|\bromîn|\bRomîn/u, card.form);
  }
});

test("ruleText marks the braced runs Romanian and drops the braces", () => {
  assert.deepEqual(ruleText("Use {pe care} for the object."), [
    { text: "Use ", ro: false },
    { text: "pe care", ro: true },
    { text: " for the object.", ro: false },
  ]);
  assert.deepEqual(ruleText("No Romanian here."), [{ text: "No Romanian here.", ro: false }]);
});

test("every card marks its Romanian in English text and no marker leaks", () => {
  for (const card of cards) {
    const english = [card.use, ...card.traps.map((trap) => trap?.why ?? "")];
    for (const text of english) {
      const runs = ruleText(text);
      assert.doesNotMatch(runs.map((run) => run.text).join(""), /[{}]/u, text);
    }
    assert.ok(ruleText(card.use).some((run) => run.ro), card.use);
    const unmarked = [card.form, ...card.examples.flatMap((example) => (example ? [example.ro, example.en] : [])), ...card.traps.flatMap((trap) => (trap ? [trap.wrong, trap.right] : []))];
    for (const text of unmarked) assert.doesNotMatch(text, /[{}]/u, text);
  }
});
