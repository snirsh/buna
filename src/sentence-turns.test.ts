import { test } from "node:test";
import assert from "node:assert/strict";
import { nextTurns, parseSentenceTurns } from "./sentence-turns.ts";

test("stored sentence turns are read back, and anything unreadable is no memory", () => {
  assert.deepEqual(parseSentenceTurns('{"a":2,"b":0}'), { a: 2, b: 0 });
  for (const raw of [
    null,
    "",
    "x",
    "null",
    "3",
    "[1]",
    '{"a":-1}',
    '{"a":"2"}',
    '{"a":1.5}',
  ])
    assert.deepEqual(parseSentenceTurns(raw), {}, String(raw));
});

test("a finished card adds one turn to its word only", () => {
  const turns = { a: 2 };
  assert.deepEqual(nextTurns(turns, "a"), { a: 3 });
  assert.deepEqual(nextTurns(turns, "b"), { a: 2, b: 1 });
  assert.deepEqual(turns, { a: 2 });
});
