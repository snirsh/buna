import { test } from "node:test";
import assert from "node:assert/strict";
import fixture from "./lesson-homework-v2.fixture.json" with { type: "json" };
import { mismatchedItemIds } from "./lesson-homework.ts";
import {
  homeworkContentSchema,
  homeworkKeysFileSchema,
} from "../src/lesson-homework.ts";
import { parseHomeworkV2 } from "../src/homework-v2.ts";

const content = homeworkContentSchema.parse(fixture.content);
const { keys } = homeworkKeysFileSchema.parse(fixture.keys);
const [v2Plan] = fixture.v2.plans;
if (!v2Plan) throw new Error("The v2 fixture has no plan.");
const exercises = parseHomeworkV2(JSON.stringify(v2Plan.exercises));

test("the v2 fixture covers every item type and both read-only kinds, on real item ids", () => {
  assert.deepEqual(mismatchedItemIds(content.items), []);
  assert.ok(exercises, "the fixture's exercises parse as v2");
  assert.equal(exercises.planKey, v2Plan.planKey);
  assert.deepEqual(
    [...new Set(exercises.groups.map((group) => group.kind))].sort(),
    [
      "error_correct",
      "fill_blank",
      "free_write",
      "match",
      "notes",
      "open",
      "read_answer",
      "reference",
      "reorder_dialogue",
      "reorder_words",
      "short_answer",
      "task",
      "transform",
      "translate",
    ],
  );
  const items = exercises.groups.flatMap((group) => group.items);
  assert.deepEqual(
    items.map((item) => item.id).sort(),
    content.items.map((item) => item.id).sort(),
  );
  const keyed = new Set(keys.map((key) => key.itemId));
  assert.deepEqual(
    items.filter((item) => item.hasKey).map((item) => item.id),
    items.filter((item) => keyed.has(item.id)).map((item) => item.id),
  );
  assert.ok(keyed.size > items.length / 2 && keyed.size < items.length);
  const [v1Plan] = content.plans;
  assert.ok(v1Plan && v2Plan.revision > v1Plan.revision);
});
