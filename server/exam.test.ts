import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import fixture from "./exam-items.fixture.json" with { type: "json" };
import {
  examDrillSchema,
  examItemSchema,
  examItemToRow,
  type ExamItem,
} from "../src/exam.ts";
import { createApplication, type Config } from "./index.ts";
import { grammarSetItems } from "./grammar-sets.ts";
import { Store } from "./store.ts";

const items = examItemSchema.array().parse(fixture);

function builtin<T extends ExamItem["itemType"]>(itemType: T) {
  const found = grammarSetItems.find(
    (item): item is Extract<ExamItem, { itemType: T }> =>
      item.itemType === itemType,
  );
  assert.ok(found, `no built-in ${itemType}`);
  return found;
}

async function store() {
  const directory = await mkdtemp(join(tmpdir(), "buna-exam-"));
  const opened = await Store.open(join(directory, "database"));
  return {
    directory,
    store: opened,
    async close() {
      await opened.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test("Store.open creates empty exam tables", async () => {
  const f = await store();
  try {
    assert.deepEqual(await f.store.examItems(), []);
    assert.deepEqual(await f.store.missedExamItemIds("snir@example.com"), []);
  } finally {
    await f.close();
  }
});

test("import inserts missing ids, reports rows that differ, and never updates or deletes", async () => {
  const f = await store();
  try {
    assert.deepEqual(await f.store.compareExamItems(items), {
      inserted: items.length,
      unchanged: 0,
      differed: [],
    });
    assert.equal((await f.store.examItems()).length, 0);
    assert.deepEqual(await f.store.addExamItems(items), {
      inserted: items.length,
      unchanged: 0,
      differed: [],
    });
    assert.equal((await f.store.examItems()).length, items.length);
    assert.deepEqual(await f.store.addExamItems(items), {
      inserted: 0,
      unchanged: items.length,
      differed: [],
    });
    const [first, ...rest] = items;
    assert.ok(first);
    const edited = { ...first, version: first.version + 1 };
    const added: ExamItem = {
      ...items[2]!,
      id: "fixture-lang-b-2",
      groupId: "fixture-lang-b-2",
    };
    const report = await f.store.addExamItems([edited, added, ...rest]);
    assert.deepEqual(report, {
      inserted: 1,
      unchanged: rest.length,
      differed: [first.id],
    });
    const stored = await f.store.examItems();
    assert.equal(stored.length, items.length + 1);
    assert.equal(stored.find((item) => item.id === first.id)?.version, 1);
    assert.ok(stored.some((item) => item.id === added.id));
    assert.deepEqual(await f.store.addExamItems([added]), {
      inserted: 0,
      unchanged: 1,
      differed: [],
    });
    assert.equal((await f.store.examItems()).length, items.length + 1);
  } finally {
    await f.close();
  }
});

test("import refuses a batch that breaks a stored group and writes none of it", async () => {
  const f = await store();
  try {
    await f.store.addExamItems(items);
    const host = items.find((item) => item.id === "fixture-lang-a-1");
    const cloze = items.find((item) => item.id === "fixture-lang-c-1");
    if (!host || host.itemType !== "mc" || !cloze) throw new Error("missing fixture");
    const clash: ExamItem = { ...host, id: "fixture-lang-a-extra", position: 0 };
    const elsewhere: ExamItem = {
      ...cloze,
      id: "fixture-lang-c-extra",
      groupId: "fixture-lang-c-extra",
    };
    const edited: ExamItem = { ...host, version: host.version + 1 };
    await assert.rejects(
      () => f.store.compareExamItems([clash]),
      /fixture-lang-a-extra: Position 0 is repeated in group fixture-lang-a/,
    );
    await assert.rejects(
      () => f.store.addExamItems([edited, clash, elsewhere]),
      /Nothing was written/,
    );
    const stored = await f.store.examItems();
    assert.equal(stored.length, items.length);
    assert.equal(stored.find((item) => item.id === host.id)?.version, 1);
    assert.equal(
      stored.some((item) => item.id === elsewhere.id || item.id === clash.id),
      false,
    );
    const otherPassage: ExamItem = {
      ...host,
      id: "fixture-lang-a-extra",
      position: 2,
      payload: { ...host.payload, passage: "Alt text inventat pentru teste." },
    };
    await assert.rejects(
      () => f.store.addExamItems([otherPassage]),
      /must share one passage/,
    );
    const fitting: ExamItem = { ...host, id: "fixture-lang-a-extra", position: 2 };
    assert.deepEqual(await f.store.addExamItems([fitting]), {
      inserted: 1,
      unchanged: 0,
      differed: [],
    });
    assert.equal((await f.store.examItems()).length, items.length + 1);
  } finally {
    await f.close();
  }
});

test("a missed drill stays missed until a later attempt scores the point", async () => {
  const f = await store();
  try {
    await f.store.addExamItems(items);
    const email = "snir@example.com";
    const bracket = "fixture-lang-b-1";
    const close = await f.store.recordExamAttempt({
      email,
      itemId: bracket,
      answer: "a baut",
      seconds: 4,
      strict: false,
    });
    assert.equal(close.verdict, "close");
    assert.equal(close.slip, "accents");
    assert.deepEqual(await f.store.missedExamItemIds(email), [bracket]);
    const drills = await f.store.examDrills(email);
    assert.equal(
      JSON.stringify(drills).includes("answerKey"),
      false,
    );
    assert.equal(JSON.stringify(drills).includes("a băut"), false);
    const fixed = await f.store.recordExamAttempt({
      email,
      itemId: bracket,
      answer: "a băut",
      seconds: 6,
      strict: false,
    });
    assert.equal(fixed.verdict, "correct");
    assert.deepEqual(await f.store.missedExamItemIds(email), []);
    await assert.rejects(
      f.store.recordExamAttempt({
        email,
        itemId: "missing-item",
        answer: "A",
        seconds: 1,
        strict: false,
      }),
      /no longer available/,
    );
  } finally {
    await f.close();
  }
});

test("built-in grammar sets drill on an empty database with their English hint and no keys", async () => {
  const f = await store();
  try {
    const drills = await f.store.examDrills("snir@example.com");
    assert.deepEqual(
      drills.items.map((item) => item.id).sort(),
      grammarSetItems.map((item) => item.id).sort(),
    );
    assert.equal(JSON.stringify(drills).includes("answerKey"), false);
    for (const wanted of [builtin("word_bank"), builtin("bracket_form")]) {
      assert.ok(wanted.payload.english);
      const listed = drills.items.find((item) => item.id === wanted.id);
      assert.ok(listed?.itemType === wanted.itemType);
      assert.equal(listed.payload.english, wanted.payload.english);
    }
    assert.deepEqual(await f.store.examItems(), []);
  } finally {
    await f.close();
  }
});

test("a built-in answer is graded, saved under its id, and stays missed until answered right", async () => {
  const f = await store();
  try {
    const email = "snir@example.com";
    const bank = builtin("word_bank");
    const bracket = builtin("bracket_form");
    const answer = (itemId: string, text: string) =>
      f.store.recordExamAttempt({
        email,
        itemId,
        answer: text,
        seconds: 3,
        strict: false,
      });
    const right = await answer(bracket.id, bracket.answerKey.accept[0]);
    assert.equal(right.verdict, "correct");
    assert.equal(right.missed, false);
    const distractor = bank.payload.bank.find(
      (word) => !bank.answerKey.accept.includes(word),
    );
    assert.ok(distractor);
    const wrong = await answer(bank.id, distractor);
    assert.equal(wrong.verdict, "incorrect");
    assert.deepEqual(await f.store.missedExamItemIds(email), [bank.id]);
    assert.deepEqual((await f.store.examDrills(email)).missedIds, [bank.id]);
    const fixed = await answer(bank.id, bank.answerKey.accept[0]);
    assert.equal(fixed.verdict, "correct");
    assert.deepEqual(await f.store.missedExamItemIds(email), []);
    const saved = await f.store.db
      .prepare("SELECT item_id, answer, score FROM exam_attempts WHERE user_email=?")
      .all(email);
    assert.deepEqual(
      saved.map((row) => Object.values(row as object).join(" ")).sort(),
      [
        `${bracket.id} ${bracket.answerKey.accept[0]} 0.4`,
        `${bank.id} ${distractor} 0`,
        `${bank.id} ${bank.answerKey.accept[0]} 0.4`,
      ].sort(),
    );
    assert.deepEqual(await f.store.examItems(), []);
  } finally {
    await f.close();
  }
});

test("a missed attempt on a built-in id that no longer exists is not listed as missed", async () => {
  const f = await store();
  try {
    const email = "snir@example.com";
    await f.store.db
      .prepare(
        "INSERT INTO exam_attempts(id,user_email,item_id,mock_id,answer,score,seconds,strict,attempted_at) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run("retired", email, "builtin-retired-01-x", null, "x", "0", 1, 0, Date.now());
    assert.deepEqual(await f.store.missedExamItemIds(email), []);
  } finally {
    await f.close();
  }
});

test("a stored row with a built-in id wins over the built-in for listing, grading and Missed", async () => {
  const f = await store();
  try {
    const email = "snir@example.com";
    const taken = builtin("bracket_form");
    const imported = items.find((entry) => entry.itemType === "bracket_form");
    assert.ok(imported?.itemType === "bracket_form");
    const [right] = imported.answerKey.accept;
    assert.ok(right && !taken.answerKey.accept.includes(right));
    const row = examItemToRow({ ...imported, id: taken.id, groupId: taken.id });
    await f.store.db
      .prepare(
        "INSERT INTO exam_items(id,group_id,position,skill,part,item_type,topic,grammar_point,payload,answer_key,points,source,teacher_checked,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(...Object.values(row));

    const listed = (await f.store.examDrills(email)).items.filter(
      (item) => item.id === taken.id,
    );
    assert.equal(listed.length, 1);
    assert.deepEqual(listed[0]?.payload, imported.payload);

    const answer = (text: string) =>
      f.store.recordExamAttempt({
        email,
        itemId: taken.id,
        answer: text,
        seconds: 2,
        strict: false,
      });
    const builtinAnswer = await answer(taken.answerKey.accept[0]);
    assert.equal(builtinAnswer.verdict, "incorrect");
    assert.deepEqual(await f.store.missedExamItemIds(email), [taken.id]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal((await answer(right)).verdict, "correct");
    assert.deepEqual(await f.store.missedExamItemIds(email), []);
  } finally {
    await f.close();
  }
});

test("an import that uses a builtin- id is refused and writes nothing", async () => {
  const f = await store();
  try {
    const bank = builtin("word_bank");
    const later: ExamItem = {
      ...items[0]!,
      id: "builtin-not-yet-01-x",
      groupId: "builtin-not-yet-01-x",
    };
    await assert.rejects(
      () => f.store.addExamItems([...items, bank]),
      new RegExp(`Nothing was written.*${bank.id}: The builtin- prefix`),
    );
    await assert.rejects(
      () => f.store.compareExamItems([later]),
      /builtin-not-yet-01-x: The builtin- prefix/,
    );
    assert.deepEqual(await f.store.examItems(), []);
  } finally {
    await f.close();
  }
});

test("a stored listening row without a passage stays out of drills and imports", async () => {
  const f = await store();
  try {
    await f.store.addExamItems(items);
    // Rows saved before listening needed a passage are still in old databases.
    const legacy = items.find((item) => item.id === "fixture-listen-a-1");
    assert.ok(legacy?.itemType === "tf");
    const { passage: _passage, ...payload } = legacy.payload;
    const row = examItemToRow({ ...legacy, id: "legacy-listen-1", groupId: "legacy-listen-1" });
    await f.store.db
      .prepare(
        "INSERT INTO exam_items(id,group_id,position,skill,part,item_type,topic,grammar_point,payload,answer_key,points,source,teacher_checked,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(...Object.values({ ...row, payload: JSON.stringify(payload) }));

    const drills = await f.store.examDrills("snir@example.com");
    assert.deepEqual(
      drills.items.map((item) => item.id).sort(),
      [...items, ...grammarSetItems].map((item) => item.id).sort(),
    );
    await assert.rejects(
      f.store.recordExamAttempt({
        email: "snir@example.com",
        itemId: "legacy-listen-1",
        answer: "F",
        seconds: 1,
        strict: false,
      }),
      /no longer available/,
    );
    const fixed = { ...legacy, id: "legacy-listen-1", groupId: "legacy-listen-1" };
    assert.deepEqual(await f.store.addExamItems([...items, fixed]), {
      inserted: 0,
      unchanged: items.length,
      differed: ["legacy-listen-1"],
    });
    assert.equal(
      examItemSchema.safeParse({ ...fixed, payload }).success,
      false,
      "imports still need a passage",
    );
  } finally {
    await f.close();
  }
});

test("the import script previews, backs up on apply, and refuses to change an existing id", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-exam-import-"));
  const databasePath = join(directory, "database");
  const file = join(directory, "items.json");
  const backupDirectory = join(directory, "backups");
  await writeFile(file, JSON.stringify(items));
  const script = fileURLToPath(
    new URL("../scripts/import-exam-content.ts", import.meta.url),
  );
  const run = async (...args: string[]) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          BUNA_KEEPER_DATABASE_URL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          EXAM_CONTENT_PATH: file,
          BACKUP_DIRECTORY: backupDirectory,
          NODE_ENV: "test",
          VERCEL: "",
        },
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  try {
    const early = await run("--apply");
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /does not exist yet/);
    await (await Store.open(databasePath)).close();
    const preview = await run();
    assert.equal(preview.exitCode, 0, preview.stderr);
    const previewed = JSON.parse(preview.stdout) as {
      wouldInsert: number;
      differed: string[];
    };
    assert.equal(previewed.wouldInsert, items.length);
    assert.deepEqual(previewed.differed, []);
    const peeked = await Store.open(databasePath);
    try {
      assert.equal((await peeked.examItems()).length, 0);
    } finally {
      await peeked.close();
    }
    const applied = await run("--apply");
    assert.equal(applied.exitCode, 0, applied.stderr);
    const wrote = JSON.parse(applied.stdout) as {
      inserted: number;
      backup: string;
    };
    assert.equal(wrote.inserted, items.length);
    assert.match(wrote.backup, /Private database backup saved/);
    assert.ok((await readdir(backupDirectory)).length > 0);
    const again = await run();
    assert.equal(JSON.parse(again.stdout).unchanged, items.length);
    const [first, ...rest] = items;
    assert.ok(first);
    await writeFile(
      file,
      JSON.stringify([{ ...first, version: 2 }, ...rest]),
    );
    const drifted = await run("--apply");
    assert.equal(drifted.exitCode, 0, drifted.stderr);
    assert.deepEqual(JSON.parse(drifted.stdout).differed, [first.id]);
    const opened = await Store.open(databasePath);
    try {
      assert.equal(
        (await opened.examItems()).find((item) => item.id === first.id)?.version,
        1,
      );
    } finally {
      await opened.close();
    }
    await writeFile(file, "{");
    const broken = await run("--apply");
    assert.equal(broken.exitCode, 1);
    assert.match(broken.stderr, /Nothing was written/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the student can drill imported and built-in items without seeing the key, and a teacher cannot", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-exam-api-"));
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
  const call = (path: string, method: string, cookie: string, data?: unknown) =>
    fetch(config.origin + path, {
      method,
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
  const claim = async (email: string, role: "student" | "teacher") => {
    const response = await call("/api/claim", "POST", "", {
      token: await app.store.invite(email, role),
      password: "long-enough-password",
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  try {
    await app.store.addExamItems(items);
    const student = await claim("owner@example.com", "student");
    const listed = await call("/api/exam/drills", "GET", student);
    assert.equal(listed.status, 200);
    const body = await listed.text();
    assert.equal(body.includes("answerKey"), false);
    assert.equal(body.includes("a băut"), false);
    const bracket = builtin("bracket_form");
    const served = examDrillSchema
      .parse(JSON.parse(body))
      .items.find((item) => item.id === bracket.id);
    assert.ok(served?.itemType === "bracket_form");
    assert.equal(served.payload.english, bracket.payload.english);
    const graded = await call("/api/exam/attempts", "POST", student, {
      itemId: bracket.id,
      answer: bracket.answerKey.accept[0],
      seconds: 2,
    });
    assert.equal(graded.status, 200);
    assert.equal((await graded.json()).verdict, "correct");
    const checked = await call("/api/exam/attempts", "POST", student, {
      itemId: "fixture-lang-c-1",
      answer: "intr-o",
      seconds: 2,
    });
    assert.equal(checked.status, 200);
    assert.deepEqual(await checked.json(), {
      verdict: "close",
      slip: "accents",
      expected: "într-o",
      match: "într-o",
      score: 0,
      points: 0.4,
      missed: true,
    });
    const teacher = await claim("teacher@example.com", "teacher");
    assert.equal((await call("/api/exam/drills", "GET", teacher)).status, 403);
  } finally {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
