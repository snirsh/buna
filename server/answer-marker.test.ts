import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "pg";
import fixture from "./lesson-homework.fixture.json" with { type: "json" };
import example from "../scripts/lesson-homework-keys.example.json" with { type: "json" };
import { backupDatabase } from "./backup.ts";
import { readSnapshot, restoreSnapshot } from "./restore.ts";
import { createApplication, type Config } from "./index.ts";
import { Store } from "./store.ts";
import { classifyHomeworkItem } from "../src/homework-input.ts";
import {
  homeworkContentSchema,
  homeworkKeysFileSchema,
} from "../src/lesson-homework.ts";

// The stored answer format: U+001E first marks an answer Snir counted as
// correct, U+001F joins a fill item's blank values. Neither can be typed.
const marker = "\u001e";
const separator = "\u001f";

const content = homeworkContentSchema.parse(fixture);
const { keys } = homeworkKeysFileSchema.parse(example);
const keyedIds = new Set(keys.map((key) => key.itemId));
const blankCount = (itemId: string) => {
  const item = content.items.find((candidate) => candidate.id === itemId);
  if (!item) return 0;
  const shape = classifyHomeworkItem(item);
  return shape.kind === "fill" ? shape.blankCount : 0;
};
const twoBlankFill = (withKey: boolean) => {
  const item = content.items.find(
    (candidate) =>
      blankCount(candidate.id) >= 2 && keyedIds.has(candidate.id) === withKey,
  );
  if (!item) throw new Error("The fixture lost a fill item with 2+ blanks.");
  return item.id;
};
/** "Zuzu ___ un bilet și ___ la fereastră." */
const fillKeyed = twoBlankFill(true);
/** "Șoferul are o pălărie ___ și o geantă ___." */
const fillUnkeyed = twoBlankFill(false);
const keyed = "hw:07:98b7f0a0a1";
const hebrewKeyed = "hw:06b:6b1a772e39";
const translated = "hw:07:e2f66451cb";
const plural = "hw:05:8c8a9733d8";

const wrongFill = `vinde${separator}doarme`;
const unkeyedFill = `verde${separator}galbenă`;
const wrongText = "Zuzu are o pălărie verde.";
/** Every grade, with the answers above: two marked, one of them a fill. */
const answers = [
  { itemId: fillKeyed, answer: wrongFill },
  { itemId: fillUnkeyed, answer: unkeyedFill },
  { itemId: keyed, answer: wrongText },
  { itemId: hebrewKeyed, answer: "מה צבע האוטובוס" },
  { itemId: translated, answer: "Pisica Zuzu cumpara o palarie albastr" },
  { itemId: plural, answer: "Pisica doarme." },
];
const grades = new Map([
  [fillKeyed, "marked"],
  [fillUnkeyed, "unchecked"],
  [keyed, "marked"],
  [hebrewKeyed, "correct"],
  [translated, "almost"],
  [plural, "wrong"],
]);
/** What the table holds after `seedAnswers`, in the order saved. */
const storedAnswers = [
  ...answers.map(({ answer }) => answer),
  `${marker}${wrongText}`,
  `${marker}${wrongFill}`,
];

/** UTF-8 text and single bytes, in order. */
const bytes = (...parts: (string | number)[]) =>
  Buffer.concat(
    parts.map((part) =>
      typeof part === "number" ? Buffer.from([part]) : Buffer.from(part),
    ),
  );
/** The stored rows that carry a marker or a separator, by save order. */
const controlRows = new Map([
  [0, bytes("vinde", 0x1f, "doarme")],
  [1, bytes("verde", 0x1f, "galbenă")],
  [6, bytes(0x1e, wrongText)],
  [7, bytes(0x1e, "vinde", 0x1f, "doarme")],
]);

const attemptRows = async (store: Store) =>
  (
    await store.db.query(
      "SELECT id,user_email,item_id,answer,result,ts,seq FROM lesson_homework_attempts ORDER BY seq",
    )
  ).rows as { answer: string }[];

