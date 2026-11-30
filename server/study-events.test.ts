import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { createApplication, type Config } from "./index.ts";
import { Store, type StudyAttempt } from "./store.ts";
import { backupDatabase } from "./backup.ts";

const password = "long-enough-password";
function attempt(overrides: Partial<StudyAttempt> = {}): StudyAttempt {
  return {
    id: randomUUID(),
    wordId: "w-test-1",
    exerciseType: "type",
    correct: true,
    rating: "easy",
    slip: "none",
    ...overrides,
  };
}
async function rows(store: Store, sql: string) {
  return (await store.db.query(sql)).rows;
}
async function count(store: Store, table: "study_events" | "study_days") {
  return z
    .object({ n: z.coerce.number() })
    .parse((await rows(store, `SELECT count(*) AS n FROM ${table}`))[0]).n;
}
async function openStore() {
  const dir = await mkdtemp(join(tmpdir(), "buna-study-"));
  const path = join(dir, "buna.sqlite");
  const store = await Store.open(path);
  const student = await store.claim(
    await store.invite("student@example.com", "student"),
    password,
    "Teacher",
  );
  const teacher = await store.claim(
    await store.invite("teacher@example.com", "teacher"),
    password,
    "Teacher",
  );
  return {
    dir,
    path,
    store,
    student,
    teacher,
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
function settings(path: string): Config {
  return {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: "student@example.com",
    teacherEmail: "teacher@example.com",
    teacherName: "Teacher",
    vacationsCalendarTitle: null,
    googleClientId: "",
    googleClientSecret: "",
    encryptionKey: randomBytes(32).toString("base64"),
    databasePath: path,
    databaseUrl: null,
    vercel: false,
    port: 0,
    production: false,
  };
}
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "buna-study-http-"));
  const config = settings(join(dir, "buna.sqlite")),
    app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  async function post(data: unknown, cookie = "") {
    return fetch(config.origin + "/api/study/events", {
      method: "POST",
      redirect: "manual",
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify(data),
    });
  }
  async function claim(email: string, role: "student" | "teacher") {
    const response = await fetch(config.origin + "/api/claim", {
      method: "POST",
      headers: { Origin: config.origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        token: await app.store.invite(email, role),
        password,
      }),
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  }
  return {
    store: app.store,
    post,
    claim,
    async close() {
      await new Promise<void>((resolve, reject) =>
        app.server.close((error) => (error ? reject(error) : resolve())),
      );
      await app.store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test("Store.open creates the study tables, and reopening the same path keeps their rows", async () => {
  const f = await openStore();
  let reopened: Store | undefined;
  try {
    assert.deepEqual(
      await rows(
        f.store,
        "SELECT to_regclass('study_events')::text AS events,to_regclass('study_days')::text AS days",
      ),
      [{ events: "study_events", days: "study_days" }],
    );
    const recorded = attempt();
    await f.store.recordStudyAttempt(f.student, recorded, 1000);
    await f.store.upsertStudyDay(f.student, {
      date: "2026-11-29",
      xp: 10,
      wordsDone: 2,
    });
    await f.store.close();
    reopened = await Store.open(f.path);
    assert.deepEqual(await reopened.studyAttempts("student@example.com"), [
      { ...recorded, ts: 1000 },
    ]);
    assert.equal(await count(reopened, "study_days"), 1);
  } finally {
    await reopened?.close();
    await f.close();
  }
});

test("a student attempt is recorded with every field, and a retry with the same id is a duplicate that leaves one row", async () => {
  const f = await openStore();
  try {
    const first = attempt({
      wordId: "w-test-2",
      exerciseType: "sentence",
      correct: false,
      rating: "difficult",
      slip: "accent",
      lessonKey: "lesson-test-1",
    });
    assert.deepEqual(await f.store.recordStudyAttempt(f.student, first, 1000), {
      status: "recorded",
    });
    assert.deepEqual(
      await f.store.recordStudyAttempt(
        f.student,
        { ...first, correct: true, rating: "easy", slip: "none" },
        2000,
      ),
      { status: "duplicate" },
    );
    assert.deepEqual(await f.store.studyAttempts("student@example.com"), [
      { ...first, ts: 1000 },
    ]);
    assert.equal(await count(f.store, "study_events"), 1);
  } finally {
    await f.close();
  }
});

test("a teacher's attempt, reset and study day are each skipped and write no row", async () => {
  const f = await openStore();
  try {
    const skipped = { status: "teacher-skipped" };
    assert.deepEqual(
      await f.store.recordStudyAttempt(f.teacher, attempt()),
      skipped,
    );
    assert.deepEqual(
      await f.store.resetStudyProgress(f.teacher, randomUUID()),
      skipped,
    );
    assert.deepEqual(
      await f.store.upsertStudyDay(f.teacher, {
        date: "2026-11-29",
        xp: 10,
        wordsDone: 2,
      }),
      skipped,
    );
    assert.equal(await count(f.store, "study_events"), 0);
    assert.equal(await count(f.store, "study_days"), 0);
  } finally {
    await f.close();
  }
});

test("a reset is an appended marker that hides earlier attempts without changing or deleting them", async () => {
  const f = await openStore();
  try {
    const early = attempt({ wordId: "w-test-1" }),
      earlier = attempt({
        wordId: "w-test-2",
        correct: false,
        rating: "forgot",
      }),
      late = attempt({ wordId: "w-test-1", lessonKey: "lesson-test-1" }),
      reset = randomUUID();
    await f.store.recordStudyAttempt(f.student, early, 1000);
    await f.store.recordStudyAttempt(f.student, earlier, 2000);
    assert.deepEqual(await f.store.resetStudyProgress(f.student, reset, 3000), {
      status: "recorded",
    });
    assert.deepEqual(await f.store.resetStudyProgress(f.student, reset, 3500), {
      status: "duplicate",
    });
    await f.store.recordStudyAttempt(f.student, late, 4000);
    assert.deepEqual(await f.store.studyAttempts("student@example.com"), [
      { ...late, ts: 4000 },
    ]);
    assert.deepEqual(
      await rows(
        f.store,
        "SELECT id,word_id,ts::text,correct,rating,reset_at::text FROM study_events ORDER BY ts",
      ),
      [
        {
          id: early.id,
          word_id: "w-test-1",
          ts: "1000",
          correct: 1,
          rating: "easy",
          reset_at: null,
        },
        {
          id: earlier.id,
          word_id: "w-test-2",
          ts: "2000",
          correct: 0,
          rating: "forgot",
          reset_at: null,
        },
        {
          id: reset,
          word_id: null,
          ts: "3000",
          correct: null,
          rating: null,
          reset_at: "3000",
        },
        {
          id: late.id,
          word_id: "w-test-1",
          ts: "4000",
          correct: 1,
          rating: "easy",
          reset_at: null,
        },
      ],
    );
    await f.store.resetStudyProgress(f.student, randomUUID(), 5000);
    assert.deepEqual(await f.store.studyAttempts("student@example.com"), []);
    assert.equal(await count(f.store, "study_events"), 5);
  } finally {
    await f.close();
  }
});

test("the database rejects a reset marker that also carries attempt fields", async () => {
  const f = await openStore();
  try {
    await assert.rejects(
      f.store.db.query(
        "INSERT INTO study_events(id,user_email,ts,reset_at,word_id) VALUES($1,$2,$3,$3,$4)",
        [randomUUID(), "student@example.com", 1000, "w-test-1"],
      ),
      { code: "23514" },
    );
    assert.equal(await count(f.store, "study_events"), 0);
  } finally {
    await f.close();
  }
});

test("a study day defaults to a 30 minute goal, and upserts replace its totals while keeping the stored goal", async () => {
  const f = await openStore();
  try {
    const day = () =>
      rows(
        f.store,
        "SELECT date,xp,words_done,goal_minutes FROM study_days ORDER BY date",
      );
    const recorded = { status: "recorded" };
    assert.deepEqual(
      await f.store.upsertStudyDay(f.student, {
        date: "2026-11-29",
        xp: 10,
        wordsDone: 2,
      }),
      recorded,
    );
    assert.deepEqual(await day(), [
      { date: "2026-11-29", xp: 10, words_done: 2, goal_minutes: 30 },
    ]);
    await f.store.upsertStudyDay(f.student, {
      date: "2026-11-29",
      xp: 25,
      wordsDone: 5,
    });
    assert.deepEqual(await day(), [
      { date: "2026-11-29", xp: 25, words_done: 5, goal_minutes: 30 },
    ]);
    await f.store.upsertStudyDay(f.student, {
      date: "2026-11-29",
      xp: 25,
      wordsDone: 5,
      goalMinutes: 45,
    });
    await f.store.upsertStudyDay(f.student, {
      date: "2026-11-29",
      xp: 30,
      wordsDone: 6,
    });
    assert.deepEqual(
      await f.store.upsertStudyDay(f.student, {
        date: "2026-11-30",
        xp: 0,
        wordsDone: 0,
        goalMinutes: 20,
      }),
      recorded,
    );
    assert.deepEqual(await day(), [
      { date: "2026-11-29", xp: 30, words_done: 6, goal_minutes: 45 },
      { date: "2026-11-30", xp: 0, words_done: 0, goal_minutes: 20 },
    ]);
  } finally {
    await f.close();
  }
});

test("a backup includes the study events and study days", async () => {
  const f = await openStore();
  try {
    const recorded = attempt(),
      reset = randomUUID();
    await f.store.recordStudyAttempt(f.student, recorded, 1000);
    await f.store.resetStudyProgress(f.student, reset, 2000);
    await f.store.upsertStudyDay(f.student, {
      date: "2026-11-29",
      xp: 10,
      wordsDone: 2,
    });
    const file = await backupDatabase(f.store, join(f.dir, "backups"));
    const { tables } = z
      .object({
        tables: z.object({
          study_events: z.array(
            z.object({ id: z.string(), user_email: z.string() }),
          ),
          study_days: z.array(z.record(z.string(), z.unknown())),
        }),
      })
      .parse(JSON.parse(await readFile(file, "utf8")));
    assert.deepEqual(
      tables.study_events.map(({ id, user_email }) => ({ id, user_email })),
      [
        { id: recorded.id, user_email: "student@example.com" },
        { id: reset, user_email: "student@example.com" },
      ],
    );
    assert.deepEqual(tables.study_days, [
      {
        user_email: "student@example.com",
        date: "2026-11-29",
        xp: 10,
        goal_minutes: 30,
        words_done: 2,
      },
    ]);
  } finally {
    await f.close();
  }
});

test("a read-only backup of a database without the study tables records them empty", async () => {
  const f = await openStore();
  try {
    await f.store.db.exec("DROP TABLE study_events; DROP TABLE study_days;");
    const file = await backupDatabase(f.store, join(f.dir, "backups"));
    const { tables } = z
      .object({
        tables: z.object({
          study_events: z.array(z.unknown()),
          study_days: z.array(z.unknown()),
          users: z.array(z.unknown()).min(1),
        }),
      })
      .parse(JSON.parse(await readFile(file, "utf8")));
    assert.deepEqual(tables.study_events, []);
    assert.deepEqual(tables.study_days, []);
  } finally {
    await f.close();
  }
});

test("POST /api/study/events records a student's attempt and reset", async () => {
  const f = await fixture();
  try {
    const cookie = await f.claim("student@example.com", "student");
    const recorded = attempt({ lessonKey: "lesson-test-1" }),
      before = Date.now();
    const response = await f.post({ kind: "attempt", ...recorded }, cookie);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "recorded" });
    const [stored, ...rest] = await f.store.studyAttempts(
      "student@example.com",
    );
    assert.ok(stored && stored.ts >= before && stored.ts <= Date.now());
    assert.deepEqual([stored, ...rest], [{ ...recorded, ts: stored.ts }]);
    const reset = await f.post({ kind: "reset", id: randomUUID() }, cookie);
    assert.equal(reset.status, 200);
    assert.deepEqual(await reset.json(), { status: "recorded" });
    assert.equal(await count(f.store, "study_events"), 2);
  } finally {
    await f.close();
  }
});

test("POST /api/study/events answers a teacher with teacher-skipped and writes nothing", async () => {
  const f = await fixture();
  try {
    const cookie = await f.claim("teacher@example.com", "teacher");
    for (const event of [
      { kind: "attempt", ...attempt() },
      { kind: "reset", id: randomUUID() },
    ]) {
      const response = await f.post(event, cookie);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: "teacher-skipped" });
    }
    assert.equal(await count(f.store, "study_events"), 0);
    assert.equal(await count(f.store, "study_days"), 0);
  } finally {
    await f.close();
  }
});

