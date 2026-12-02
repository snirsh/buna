import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fixture from "./lesson-homework-v2.fixture.json" with { type: "json" };
import { backupDatabase } from "./backup.ts";
import { mismatchedItemIds } from "./lesson-homework.ts";
import { readSnapshot, restoreSnapshot } from "./restore.ts";
import { Store } from "./store.ts";
import v1Fixture from "./lesson-homework.fixture.json" with { type: "json" };
import keysExample from "../scripts/lesson-homework-keys.example.json" with { type: "json" };
import { createApplication, type Config } from "./index.ts";
import {
  homeworkAttemptBatchWriteSchema,
  homeworkAttemptsSchema,
  homeworkAttemptWriteSchema,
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

test("an answer is graded in its exercise's shape, again on every read, and stored as correct, incorrect or unchecked", async () => {
  await withApp(
    async ({ store, call, owner, rows }) => {
      const answer = async (itemId: string, text: string) =>
        recorded((await call(attempts, owner, { itemId, answer: text })).body)
          .result;
      const words = itemOf("reorder_words");
      // Before plan 09 has exercises its items are short answers.
      assert.equal(await answer(words, "este pâinea caldă"), "almost");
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
