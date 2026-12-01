import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { createApplication, type Config } from "./index.ts";
import { Store } from "./store.ts";
import { topicPackFileSchema, type TopicAssignment } from "../src/topics.ts";
import fixtureFile from "./topic-packs.fixture.json" with { type: "json" };

const fixture = topicPackFileSchema.parse(fixtureFile);
const execute = promisify(execFile);

async function openStore() {
  const directory = await mkdtemp(join(tmpdir(), "buna-topics-"));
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

test("Store.open creates an empty word_topics table and inserts missing ids only", async () => {
  const f = await openStore();
  try {
    assert.equal(await f.store.blocksBackupImport(), false);
    assert.deepEqual(await f.store.wordTopics(), []);
    assert.equal(
      (await f.store.compareTopicAssignments(fixture.assignments)).insert
        .length,
      3,
    );
    assert.deepEqual(
      await f.store.wordTopics(),
      [],
      "a comparison writes nothing",
    );
    assert.equal(
      await f.store.insertTopicAssignments(fixture.assignments),
      3,
    );
    assert.equal((await f.store.wordTopics()).length, 3);
    assert.equal(await f.store.blocksBackupImport(), true);
    await assert.rejects(
      f.store.insertTopicAssignments(fixture.assignments),
      /Nothing was saved/,
    );
    assert.equal((await f.store.wordTopics()).length, 3, "a repeat inserts nothing and deletes nothing");
    const [first] = await f.store.wordTopics();
    assert.ok(first);
    await assert.rejects(
      f.store.insertTopicAssignments([
        { ...first, sphere: "city" },
      ]),
      /Nothing was saved/,
    );
    assert.equal((await f.store.wordTopics())[0]?.sphere, first.sphere);
  } finally {
    await f.close();
  }
});

test("the import previews, backs up before inserting missing ids, and never rewrites or deletes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-topic-import-"));
  const databasePath = join(directory, "database");
  const file = join(directory, "packs.json");
  const backups = join(directory, "backups");
  await writeFile(file, JSON.stringify(fixture));
  const script = fileURLToPath(
    new URL("../scripts/import-topic-packs.ts", import.meta.url),
  );
  const run = async (path: string, ...args: string[]) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await execute(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          NODE_ENV: "production",
          VERCEL: "1",
          VERCEL_ENV: "production",
          VERCEL_PROJECT_PRODUCTION_URL: "buna.example",
          BUNA_KEEPER_DATABASE_URL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          TOPIC_PACKS_PATH: path,
          BACKUP_DIRECTORY: backups,
        },
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const stored = async () => {
    const store = await Store.open(databasePath);
    try {
      return await store.wordTopics();
    } finally {
      await store.close();
    }
  };
  try {
    const early = await run(file, "--apply");
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /word_topics does not exist yet/);
    await (await Store.open(databasePath)).close();

    const preview = await run(file);
    assert.equal(preview.exitCode, 0, preview.stderr);
    const dry = JSON.parse(preview.stdout) as {
      mode: string;
      wouldInsert: number;
      backup: null;
    };
    assert.equal(dry.mode, "dry-run");
    assert.equal(dry.wouldInsert, 3);
    assert.equal(dry.backup, null);
    assert.deepEqual(await stored(), []);

    const applied = JSON.parse((await run(file, "--apply")).stdout) as {
      mode: string;
      inserted: number;
      backup: string;
    };
    assert.equal(applied.mode, "applied");
    assert.equal(applied.inserted, 3);
    assert.equal((await readdir(backups)).length, 1);
    const backupText = await readFile(applied.backup, "utf8");
    assert.match(backupText, /word_topics/);
    assert.doesNotMatch(backupText, /fixture-family-mama/);
    const saved = await stored();
    assert.deepEqual(
      saved.map((row) => row.wordKey),
      ["mamă", "tată", "pâine"],
    );

    const again = JSON.parse((await run(file, "--apply")).stdout) as {
      inserted: number;
      unchanged: number;
      backup: string | null;
    };
    assert.equal(again.inserted, 0);
    assert.equal(again.unchanged, 3);
    assert.equal(again.backup, null);
    assert.equal((await readdir(backups)).length, 1);

    const differedPath = join(directory, "differed.json");
    await writeFile(
      differedPath,
      JSON.stringify({
        assignments: [
          { id: "fixture-family-mama", wordKey: "tată", sphere: "family" },
          { id: "fixture-food-paine", wordKey: "pâine", sphere: "food" },
          { id: "fixture-home-casa", wordKey: " Casă ", sphere: "home" },
        ],
      }),
    );
    for (const args of [[], ["--apply"]]) {
      const differed = await run(differedPath, ...args);
      assert.equal(differed.exitCode, 1);
      assert.match(
        differed.stderr,
        /1 differed and 0 conflicts\. Nothing was written\./,
      );
      const report = JSON.parse(differed.stdout) as {
        mode: string;
        differed: { id: string }[];
        backup: null;
      };
      assert.equal(report.mode, args.length ? "refused" : "dry-run");
      assert.equal(report.differed.length, 1);
      assert.equal(report.differed[0]?.id, "fixture-family-mama");
      assert.equal(report.backup, null);
      assert.deepEqual(await stored(), saved, "the clean row is not inserted");
      assert.equal((await readdir(backups)).length, 1);
    }

    const conflictPath = join(directory, "conflict.json");
    await writeFile(
      conflictPath,
      JSON.stringify({
        assignments: [
          { id: "fixture-family-extra", wordKey: "mamă", sphere: "family" },
          { id: "fixture-home-casa", wordKey: "casă", sphere: "home" },
        ],
      }),
    );
    const conflict = await run(conflictPath, "--apply");
    assert.equal(conflict.exitCode, 1);
    assert.match(
      conflict.stderr,
      /0 differed and 1 conflicts\. Nothing was written\./,
    );
    const conflictReport = JSON.parse(conflict.stdout) as {
      inserted: number;
      conflicts: { existingId: string }[];
    };
    assert.equal(conflictReport.inserted, 0);
    assert.equal(
      conflictReport.conflicts[0]?.existingId,
      "fixture-family-mama",
    );
    assert.deepEqual(
      await stored(),
      saved,
      "a conflicting file leaves word_topics unchanged",
    );
    assert.equal(
      (await readdir(backups)).length,
      1,
      "a refused apply takes no backup",
    );

    const broken = join(directory, "broken.json");
    await writeFile(
      broken,
      JSON.stringify({
        assignments: [
          ...fixture.assignments,
          { ...fixture.assignments[0], id: "fixture-family-mama" },
        ],
      }),
    );
    const refused = await run(broken, "--apply");
    assert.equal(refused.exitCode, 1);
    assert.match(refused.stderr, /breaks the topic-pack rules/);
    assert.equal((await stored()).length, 3);
    assert.match((await run(file, "--force")).stderr, /Usage:/);
    const long = join(directory, "long.json");
    await writeFile(
      long,
      JSON.stringify({
        assignments: [
          {
            id: "long-key",
            wordKey: `${"a/".repeat(67)}a`,
            sphere: "health",
          },
        ],
      }),
    );
    const backupsBefore = (await readdir(backups)).length;
    const grown = await run(long, "--apply");
    assert.equal(grown.exitCode, 1);
    assert.match(grown.stderr, /longer than 200 characters/);
    assert.equal((await readdir(backups)).length, backupsBefore);
    assert.equal((await stored()).length, 3);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an apply backs up the keeper database when DATABASE_URL points elsewhere", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-topic-backup-target-"));
  const file = join(directory, "packs.json");
  const record = join(directory, "backup-env.json");
  const backupFile = join(directory, "keeper-backup.json");
  const decoy = join(directory, "decoy");
  await writeFile(file, JSON.stringify(fixture));
  await writeFile(
    join(directory, "register.mjs"),
    `import { register } from "node:module";
await register(new URL("./loader.mjs", import.meta.url), import.meta.url);
`,
  );
  await writeFile(
    join(directory, "loader.mjs"),
    `const stub = (name) => new URL("./" + name, import.meta.url).href;
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "node:child_process" || specifier === "child_process")
    return { shortCircuit: true, url: stub("child-process-stub.mjs") };
  if (specifier === "pg")
    return { shortCircuit: true, url: stub("pg-stub.mjs") };
  return nextResolve(specifier, context);
}
`,
  );
  await writeFile(
    join(directory, "child-process-stub.mjs"),
    `import { writeFileSync } from "node:fs";
import { promisify } from "node:util";
function execFile(command, args, options, callback) {
  const done = typeof options === "function" ? options : callback;
  const settings = typeof options === "function" ? {} : options ?? {};
  writeFileSync(
    process.env.BACKUP_ENV_RECORD,
    JSON.stringify({
      databaseUrl: settings.env?.DATABASE_URL ?? null,
      databasePath: settings.env?.DATABASE_PATH ?? null,
    }),
  );
  done(null, "Private database backup saved to " + process.env.FAKE_BACKUP_FILE + "\\n", "");
}
execFile[promisify.custom] = (command, args, options) =>
  new Promise((resolve, reject) => {
    execFile(command, args, options, (error, stdout, stderr) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });
export { execFile };
`,
  );
  await writeFile(
    join(directory, "pg-stub.mjs"),
    `const rows = [];
function answer(sql, values = []) {
  if (sql.includes("INSERT INTO word_topics")) {
    for (const row of JSON.parse(values[0]))
      rows.push({ id: row.id, word_key: row.word_key, sphere: row.sphere });
    return { rows: [], rowCount: JSON.parse(values[0]).length };
  }
  if (sql.includes("FROM word_topics"))
    return { rows: rows.map((row) => ({ ...row })), rowCount: rows.length };
  return { rows: [], rowCount: 0 };
}
class Pool {
  constructor(options) {
    this.connectionString = options.connectionString;
  }
  on() {}
  query(sql, values) {
    return Promise.resolve(answer(sql, values));
  }
  connect() {
    return Promise.resolve({
      query: (sql, values) => Promise.resolve(answer(sql, values)),
      release() {},
    });
  }
  end() {
    return Promise.resolve();
  }
}
export { Pool };
`,
  );
  const script = fileURLToPath(
    new URL("../scripts/import-topic-packs.ts", import.meta.url),
  );
  const keeper = "postgres://keeper.example/keeper";
  const application = "postgres://app.example/app";
  try {
    const done = await execute(process.execPath, [script, "--apply"], {
      env: {
        ...process.env,
        NODE_OPTIONS: `--import ${join(directory, "register.mjs")}`,
        BUNA_KEEPER_DATABASE_URL: keeper,
        DATABASE_URL: application,
        DATABASE_PATH: decoy,
        TOPIC_PACKS_PATH: file,
        BACKUP_ENV_RECORD: record,
        FAKE_BACKUP_FILE: backupFile,
      },
    });
    assert.equal(done.stderr, "");
    const report = JSON.parse(done.stdout);
    assert.equal(report.inserted, 3);
    assert.equal(report.backup, backupFile);
    assert.deepEqual(JSON.parse(await readFile(record, "utf8")), {
      databaseUrl: keeper,
      databasePath: decoy,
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

test("topic assignments are readable by Snir and hidden from the teacher", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-topic-api-"));
  const config = settings(join(directory, "database"));
  const app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  const origin = `http://127.0.0.1:${address.port}`;
  config.origin = origin;
  config.allowedOrigins = [origin];
  async function call(
    path: string,
    method = "GET",
    data?: unknown,
    cookie = "",
  ) {
    return fetch(origin + path, {
      method,
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
  }
  try {
    assert.equal((await call("/api/topics")).status, 401);
    const student = await call("/api/claim", "POST", {
      token: await app.store.invite("owner@example.com", "student"),
      password: "long-enough-password",
    });
    const studentCookie = student.headers.get("set-cookie")?.split(";")[0] ?? "";
    const teacher = await call("/api/claim", "POST", {
      token: await app.store.invite("teacher@example.com", "teacher"),
      password: "long-enough-password",
    });
    const teacherCookie = teacher.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.deepEqual(await (await call("/api/topics", "GET", undefined, studentCookie)).json(), {
      assignments: [],
    });
    const row: TopicAssignment = {
      id: "fixture-family-mama",
      wordKey: "mamă",
      sphere: "family",
    };
    await app.store.insertTopicAssignments([row]);
    assert.deepEqual(
      await (await call("/api/topics", "GET", undefined, studentCookie)).json(),
      { assignments: [row] },
    );
    assert.equal(
      (await call("/api/topics", "GET", undefined, teacherCookie)).status,
      403,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
