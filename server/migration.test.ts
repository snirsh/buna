import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { Store } from "./store.ts";
import { createWord } from "../src/model.ts";
const execute = promisify(execFile);
test("legacy SQLite migration preserves accounts and learning and refuses to overwrite the destination", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-migration-"));
  const source = join(directory, "original.sqlite"),
    destination = join(directory, "postgres");
  const sqlite = new DatabaseSync(source);
  sqlite.exec(`CREATE TABLE users(email TEXT PRIMARY KEY,role TEXT,name TEXT,password TEXT);
    CREATE TABLE sessions(hash TEXT,email TEXT,expires INTEGER);
    CREATE TABLE invitations(hash TEXT,email TEXT,role TEXT,expires INTEGER);
    CREATE TABLE workspace(id INTEGER,body TEXT,revision INTEGER);
    CREATE TABLE secrets(key TEXT,value TEXT);
    CREATE TABLE oauth(state TEXT,session_hash TEXT,verifier TEXT,expires INTEGER);
    CREATE TABLE bookings(request_id TEXT,body TEXT,result TEXT);`);
  const word = createWord({
    romanian: "acasă",
    meaning: "home",
    english: "home",
    example: "",
    connection: "family",
  });
  const state = {
    version: 1,
    words: [word],
    homework: [],
    lessons: [],
    reviewCount: 3,
  };
  sqlite
    .prepare("INSERT INTO users VALUES(?,?,?,?)")
    .run(
      "owner@example.com",
      "student",
      "Snir",
      "original-salted-password-hash",
    );
  sqlite
    .prepare("INSERT INTO workspace VALUES(1,?,12)")
    .run(JSON.stringify(state));
  sqlite
    .prepare("INSERT INTO secrets VALUES(?,?)")
    .run("google-refresh", "original-encrypted-token");
  sqlite
    .prepare("INSERT INTO oauth VALUES(?,?,?,?)")
    .run(
      "legacy-state",
      "legacy-session",
      "legacy-verifier",
      Date.now() + 600000,
    );
  sqlite.close();
  const environment = {
    ...process.env,
    NODE_ENV: "test",
    VERCEL: "",
    DATABASE_URL: "",
    DATABASE_PATH: destination,
    SQLITE_SOURCE: source,
    APP_ORIGIN: "http://127.0.0.1:3000",
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const migrate = fileURLToPath(
    new URL("../scripts/migrate-sqlite.ts", import.meta.url),
  );
  try {
    const result = await execute(process.execPath, [migrate], {
      env: environment,
    });
    assert.match(result.stdout, /Migrated existing SQLite records/);
    const store = await Store.open(destination);
    assert.deepEqual((await store.workspace()).state, state);
    assert.equal((await store.workspace()).revision, 12);
    assert.equal(
      await store.getSecret("google-refresh"),
      "original-encrypted-token",
    );
    assert.deepEqual(
      (await store.db.query("SELECT password FROM users")).rows,
      [{ password: "original-salted-password-hash" }],
    );
    assert.deepEqual(
      (await store.db.query("SELECT target,expected_email FROM oauth")).rows,
      [{ target: null, expected_email: null }],
    );
    const migratedEmail = z
      .object({ email: z.string() })
      .parse((await store.db.query("SELECT email FROM users")).rows[0]).email;
    await store.db
      .prepare("INSERT INTO password_resets(hash,email,expires) VALUES(?,?,?)")
      .run("reset-hash", migratedEmail, Date.now() + 600000);
    assert.deepEqual(
      (await store.db.query("SELECT hash,email FROM password_resets")).rows,
      [{ hash: "reset-hash", email: migratedEmail }],
    );
    await assert.rejects(
      store.db
        .prepare(
          "INSERT INTO password_resets(hash,email,expires) VALUES(?,?,?)",
        )
        .run("second-reset-hash", migratedEmail, Date.now() + 600000),
    );
    await store.db
      .prepare(
        "INSERT INTO reschedule_proposals(id,event_id,proposer,recipient,body,status,created,expires,email_state) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "a1111111-1111-4111-8111-111111111111",
        "source",
        "owner@example.com",
        "teacher@example.com",
        JSON.stringify({
          request: "fixture",
          title: "Romanian Lesson",
          original: { date: "2030-01-06", start: 600, duration: 60 },
          suggested: { date: "2030-01-07", start: 840, duration: 90 },
          etag: '"etag"',
          start: "2030-01-06T10:00:00+02:00",
          end: "2030-01-06T11:00:00+02:00",
        }),
        "pending",
        Date.now(),
        Date.now() + 600000,
        "unknown",
      );
    await store.db
      .prepare(
        "INSERT INTO lesson_cancellations(id,event_id,actor,actor_name,recipient,body,status,created,email_state) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "b1111111-1111-4111-8111-111111111111",
        "cancelled-source",
        "owner@example.com",
        "Snir",
        "teacher@example.com",
        JSON.stringify({
          request: {
            requestId: "b1111111-1111-4111-8111-111111111111",
            lessonId: "google:owner@example.com:cancelled-source",
            expected: { date: "2030-01-06", start: 840, duration: 60 },
            note: "Saved cancellation reason",
          },
          lesson: {
            id: "google:owner@example.com:cancelled-source",
            title: "Romanian Lesson",
            date: "2030-01-06",
            start: 840,
            duration: 60,
            status: "booked",
            notes: "Preserved notes",
            origin: {
              kind: "google",
              eventId: "cancelled-source",
              url: "https://calendar.google.com",
            },
          },
          etag: '"cancel-etag"',
        }),
        "cancelled",
        Date.now(),
        "unknown",
      );
    await store.db
      .prepare(
        "INSERT INTO booking_requests(id,event_id,proposer,recipient,body,status,created,expires,email_state) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        "c1111111-1111-4111-8111-111111111111",
        "future-booking",
        "owner@example.com",
        "teacher@example.com",
        JSON.stringify({
          kind: "booking",
          request: "fixture",
          suggested: { date: "2030-01-07", start: 1080, duration: 60 },
          warnings: ["outside-hours"],
        }),
        "pending",
        Date.now(),
        Date.now() + 600000,
        "unsent",
      );
    await store.upsertPracticeSentences([
      {
        key: "masă",
        ro: "Cartea este pe {masă}.",
        en: "The book is on the table.",
      },
    ]);
    await store.close();
    await assert.rejects(
      execute(process.execPath, [migrate], { env: environment }),
      /Destination already contains user data/,
    );
    const backupDirectory = join(directory, "exported");
    await execute(
      process.execPath,
      [fileURLToPath(new URL("../scripts/backup.ts", import.meta.url))],
      { env: { ...environment, BACKUP_DIRECTORY: backupDirectory } },
    );
    const filename = (await readdir(backupDirectory))[0];
    assert.ok(filename);
    const text = await readFile(join(backupDirectory, filename), "utf8");
    assert.match(text, /buna-postgres-v1/);
    assert.match(text, /original-encrypted-token/);
    assert.match(text, /family/);
    assert.match(text, /reschedule_proposals/);
    assert.match(text, /booking_requests/);
    assert.match(text, /c1111111-1111-4111-8111-111111111111/);
    assert.match(text, /a1111111-1111-4111-8111-111111111111/);
    assert.match(text, /unknown/);
    assert.match(text, /lesson_cancellations/);
    assert.match(text, /Saved cancellation reason/);
    assert.match(text, /practice_sentences/);
    assert.match(text, /word_topics/);
    assert.match(text, /Cartea este pe \{masă\}/);
    assert.doesNotMatch(text, /password_resets|reset-hash/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
