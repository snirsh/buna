import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import fixture from "./lesson-homework.fixture.json" with { type: "json" };
import example from "../scripts/lesson-homework-keys.example.json" with { type: "json" };
import { backupDatabase } from "./backup.ts";
import { readSnapshot, restoreSnapshot } from "./restore.ts";
import { createApplication, type Config } from "./index.ts";
import { homeworkItemBaseId } from "./lesson-homework.ts";
import { Store } from "./store.ts";
import {
  encodeFillAnswer,
  fillSeparator,
  markedCorrect,
} from "../src/homework-input.ts";
import {
  homeworkAttemptBatchWriteSchema,
  homeworkAttemptsSchema,
  homeworkAttemptWriteSchema,
  homeworkCatalogSchema,
  homeworkContentSchema,
  homeworkKeysFileSchema,
  type HomeworkItem,
} from "../src/lesson-homework.ts";

const content = homeworkContentSchema.parse(fixture);
const { keys } = homeworkKeysFileSchema.parse(example);
const acceptedText = keys.flatMap((key) => key.answers);
const script = fileURLToPath(
  new URL("../scripts/import-lesson-homework-keys.ts", import.meta.url),
);
const keyed = "hw:07:98b7f0a0a1";
const unkeyed = "hw:07:b0ffc025f5";
const hebrewKeyed = "hw:06b:6b1a772e39";