test("POST /api/study/events records tap practice choice and match attempts for the student and skips them for the teacher", async () => {
  const f = await fixture();
  try {
    const teacher = await f.claim("teacher@example.com", "teacher");
    const student = await f.claim("student@example.com", "student");
    const choice = attempt({ exerciseType: "choice" }),
      match = attempt({
        exerciseType: "match",
        correct: false,
        rating: "difficult",
      });
    for (const recorded of [choice, match]) {
      const skipped = await f.post({ kind: "attempt", ...recorded }, teacher);
      assert.deepEqual(await skipped.json(), { status: "teacher-skipped" });
      const response = await f.post({ kind: "attempt", ...recorded }, student);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: "recorded" });
    }
    // Both may land in one millisecond, where the store orders by random id.
    assert.deepEqual(
      (await f.store.studyAttempts("student@example.com"))
        .map(({ ts: _ts, ...stored }) => stored)
        .sort((a, b) => a.exerciseType.localeCompare(b.exerciseType)),
      [choice, match],
    );
    assert.equal(await count(f.store, "study_events"), 2);
  } finally {
    await f.close();
  }
});

test("POST /api/study/events refuses an unauthenticated call with 401 and an invalid event with 400, writing nothing", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.post({ kind: "attempt", ...attempt() })).status, 401);
    const cookie = await f.claim("student@example.com", "student");
    const invalid = await f.post(
      { kind: "attempt", ...attempt(), rating: "unknown" },
      cookie,
    );
    assert.equal(invalid.status, 400);
    assert.equal(await count(f.store, "study_events"), 0);
  } finally {
    await f.close();
  }
});
