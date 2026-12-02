import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fixture from "./lesson-homework-v2.fixture.json" with { type: "json" };
import { backupDatabase } from "./backup.ts";
import { mismatchedItemIds } from "./lesson-homework.ts";
import { readSnapshot, restoreSnapshot } from "./restore.ts";
import { Store } from "./store.ts";
import v1Fixture from "./lesson-homework.fixture.json" with { type: "json" };
import {
  homeworkCatalogSchema,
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

async function withStore<T>(path: string, run: (store: Store) => Promise<T>) {
  const store = await Store.open(path);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}
const planRows = async (store: Store) =>
  (
    await store.db.query(
      "SELECT plan_key,revision,title,matchers,source,exercises FROM lesson_homework_plans ORDER BY plan_key,revision",
    )
  ).rows as Record<string, unknown>[];

test("a plan revision keeps its exercises through backup and restore, and an older backup restores them empty", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-backup-"));
  const exercisesText = JSON.stringify(v2Plan.exercises);
  try {
    const [output, before] = await withStore(
      join(directory, "source"),
      async (store) => {
        await store.addLessonHomework(content);
        await store.db.query(
          "INSERT INTO lesson_homework_plans(plan_key,revision,title,matchers,source,exercises) VALUES($1,$2,$3,$4,$5,$6)",
          [
            v2Plan.planKey,
            v2Plan.revision,
            v2Plan.title,
            JSON.stringify(v2Plan.matchers),
            v2Plan.source,
            exercisesText,
          ],
        );
        return [
          await backupDatabase(store, join(directory, "backups")),
          await planRows(store),
        ] as const;
      },
    );
    assert.deepEqual(
      before.map((row) => row.exercises),
      [null, exercisesText],
    );
    const text = await readFile(output, "utf8");
    await withStore(join(directory, "restored"), async (store) => {
      await restoreSnapshot(store, readSnapshot(text, false));
      assert.deepEqual(await planRows(store), before);
    });

    const older = JSON.parse(text) as {
      tables: { lesson_homework_plans: Record<string, unknown>[] };
    };
    for (const row of older.tables.lesson_homework_plans) delete row.exercises;
    await withStore(join(directory, "older"), async (store) => {
      await restoreSnapshot(
        store,
        readSnapshot(JSON.stringify(older), false),
      );
      assert.deepEqual(
        await planRows(store),
        before.map((row) => ({ ...row, exercises: null })),
      );
    });

    // Opening a database that has the column already changes nothing.
    await withStore(join(directory, "older"), async (store) =>
      assert.equal((await planRows(store)).length, before.length),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/** Inserts a revision of `planKey` with `exercises` as stored text, or none. */
const addRevision = (
  store: Store,
  planKey: string,
  revision: number,
  exercises: string | null,
) =>
  store.db.query(
    "INSERT INTO lesson_homework_plans(plan_key,revision,title,matchers,source,exercises) VALUES($1,$2,$3,$4,$5,$6)",
    [
      planKey,
      revision,
      `Plan ${planKey} revision ${revision}`,
      JSON.stringify(v2Plan.matchers),
      v2Plan.source,
      exercises,
    ],
  );

test("the catalog serves a plan's latest revision as v2 when its exercises parse, with hasKey from the keys", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-catalog-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(homeworkContentSchema.parse(v1Fixture));
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      const v1Catalog = await store.lessonHomeworkCatalog();
      const flipped = {
        ...exercises,
        groups: exercises?.groups.map((group) => ({
          ...group,
          items: group.items.map((item) => ({ ...item, hasKey: !item.hasKey })),
        })),
      };
      await addRevision(store, "09", 2, JSON.stringify(flipped));

      const catalog = await store.lessonHomeworkCatalog();
      assert.deepEqual(homeworkCatalogSchema.parse(catalog), catalog);
      const text = JSON.stringify(catalog);
      assert.doesNotMatch(text, /"(?:answers|accepted)"/);
      const formats = (plans: typeof catalog.plans) =>
        plans.map((plan) => [plan.planKey, plan.format]);
      assert.deepEqual(formats(catalog.plans), [
        ["03", "v1"],
        ["06b", "v1"],
        ["07", "v1"],
        ["09", "v2"],
        ["syllabus", "v1"],
      ]);
      const nine = catalog.plans.find((plan) => plan.planKey === "09");
      assert.ok(nine?.format === "v2");
      assert.equal(nine.title, "Plan 09 revision 2");
      assert.deepEqual(nine.exercises, exercises);
      const before = v1Catalog.plans.find((plan) => plan.planKey === "09");
      assert.deepEqual(nine.items, before?.items);
      for (const plan of catalog.plans)
        if (plan.planKey !== "09")
          assert.deepEqual(
            plan,
            v1Catalog.plans.find((old) => old.planKey === plan.planKey),
          );

      // A later revision whose exercises are not a v2 plan for 09 reads as v1.
      const otherKey = JSON.stringify({ ...exercises, planKey: "07" });
      for (const [revision, stored] of [
        [3, "{"],
        [4, otherKey],
        [5, JSON.stringify({ ...exercises, v: 1 })],
        [6, null],
      ] as const) {
        await addRevision(store, "09", revision, stored);
        const later = (await store.lessonHomeworkCatalog()).plans.find(
          (plan) => plan.planKey === "09",
        );
        assert.deepEqual(later, {
          ...before,
          title: `Plan 09 revision ${revision}`,
        });
      }
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
