import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import fixture from "./lesson-homework-v2.fixture.json" with { type: "json" };
import { backupDatabase } from "./backup.ts";
import { mismatchedItemIds } from "./lesson-homework.ts";
import { readSnapshot, restoreSnapshot } from "./restore.ts";
import { Store } from "./store.ts";
import v1Fixture from "./lesson-homework.fixture.json" with { type: "json" };
import keysExample from "../scripts/lesson-homework-keys.example.json" with { type: "json" };
import example from "../scripts/lesson-homework-v2.example.json" with { type: "json" };
import { createApplication, type Config } from "./index.ts";
import {
  homeworkAttemptBatchWriteSchema,
  homeworkAttemptsSchema,
  homeworkAttemptWriteSchema,
  homeworkCatalogSchema,
  homeworkContentSchema,
  homeworkKeysFileSchema,
  homeworkV2FileSchema,
} from "../src/lesson-homework.ts";
import { parseHomeworkV2 } from "../src/homework-v2.ts";

const content = homeworkContentSchema.parse(fixture.content);
const { keys } = homeworkKeysFileSchema.parse(fixture.keys);
const [v2Plan] = fixture.v2.plans;
if (!v2Plan) throw new Error("The v2 fixture has no plan.");
const exercises = parseHomeworkV2(JSON.stringify(v2Plan.exercises));

test("server and scripts contain no homework row DELETE or UPDATE SQL", async () => {
  const script = fileURLToPath(
    new URL("../scripts/check-homework-no-mutations.mjs", import.meta.url),
  );
  const root = fileURLToPath(new URL("..", import.meta.url));
  const result = await promisify(execFile)(process.execPath, [script], {
    cwd: root,
  });
  assert.match(result.stdout, /no forbidden homework mutations/u);
});