async function withStore<T>(path: string, run: (store: Store) => Promise<T>) {
  const store = await Store.open(path);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

function settings(path: string): Config {
  return {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: "owner@example.com",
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

/** A running app on its own database. `close` stops it and deletes the database. */
async function serve() {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-attempts-"));
  const config = settings(join(directory, "database"));
  const app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  const call = (
    path: string,
    cookie = "",
    payload?: unknown,
    origin = config.origin,
  ) =>
    fetch(config.origin + path, {
      method: payload === undefined ? "GET" : "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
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
  const rows = async () =>
    (
      await app.store.db.query(
        "SELECT user_email,item_id,answer,result FROM lesson_homework_attempts ORDER BY ts,seq",
      )
    ).rows;
  const latest = async (cookie: string) => {
    const response = await call("/api/lesson-homework/attempts", cookie);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const text = await response.text();
    return { text, ...homeworkAttemptsSchema.parse(JSON.parse(text)) };
  };
  const close = async () => {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  };
  return { app, call, claim, rows, latest, close };
}

test("answers are checked, saved append-only, and keys stay hidden until an attempt", async () => {
  const { app, call, claim, rows, latest, close } = await serve();
  const answer = (cookie: string, itemId: string, text: string) =>
    call("/api/lesson-homework/attempts", cookie, { itemId, answer: text });
  const leaks = (text: string) =>
    acceptedText.filter((accepted) => text.includes(accepted));
  try {
    await app.store.addLessonHomework(content);
    await app.store.addLessonHomeworkKeys(keys);

    assert.equal((await call("/api/lesson-homework/attempts")).status, 401);
    assert.equal((await answer("", keyed, "Zuzu")).status, 401);
    const owner = await claim("owner@example.com", "student");
    const teacher = await claim("teacher@example.com", "teacher");

    for (const cookie of [owner, teacher]) {
      const catalog = await call("/api/lesson-homework", cookie);
      const text = await catalog.text();
      assert.deepEqual(leaks(text), []);
      assert.doesNotMatch(text, /"(?:answers|accepted)"/);
      const flags = homeworkCatalogSchema
        .parse(JSON.parse(text))
        .plans.flatMap((plan) => plan.items)
        .filter((item) => item.hasKey)
        .map((item) => item.id)
        .sort();
      assert.deepEqual(flags, keys.map((key) => key.itemId).sort());
      const before = await latest(cookie);
      assert.deepEqual(before.attempts, []);
      assert.deepEqual(leaks(before.text), []);
    }

    for (const [payload, status] of [
      [{ itemId: keyed, answer: "" }, 400],
      [{ itemId: keyed, answer: "   " }, 400],
      [{ itemId: keyed, answer: "..." }, 400],
      [{ itemId: keyed, answer: "a".repeat(501) }, 400],
      [{ itemId: "07:98b7f0a0a1", answer: "Zuzu" }, 400],
      [{ itemId: keyed }, 400],
    ] as const) {
      const response = await call(
        "/api/lesson-homework/attempts",
        owner,
        payload,
      );
      assert.equal(response.status, status, JSON.stringify(payload));
    }
    const unknown = await answer(owner, "hw:07:0000000000", "Zuzu");
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), {
      error: "Unknown homework item.",
    });
    const foreign = await call(
      "/api/lesson-homework/attempts",
      owner,
      { itemId: keyed, answer: "Zuzu" },
      "http://elsewhere.example",
    );
    assert.equal(foreign.status, 403);

    const skipped = await answer(
      teacher,
      keyed,
      "Zuzu are o pălărie albastră.",
    );
    assert.equal(skipped.status, 200);
    const skippedText = await skipped.text();
    assert.deepEqual(JSON.parse(skippedText), { status: "teacher-skipped" });
    assert.deepEqual(leaks(skippedText), []);
    assert.deepEqual(await rows(), []);

    const wrong = homeworkAttemptWriteSchema.parse(
      await (await answer(owner, keyed, "Zuzu are o pălărie verde.")).json(),
    );
    assert.ok(wrong.status === "recorded");
    assert.equal(wrong.attempt.result, "wrong");
    assert.deepEqual(wrong.attempt.accepted, [
      "Zuzu are o pălărie albastră.",
      "Pălăria lui Zuzu este albastră.",
    ]);

    const right = homeworkAttemptWriteSchema.parse(
      await (
        await answer(owner, keyed, "  pălăria LUI zuzu este albastra!  ")
      ).json(),
    );
    assert.ok(right.status === "recorded");
    assert.equal(right.attempt.result, "correct");
    assert.equal(right.attempt.answer, "pălăria LUI zuzu este albastra!");

    const hebrew = homeworkAttemptWriteSchema.parse(
      await (
        await answer(owner, hebrewKeyed, "מָה צֶבַע הָאוֹטוֹבּוּס")
      ).json(),
    );
    assert.ok(hebrew.status === "recorded");
    assert.equal(hebrew.attempt.result, "correct");

    const free = await answer(owner, unkeyed, "Pălăria e albastră, cu flori.");
    const freeText = await free.text();
    const saved = homeworkAttemptWriteSchema.parse(JSON.parse(freeText));
    assert.ok(saved.status === "recorded");
    assert.equal(saved.attempt.result, "unchecked");
    assert.ok(!("accepted" in saved.attempt));
    assert.deepEqual(leaks(freeText), []);

    assert.deepEqual(await rows(), [
      {
        user_email: "owner@example.com",
        item_id: keyed,
        answer: "Zuzu are o pălărie verde.",
        result: "incorrect",
      },
      {
        user_email: "owner@example.com",
        item_id: keyed,
        answer: "pălăria LUI zuzu este albastra!",
        result: "correct",
      },
      {
        user_email: "owner@example.com",
        item_id: hebrewKeyed,
        answer: "מָה צֶבַע הָאוֹטוֹבּוּס",
        result: "correct",
      },
      {
        user_email: "owner@example.com",
        item_id: unkeyed,
        answer: "Pălăria e albastră, cu flori.",
        result: "unchecked",
      },
    ]);

    // Both people see Snir's latest answer per item and no other key.
    for (const cookie of [owner, teacher]) {
      const after = await latest(cookie);
      const byItem = new Map(
        after.attempts.map((entry) => [entry.itemId, entry]),
      );
      assert.deepEqual(
        [...byItem.keys()].sort(),
        [hebrewKeyed, keyed, unkeyed].sort(),
      );
      assert.equal(byItem.get(keyed)?.result, "correct");
      assert.equal(
        byItem.get(keyed)?.answer,
        "pălăria LUI zuzu este albastra!",
      );
      assert.equal(byItem.get(unkeyed)?.result, "unchecked");
      assert.ok(!("accepted" in (byItem.get(unkeyed) ?? {})));
      const neverTried = keys
        .filter((key) => !byItem.has(key.itemId))
        .flatMap((key) => key.answers);
      assert.ok(neverTried.length > 0);
      for (const hidden of neverTried) assert.ok(!after.text.includes(hidden));
    }
  } finally {
    await close();
  }
});

test("a batch saves a whole homework in one call, checks blanks and rewrites, and saves nothing when one entry is refused", async () => {
  const { app, call, claim, rows, latest, close } = await serve();
  const item = (position: number, body: string): HomeworkItem => ({
    id: homeworkItemBaseId("07", body),
    planKey: "07",
    position,
    body,
    style: "numbered",
    groupLabel: null,
    source: "booklet",
  });
  const spaced = item(10, "Zuzu ___ la ___.");
  const commas = item(11, "Pisica ___ o pălărie ___.");
  const slashed = item(12, "Autobuzul ___ dimineața și ___ seara.");
  const sentence = item(13, "Zuzu cumpără ___ de la ___.");
  const change = item(14, "Transformă la plural: Pisica are o pălărie.");
  const unkeyedFill = item(15, "Zuzu ___ cu autobuzul.");
  const syntheticKeys = [
    { itemId: spaced.id, answers: ["merge piață"] },
    { itemId: commas.id, answers: ["are, albastră"] },
    { itemId: slashed.id, answers: ["vine / pleacă"] },
    { itemId: sentence.id, answers: ["Zuzu cumpără mere de la piață!"] },
    { itemId: change.id, answers: ["Pisicile au pălării."] },
  ];
  const batch = (cookie: string, attempts: unknown, origin?: string) =>
    call("/api/lesson-homework/attempts/batch", cookie, { attempts }, origin);
  const recorded = async (response: Response) => {
    assert.equal(response.status, 200);
    const text = await response.text();
    const write = homeworkAttemptBatchWriteSchema.parse(JSON.parse(text));
    if (write.status !== "recorded") throw new Error("Not recorded.");
    return { text, attempts: write.attempts };
  };
  const results = (attempts: { itemId: string; result: string }[]) =>
    attempts.map((attempt) => [attempt.itemId, attempt.result]);
  try {
    await app.store.addLessonHomework(
      homeworkContentSchema.parse({
        plans: content.plans,
        items: [
          ...content.items,
          spaced,
          commas,
          slashed,
          sentence,
          change,
          unkeyedFill,
        ],
      }),
    );
    await app.store.addLessonHomeworkKeys([...keys, ...syntheticKeys]);
    const owner = await claim("owner@example.com", "student");
    const teacher = await claim("teacher@example.com", "teacher");
    const whole = [
      { itemId: spaced.id, answer: encodeFillAnswer(["Merge", "piata"]) },
      { itemId: commas.id, answer: encodeFillAnswer(["are", "ALBASTRA"]) },
      { itemId: slashed.id, answer: encodeFillAnswer(["vine", "pleacă"]) },
      { itemId: sentence.id, answer: encodeFillAnswer(["mere", "piață"]) },
      { itemId: change.id, answer: "pisicile au palarii" },
      { itemId: unkeyedFill.id, answer: encodeFillAnswer(["merge"]) },
      { itemId: keyed, answer: "Zuzu are o pălărie verde." },
    ];

    assert.equal((await batch("", whole)).status, 401);
    assert.equal(
      (await batch(owner, whole, "http://elsewhere.example")).status,
      403,
    );
    for (const refused of [
      [],
      [whole[0], { ...whole[0], answer: "merge" }],
      Array.from({ length: 201 }, (_, at) => ({
        itemId: `hw:07:${at.toString(16).padStart(10, "0")}`,
        answer: "Zuzu",
      })),
      [{ itemId: spaced.id, answer: fillSeparator }],
      [{ itemId: spaced.id, answer: ` ${fillSeparator} ` }, whole[1]],
    ])
      assert.equal(
        (await batch(owner, refused)).status,
        400,
        JSON.stringify(refused).slice(0, 80),
      );
    assert.equal(
      (
        await call("/api/lesson-homework/attempts", owner, {
          itemId: spaced.id,
          answer: fillSeparator,
        })
      ).status,
      400,
    );
    const unknown = await batch(owner, [
      ...whole,
      { itemId: "hw:07:0000000000", answer: "Zuzu" },
    ]);
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), {
      error: "Unknown homework item.",
    });
    const skipped = await batch(teacher, whole);
    assert.equal(skipped.status, 200);
    assert.deepEqual(await skipped.json(), { status: "teacher-skipped" });
    assert.deepEqual(await rows(), []);

    const saved = await recorded(await batch(owner, whole));
    assert.deepEqual(results(saved.attempts), [
      [spaced.id, "correct"],
      [commas.id, "correct"],
      [slashed.id, "correct"],
      [sentence.id, "correct"],
      [change.id, "correct"],
      [unkeyedFill.id, "unchecked"],
      [keyed, "wrong"],
    ]);
    assert.deepEqual(
      saved.attempts.map((attempt) => attempt.answer),
      whole.map((entry) => entry.answer),
    );
    assert.equal(new Set(saved.attempts.map((attempt) => attempt.ts)).size, 1);
    assert.equal(
      new Set(saved.attempts.map((attempt) => attempt.seq)).size,
      whole.length,
    );
    const keyOf = new Map(
      [...keys, ...syntheticKeys].map((key) => [key.itemId, key.answers]),
    );
    for (const attempt of saved.attempts)
      assert.deepEqual(
        "accepted" in attempt ? attempt.accepted : undefined,
        keyOf.get(attempt.itemId),
        attempt.itemId,
      );
    const untried = [hebrewKeyed, "hw:03:7c8669c1a6", "hw:07:e2f66451cb"]
      .flatMap((itemId) => keyOf.get(itemId) ?? [])
      .filter((hidden) => saved.text.includes(hidden));
    assert.deepEqual(untried, []);
    assert.deepEqual(
      await rows(),
      saved.attempts.map((attempt) => ({
        user_email: "owner@example.com",
        item_id: attempt.itemId,
        answer: attempt.answer,
        result: attempt.result === "wrong" ? "incorrect" : attempt.result,
      })),
    );

    const rewritten = await recorded(
      await batch(owner, [
        { itemId: change.id, answer: "Pisicile au o pălărie." },
      ]),
    );
    assert.deepEqual(results(rewritten.attempts), [[change.id, "wrong"]]);
    const emptied = homeworkAttemptWriteSchema.parse(
      await (
        await call("/api/lesson-homework/attempts", owner, {
          itemId: spaced.id,
          answer: encodeFillAnswer(["merge", "piață", ""]),
        })
      ).json(),
    );
    assert.ok(emptied.status === "recorded");
    assert.equal(emptied.attempt.result, "wrong");
    const plain = homeworkAttemptWriteSchema.parse(
      await (
        await call("/api/lesson-homework/attempts", owner, {
          itemId: spaced.id,
          answer: "Merge piață.",
        })
      ).json(),
    );
    assert.ok(plain.status === "recorded");
    assert.equal(plain.attempt.result, "correct");

    for (const cookie of [owner, teacher]) {
      const after = await latest(cookie);
      const byItem = new Map(
        after.attempts.map((attempt) => [attempt.itemId, attempt]),
      );
      assert.deepEqual(
        [...byItem.keys()].sort(),
        whole.map((entry) => entry.itemId).sort(),
      );
      assert.equal(byItem.get(spaced.id)?.answer, "Merge piață.");
      assert.equal(byItem.get(change.id)?.result, "wrong");
      assert.equal(byItem.get(commas.id)?.answer, whole[1]?.answer);
      for (const attempt of after.attempts)
        assert.deepEqual(
          "accepted" in attempt ? attempt.accepted : undefined,
          keyOf.get(attempt.itemId),
          attempt.itemId,
        );
      for (const itemId of [hebrewKeyed, "hw:03:7c8669c1a6"])
        for (const hidden of keyOf.get(itemId) ?? [])
          assert.ok(!after.text.includes(hidden), hidden);
    }

    const catalog = await call("/api/lesson-homework", owner);
    const catalogText = await catalog.text();
    assert.doesNotMatch(catalogText, /"(?:answers|accepted)"/);
    for (const answers of keyOf.values())
      for (const hidden of answers) assert.ok(!catalogText.includes(hidden));
    const catalogItems = homeworkCatalogSchema
      .parse(JSON.parse(catalogText))
      .plans.flatMap((plan) => plan.items);
    assert.deepEqual(
      catalogItems
        .filter((entry) => entry.hasKey)
        .map((entry) => entry.id)
        .sort(),
      [...keyOf.keys()].sort(),
    );
  } finally {
    await close();
  }
});

test("an almost or wrong answer is stored as incorrect, and every read grades it again", async () => {
  const { app, call, claim, rows, latest, close } = await serve();
  const answer = async (cookie: string, itemId: string, text: string) => {
    const write = homeworkAttemptWriteSchema.parse(
      await (
        await call("/api/lesson-homework/attempts", cookie, {
          itemId,
          answer: text,
        })
      ).json(),
    );
    if (write.status !== "recorded") throw new Error("Not recorded.");
    return write.attempt;
  };
  const table = "hw:03:7c8669c1a6";
  const translated = "hw:07:e2f66451cb";
  try {
    await app.store.addLessonHomework(content);
    await app.store.addLessonHomeworkKeys(keys);
    const owner = await claim("owner@example.com", "student");
    const teacher = await claim("teacher@example.com", "teacher");

    const almost = await answer(owner, keyed, "Zuzu are o palarie albastr");
    assert.equal(almost.result, "almost");
    assert.deepEqual("accepted" in almost && almost.accepted, [
      "Zuzu are o pălărie albastră.",
      "Pălăria lui Zuzu este albastră.",
    ]);
    const wrong = await answer(owner, hebrewKeyed, "מה צבע החתול");
    assert.equal(wrong.result, "wrong");
    assert.deepEqual(await rows(), [
      {
        user_email: "owner@example.com",
        item_id: keyed,
        answer: "Zuzu are o palarie albastr",
        result: "incorrect",
      },
      {
        user_email: "owner@example.com",
        item_id: hebrewKeyed,
        answer: "מה צבע החתול",
        result: "incorrect",
      },
    ]);

    // Rows saved by a stricter check, or before the item had a key, read as
    // today's grade of their answer.
    for (const [itemId, text, result] of [
      [translated, "Pisica Zuzu cumpara o palarie albastr", "incorrect"],
      [table, "palarii albastre", "unchecked"],
    ])
      await app.store.db.query(
        "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES ($1,$2,$3,$4,$5,$6)",
        [`old-${itemId}`, "owner@example.com", itemId, text, result, 1_000],
      );
    for (const cookie of [owner, teacher]) {
      const after = await latest(cookie);
      const byItem = new Map(
        after.attempts.map((attempt) => [attempt.itemId, attempt]),
      );
      assert.deepEqual(
        [...byItem.values()]
          .map((attempt) => [attempt.itemId, attempt.result])
          .sort(),
        [
          [hebrewKeyed, "wrong"],
          [keyed, "almost"],
          [table, "correct"],
          [translated, "almost"],
        ].sort(),
      );
      for (const attempt of after.attempts)
        assert.deepEqual(
          "accepted" in attempt ? attempt.accepted : undefined,
          keys.find((key) => key.itemId === attempt.itemId)?.answers,
        );
      const unattempted = keys.filter((key) => !byItem.has(key.itemId));
      assert.ok(unattempted.length > 0);
      for (const hidden of unattempted.flatMap((key) => key.answers))
        assert.ok(!after.text.includes(hidden), hidden);
    }
  } finally {
    await close();
  }
});

test("Mark as correct appends Snir's latest answer once, marked, and every read shows it marked", async () => {
  const { app, call, claim, rows, latest, close } = await serve();
  const mark = (cookie: string, payload: unknown, origin?: string) =>
    call("/api/lesson-homework/attempts/mark-correct", cookie, payload, origin);
  const recorded = async (response: Response) => {
    assert.equal(response.status, 200);
    const write = homeworkAttemptWriteSchema.parse(await response.json());
    if (write.status !== "recorded") throw new Error("Not recorded.");
    return write.attempt;
  };
  const answer = (cookie: string, itemId: string, text: string) =>
    call("/api/lesson-homework/attempts", cookie, { itemId, answer: text });
  const wrongText = "Zuzu are o pălărie verde.";
  try {
    await app.store.addLessonHomework(content);
    await app.store.addLessonHomeworkKeys(keys);
    const owner = await claim("owner@example.com", "student");
    const teacher = await claim("teacher@example.com", "teacher");

    assert.equal((await mark("", { itemId: keyed })).status, 401);
    for (const payload of [
      {},
      { itemId: "07:98b7f0a0a1" },
      { itemId: keyed, answer: "Zuzu" },
    ])
      assert.equal((await mark(owner, payload)).status, 400);
    const unknown = await mark(owner, { itemId: "hw:07:0000000000" });
    assert.equal(unknown.status, 404);
    const unchecked = await mark(owner, { itemId: keyed });
    assert.equal(unchecked.status, 409);
    assert.deepEqual(await unchecked.json(), {
      error: "Check an answer first.",
    });
    await recorded(await answer(owner, unkeyed, "Desenez o pălărie."));
    assert.equal((await mark(owner, { itemId: unkeyed })).status, 409);
    for (const typed of [
      `${markedCorrect}${wrongText}`,
      `Zuzu${markedCorrect}`,
    ])
      assert.equal((await answer(owner, keyed, typed)).status, 400);

    const wrong = await recorded(await answer(owner, keyed, wrongText));
    assert.equal(wrong.result, "wrong");
    assert.deepEqual(await (await mark(teacher, { itemId: keyed })).json(), {
      status: "teacher-skipped",
    });
    assert.equal(
      (await mark(owner, { itemId: keyed }, "http://elsewhere.example")).status,
      403,
    );
    assert.equal((await rows()).length, 2);

    const marked = await recorded(await mark(owner, { itemId: keyed }));
    assert.equal(marked.result, "marked");
    assert.equal(marked.answer, wrongText);
    assert.deepEqual("accepted" in marked && marked.accepted, [
      "Zuzu are o pălărie albastră.",
      "Pălăria lui Zuzu este albastră.",
    ]);
    assert.ok(marked.ts > wrong.ts || marked.seq > wrong.seq);
    assert.deepEqual((await rows()).at(-1), {
      user_email: "owner@example.com",
      item_id: keyed,
      answer: `${markedCorrect}${wrongText}`,
      result: "correct",
    });
    const again = await recorded(await mark(owner, { itemId: keyed }));
    assert.deepEqual(again, marked);
    assert.equal((await rows()).length, 3);

    for (const cookie of [owner, teacher]) {
      const after = await latest(cookie);
      assert.ok(!after.text.includes(markedCorrect));
      assert.deepEqual(
        after.attempts.find((attempt) => attempt.itemId === keyed),
        marked,
      );
    }

    const right = await recorded(
      await answer(owner, hebrewKeyed, "מה צבע האוטובוס"),
    );
    assert.equal(right.result, "correct");
    assert.deepEqual(
      await recorded(await mark(owner, { itemId: hebrewKeyed })),
      right,
    );
    assert.equal((await rows()).length, 4);

    // A new answer after the mark is graded as typed.
    await recorded(await answer(owner, keyed, "Zuzu are o pălărie roșie."));
    const byItem = new Map(
      (await latest(owner)).attempts.map((attempt) => [
        attempt.itemId,
        attempt,
      ]),
    );
    assert.equal(byItem.get(keyed)?.result, "wrong");
  } finally {
    await close();
  }
});

test("a backup holds keys and answers, and records them empty when the tables are missing", async () => {
  const directory = await mkdtemp(
    join(tmpdir(), "buna-homework-check-backup-"),
  );
  try {
    const output = await withStore(join(directory, "full"), async (store) => {
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      const student = await store.claim(
        await store.invite("owner@example.com", "student"),
        "long-enough-password",
        "Teacher",
      );
      await store.recordHomeworkAttempt(student, {
        itemId: unkeyed,
        answer: "Zuzu.",
      });
      return backupDatabase(store, join(directory, "backups"));
    });
    const snapshot = JSON.parse(await readFile(output, "utf8")) as {
      tables: Record<string, Record<string, unknown>[]>;
    };
    assert.deepEqual(
      snapshot.tables.lesson_homework_keys?.map((row) => row.item_id).sort(),
      keys.map((key) => key.itemId).sort(),
    );
    assert.deepEqual(
      snapshot.tables.lesson_homework_attempts?.map((row) => [
        row.item_id,
        row.answer,
        row.result,
        Number(row.seq),
      ]),
      [[unkeyed, "Zuzu.", "unchecked", 1]],
    );

    const bare = await withStore(join(directory, "bare"), async (store) => {
      await store.db.exec(
        "DROP TABLE lesson_homework_attempts; DROP TABLE lesson_homework_keys",
      );
      return backupDatabase(store, join(directory, "backups-bare"));
    });
    const empty = JSON.parse(await readFile(bare, "utf8")) as {
      tables: Record<string, unknown[]>;
    };
    assert.deepEqual(empty.tables.lesson_homework_keys, []);
    assert.deepEqual(empty.tables.lesson_homework_attempts, []);
    assert.equal(empty.tables.workspace?.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("answers saved in the same millisecond keep the order they were saved in", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-attempt-order-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      const student = await store.claim(
        await store.invite("owner@example.com", "student"),
        "long-enough-password",
        "Teacher",
      );
      const seqs: number[] = [];
      for (let at = 0; at < 10; at += 1) {
        const write = await store.recordHomeworkAttempt(
          student,
          { itemId: keyed, answer: `Zuzu ${at}` },
          1_000,
        );
        assert.equal(write.status, "recorded");
        if (write.status === "recorded") seqs.push(write.attempt.seq);
        const [latest] =
          await store.latestHomeworkAttempts("owner@example.com");
        assert.equal(latest?.answer, `Zuzu ${at}`);
        assert.equal(latest?.seq, seqs.at(-1));
      }
      assert.deepEqual(
        seqs,
        [...seqs].sort((a, b) => a - b),
      );
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a backup by a role that cannot read the answers skips and names that table", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "buna-keeper-backup-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      const student = await store.claim(
        await store.invite("owner@example.com", "student"),
        "long-enough-password",
        "Teacher",
      );
      await store.recordHomeworkAttempt(student, {
        itemId: unkeyed,
        answer: "Zuzu.",
      });
      await store.db.exec(`
        CREATE ROLE keeper;
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO keeper;
        REVOKE SELECT ON lesson_homework_attempts FROM keeper;
        SET ROLE keeper;
      `);
      const warnings: string[] = [];
      t.mock.method(process.stderr, "write", (text: string) => {
        warnings.push(text);
        return true;
      });
      const output = await backupDatabase(store, join(directory, "backups"));
      t.mock.restoreAll();
      const snapshot = JSON.parse(await readFile(output, "utf8")) as {
        skippedTables: string[];
        tables: Record<string, Record<string, unknown>[]>;
      };
      assert.deepEqual(snapshot.skippedTables, ["lesson_homework_attempts"]);
      assert.equal("lesson_homework_attempts" in snapshot.tables, false);
      assert.equal(snapshot.tables.lesson_homework_keys?.length, keys.length);
      assert.equal(snapshot.tables.users?.length, 1);
      assert.deepEqual(warnings, [
        "Skipped, this role cannot read: lesson_homework_attempts\n",
      ]);

      await store.db.exec(
        "RESET ROLE; REVOKE SELECT ON users FROM keeper; SET ROLE keeper",
      );
      await assert.rejects(
        backupDatabase(store, join(directory, "backups")),
        (error: { code?: string }) => error.code === "42501",
      );

      await store.db.exec(
        "RESET ROLE; GRANT SELECT ON users TO keeper; REVOKE SELECT ON lesson_homework_keys FROM keeper; SET ROLE keeper",
      );
      await assert.rejects(
        backupDatabase(store, join(directory, "backups")),
        (error: { code?: string }) => error.code === "42501",
      );
      await store.db.exec("RESET ROLE");
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a restore refuses a keeper backup unless --allow-partial, then warns that the answers are empty", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "buna-keeper-restore-"));
  const backups = join(directory, "backups");
  try {
    const [partialPath, fullPath] = await withStore(
      join(directory, "source"),
      async (store) => {
        await store.addLessonHomework(content);
        await store.addLessonHomeworkKeys(keys);
        const student = await store.claim(
          await store.invite("owner@example.com", "student"),
          "long-enough-password",
          "Teacher",
        );
        await store.recordHomeworkAttempt(student, {
          itemId: unkeyed,
          answer: "Zuzu.",
        });
        const full = await backupDatabase(store, backups);
        await store.db.exec(`
          CREATE ROLE keeper;
          GRANT SELECT ON ALL TABLES IN SCHEMA public TO keeper;
          REVOKE SELECT ON lesson_homework_attempts FROM keeper;
          SET ROLE keeper;
        `);
        t.mock.method(process.stderr, "write", () => true);
        const partial = await backupDatabase(store, join(backups, "keeper"));
        t.mock.restoreAll();
        await store.db.exec("RESET ROLE");
        return [partial, full] as const;
      },
    );
    const restoreScript = fileURLToPath(
      new URL("../scripts/import-backup.ts", import.meta.url),
    );
    const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: "" };
    delete env.VERCEL;
    delete env.VERCEL_ENV;
    delete env.NODE_ENV;
    const run = (args: string[]) =>
      promisify(execFile)(process.execPath, [restoreScript, ...args], {
        env,
      }).catch((failed: { stderr: string; code: number }) => failed);

    const refused = (await run([partialPath])) as {
      stderr: string;
      code: number;
    };
    assert.equal(refused.code, 1);
    assert.match(refused.stderr, /left out: lesson_homework_attempts\./u);
    assert.match(refused.stderr, /--allow-partial/u);
    const allowed = (await run(["--allow-partial", partialPath])) as {
      stderr: string;
      code: number;
    };
    assert.equal(allowed.code, 1);
    assert.match(allowed.stderr, /requires an explicit remote DATABASE_URL/u);
    assert.doesNotMatch(allowed.stderr, /left out/u);

    const partial = await readFile(partialPath, "utf8");
    const full = await readFile(fullPath, "utf8");
    assert.throws(
      () => readSnapshot(partial, false),
      /left out: lesson_homework_attempts\./u,
    );
    const answers = (store: Store) =>
      store.db.query("SELECT item_id FROM lesson_homework_attempts");
    await withStore(join(directory, "partial-destination"), async (store) => {
      const warnings: string[] = [];
      t.mock.method(process.stderr, "write", (text: string) => {
        warnings.push(text);
        return true;
      });
      await restoreSnapshot(store, readSnapshot(partial, true));
      t.mock.restoreAll();
      assert.deepEqual(warnings, [
        "Restored without: lesson_homework_attempts. Those tables are empty.\n",
      ]);
      assert.equal((await answers(store)).rows.length, 0);
      assert.equal(
        (await store.db.query("SELECT item_id FROM lesson_homework_keys")).rows
          .length,
        keys.length,
      );
    });
    await withStore(join(directory, "full-destination"), async (store) => {
      const warnings: string[] = [];
      t.mock.method(process.stderr, "write", (text: string) => {
        warnings.push(text);
        return true;
      });
      await restoreSnapshot(store, readSnapshot(full, false));
      t.mock.restoreAll();
      assert.deepEqual(warnings, []);
      assert.deepEqual((await answers(store)).rows, [{ item_id: unkeyed }]);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the key import previews, backs up and inserts, and refuses conflicts, unknown ids and bad files by id", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-keys-"));
  const databasePath = join(directory, "database");
  const backups = join(directory, "backups");
  const file = join(directory, "keys.json");
  const secret = "Zuzu ascunde o pălărie verde.";
  const write = async (name: string, value: unknown) => {
    const path = join(directory, name);
    await writeFile(
      path,
      typeof value === "string" ? value : JSON.stringify(value),
    );
    return path;
  };
  await writeFile(file, JSON.stringify({ keys }));
  const run = async (args: string[] = [], env: NodeJS.ProcessEnv = {}) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          BUNA_KEEPER_DATABASE_URL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          BACKUP_DIRECTORY: backups,
          LESSON_HOMEWORK_KEYS_PATH: "",
          ...env,
        },
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const stored = () =>
    withStore(
      databasePath,
      async (store) =>
        (
          await store.db.query(
            "SELECT item_id,answers,source FROM lesson_homework_keys ORDER BY item_id",
          )
        ).rows,
    );
  const refusesById = async (path: string, id: string | null) => {
    for (const args of [[path], ["--apply", path]]) {
      const refused = await run(args);
      assert.equal(refused.exitCode, 1, args.join(" "));
      assert.equal(refused.stdout, "");
      if (id) assert.ok(refused.stderr.includes(id), refused.stderr);
      assert.ok(!refused.stderr.includes(secret), refused.stderr);
      for (const accepted of acceptedText)
        assert.ok(!refused.stderr.includes(accepted), refused.stderr);
    }
  };
  try {
    const early = await run([file]);
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /does not exist yet\. Deploy the app first/);
    await withStore(databasePath, (store) => store.addLessonHomework(content));

    assert.match((await run(["--force", file])).stderr, /Usage:/);
    assert.match((await run(["--apply", "--dry-run", file])).stderr, /Usage:/);
    const missing = await run(["--file", join(directory, "none.json")]);
    assert.match(missing.stderr, /No lesson homework keys at/);

    const preview = await run(["--dry-run", "--file", file]);
    assert.equal(preview.exitCode, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout), {
      mode: "dry-run",
      target: `local ${databasePath}`,
      file,
      deletes: 0,
      updates: 0,
      keys: {
        inFile: 9,
        wouldInsert: 9,
        unchanged: 0,
        conflicts: 0,
        unknownItems: 0,
      },
    });
    assert.deepEqual(await stored(), []);

    const applied = await run(["--apply"], { LESSON_HOMEWORK_KEYS_PATH: file });
    assert.equal(applied.exitCode, 0, applied.stderr);
    const report = JSON.parse(applied.stdout);
    assert.equal(report.mode, "applied");
    assert.deepEqual(report.keys, {
      inFile: 9,
      inserted: 9,
      unchanged: 0,
      conflicts: 0,
      unknownItems: 0,
    });
    assert.ok(report.backup?.startsWith(backups), report.backup);
    assert.equal((await readdir(backups)).length, 1);
    for (const accepted of acceptedText)
      assert.ok(!applied.stdout.includes(accepted));
    const after = await stored();
    assert.deepEqual(
      after,
      [...keys]
        .sort((a, b) => (a.itemId < b.itemId ? -1 : 1))
        .map((key) => ({
          item_id: key.itemId,
          answers: JSON.stringify(key.answers),
          source: "book",
        })),
    );

    const again = JSON.parse((await run(["--apply", file])).stdout);
    assert.deepEqual(again.keys, {
      inFile: 9,
      inserted: 0,
      unchanged: 9,
      conflicts: 0,
      unknownItems: 0,
    });
    assert.equal(again.backup, null);

    const [first] = keys;
    if (!first) throw new Error("Example keys missing.");
    await refusesById(
      await write("conflict.json", {
        keys: keys.map((key) =>
          key.itemId === first.itemId ? { ...key, answers: [secret] } : key,
        ),
      }),
      first.itemId,
    );
    await refusesById(
      await write("unknown.json", {
        keys: [{ itemId: "hw:07:0000000000", answers: [secret] }],
      }),
      "hw:07:0000000000",
    );
    await refusesById(
      await write("twice.json", {
        keys: [
          { itemId: "hw:07:b0ffc025f5", answers: [secret] },
          { itemId: "hw:07:b0ffc025f5", answers: [secret] },
        ],
      }),
      "hw:07:b0ffc025f5",
    );
    await refusesById(
      await write("empty.json", {
        keys: [{ itemId: "hw:07:b0ffc025f5", answers: [] }],
      }),
      "hw:07:b0ffc025f5",
    );
    await refusesById(
      await write("blank.json", {
        keys: [{ itemId: "hw:07:b0ffc025f5", answers: [secret, "  "] }],
      }),
      "hw:07:b0ffc025f5",
    );
    await refusesById(
      await write("extra-field.json", {
        keys: [{ itemId: "hw:07:b0ffc025f5", answers: ["da"], [secret]: 1 }],
      }),
      "hw:07:b0ffc025f5",
    );
    await refusesById(
      await write("extra-top.json", { keys: [], [secret]: [] }),
      null,
    );
    await refusesById(
      await write(
        "broken.json",
        `{"keys":[{"itemId":"hw:07:b0ffc025f5","answers":["${secret}"`,
      ),
      null,
    );
    assert.deepEqual(await stored(), after);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
