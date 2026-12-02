import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApplication, type Config } from "./index.ts";
import { Store } from "./store.ts";
import {
  enrichmentResponseSchema,
  type EnrichmentBody,
  type EnrichmentKind,
} from "../src/enrichment.ts";

// Invented, obviously synthetic content. The words are real, the text is not
// lesson material.
const sentinel = "Fixture-body-sentinel";
function body(label: string): EnrichmentBody {
  return {
    examples: [
      { ro: `Fixture: ${label} unu.`, he: `פיקסצ'ר: ${label} אחת.`, en: `Fixture: ${label} one.` },
      { ro: `Fixture: ${label} doi.`, he: `פיקסצ'ר: ${label} שתיים.`, en: `Fixture: ${label} two.` },
    ],
    related: [{ ro: "fixture", rel: "same_group", he: "פיקסצ'ר", en: "fixture" }],
    usage: { en: `${sentinel} ${label}.`, he: "הערת שימוש לבדיקה.", grammar: [] },
    review_notes: [{ when: "always", en: `Fixture: ${label} note.`, he: "פיקסצ'ר: הערה." }],
  };
}

type RawRow = {
  entry_id: string;
  revision: number;
  kind: EnrichmentKind;
  body: string;
};
/** Rows as a direct insert would store them, bad bodies included. */
async function insertRows(store: Store, rows: RawRow[]) {
  await store.db.query(
    `INSERT INTO word_enrichment(entry_id,revision,kind,body,source,generator,verifier,verified_at)
    SELECT entry_id,revision,kind,body,'fixture','fixture-generator','fixture-verifier',1764633600000
    FROM json_to_recordset($1::json) AS x(entry_id TEXT,revision INTEGER,kind TEXT,body TEXT)`,
    [JSON.stringify(rows)],
  );
}
const row = (
  entry_id: string,
  revision: number,
  kind: EnrichmentKind,
  label: string,
): RawRow => ({
  entry_id,
  revision,
  kind,
  body: JSON.stringify(body(label)),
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

async function served() {
  const directory = await mkdtemp(join(tmpdir(), "buna-enrichment-"));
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
  return {
    store: app.store,
    owner: await claim("owner@example.com", "student"),
    teacher: await claim("teacher@example.com", "teacher"),
    get: (query: string, cookie: string, encoding = "identity") =>
      fetch(`${config.origin}/api/enrichment${query}`, {
        headers: {
          Origin: config.origin,
          "Accept-Encoding": encoding,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      }),
    async close() {
      await new Promise((resolve) => app.server.close(resolve));
      await app.store.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

const keys = (...ids: string[]) =>
  `?keys=${ids.map(encodeURIComponent).join(",")}`;
const phrase = "w:la revedere, mamă";

test("GET /api/enrichment gives both roles the newest valid word and phrase entries", async (t) => {
  const f = await served();
  const entries = async (query: string, cookie = f.owner) => {
    const response = await f.get(query, cookie);
    assert.equal(response.status, 200, query);
    return enrichmentResponseSchema.parse(await response.json()).entries;
  };
  try {
    await f.store.insertTopicAssignments([
      { id: "fixture-family-mama", wordKey: "mamă", sphere: "family" },
      { id: "fixture-family-tata", wordKey: "tată", sphere: "family" },
      { id: "fixture-family-sora", wordKey: "soră", sphere: "family" },
      { id: "fixture-family-phrase", wordKey: "la revedere, mamă", sphere: "family" },
      { id: "fixture-food-paine", wordKey: "pâine", sphere: "food" },
    ]);
    await insertRows(f.store, [
      row("w:mamă", 1, "word", "mamă one"),
      row("w:mamă", 2, "word", "mamă two"),
      row("w:tată", 1, "word", "tată one"),
      { entry_id: "w:tată", revision: 2, kind: "word", body: "not json" },
      row("w:soră", 1, "word", "soră one"),
      row("w:soră", 2, "homework", "soră two"),
      row(phrase, 1, "phrase", "phrase one"),
      row("w:pâine", 1, "word", "pâine one"),
      row("hw:07:0123456789", 1, "homework", "homework one"),
    ]);

    const family = { "w:mamă": body("mamă two"), [phrase]: body("phrase one") };
    assert.deepEqual(await entries("?topic=family"), family);
    assert.deepEqual(await entries("?topic=family", f.teacher), family);
    assert.deepEqual(await entries("?topic=food"), { "w:pâine": body("pâine one") });
    assert.deepEqual(await entries("?topic=no-such-topic"), {});
    assert.deepEqual(await entries("?topic="), {});

    assert.deepEqual(
      await entries(keys(phrase, "w:pâine", "w:pâine", "w:necunoscut", "w:tată")),
      { [phrase]: body("phrase one"), "w:pâine": body("pâine one") },
    );
    assert.deepEqual(
      await entries(keys("w:soră"), f.teacher),
      {},
      "a homework row never stands in for a word",
    );

    const compressed = await f.get("?topic=family", f.owner, "gzip, br");
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers.get("content-encoding"), "gzip");
    assert.equal(compressed.headers.get("vary"), "Accept-Encoding");
    assert.deepEqual(
      enrichmentResponseSchema.parse(await compressed.json()).entries,
      family,
    );
    const plain = await f.get("?topic=family", f.owner);
    assert.equal(plain.headers.get("content-encoding"), null);
    assert.equal(plain.headers.get("vary"), "Accept-Encoding");

    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    assert.deepEqual(await entries("?topic=food"), { "w:pâine": body("pâine one") });
    await insertRows(f.store, [row("w:pâine", 2, "word", "pâine two")]);
    assert.deepEqual(
      await entries("?topic=food"),
      { "w:pâine": body("pâine one") },
      "an answer is kept for a minute",
    );
    assert.deepEqual(await entries(keys("w:pâine")), { "w:pâine": body("pâine two") });
    t.mock.timers.tick(60_000);
    assert.deepEqual(await entries("?topic=food"), { "w:pâine": body("pâine two") });
  } finally {
    t.mock.timers.reset();
    await f.close();
  }
});

test("GET /api/enrichment refuses a bad query and an anonymous caller", async () => {
  const f = await served();
  const status = async (query: string, cookie = f.owner) =>
    (await f.get(query, cookie)).status;
  try {
    assert.equal(await status("?topic=family", ""), 401);
    assert.equal(await status(keys("w:mamă"), ""), 401);
    assert.equal(await status(""), 400);
    assert.equal(await status("?other=family"), 400);
    assert.equal(await status(`?topic=family&${keys("w:mamă").slice(1)}`), 400);
    assert.equal(await status("?topic=family&topic=food"), 400);
    assert.equal(await status("?keys="), 400);
    assert.equal(await status("?keys=w%3Amam%C4%83,"), 400);
    assert.equal(await status("?keys=w%3Amam%E0%A4%A"), 400);
    assert.equal(await status("?topic=%E0%A4%A"), 400);
    assert.equal(await status(keys("mamă")), 400);
    assert.equal(await status(keys("w:Mamă")), 400);
    assert.equal(await status(keys("w:ţară")), 400);
    assert.equal(await status(keys("hw:07:0123456789")), 400);
    assert.equal(await status("?keys=w:la revedere, mamă"), 400);
    const many = Array.from({ length: 101 }, (_, index) => `w:cuvânt ${index}`);
    assert.equal(await status(keys(...many)), 400);
    assert.equal(await status(keys(...many.slice(1)), f.teacher), 200);
  } finally {
    await f.close();
  }
});

test("Store.open creates word_enrichment and Store.connect does not", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-enrichment-table-"));
  const path = join(directory, "database");
  const table = async (store: Store) =>
    (
      await store.db.query(
        "SELECT to_regclass('word_enrichment')::text AS name",
      )
    ).rows;
  try {
    const bare = await Store.connect(path);
    try {
      assert.deepEqual(await table(bare), [{ name: null }]);
    } finally {
      await bare.close();
    }
    const opened = await Store.open(path);
    try {
      assert.deepEqual(await table(opened), [{ name: "word_enrichment" }]);
    } finally {
      await opened.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/** A statement that changes or removes stored rows of `table`. */
function rewrites(table: string) {
  return new RegExp(
    [
      `\\b(?:UPDATE|DELETE\\s+FROM|TRUNCATE(?:\\s+TABLE)?)\\s+(?:ONLY\\s+)?"?${table}\\b`,
      `\\bINSERT\\s+INTO\\s+"?${table}\\b[^;\`]*\\bDO\\s+UPDATE\\b`,
    ].join("|"),
    "iu",
  );
}

test("no source file updates or deletes word_enrichment rows", async () => {
  const sample = rewrites("sample_rows");
  for (const statement of [
    "UPDATE sample_rows SET body = ''",
    "update  sample_rows set revision = 2",
    "DELETE FROM sample_rows WHERE true",
    "delete\n  from sample_rows",
    "TRUNCATE TABLE sample_rows",
    "INSERT INTO sample_rows(a) VALUES(1) ON CONFLICT (a) DO UPDATE SET a = 2",
  ])
    assert.match(statement, sample);
  for (const statement of [
    "INSERT INTO sample_rows(a) VALUES(1) ON CONFLICT DO NOTHING",
    "SELECT * FROM sample_rows",
    "UPDATE workspace SET body = '' WHERE id = 1; SELECT * FROM sample_rows",
  ])
    assert.doesNotMatch(statement, sample);

  const root = fileURLToPath(new URL("..", import.meta.url));
  const files: string[] = [];
  for (const folder of ["server", "scripts", "src"])
    for (const name of await readdir(join(root, folder), { recursive: true }))
      if (/\.(?:ts|tsx|mts|js|mjs)$/u.test(name)) files.push(join(folder, name));
  assert.ok(files.includes(join("server", "store.ts")), "the scan reads the store");
  const target = rewrites("word_enrichment");
  const offenders: string[] = [];
  for (const file of files)
    if (target.test(await readFile(join(root, file), "utf8"))) offenders.push(file);
  assert.deepEqual(offenders, []);
});