const mutationScript = fileURLToPath(
  new URL("../scripts/check-homework-no-mutations.mjs", import.meta.url),
);
const sql = (...parts: string[]) => parts.join(" ");
/** One forbidden file in an otherwise empty tree; the checker must name that file. */
async function assertRejectsFixture(name: string, source: string) {
  const directory = await mkdtemp(
    join(tmpdir(), "buna-homework-mutation-one-"),
  );
  try {
    await mkdir(join(directory, "server"));
    await mkdir(join(directory, "scripts"));
    await writeFile(join(directory, "server", name), source);
    await assert.rejects(
      promisify(execFile)(process.execPath, [mutationScript], {
        cwd: directory,
      }),
      (error: NodeJS.ErrnoException & { stderr?: string }) => {
        assert.match(
          `${error.stderr ?? ""}\n${error.message}`,
          new RegExp(name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"),
        );
        return true;
      },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** A file that only looks like SQL must not fail the checker. */
async function assertAllowsFixture(name: string, source: string) {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-mutation-ok-"));
  try {
    await mkdir(join(directory, "server"));
    await mkdir(join(directory, "scripts"));
    await writeFile(join(directory, "server", name), source);
    const result = await promisify(execFile)(
      process.execPath,
      [mutationScript],
      {
        cwd: directory,
      },
    );
    assert.match(result.stdout, /no forbidden homework mutations/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("the mutation checker rejects each forbidden SQL form in its own scan", async () => {
  const cases: Array<[string, string]> = [
    [
      "quoted-delete.ts",
      sql("DELETE", "FROM", '"lesson_homework"', "WHERE", "id=$1"),
    ],
    [
      "quoted-update.ts",
      sql("UPDATE", '"lesson_homework_attempts"', "SET", "answer=$1"),
    ],
    [
      "update-as.ts",
      sql("UPDATE", "lesson_homework_attempts", "AS", "a", "SET", "answer=$1"),
    ],
    [
      "update-alias.ts",
      sql("UPDATE", "lesson_homework_attempts", "a", "SET", "answer=$1"),
    ],
    [
      "delete-only.ts",
      sql("DELETE", "FROM", "ONLY", "lesson_homework", "WHERE", "id=$1"),
    ],
    [
      "update-only.ts",
      sql("UPDATE", "ONLY", "lesson_homework_attempts", "SET", "answer=$1"),
    ],
    [
      "delete-comment.ts",
      sql(
        "DELETE",
        "/* cleanup */",
        "FROM",
        "lesson_homework",
        "WHERE",
        "id=$1",
      ),
    ],
    [
      "update-comment.ts",
      sql(
        "UPDATE",
        "/* cleanup */",
        "lesson_homework_attempts",
        "SET",
        "answer=$1",
      ),
    ],
    [
      "quoted-end.ts",
      ['const sql = "', "DELETE", "FROM", 'lesson_homework";'].join(" "),
    ],
    [
      "template-end.ts",
      ["const sql = `", "DELETE", "FROM", "lesson_homework`;"].join(" "),
    ],
    [
      "dash-string.ts",
      [
        'const note = "',
        "--",
        '"; const sql = "',
        ["DELETE", "FROM", "lesson_homework", "WHERE", "id=$1"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "regex-class.ts",
      [
        "const pattern = /[",
        "/*",
        "]/; const sql = ",
        '"',
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "template-expr.ts",
      [
        "const sql = `${",
        '"',
        ["DELETE", "/* cleanup */", "FROM", "lesson_homework"].join(" "),
        '"}`;',
      ].join(""),
    ],
    [
      "template-expr-plain.ts",
      [
        "const sql = `${",
        '"',
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        '"}`;',
      ].join(""),
    ],
    [
      "sql-string-dash.ts",
      [
        "const sql = `SELECT '",
        "--",
        "'; ",
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "nested-sql-block.ts",
      [
        "const sql = `",
        [
          "DELETE",
          "/* outer /* inner */ outer */",
          "FROM",
          "lesson_homework",
          "WHERE",
          "id=1",
        ].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "dollar-quote.ts",
      [
        "const sql = `SELECT $$",
        "--",
        "$$; ",
        ["DELETE", "FROM", "lesson_homework", "WHERE", "id=1"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "js-escaped-quote.ts",
      [
        'const sql = "SELECT ',
        "\\",
        '"/*',
        "\\",
        '" FROM example; ',
        ["DELETE", "FROM", "lesson_homework", "WHERE", "id=1"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "js-escaped-newline-comment.ts",
      [
        'const sql = "',
        "DELETE -- hidden",
        "\\",
        "n",
        ["FROM", "lesson_homework", "WHERE", "id=1"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "interp-regex.ts",
      [
        "const a = `${x}${/[",
        "/*",
        "]/}`; const sql = ",
        '"',
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "interp-sql-state.ts",
      [
        "const sql = `SELECT '${value}",
        "--",
        "'; ",
        ["DELETE", "FROM", "lesson_homework", "WHERE", "id=1"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "if-regex.ts",
      [
        "if (ready) /[",
        "/*",
        "]/.test(value); const sql = ",
        '"',
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "dollar-unicode.ts",
      [
        "const sql = `SELECT $é$",
        "--",
        "$é$; ",
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "e-string.ts",
      [
        'const sql = "SELECT E',
        "'it",
        "\\",
        "\\",
        "'s ",
        "--",
        " data'; ",
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "dash-cr.ts",
      [
        'const sql = "',
        "--",
        " note\\r",
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        '";',
      ].join(""),
    ],
    [
      "ident-dollar.ts",
      [
        "const sql = `SELECT 1 AS foo$tag$; ",
        ["DELETE", "/* cleanup */", "FROM", "lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "fold-newline.ts",
      [
        "const sql = `",
        "--",
        ' note${"\\n"}',
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
    ["truncate.ts", sql("TRUNCATE", "TABLE", "lesson_homework")],
    [
      "conflict-update.ts",
      sql(
        "INSERT",
        "INTO",
        "lesson_homework_keys",
        "(item_id)",
        "VALUES",
        "($1)",
        "ON",
        "CONFLICT",
        "(item_id)",
        "DO",
        "UPDATE",
        "SET",
        "item_id=$1",
      ),
    ],
    [
      "insert-no-space-paren.ts",
      [
        "INSERT INTO lesson_homework(id) VALUES ($1) ON CONFLICT(id) DO ",
        ["UPDATE", "SET", "id=$2"].join(" "),
      ].join(""),
    ],
    [
      "truncate-list.ts",
      sql("TRUNCATE", "TABLE", "scratch,", "lesson_homework", "CASCADE"),
    ],
    [
      "js-single-quote-semi.ts",
      [
        "const sql = '",
        ["INSERT", "INTO", "lesson_homework", "(id)", "VALUES", "("].join(" "),
        "\\'",
        "a;b",
        "\\'",
        ") ON CONFLICT (id) DO ",
        ["UPDATE", "SET", "id", "=", "EXCLUDED.id"].join(" "),
        "';",
      ].join(""),
    ],
    [
      "conflict-semicolon-value.ts",
      sql(
        "INSERT",
        "INTO",
        "lesson_homework",
        "(id)",
        "VALUES",
        "('a;b')",
        "ON",
        "CONFLICT",
        "(id)",
        "DO",
        "UPDATE",
        "SET",
        "id",
        "=",
        "EXCLUDED.id",
      ),
    ],
    [
      "interp-value.ts",
      [
        "const sql = `",
        [
          "DELETE",
          "FROM",
          "lesson_homework",
          "WHERE",
          "id = ${id}",
        ].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "interp-keyword.ts",
      [
        "const sql = `",
        ["DELETE", "${gap}FROM", "lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "truncate-first-in-list.ts",
      sql("TRUNCATE", "lesson_homework,", "scratch"),
    ],
    [
      "qualified-hyphen-schema.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", '"school-data".lesson_homework'].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "quoted-hyphen-suffix.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", '"lesson_homework_archive-2025"'].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "qualified-spaced-dot.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", "public", ".", "lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "unquoted-digit-suffix.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", "lesson_homework2"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "inheritance-star.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", "lesson_homework*"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "schema-dollar.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", "school$data.lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "quoted-doubled-quote.ts",
      [
        "const sql = `",
        ["UPDATE", '"lesson_homework_a""b"', "SET", "id=1"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "unquoted-unicode-suffix.ts",
      [
        "const sql = `",
        ["UPDATE", "lesson_homeworké", "SET", "id=1"].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "schema-doubled-quote.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", '"school""data".lesson_homework'].join(" "),
        "`;",
      ].join(""),
    ],
    [
      "schema-unicode.ts",
      [
        "const sql = `",
        ["DELETE", "FROM", "école.lesson_homework"].join(" "),
        "`;",
      ].join(""),
    ],
  ];
  for (const [name, source] of cases) await assertRejectsFixture(name, source);
});

test("the mutation checker allows non-SQL lookalikes in their own scan", async () => {
  const cases: Array<[string, string]> = [
    [
      "escape-nl-comment.ts",
      [
        'const sep = "',
        "\\",
        "n",
        '"; // ',
        ["DELETE", "FROM", "lesson_homework", "WHERE", "id=1"].join(" "),
      ].join(""),
    ],
    [
      "regex-body.ts",
      [
        "const pattern = /",
        ["DELETE", "FROM", "lesson_homework", "WHERE"].join(" "),
        "/;",
      ].join(""),
    ],
    [
      "ratio-of.ts",
      [
        "const ratio = of / 2; // ",
        ["DELETE", "FROM", "lesson_homework", "WHERE", "id=1"].join(" "),
      ].join(""),
    ],
    [
      "jsdoc-after-brace.ts",
      [
        "function f() {}\n/** see ",
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        " */",
      ].join(""),
    ],
    [
      "jsdoc-file-start.ts",
      [
        "/* see / ",
        ["DELETE", "FROM", "lesson_homework"].join(" "),
        " */\nconst x = 1;",
      ].join(""),
    ],
    [
      "conflict-nothing-then-other.ts",
      [
        "const a = ",
        '"',
        [
          "INSERT",
          "INTO",
          "lesson_homework_keys",
          "(item_id)",
          "VALUES",
          "($1)",
          "ON",
          "CONFLICT",
          "DO",
          "NOTHING",
        ].join(" "),
        '"; const b = "',
        [
          "INSERT",
          "INTO",
          "workspace",
          "(id)",
          "VALUES",
          "($1)",
          "ON",
          "CONFLICT",
          "(id)",
          "DO",
          "UPDATE",
          "SET",
          "id=$1",
        ].join(" "),
        '";',
      ].join(""),
    ],
    [
      "truncate-other-tables.ts",
      sql("TRUNCATE", "TABLE", "scratch,", "workspace", "CASCADE"),
    ],
    ["truncate-suffix.ts", sql("TRUNCATE", "audit_lesson_homework")],
    [
      "out-of-range-escape.ts",
      [
        "String.raw`\\u{110000}`; const ok = 1; // ",
        ["DELETE", "FROM", "workspace"].join(" "),
      ].join(""),
    ],
    [
      "interp-prefix.ts",
      [
        "const prefix = ",
        '"audit_"; const sql = `',
        [
          "DELETE",
          "FROM",
          "${prefix}lesson_homework",
          "WHERE",
          "id = 1",
        ].join(" "),
        "`;",
      ].join(""),
    ],
  ];
  for (const [name, source] of cases) await assertAllowsFixture(name, source);
});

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
      await restoreSnapshot(store, readSnapshot(JSON.stringify(older), false));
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

test("restored homework attempt sequences stay ahead of subsequent saves", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-sequence-"));
  const email = "owner@example.com";
  const item = content.items[0];
  if (!item) throw new Error("The fixture has no homework item.");
  try {
    const backupPath = await withStore(
      join(directory, "source"),
      async (store) => {
        await store.addLessonHomework(content);
        await store.db.query(
          "INSERT INTO users(email,role,name,password) VALUES($1,'student','Owner','synthetic')",
          [email],
        );
        await store.db.query(
          "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES($1,$2,$3,'old','unchecked',2000)",
          [randomUUID(), email, item.id],
        );
        const path = await backupDatabase(store, join(directory, "backups"));
        const snapshot = JSON.parse(await readFile(path, "utf8")) as {
          tables: { lesson_homework_attempts: Array<Record<string, unknown>> };
        };
        snapshot.tables.lesson_homework_attempts[0]!.seq = 5000;
        await writeFile(path, JSON.stringify(snapshot));
        return path;
      },
    );

    await withStore(join(directory, "restored"), async (store) => {
      await restoreSnapshot(
        store,
        readSnapshot(await readFile(backupPath, "utf8"), false),
      );
      const saved = await store.recordHomeworkAttempts(
        { role: "student", email, name: "Owner" },
        [{ itemId: item.id, answer: "new" }],
        1999,
      );
      assert.equal(saved.status, "recorded");
      const [latest] = await store.latestHomeworkAttempts(email);
      assert.equal(latest?.answer, "new");
      assert.ok((latest?.seq ?? 0) > 5000);
    });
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
      assert.deepEqual(nine.items, []);
      assert.equal(nine.hiddenLegacyRows, 0);
      assert.equal(
        nine.exercises.groups.reduce(
          (count, group) => count + group.items.length,
          0,
        ),
        v2Items.length,
      );
      const retained = await store.db.query(
        "SELECT COUNT(*) AS count FROM lesson_homework WHERE plan_key='09'",
      );
      assert.equal(
        Number(
          (retained.rows[0] as { count: number | string } | undefined)?.count,
        ),
        before?.items.length,
      );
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

test("a reference-only v2 plan stays in the catalog and hides its legacy rows", async () => {
  const directory = await mkdtemp(
    join(tmpdir(), "buna-homework-v2-reference-catalog-"),
  );
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      const readOnly = {
        ...exercises!,
        groups: exercises!.groups
          .filter((group) => group.kind === "reference")
          .map((group) => ({ ...group, items: [] })),
      };
      assert.equal(readOnly.groups.length, 1);
      await addRevision(store, "09", 2, JSON.stringify(readOnly));

      const catalog = await store.lessonHomeworkCatalog();
      const plan = catalog.plans.find((entry) => entry.planKey === "09");
      assert.ok(plan?.format === "v2");
      assert.deepEqual(plan.items, []);
      assert.equal(plan.exercises.groups.length, 1);
      assert.equal(plan.exercises.groups[0]?.kind, "reference");
      assert.equal(plan.hiddenLegacyRows, content.items.length);
      const retained = await store.db.query(
        "SELECT COUNT(*) AS count FROM lesson_homework WHERE plan_key='09'",
      );
      assert.equal(
        Number((retained.rows[0] as { count: number | string }).count),
        content.items.length,
      );
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the catalog serves one revision's title and exercises when a newer revision lands mid-read", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-midread-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      const read = store.lessonHomework.bind(store);
      store.lessonHomework = async () => {
        const plans = await read();
        await addRevision(store, "09", 2, JSON.stringify(exercises));
        return plans;
      };
      const mid = (await store.lessonHomeworkCatalog()).plans.find(
        (plan) => plan.planKey === "09",
      );
      assert.equal(mid?.title, content.plans[0]?.title);
      assert.equal(mid?.format, "v1");
      store.lessonHomework = read;
      const after = (await store.lessonHomeworkCatalog()).plans.find(
        (plan) => plan.planKey === "09",
      );
      assert.equal(after?.title, "Plan 09 revision 2");
      assert.equal(after?.format, "v2");
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

const v2Items = exercises?.groups.flatMap((group) => group.items) ?? [];
/** The `at`th fixture item of `type`. */
const itemOf = (type: string, at = 0) => {
  const found = v2Items.filter((item) => item.type === type)[at];
  if (!found) throw new Error(`No ${type} item ${at} in the fixture.`);
  return found.id;
};
const v1Content = homeworkContentSchema.parse(v1Fixture);
const v1Keys = homeworkKeysFileSchema.parse(keysExample).keys;

type Call = (
  path: string,
  cookie?: string,
  payload?: unknown,
  origin?: string,
) => Promise<{ status: number; text: string; body: unknown }>;
type App = {
  store: Store;
  call: Call;
  owner: string;
  teacher: string;
  rows: (itemId?: string) => Promise<Record<string, unknown>[]>;
  bodies: string[];
};

/**
 * Runs `run` against a live app holding both fixtures and their keys, with
 * plan 09's exercises as revision 2 unless `v2` is false. `bodies` collects
 * every response body.
 */
async function withApp(run: (app: App) => Promise<void>, { v2 = true } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-api-"));
  const config: Config = {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: "owner@example.com",
    teacherEmail: "teacher@example.com",
    teacherName: "Teacher",
    vacationsCalendarTitle: null,
    googleClientId: "",
    googleClientSecret: "",
    encryptionKey: randomBytes(32).toString("base64"),
    databasePath: join(directory, "database"),
    databaseUrl: null,
    vercel: false,
    port: 0,
    production: false,
  };
  const app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  const bodies: string[] = [];
  const call: Call = async (path, cookie = "", payload, origin) => {
    const response = await fetch(config.origin + path, {
      method: payload === undefined ? "GET" : "POST",
      headers: {
        Origin: origin ?? config.origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const text = await response.text();
    bodies.push(text);
    return { status: response.status, text, body: JSON.parse(text) };
  };
  const claim = async (email: string, role: "student" | "teacher") => {
    const response = await fetch(config.origin + "/api/claim", {
      method: "POST",
      headers: { Origin: config.origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        token: await app.store.invite(email, role),
        password: "long-enough-password",
      }),
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  try {
    await app.store.addLessonHomework(v1Content);
    await app.store.addLessonHomework(content);
    await app.store.addLessonHomeworkKeys([...v1Keys, ...keys]);
    if (v2) await addRevision(app.store, "09", 2, JSON.stringify(exercises));
    await run({
      store: app.store,
      call,
      owner: await claim("owner@example.com", "student"),
      teacher: await claim("teacher@example.com", "teacher"),
      rows: async (itemId) =>
        (
          await app.store.db.query(
            `SELECT item_id,answer,result FROM lesson_homework_attempts ${itemId ? "WHERE item_id=$1" : ""} ORDER BY ts,seq`,
            itemId ? [itemId] : [],
          )
        ).rows as Record<string, unknown>[],
      bodies,
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  }
}

const attempts = "/api/lesson-homework/attempts";
const recorded = (body: unknown) => {
  const write = homeworkAttemptWriteSchema.parse(body);
  assert.ok(write.status === "recorded", JSON.stringify(body));
  return write.attempt;
};
const latestBy = async (call: Call, cookie: string, query = "") => {
  const { status, body } = await call(attempts + query, cookie);
  assert.equal(status, 200);
  return new Map(
    homeworkAttemptsSchema
      .parse(body)
      .attempts.map((attempt) => [attempt.itemId, attempt]),
  );
};

test("v2 hides legacy rows and their attempts while retaining every stored row", async () => {
  await withApp(
    async ({ store, call, owner, teacher }) => {
      const legacy = "hw:09:0123456789";
      await store.db.query(
        "INSERT INTO lesson_homework(id,plan_key,position,body,style,group_label,source) VALUES($1,'09',999,'Invented legacy row','plain',NULL,'lesson-plan')",
        [legacy],
      );
      await store.db.query(
        "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES($1,$2,$3,$4,'correct',10)",
        ["legacy-attempt", "owner@example.com", legacy, "invented answer"],
      );
      await store.db.query(
        "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES($1,$2,$3,$4,'correct',10)",
        [
          "teacher-legacy-attempt",
          "teacher@example.com",
          legacy,
          "invented teacher answer",
        ],
      );

      const studentCatalog = homeworkCatalogSchema.parse(
        (await call("/api/lesson-homework", owner)).body,
      );
      const studentPlan = studentCatalog.plans.find(
        (entry) => entry.planKey === "09",
      );
      assert.ok(studentPlan?.format === "v2");
      assert.equal(studentPlan.items.length, 0);
      assert.equal(studentPlan.hiddenLegacyRows, undefined);
      const teacherCatalog = homeworkCatalogSchema.parse(
        (await call("/api/lesson-homework", teacher)).body,
      );
      const plan = teacherCatalog.plans.find((entry) => entry.planKey === "09");
      assert.ok(plan?.format === "v2");
      assert.equal(plan.items.length, 0);
      assert.equal(
        plan.exercises.groups.reduce(
          (count, group) => count + group.items.length,
          0,
        ),
        v2Items.length,
      );
      assert.equal(plan.hiddenLegacyRows, 1);
      assert.equal((await latestBy(call, owner)).has(legacy), false);
      assert.equal((await latestBy(call, teacher)).has(legacy), false);
      assert.equal(
        (await call(attempts, owner, { itemId: legacy, answer: "new answer" }))
          .status,
        404,
      );
      assert.equal(
        (await call(`${attempts}/mark-correct`, owner, { itemId: legacy }))
          .status,
        404,
      );
      assert.equal(
        (
          await call(`${attempts}/batch`, owner, {
            attempts: [{ itemId: legacy, answer: "new answer" }],
          })
        ).status,
        404,
      );
      const backupDir = await mkdtemp(join(tmpdir(), "buna-homework-v2-hidden-"));
      try {
        const snapshot = JSON.parse(
          await readFile(
            await backupDatabase(store, join(backupDir, "backups")),
            "utf8",
          ),
        ) as {
          tables: {
            lesson_homework: Array<{ id: string }>;
            lesson_homework_attempts: Array<{ id: string }>;
          };
        };
        assert.equal(
          snapshot.tables.lesson_homework.some((row) => row.id === legacy),
          true,
        );
        assert.equal(
          snapshot.tables.lesson_homework_attempts.some(
            (row) => row.id === "legacy-attempt",
          ),
          true,
        );
        assert.equal(
          snapshot.tables.lesson_homework_attempts.some(
            (row) => row.id === "teacher-legacy-attempt",
          ),
          true,
        );
      } finally {
        await rm(backupDir, { recursive: true, force: true });
      }
      assert.equal(
        Number(
          (
            (
              await store.db.query(
                "SELECT COUNT(*) AS count FROM lesson_homework WHERE id=$1",
                [legacy],
              )
            ).rows[0] as { count: number | string } | undefined
          )?.count,
        ),
        1,
      );
      assert.equal(
        Number(
          (
            (
              await store.db.query(
                "SELECT COUNT(*) AS count FROM lesson_homework_attempts WHERE id='legacy-attempt'",
              )
            ).rows[0] as { count: number | string } | undefined
          )?.count,
        ),
        1,
      );
      assert.equal(
        Number(
          (
            (
              await store.db.query(
                "SELECT COUNT(*) AS count FROM lesson_homework_attempts WHERE id='teacher-legacy-attempt'",
              )
            ).rows[0] as { count: number | string } | undefined
          )?.count,
        ),
        1,
      );
    },
    { v2: true },
  );
});

test("an answer is graded in its exercise's shape, again on every read, and stored as correct, incorrect or unchecked", async () => {
  await withApp(
    async ({ store, call, owner, rows }) => {
      const answer = async (itemId: string, text: string) =>
        recorded((await call(attempts, owner, { itemId, answer: text })).body)
          .result;
      const words = itemOf("reorder_words");
      // Before plan 09 has exercises its items are short answers.
      assert.equal(await answer(words, "este pâinea caldă"), "correct");
      await addRevision(store, "09", 2, JSON.stringify(exercises));
      assert.equal((await latestBy(call, owner)).get(words)?.result, "wrong");

      const cases: [string, string, string][] = [
        [itemOf("fill_blank"), "\u001fcumpara", "correct"],
        [itemOf("fill_blank", 1), "mănâncă\u001fbea", "correct"],
        [itemOf("fill_blank", 1), "mănâncă\u001f", "wrong"],
        [itemOf("match"), "A", "correct"],
        [itemOf("match", 1), "ab", "wrong"],
        [itemOf("error_correct"), "Zuzu mănânc o pâine", "wrong"],
        [itemOf("translate"), "Painea este calda", "correct"],
        [itemOf("translate"), "Pâinea este cadă", "almost"],
        [itemOf("short_answer"), "corn", "correct"],
        [itemOf("open"), "Îmi place pâinea.", "unchecked"],
      ];
      for (const [itemId, text, result] of cases)
        assert.equal(await answer(itemId, text), result, `${itemId} ${text}`);
      const stored = new Map([
        ["correct", "correct"],
        ["almost", "incorrect"],
        ["wrong", "incorrect"],
        ["unchecked", "unchecked"],
      ]);
      assert.deepEqual(
        (await rows()).slice(1).map((row) => row.result),
        cases.map(([, , result]) => stored.get(result)),
      );

      // The stored result is never read back: only the answer and the key are.
      const short = itemOf("short_answer");
      await store.db.query(
        "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES($1,$2,$3,$4,'correct',$5)",
        [
          randomUUID(),
          "owner@example.com",
          short,
          "o pâine",
          Date.now() + 1000,
        ],
      );
      const after = await latestBy(call, owner);
      assert.deepEqual(after.get(short), {
        ...after.get(short),
        answer: "o pâine",
        result: "wrong",
        accepted: ["un corn"],
      });
      assert.ok(!("accepted" in (after.get(itemOf("open")) ?? {})));
    },
    { v2: false },
  );
});

test("a typed answer cannot hold the marker, and only a fill answer the blank separator", async () => {
  await withApp(async ({ call, owner, rows }) => {
    const status = async (itemId: string, answer: string) =>
      (await call(attempts, owner, { itemId, answer })).status;
    for (const answer of ["\u001eda", "d\u001ea", "da\u001e"])
      assert.equal(await status(itemOf("open"), answer), 400, answer);
    assert.equal(await status(itemOf("translate"), "a\u001fb"), 400);
    assert.equal(await status(itemOf("short_answer"), "\u001fcorn"), 400);
    assert.equal(await status("hw:07:98b7f0a0a1", "\u001fZuzu"), 400);
    assert.equal(await status(itemOf("fill_blank", 1), "\u001f"), 400);
    assert.equal(await status(itemOf("fill_blank"), "\u001fvinde"), 200);
    assert.deepEqual(
      (await rows()).map((row) => row.answer),
      ["\u001fvinde"],
    );
  });
});

test("a batch saves every answer in one transaction, in input order, or nothing", async () => {
  await withApp(async ({ call, owner, teacher, rows }) => {
    const batch = attempts + "/batch";
    const entry = (itemId: string, answer: string) => ({ itemId, answer });
    const good = [
      entry(itemOf("fill_blank"), "\u001fcumpără"),
      entry(itemOf("free_write"), "Zuzu cumpără pâine."),
      entry(itemOf("match"), "c"),
    ];
    assert.equal((await call(batch, "", { attempts: good })).status, 401);
    const foreign = await call(
      batch,
      owner,
      { attempts: good },
      "http://elsewhere.example",
    );
    assert.equal(foreign.status, 403);
    assert.deepEqual((await call(batch, teacher, { attempts: good })).body, {
      status: "teacher-skipped",
    });
    for (const [payload, status] of [
      [{ attempts: [] }, 400],
      [{ attempts: Array(201).fill(good[0]) }, 400],
      [{ attempts: [good[0], good[0]] }, 400],
      [{ attempts: good, extra: 1 }, 400],
      [{ attempts: [...good, entry(itemOf("open"), "\u001eda")] }, 400],
      [{ attempts: [...good, entry(itemOf("open"), "a\u001fb")] }, 400],
      [{ attempts: [...good, entry("hw:09:0000000000", "da")] }, 404],
    ] as const) {
      const response = await call(batch, owner, payload);
      assert.equal(response.status, status, JSON.stringify(payload));
    }
    assert.deepEqual(await rows(), []);

    const saved = homeworkAttemptBatchWriteSchema.parse(
      (await call(batch, owner, { attempts: good })).body,
    );
    assert.ok(saved.status === "recorded");
    assert.deepEqual(
      saved.attempts.map((attempt) => [attempt.itemId, attempt.result]),
      [
        [itemOf("fill_blank"), "correct"],
        [itemOf("free_write"), "unchecked"],
        [itemOf("match"), "wrong"],
      ],
    );
    const seqs = saved.attempts.map((attempt) => attempt.seq);
    assert.deepEqual(
      seqs,
      [...seqs].sort((a, b) => a - b),
    );
    assert.equal(new Set(seqs).size, 3);
    assert.equal(new Set(saved.attempts.map((attempt) => attempt.ts)).size, 1);
    assert.deepEqual(
      (await rows()).map((row) => [row.item_id, row.answer, row.result]),
      [
        [itemOf("fill_blank"), "\u001fcumpără", "correct"],
        [itemOf("free_write"), "Zuzu cumpără pâine.", "unchecked"],
        [itemOf("match"), "c", "incorrect"],
      ],
    );
  });
});

test("mark correct appends the latest answer behind the marker, keyed or not, once", async () => {
  await withApp(async ({ call, owner, teacher, rows, bodies }) => {
    const mark = (itemId: string, cookie = owner) =>
      call(attempts + "/mark-correct", cookie, { itemId });
    const answer = async (itemId: string, text: string) =>
      recorded((await call(attempts, owner, { itemId, answer: text })).body);
    const short = itemOf("short_answer");
    assert.equal((await mark(short)).status, 409);
    assert.equal((await mark("hw:09:0000000000")).status, 404);
    assert.equal(
      (
        await call(attempts + "/mark-correct", owner, {
          itemId: short,
          answer: "x",
        })
      ).status,
      400,
    );

    assert.equal((await answer(short, "o pâine")).result, "wrong");
    assert.deepEqual((await mark(short, teacher)).body, {
      status: "teacher-skipped",
    });
    const marked = recorded((await mark(short)).body);
    assert.deepEqual(marked, {
      ...marked,
      result: "marked",
      answer: "o pâine",
      accepted: ["un corn"],
    });
    assert.deepEqual(await rows(short), [
      { item_id: short, answer: "o pâine", result: "incorrect" },
      { item_id: short, answer: "\u001eo pâine", result: "correct" },
    ]);
    assert.equal((await mark(short)).status, 409);
    assert.equal((await rows(short)).length, 2);

    const match = itemOf("match");
    assert.equal((await answer(match, "a")).result, "correct");
    assert.equal((await mark(match)).status, 409);
    const translate = itemOf("translate");
    assert.equal(
      (await answer(translate, "Pâinea este cadă")).result,
      "almost",
    );
    assert.equal(recorded((await mark(translate)).body).result, "marked");
    const open = itemOf("open");
    assert.equal((await answer(open, "Îmi place pâinea.")).result, "unchecked");
    const self = recorded((await mark(open)).body);
    assert.equal(self.result, "marked");
    assert.ok(!("accepted" in self));

    for (const cookie of [owner, teacher]) {
      const latest = await latestBy(call, cookie);
      assert.equal(latest.get(short)?.result, "marked");
      assert.equal(latest.get(short)?.answer, "o pâine");
      assert.equal(latest.get(open)?.result, "marked");
    }
    // A new answer replaces the mark.
    assert.equal((await answer(short, "pâine")).result, "wrong");
    assert.equal((await latestBy(call, owner)).get(short)?.result, "wrong");
    for (const text of bodies) {
      assert.ok(!text.includes("\u001e"), text);
      assert.ok(!text.toLowerCase().includes("\\u001e"), text);
    }
  });
});

test("an answer saved before marks existed that starts with the marker is not read as marked", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-legacy-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      await store.claim(
        await store.invite("owner@example.com", "student"),
        "long-enough-password",
        "Teacher",
      );
      const legacy = [
        { itemId: itemOf("open"), answer: "\u001eda", result: "unchecked" },
        {
          itemId: itemOf("short_answer"),
          answer: "\u001ecasa",
          result: "incorrect",
        },
      ];
      for (const { itemId, answer, result } of legacy)
        await store.db.query(
          "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES($1,$2,$3,$4,$5,$6)",
          [randomUUID(), "owner@example.com", itemId, answer, result, 1_000],
        );
      const latest = new Map(
        (await store.latestHomeworkAttempts("owner@example.com")).map(
          (attempt) => [attempt.itemId, attempt],
        ),
      );
      assert.deepEqual(
        legacy.map(({ itemId }) => [
          latest.get(itemId)?.answer,
          latest.get(itemId)?.result,
        ]),
        [
          ["\u001eda", "unchecked"],
          ["\u001ecasa", "wrong"],
        ],
      );
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an answer saved with an older clock than the mark before it still shows as the latest", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-clock-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      const student = await store.claim(
        await store.invite("owner@example.com", "student"),
        "long-enough-password",
        "Teacher",
      );
      const [single, batched] = [itemOf("open"), itemOf("short_answer")];
      await store.recordHomeworkAttempts(
        student,
        [
          { itemId: single, answer: "Zuzu." },
          { itemId: batched, answer: "Zuzu." },
        ],
        1_000,
      );
      await store.markHomeworkCorrect(student, single, 2_000);
      await store.markHomeworkCorrect(student, batched, 2_000);
      await store.recordHomeworkAttempt(
        student,
        { itemId: single, answer: "Zaza." },
        1_500,
      );
      await store.recordHomeworkAttempts(
        student,
        [{ itemId: batched, answer: "Zaza." }],
        1_500,
      );
      const latest = new Map(
        (await store.latestHomeworkAttempts("owner@example.com")).map(
          (attempt) => [attempt.itemId, [attempt.answer, attempt.result]],
        ),
      );
      assert.deepEqual(
        [latest.get(single), latest.get(batched)],
        [
          ["Zaza.", "unchecked"],
          ["Zaza.", "wrong"],
        ],
      );
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("latest answers filter by plan in one read, for Snir and the teacher alike", async () => {
  await withApp(async ({ call, owner, teacher }) => {
    for (const [itemId, answer] of [
      ["hw:07:98b7f0a0a1", "Zuzu are o pălărie albastră."],
      [itemOf("open"), "Da."],
      [itemOf("match"), "b"],
    ])
      assert.equal(
        (await call(attempts, owner, { itemId, answer })).status,
        200,
      );
    for (const cookie of [owner, teacher]) {
      assert.deepEqual(
        [...(await latestBy(call, cookie, "?plan=09")).keys()].sort(),
        [itemOf("match"), itemOf("open")].sort(),
      );
      assert.deepEqual(
        [...(await latestBy(call, cookie, "?plan=07")).keys()],
        ["hw:07:98b7f0a0a1"],
      );
      assert.deepEqual(
        [...(await latestBy(call, cookie, "?plan=20")).keys()],
        [],
      );
      assert.equal((await latestBy(call, cookie)).size, 3);
      assert.equal(
        (await call(attempts + "?plan=Plan%209", cookie)).status,
        400,
      );
    }
  });
});

test("latest attempts use one exercise snapshot for visibility and grading", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-snapshot-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      await store.db.query(
        "INSERT INTO lesson_homework_plans(plan_key,revision,title,matchers,source,exercises) VALUES($1,$2,$3,$4,$5,$6)",
        [
          v2Plan.planKey,
          v2Plan.revision,
          v2Plan.title,
          JSON.stringify(v2Plan.matchers),
          v2Plan.source,
          JSON.stringify(v2Plan.exercises),
        ],
      );
      const student = await store.claim(
        await store.invite("owner@example.com", "student"),
        "long-enough-password",
        "Teacher",
      );
      await store.recordHomeworkAttempt(student, {
        itemId: itemOf("reorder_words"),
        answer: "Zuzu merge la piață.",
      });
      const query = store.db.query.bind(store.db);
      let exerciseReads = 0;
      store.db.query = (async (...args: Parameters<typeof store.db.query>) => {
        if (
          String(args[0]).includes(
            "SELECT DISTINCT ON (plan_key) plan_key,exercises",
          )
        )
          exerciseReads++;
        return query(...args);
      }) as typeof store.db.query;
      await store.latestHomeworkAttempts("owner@example.com");
      assert.equal(exerciseReads, 1);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("marked and fill answers come back byte for byte after backup and restore", async () => {
  await withApp(async ({ store, call, owner }) => {
    const save = (itemId: string, answer: string) =>
      call(attempts, owner, { itemId, answer });
    await save(itemOf("fill_blank", 1), "bea\u001fmănâncă");
    await call(attempts + "/mark-correct", owner, {
      itemId: itemOf("fill_blank", 1),
    });
    await save(itemOf("task"), "Am desenat.");
    await call(attempts + "/mark-correct", owner, { itemId: itemOf("task") });
    const all = (from: Store) =>
      from.db.query(
        "SELECT id,user_email,item_id,answer,result,ts,seq FROM lesson_homework_attempts ORDER BY seq",
      );
    const before = (await all(store)).rows;
    assert.deepEqual(
      before.map((row) => (row as { answer: string }).answer),
      [
        "bea\u001fmănâncă",
        "\u001ebea\u001fmănâncă",
        "Am desenat.",
        "\u001eAm desenat.",
      ],
    );
    const shown = await store.latestHomeworkAttempts("owner@example.com");
    const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-marker-"));
    try {
      const text = await readFile(
        await backupDatabase(store, join(directory, "backups")),
        "utf8",
      );
      await withStore(join(directory, "restored"), async (restored) => {
        await restoreSnapshot(restored, readSnapshot(text, false));
        assert.deepEqual((await all(restored)).rows, before);
        assert.deepEqual(
          await restored.latestHomeworkAttempts("owner@example.com"),
          shown,
        );
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    assert.deepEqual(
      shown.map((attempt) => [attempt.answer, attempt.result]).sort(),
      [
        ["Am desenat.", "marked"],
        ["bea\u001fmănâncă", "marked"],
      ],
    );
  });
});

test("the exercises import inserts new revisions only, and refuses a conflict, an unknown id or a stale revision whole", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-import-"));
  const secret = "Zuzu ascunde o pâine.";
  const [plan] = homeworkV2FileSchema.parse(fixture.v2).plans;
  if (!plan) throw new Error("The v2 fixture has no plan.");
  const groups = plan.exercises.groups;
  const withPrompt = (prompt: string) => ({
    ...plan.exercises,
    groups: groups.map((group, at) =>
      at === 1
        ? {
            ...group,
            items: group.items.map((item, index) =>
              index === 0 ? { ...item, prompt } : item,
            ),
          }
        : group,
    ),
  });
  const withItem = (id: string) => ({
    ...plan.exercises,
    groups: groups.map((group) =>
      group.kind === "open"
        ? { ...group, items: [{ ...group.items[0]!, id }] }
        : group,
    ),
  });
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(v1Content);
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys([...v1Keys, ...keys]);
      const before = await planRows(store);
      const fresh = {
        plans: { inFile: 1, insert: 1, unchanged: 0 },
        items: { total: 20, keyed: 16 },
        conflicts: [],
        unknownIds: [],
        refused: [],
      };
      assert.deepEqual(await store.compareLessonHomeworkV2([plan]), fresh);
      assert.deepEqual(await planRows(store), before);
      assert.deepEqual(await store.addLessonHomeworkV2([plan]), fresh);
      const stored = await planRows(store);
      assert.deepEqual(
        stored.find((row) => row.plan_key === "09" && row.revision === 2),
        {
          plan_key: "09",
          revision: 2,
          title: plan.title,
          matchers: JSON.stringify(plan.matchers),
          source: plan.source,
          exercises: JSON.stringify(plan.exercises),
        },
      );
      assert.equal(stored.length, before.length + 1);

      // The same content in another key order is unchanged.
      const reversed = (value: unknown): unknown =>
        Array.isArray(value)
          ? value.map(reversed)
          : value && typeof value === "object"
            ? Object.fromEntries(
                Object.entries(value)
                  .reverse()
                  .map(([key, entry]) => [key, reversed(entry)]),
              )
            : value;
      const again = await store.addLessonHomeworkV2([
        reversed(plan) as typeof plan,
      ]);
      assert.deepEqual(again.plans, { inFile: 1, insert: 0, unchanged: 1 });
      assert.deepEqual(await planRows(store), stored);

      const refuses = async (
        plans: (typeof plan)[],
        reason: RegExp,
        id: string,
      ) => {
        for (const run of [
          () => store.compareLessonHomeworkV2(plans),
          () => store.addLessonHomeworkV2(plans),
        ])
          await assert.rejects(run(), (error: Error) => {
            assert.match(error.message, reason);
            assert.ok(error.message.includes(id), error.message);
            assert.ok(!error.message.includes(secret), error.message);
            return true;
          });
        assert.deepEqual(await planRows(store), stored);
      };
      await refuses(
        [{ ...plan, title: secret }],
        /Stored with different content/,
        "09@2",
      );
      await refuses(
        [{ ...plan, exercises: withPrompt(secret) }],
        /Stored with different content/,
        "09@2",
      );
      await refuses(
        [{ ...plan, revision: 1 }],
        /Stored with different content/,
        "09@1",
      );
      await refuses(
        [{ ...plan, revision: 3, exercises: withItem("hw:09:0000000000") }],
        /Not a lesson homework item of its plan/,
        "hw:09:0000000000",
      );
      await refuses(
        [{ ...plan, revision: 3, exercises: withItem("hw:07:98b7f0a0a1") }],
        /Not a lesson homework item of its plan/,
        "hw:07:98b7f0a0a1",
      );
      await refuses(
        [
          { ...plan, revision: 3, exercises: withPrompt(secret) },
          { ...plan, revision: 3, exercises: withPrompt(secret) },
        ],
        /appears twice/,
        "09@3",
      );
      await refuses(
        [
          {
            ...plan,
            revision: 3,
            exercises: { ...plan.exercises, planKey: "07" },
          },
        ],
        /exercises for another plan/,
        "09@3",
      );
      await store.addLessonHomeworkV2([
        { ...plan, revision: 4, exercises: withPrompt(secret) },
      ]);
      const latest = await planRows(store);
      await assert.rejects(
        store.addLessonHomeworkV2([{ ...plan, revision: 3 }]),
        /09@3 does not come after revision 4/,
      );
      assert.deepEqual(await planRows(store), latest);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the exercises file refuses a plan whose exercises break the v2 rules, or a revision the database cannot store", () => {
  const [plan] = fixture.v2.plans;
  const twice = JSON.parse(JSON.stringify(plan)) as typeof plan;
  const [first, second] = twice.exercises.groups.filter(
    (group) => group.items.length > 0,
  );
  if (!first || !second) throw new Error("The v2 fixture is too small.");
  second.items[0]!.id = first.items[0]!.id;
  for (const plans of [
    [twice],
    [{ ...plan, extra: 1 }],
    [{ ...plan, exercises: { ...plan?.exercises, v: 1 } }],
    [{ ...plan, revision: 2_147_483_648 }],
  ])
    assert.equal(homeworkV2FileSchema.safeParse({ plans }).success, false);
  assert.equal(homeworkV2FileSchema.safeParse({ plans: [plan] }).success, true);
  const highest = { ...plan, revision: 2_147_483_647 };
  assert.equal(
    homeworkV2FileSchema.safeParse({ plans: [highest] }).success,
    true,
  );
});

test("the exercises import script previews, backs up and inserts, and refuses by id without text", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-v2-cli-"));
  const databasePath = join(directory, "database");
  const backups = join(directory, "backups");
  const file = join(directory, "exercises.json");
  const secret = "Zuzu ascunde o pâine.";
  const script = fileURLToPath(
    new URL("../scripts/import-lesson-homework-v2.ts", import.meta.url),
  );
  const write = async (name: string, value: unknown) => {
    const path = join(directory, name);
    await writeFile(
      path,
      typeof value === "string" ? value : JSON.stringify(value),
    );
    return path;
  };
  await writeFile(file, JSON.stringify(example));
  const run = async (args: string[] = [], env: NodeJS.ProcessEnv = {}) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          BUNA_KEEPER_DATABASE_URL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          BACKUP_DIRECTORY: backups,
          LESSON_HOMEWORK_V2_PATH: "",
          ...env,
        },
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const rows = () => withStore(databasePath, planRows);
  const refusesById = async (path: string, id: string | null) => {
    for (const args of [[path], ["--apply", path]]) {
      const refused = await run(args);
      assert.equal(refused.exitCode, 1, args.join(" "));
      assert.equal(refused.stdout, "");
      if (id) assert.ok(refused.stderr.includes(id), refused.stderr);
      assert.ok(!refused.stderr.includes(secret), refused.stderr);
    }
  };
  const [plan] = example.plans;
  if (!plan) throw new Error("The example has no plan.");
  try {
    const early = await run([file]);
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /does not exist yet\. Deploy the app first/);
    await withStore(databasePath, async (store) => {
      await store.addLessonHomework(v1Content);
      await store.addLessonHomeworkKeys(v1Keys);
      await store.db.exec(
        "ALTER TABLE lesson_homework_plans DROP COLUMN exercises",
      );
    });
    const noColumn = await Store.connect(databasePath);
    await noColumn.close();
    const beforeDeploy = await run([file]);
    assert.equal(beforeDeploy.exitCode, 1);
    assert.match(beforeDeploy.stderr, /Deploy the app first/);
    const before = await rows();

    assert.match((await run(["--force", file])).stderr, /Usage:/);
    assert.match((await run(["--apply", "--dry-run", file])).stderr, /Usage:/);
    const missing = await run(["--file", join(directory, "none.json")]);
    assert.match(missing.stderr, /No lesson homework exercises at/);

    const preview = await run(["--dry-run", "--file", file]);
    assert.equal(preview.exitCode, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout), {
      mode: "dry-run",
      plans: { inFile: 1, wouldInsert: 1, unchanged: 0, conflicts: 0 },
      items: { total: 4, unknownIds: 0, keyed: 2 },
      updates: 0,
      deletes: 0,
    });
    assert.ok(
      preview.stderr.includes(`Target: local ${databasePath}\n`),
      preview.stderr,
    );
    assert.deepEqual(await rows(), before);

    const applied = await run(["--apply"], { LESSON_HOMEWORK_V2_PATH: file });
    assert.equal(applied.exitCode, 0, applied.stderr);
    assert.deepEqual(JSON.parse(applied.stdout), {
      mode: "apply",
      plans: { inFile: 1, inserted: 1, unchanged: 0, conflicts: 0 },
      items: { total: 4, unknownIds: 0, keyed: 2 },
      updates: 0,
      deletes: 0,
    });
    assert.ok(applied.stderr.includes(`Backup: ${backups}`), applied.stderr);
    assert.equal((await readdir(backups)).length, 1);
    const after = await rows();
    assert.equal(after.length, before.length + 1);
    assert.deepEqual(
      after.find((row) => row.plan_key === "07" && row.revision === 2)
        ?.exercises,
      JSON.stringify(homeworkV2FileSchema.parse(example).plans[0]?.exercises),
    );
    const served = await withStore(databasePath, (store) =>
      store.lessonHomeworkCatalog(),
    );
    assert.equal(
      served.plans.find((entry) => entry.planKey === "07")?.format,
      "v2",
    );

    const again = await run(["--apply", file]);
    assert.deepEqual(JSON.parse(again.stdout).plans, {
      inFile: 1,
      inserted: 0,
      unchanged: 1,
      conflicts: 0,
    });
    assert.equal((await readdir(backups)).length, 1);

    await refusesById(
      await write("conflict.json", { plans: [{ ...plan, title: secret }] }),
      "07@2",
    );
    await refusesById(
      await write("stale.json", { plans: [{ ...plan, revision: 1 }] }),
      "07@1",
    );
    const unknown = JSON.parse(JSON.stringify(plan)) as typeof plan;
    unknown.revision = 3;
    unknown.exercises.groups[1]!.items[0]!.id = "hw:07:0000000000";
    unknown.exercises.groups[1]!.items[0]!.prompt = secret;
    await refusesById(
      await write("unknown.json", { plans: [unknown] }),
      "hw:07:0000000000",
    );
    await refusesById(
      await write("extra.json", { plans: [{ ...plan, [secret]: 1 }] }),
      null,
    );
    await refusesById(
      await write("broken.json", `{"plans":[{"title":"${secret}"`),
      null,
    );
    assert.deepEqual(await rows(), after);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