async function withStore<T>(path: string, run: (store: Store) => Promise<T>) {
  const store = await Store.open(path);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

/** Snir's answers, saved the way the app saves them: one batch, then two marks. */
async function seedAnswers(store: Store) {
  await store.addLessonHomework(content);
  await store.addLessonHomeworkKeys(keys);
  const student = await store.claim(
    await store.invite("owner@example.com", "student"),
    "long-enough-password",
    "Teacher",
  );
  const batch = await store.recordHomeworkAttempts(student, answers, 1_000);
  assert.equal(batch.status, "recorded");
  assert.equal(
    (await store.markHomeworkCorrect(student, keyed, 2_000)).status,
    "recorded",
  );
  assert.equal(
    (await store.markHomeworkCorrect(student, fillKeyed, 3_000)).status,
    "recorded",
  );
}

const hasEscape = (text: string, code: "1e" | "1f") =>
  new RegExp(`\\\\u00${code}`, "iu").test(text);

test("a backup and restore keep marked and fill answers byte for byte, with the same grades", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-answer-marker-"));
  try {
    const { output, rows, latest } = await withStore(
      join(directory, "source"),
      async (store) => {
        await seedAnswers(store);
        return {
          output: await backupDatabase(store, join(directory, "backups")),
          rows: await attemptRows(store),
          latest: await store.latestHomeworkAttempts("owner@example.com"),
        };
      },
    );
    assert.deepEqual(
      rows.map((row) => row.answer),
      storedAnswers,
    );
    assert.deepEqual(
      new Map(
        [...controlRows.keys()].map((at) => [
          at,
          Buffer.from(rows[at]?.answer ?? ""),
        ]),
      ),
      controlRows,
    );
    assert.deepEqual(
      new Map(latest.map((attempt) => [attempt.itemId, attempt.result])),
      grades,
    );
    assert.equal(
      latest.find((attempt) => attempt.itemId === fillKeyed)?.answer,
      wrongFill,
    );

    const file = await readFile(output);
    const text = file.toString("utf8");
    assert.ok(hasEscape(text, "1e"), "the backup holds \\u001e");
    assert.ok(hasEscape(text, "1f"), "the backup holds \\u001f");
    assert.ok(!text.includes("\\u0000"), "the backup holds no \\u0000");
    assert.ok(!file.includes(0x00), "the backup holds no NUL byte");
    assert.ok(!file.includes(0x1e) && !file.includes(0x1f));

    for (const allowPartial of [false, true])
      await withStore(
        join(directory, `restored-${allowPartial}`),
        async (store) => {
          await restoreSnapshot(store, readSnapshot(text, allowPartial));
          const restored = await attemptRows(store);
          assert.deepEqual(restored, rows);
          for (const [at, row] of restored.entries())
            assert.deepEqual(
              Buffer.from(row.answer),
              controlRows.get(at) ?? Buffer.from(storedAnswers[at] ?? ""),
            );
          assert.deepEqual(
            await store.latestHomeworkAttempts("owner@example.com"),
            latest,
          );
        },
      );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a keeper backup holds no answers or markers, and its partial restore empties only the answers", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "buna-answer-marker-"));
  const everyTable = async (store: Store) => {
    const names = (
      await store.db.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' ORDER BY table_name",
      )
    ).rows.map((row) => (row as { table_name: string }).table_name);
    const tables = new Map<string, string[]>();
    for (const name of names)
      tables.set(
        name,
        (await store.db.query(`SELECT * FROM ${name}`)).rows
          .map((row) => JSON.stringify(row))
          .sort(),
      );
    return tables;
  };
  try {
    const { partial, source } = await withStore(
      join(directory, "source"),
      async (store) => {
        await seedAnswers(store);
        await store.db.exec(`
          CREATE ROLE keeper;
          GRANT SELECT ON ALL TABLES IN SCHEMA public TO keeper;
          REVOKE SELECT ON lesson_homework_attempts FROM keeper;
          SET ROLE keeper;
        `);
        t.mock.method(process.stderr, "write", () => true);
        const path = await backupDatabase(store, join(directory, "backups"));
        t.mock.restoreAll();
        await store.db.exec("RESET ROLE");
        return { partial: path, source: await everyTable(store) };
      },
    );
    assert.equal(source.get("lesson_homework_attempts")?.length, 8);

    const file = await readFile(partial);
    const text = file.toString("utf8");
    assert.ok(!file.includes(0x1e) && !file.includes(0x1f));
    assert.ok(!hasEscape(text, "1e") && !hasEscape(text, "1f"));
    assert.ok(!text.includes("doarme") && !text.includes(wrongText));

    await withStore(join(directory, "restored"), async (store) => {
      t.mock.method(process.stderr, "write", () => true);
      await restoreSnapshot(store, readSnapshot(text, true));
      t.mock.restoreAll();
      const restored = await everyTable(store);
      assert.deepEqual([...restored.keys()], [...source.keys()]);
      for (const [name, rows] of source) {
        const after = restored.get(name);
        if (name === "lesson_homework_attempts") assert.deepEqual(after, []);
        else if (name === "secrets")
          assert.deepEqual(
            after?.filter((row) => !row.includes("postgres-backup-imported")),
            rows,
          );
        else assert.deepEqual(after, rows, name);
      }
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * A socket for the `pg` driver that hands each protocol message to PGlite in
 * order. Terminate ('X') ends the stream instead, so `client.end()` resolves.
 */
class PGliteSocket extends Duplex {
  #db: PGlite;
  #queue: Promise<void> = Promise.resolve();
  constructor(db: PGlite) {
    super();
    this.#db = db;
  }
  connect() {
    queueMicrotask(() => this.emit("connect"));
    return this;
  }
  setNoDelay() {
    return this;
  }
  setKeepAlive() {
    return this;
  }
  ref() {
    return this;
  }
  unref() {
    return this;
  }
  _read() {}
  _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    done: (error?: Error | null) => void,
  ) {
    this.#queue = this.#queue
      .then(async () => {
        if (chunk[0] === 0x58 && chunk.length === 5) {
          this.push(null);
          return;
        }
        const reply = await this.#db.execProtocolRaw(new Uint8Array(chunk));
        if (reply.length > 0) this.push(Buffer.from(reply));
      })
      .then(() => done(), done);
  }
}

test("the pg driver writes and reads markers and separators byte for byte", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-answer-marker-pg-"));
  const path = join(directory, "database");
  try {
    // Store.open makes the real tables; one answer is saved through the store.
    await withStore(path, async (store) => {
      await store.addLessonHomework(content);
      await store.addLessonHomeworkKeys(keys);
      const student = await store.claim(
        await store.invite("owner@example.com", "student"),
        "long-enough-password",
        "Teacher",
      );
      await store.recordHomeworkAttempts(
        student,
        [{ itemId: fillUnkeyed, answer: unkeyedFill }],
        500,
      );
    });

    const engine = new PGlite(path);
    await engine.waitReady;
    const client = new Client({
      stream: () => new PGliteSocket(engine),
      user: "postgres",
      database: "postgres",
    });
    try {
      await client.connect();
      // The store's batch INSERT (recordHomeworkAttempts).
      await client.query(
        `INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts)
        SELECT id,user_email,item_id,answer,result,ts
        FROM json_to_recordset($1::json) AS x(position INTEGER,id TEXT,user_email TEXT,item_id TEXT,answer TEXT,result TEXT,ts BIGINT)
        ORDER BY position
        RETURNING id,seq`,
        [
          JSON.stringify([
            {
              position: 0,
              id: "pg-fill",
              user_email: "owner@example.com",
              item_id: fillKeyed,
              answer: wrongFill,
              result: "incorrect",
              ts: 1_000,
            },
            {
              position: 1,
              id: "pg-text",
              user_email: "owner@example.com",
              item_id: keyed,
              answer: wrongText,
              result: "incorrect",
              ts: 1_000,
            },
          ]),
        ],
      );
      // The store's single INSERT (markHomeworkCorrect).
      for (const [id, itemId, answer] of [
        ["pg-marked-fill", fillKeyed, `${marker}${wrongFill}`],
        ["pg-marked-text", keyed, `${marker}${wrongText}`],
      ])
        await client.query(
          "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES ($1,$2,$3,$4,$5,$6) RETURNING seq",
          [id, "owner@example.com", itemId, answer, "correct", 2_000],
        );

      const stored = (
        await client.query<{ answer: string; bytes: Buffer }>(
          "SELECT answer,convert_to(answer,'UTF8') AS bytes FROM lesson_homework_attempts ORDER BY seq",
        )
      ).rows;
      const expected = [
        unkeyedFill,
        wrongFill,
        wrongText,
        `${marker}${wrongFill}`,
        `${marker}${wrongText}`,
      ];
      assert.deepEqual(
        stored.map((row) => row.answer),
        expected,
      );
      for (const [at, row] of stored.entries())
        assert.deepEqual(row.bytes, Buffer.from(expected[at] ?? "", "utf8"));
      assert.deepEqual(stored[3]?.bytes, controlRows.get(7));

      // The store's GET SELECT (latestHomeworkAttempts).
      const latest = (
        await client.query<{ item_id: string; answer: string }>(
          `SELECT DISTINCT ON (a.item_id) a.item_id,a.answer,a.ts,a.seq,h.body,h.style,h.group_label,k.answers
            FROM lesson_homework_attempts a JOIN lesson_homework h ON h.id=a.item_id LEFT JOIN lesson_homework_keys k ON k.item_id=a.item_id
            WHERE a.user_email=$1
            ORDER BY a.item_id,a.ts DESC,a.seq DESC`,
          ["owner@example.com"],
        )
      ).rows;
      assert.deepEqual(
        new Map(latest.map((row) => [row.item_id, row.answer])),
        new Map([
          [fillUnkeyed, unkeyedFill],
          [fillKeyed, `${marker}${wrongFill}`],
          [keyed, `${marker}${wrongText}`],
        ]),
      );
    } finally {
      await client.end();
      await engine.close();
    }

    // The rows pg wrote read back through the store as marked, without the marker.
    await withStore(path, async (store) => {
      const shown = new Map(
        (await store.latestHomeworkAttempts("owner@example.com")).map(
          (attempt) => [attempt.itemId, [attempt.result, attempt.answer]],
        ),
      );
      assert.deepEqual(
        shown,
        new Map([
          [fillUnkeyed, ["unchecked", unkeyedFill]],
          [fillKeyed, ["marked", wrongFill]],
          [keyed, ["marked", wrongText]],
        ]),
      );
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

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
  const directory = await mkdtemp(join(tmpdir(), "buna-answer-marker-app-"));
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
  const call = (path: string, cookie: string, payload?: unknown) =>
    fetch(config.origin + path, {
      method: payload === undefined ? "GET" : "POST",
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        Cookie: cookie,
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
  const close = async () => {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  };
  return { app, call, claim, close };
}

/** Every string in a parsed JSON value, with its path and the object that holds it. */
function stringsIn(
  value: unknown,
  path = "$",
  holder: unknown = null,
): { path: string; text: string; holder: unknown }[] {
  if (typeof value === "string") return [{ path, text: value, holder }];
  if (Array.isArray(value))
    return value.flatMap((item, at) => stringsIn(item, `${path}[${at}]`));
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([key, item]) => [
      ...stringsIn(key, `${path}{key}`),
      ...stringsIn(item, `${path}.${key}`, value),
    ]);
  return [];
}

test("no response carries a marker, and a separator only inside a fill item's answer", async () => {
  const { app, call, claim, close } = await serve();
  const bodies: { label: string; status: number; text: string }[] = [];
  const read = async (label: string, response: Promise<Response>) => {
    const done = await response;
    const text = await done.text();
    bodies.push({ label, status: done.status, text });
    return text;
  };
  try {
    await app.store.addLessonHomework(content);
    await app.store.addLessonHomeworkKeys(keys);
    const owner = await claim("owner@example.com", "student");
    const teacher = await claim("teacher@example.com", "teacher");
    const single = "/api/lesson-homework/attempts";
    const batch = "/api/lesson-homework/attempts/batch";
    const mark = "/api/lesson-homework/attempts/mark-correct";

    for (const cookie of [owner, teacher]) {
      const who = cookie === owner ? "student" : "teacher";
      await read(`${who} POST attempts`, call(single, cookie, answers[0]));
      await read(
        `${who} POST batch`,
        call(batch, cookie, { attempts: answers.slice(1) }),
      );
      for (const itemId of [keyed, fillKeyed, fillKeyed])
        await read(
          `${who} POST mark ${itemId}`,
          call(mark, cookie, { itemId }),
        );
      await read(
        `${who} POST attempts typed marker`,
        call(single, cookie, {
          itemId: fillKeyed,
          answer: `${marker}${wrongFill}`,
        }),
      );
      await read(
        `${who} POST attempts typed separator`,
        call(single, cookie, {
          itemId: keyed,
          answer: `Zuzu are${separator}o pălărie albastră.`,
        }),
      );
      await read(
        `${who} POST batch typed separator`,
        call(batch, cookie, {
          attempts: [
            answers[1],
            { itemId: plural, answer: `Pisicile${separator}urcă în autobuz.` },
          ],
        }),
      );
      await read(`${who} GET attempts`, call(single, cookie));
      await read(`${who} GET state`, call("/api/state", cookie));
    }
    await read("student GET export words", call("/api/export/words", owner));

    const fillAnswers: string[] = [];
    for (const { label, status, text } of bodies) {
      assert.ok(
        !text.includes(marker) && !hasEscape(text, "1e"),
        `${label} carries U+001E`,
      );
      const strings = stringsIn(JSON.parse(text));
      let separators = 0;
      for (const { path, text: value, holder } of strings) {
        assert.ok(!value.includes(marker), `${label} ${path}`);
        if (!value.includes(separator)) continue;
        separators += value.split(separator).length - 1;
        const itemId = (holder as { itemId?: unknown } | null)?.itemId;
        assert.ok(
          path.endsWith(".answer") &&
            typeof itemId === "string" &&
            blankCount(itemId) > 0,
          `${label} ${path} carries U+001F outside a fill answer`,
        );
        fillAnswers.push(value);
      }
      assert.equal(
        (text.match(/\\u001f/giu) ?? []).length +
          text.split(separator).length -
          1,
        separators,
        `${label} carries U+001F outside a parsed string`,
      );
      if (/GET (state|export)/u.test(label))
        assert.ok(
          answers.every(({ answer }) => !text.includes(answer)) &&
            separators === 0,
          `${label} carries homework answers`,
        );
      // The teacher's writes are skipped before any answer is read.
      const refused =
        /typed marker/u.test(label) ||
        (/typed separator/u.test(label) && label.startsWith("student"));
      assert.equal(status, refused ? 400 : 200, `${label}: ${text}`);
    }
    assert.ok(
      fillAnswers.includes(wrongFill) && fillAnswers.includes(unkeyedFill),
    );

    // The table does hold both characters, so the checks above can fail, and
    // a refused batch saved none of its answers.
    const stored = (
      await app.store.db.query(
        "SELECT answer FROM lesson_homework_attempts ORDER BY seq",
      )
    ).rows.map((row) => (row as { answer: string }).answer);
    assert.deepEqual(stored, storedAnswers);

    const latest = JSON.parse(
      bodies.find((body) => body.label === "teacher GET attempts")?.text ?? "",
    ) as { attempts: { itemId: string; answer: string; result: string }[] };
    assert.deepEqual(
      new Map(
        latest.attempts.map((attempt) => [attempt.itemId, attempt.result]),
      ),
      grades,
    );
  } finally {
    await close();
  }
});
