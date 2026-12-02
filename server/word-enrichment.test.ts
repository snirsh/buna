import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import { backupDatabase } from "./backup.ts";
import { createApplication, type Config } from "./index.ts";
import { readSnapshot, restoreSnapshot } from "./restore.ts";
import { Store } from "./store.ts";
import {
  compareEnrichment,
  enrichmentFileSchema,
  enrichmentLoader,
  storedEnrichment,
  type EnrichmentRow,
} from "./enrichment.ts";
import {
  enrichmentResponseSchema,
  wordEntryId,
  type EnrichmentBody,
  type EnrichmentKind,
} from "../src/enrichment.ts";
import { enrichmentRequest } from "../src/enrichment-request.ts";

// Invented, obviously synthetic content. The words are real, the text is not
// lesson material.
const sentinel = "Fixture-body-sentinel";
function body(label: string): EnrichmentBody {
  return {
    examples: [
      {
        ro: `Fixture: ${label} unu.`,
        he: `פיקסצ'ר: ${label} אחת.`,
        en: `Fixture: ${label} one.`,
      },
      {
        ro: `Fixture: ${label} doi.`,
        he: `פיקסצ'ר: ${label} שתיים.`,
        en: `Fixture: ${label} two.`,
      },
    ],
    related: [
      { ro: "fixture", rel: "same_group", he: "פיקסצ'ר", en: "fixture" },
    ],
    usage: {
      en: `${sentinel} ${label}.`,
      he: "הערת שימוש לבדיקה.",
      grammar: [],
    },
    review_notes: [
      { when: "always", en: `Fixture: ${label} note.`, he: "פיקסצ'ר: הערה." },
    ],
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
  const close = async () => {
    await new Promise((resolve) => app.server.close(resolve));
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  };
  try {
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
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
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
      {
        id: "fixture-family-phrase",
        wordKey: "la revedere, mamă",
        sphere: "family",
      },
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
    assert.deepEqual(await entries("?topic=food"), {
      "w:pâine": body("pâine one"),
    });
    assert.deepEqual(await entries("?topic=no-such-topic"), {});
    assert.deepEqual(await entries("?topic="), {});

    assert.deepEqual(
      await entries(
        keys(phrase, "w:pâine", "w:pâine", "w:necunoscut", "w:tată"),
      ),
      { [phrase]: body("phrase one"), "w:pâine": body("pâine one") },
    );
    // The path the drills build reads the same entries.
    const [drillPath] =
      enrichmentRequest({ keys: ["w:pâine", phrase, "w:pâine"] })?.paths ?? [];
    assert.ok(drillPath?.startsWith("/api/enrichment?"));
    assert.deepEqual(
      await entries(drillPath.slice("/api/enrichment".length)),
      { [phrase]: body("phrase one"), "w:pâine": body("pâine one") },
    );
    // A spelling that ends in a dot and an ellipsis asks beside an ordinary key.
    await insertRows(f.store, [row("w:da", 1, "word", "da one")]);
    assert.deepEqual(await entries(keys(wordEntryId("Da. …"), "w:pâine")), {
      "w:da": body("da one"),
      "w:pâine": body("pâine one"),
    });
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
    for (const refused of ["gzip;q=0", "br, gzip; q=0.0"]) {
      const response = await f.get("?topic=family", f.owner, refused);
      assert.equal(response.headers.get("content-encoding"), null, refused);
      assert.deepEqual(
        enrichmentResponseSchema.parse(await response.json()).entries,
        family,
      );
    }
    const weighted = await f.get("?topic=family", f.owner, "GZIP;q=0.5");
    assert.equal(weighted.headers.get("content-encoding"), "gzip");

    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    assert.deepEqual(await entries("?topic=food"), {
      "w:pâine": body("pâine one"),
    });
    await insertRows(f.store, [row("w:pâine", 2, "word", "pâine two")]);
    assert.deepEqual(
      await entries("?topic=food"),
      { "w:pâine": body("pâine one") },
      "an answer is kept for a minute",
    );
    assert.deepEqual(await entries(keys("w:pâine")), {
      "w:pâine": body("pâine two"),
    });
    t.mock.timers.tick(60_000);
    assert.deepEqual(await entries("?topic=food"), {
      "w:pâine": body("pâine two"),
    });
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

test("misses for one query at once share one read, and a failed read is asked again", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "buna-enrichment-loader-"));
  const store = await Store.open(join(directory, "database"));
  try {
    await insertRows(store, [row("w:mamă", 1, "word", "mamă one")]);
    await store.insertTopicAssignments([
      { id: "fixture-family-mama", wordKey: "mamă", sphere: "family" },
    ]);
    const reads = t.mock.method(store, "wordEnrichment");
    const load = enrichmentLoader(store);

    const [first, second] = await Promise.all([
      load({ keys: ["w:mamă"] }),
      load({ keys: ["w:mamă"] }),
    ]);
    assert.equal(reads.mock.callCount(), 1, "one read for both requests");
    assert.equal(first.body, second.body);
    assert.deepEqual(JSON.parse(first.body), {
      entries: { "w:mamă": body("mamă one") },
    });
    assert.equal(gunzipSync(await first.gzip()).toString(), first.body);

    reads.mock.mockImplementationOnce(() =>
      Promise.reject(new Error("Fixture read failure.")),
    );
    const failed = await Promise.allSettled([
      load({ topic: "family" }),
      load({ topic: "family" }),
    ]);
    assert.deepEqual(
      failed.map((result) => result.status),
      ["rejected", "rejected"],
    );
    assert.equal(reads.mock.callCount(), 2, "both waited on the one failed read");
    assert.deepEqual(JSON.parse((await load({ topic: "family" })).body), {
      entries: { "w:mamă": body("mamă one") },
    });
    assert.equal(reads.mock.callCount(), 3, "the failed read was not kept");
  } finally {
    t.mock.restoreAll();
    await store.close();
    await rm(directory, { recursive: true, force: true });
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
      if (/\.(?:ts|tsx|mts|js|mjs)$/u.test(name))
        files.push(join(folder, name));
  assert.ok(
    files.includes(join("server", "store.ts")),
    "the scan reads the store",
  );
  const target = rewrites("word_enrichment");
  const offenders: string[] = [];
  for (const file of files)
    if (target.test(await readFile(join(root, file), "utf8")))
      offenders.push(file);
  assert.deepEqual(offenders, []);
});

const verifiedAt = 1764633600000;
const fileEntry = (
  entry_id: string,
  revision: number,
  kind: EnrichmentKind,
  label: string,
) => ({
  entry_id,
  revision,
  kind,
  body: body(label),
  source: "fixture",
  generator: "fixture-generator",
  verifier: "fixture-verifier",
  verified_at: verifiedAt,
});
const enrichmentFile = (entries: unknown[]) => ({
  format: "buna-word-enrichment",
  version: 1,
  entries,
});

test("an import inserts new revisions, skips identical rows and flags any changed column", () => {
  const stored: EnrichmentRow = {
    entryId: "w:mamă",
    revision: 1,
    kind: "word",
    body: body("mamă one"),
    source: "fixture",
    generator: "fixture-generator",
    verifier: "fixture-verifier",
    verifiedAt,
  };
  const table = [storedEnrichment(stored)];
  assert.deepEqual(
    compareEnrichment(table, [{ ...stored, revision: 2 }, stored]),
    { inFile: 2, insert: ["w:mamă@2"], skipped: ["w:mamă@1"], conflicts: [] },
  );
  const changes: Partial<EnrichmentRow>[] = [
    { kind: "phrase" },
    { body: body("mamă changed") },
    { source: "other" },
    { generator: "other" },
    { verifier: "other" },
    { verifiedAt: verifiedAt + 1 },
  ];
  for (const change of changes)
    assert.deepEqual(
      compareEnrichment(table, [{ ...stored, ...change }]),
      { inFile: 1, insert: [], skipped: [], conflicts: ["w:mamă@1"] },
      Object.keys(change).join(),
    );

  const reordered = Object.fromEntries(
    Object.entries(fileEntry("w:mamă", 1, "word", "mamă one")).reverse(),
  );
  const reorderedBody = Object.fromEntries(
    Object.entries(body("mamă one")).reverse(),
  );
  const [parsed] = enrichmentFileSchema.parse(
    enrichmentFile([{ ...reordered, body: reorderedBody }]),
  );
  assert.ok(parsed);
  assert.deepEqual(
    compareEnrichment(table, [parsed]).skipped,
    ["w:mamă@1"],
    "a file with its keys in another order is the same content",
  );
});

test("the enrichment import previews, backs up and inserts, skips repeats, and refuses conflicts and bad files by id", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-enrichment-import-"));
  const databasePath = join(directory, "database");
  const absent = join(directory, "absent");
  const backups = join(directory, "backups");
  const script = fileURLToPath(
    new URL("../scripts/import-word-enrichment.ts", import.meta.url),
  );
  const write = async (name: string, value: unknown) => {
    const path = join(directory, name);
    await writeFile(
      path,
      typeof value === "string" ? value : JSON.stringify(value),
    );
    return path;
  };
  const run = async (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          BUNA_KEEPER_DATABASE_URL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          BACKUP_DIRECTORY: backups,
          WORD_ENRICHMENT_PATH: "",
          ...env,
        },
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    assert.ok(!done.stdout.includes(sentinel), done.stdout);
    assert.ok(!done.stderr.includes(sentinel), done.stderr);
    assert.ok(!`${done.stdout}${done.stderr}`.includes("Fixture:"));
    return { ...done, exitCode: done.code ?? 0 };
  };
  const stored = async () => {
    const store = await Store.connect(databasePath);
    try {
      return (
        await store.db.query(
          "SELECT entry_id,revision,kind,body,source,generator,verifier,verified_at FROM word_enrichment ORDER BY entry_id,revision",
        )
      ).rows;
    } finally {
      await store.close();
    }
  };
  const backupCount = async () =>
    existsSync(backups) ? (await readdir(backups)).length : 0;
  const entries = [
    fileEntry("w:mamă", 1, "word", "mamă one"),
    fileEntry("w:mamă", 2, "word", "mamă two"),
    fileEntry(phrase, 1, "phrase", "phrase one"),
    fileEntry("hw:07:0123456789", 1, "homework", "homework one"),
  ];
  const ids = ["hw:07:0123456789@1", `${phrase}@1`, "w:mamă@1", "w:mamă@2"];
  try {
    const file = await write("enrichment.json", enrichmentFile(entries));
    const early = await run([file]);
    assert.equal(early.exitCode, 1);
    assert.match(
      early.stderr,
      /word_enrichment does not exist yet\. Deploy the app first/u,
    );
    await (await Store.open(databasePath)).close();

    assert.match((await run(["--force", file])).stderr, /Usage:/u);
    assert.match((await run(["--apply", "--dry-run", file])).stderr, /Usage:/u);
    assert.match(
      (await run(["--file", join(directory, "none.json")])).stderr,
      /No word enrichment at/u,
    );

    const preview = await run(["--dry-run", "--file", file]);
    assert.equal(preview.exitCode, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout), {
      mode: "dry-run",
      target: `local ${databasePath}`,
      file,
      updates: 0,
      deletes: 0,
      entries: { inFile: 4, wouldInsert: 4, skipped: 0, conflicts: 0 },
      ids: { insert: ids, skipped: [], conflicts: [] },
    });
    assert.deepEqual(await stored(), []);
    assert.equal(await backupCount(), 0);

    const applied = await run(["--apply"], { WORD_ENRICHMENT_PATH: file });
    assert.equal(applied.exitCode, 0, applied.stderr);
    const report = JSON.parse(applied.stdout);
    assert.equal(report.mode, "applied");
    assert.deepEqual(report.entries, {
      inFile: 4,
      inserted: 4,
      skipped: 0,
      conflicts: 0,
    });
    assert.deepEqual(report.ids, { insert: ids, skipped: [], conflicts: [] });
    assert.ok(report.backup?.startsWith(backups), report.backup);
    assert.deepEqual(report.skippedTables, [], "the backup left nothing out");
    assert.equal(await backupCount(), 1);
    const after = await stored();
    assert.deepEqual(
      after,
      [entries[3], entries[2], entries[0], entries[1]].map((entry) => ({
        ...entry,
        body: JSON.stringify(entry?.body),
      })),
    );
    const store = await Store.connect(databasePath);
    try {
      assert.deepEqual(
        await store.wordEnrichment({ keys: ["w:mamă", phrase] }),
        { "w:mamă": body("mamă two"), [phrase]: body("phrase one") },
        "the drills read what the import wrote",
      );
    } finally {
      await store.close();
    }

    const again = JSON.parse(
      (await run(["--apply", "--accept-partial-backup", file])).stdout,
    );
    assert.deepEqual(again.entries, {
      inFile: 4,
      inserted: 0,
      skipped: 4,
      conflicts: 0,
    });
    assert.deepEqual(again.ids, { insert: [], skipped: ids, conflicts: [] });
    assert.equal(again.backup, null);
    assert.deepEqual(again.skippedTables, []);
    assert.equal(await backupCount(), 1);

    const conflict = await write(
      "conflict.json",
      enrichmentFile([
        fileEntry("w:tată", 1, "word", "tată one"),
        ...entries.map((entry) =>
          entry.entry_id === "w:mamă" && entry.revision === 1
            ? { ...entry, body: body("mamă changed") }
            : entry,
        ),
      ]),
    );
    for (const args of [[conflict], ["--apply", conflict]]) {
      const refused = await run(args);
      assert.equal(refused.exitCode, 1, args.join(" "));
      assert.equal(refused.stdout, "");
      assert.match(refused.stderr, /refused: 1 stored row differs/u);
      const [report] = refused.stderr.split("\n}\n");
      assert.deepEqual(JSON.parse(`${report}\n}`).ids, {
        insert: ["w:tată@1"],
        skipped: ids.filter((id) => id !== "w:mamă@1"),
        conflicts: ["w:mamă@1"],
      });
    }
    assert.deepEqual(await stored(), after, "a refused run writes nothing");
    assert.equal(await backupCount(), 1);

    const [first, second] = entries;
    if (!first || !second) throw new Error("Fixture entries missing.");
    const refusals: [
      name: string,
      file: unknown,
      path: string,
      code: string,
      id?: string,
    ][] = [
      [
        "broken.json",
        `{"format":"buna-word-enrichment","entries":[{"body":"${sentinel}`,
        "",
        "",
      ],
      [
        "cedilla.json",
        enrichmentFile([
          first,
          {
            ...second,
            body: {
              ...second.body,
              usage: { ...second.body.usage, en: `ţ ${sentinel}` },
            },
          },
        ]),
        "entries.1.body.usage.en",
        "cedilla",
        "w:mamă",
      ],
      [
        "cedilla-id.json",
        enrichmentFile([{ ...first, entry_id: "w:ţară" }]),
        "entries.0.entry_id",
        "cedilla",
      ],
      [
        "format.json",
        { ...enrichmentFile([first]), format: "other" },
        "format",
        "invalid_value",
      ],
      [
        "version.json",
        { ...enrichmentFile([first]), version: 2 },
        "version",
        "invalid_value",
      ],
      [
        "extra.json",
        { ...enrichmentFile([first]), [sentinel]: true },
        "",
        "unrecognized_keys",
      ],
      [
        "body.json",
        enrichmentFile([
          {
            ...first,
            body: { ...first.body, examples: first.body.examples.slice(0, 1) },
          },
        ]),
        "entries.0.body.examples",
        "too_small",
        "w:mamă",
      ],
      [
        "body-extra.json",
        enrichmentFile([{ ...first, body: { ...first.body, [sentinel]: 1 } }]),
        "entries.0.body",
        "unrecognized_keys",
        "w:mamă",
      ],
      [
        "kind.json",
        enrichmentFile([{ ...first, kind: "sentence" }]),
        "entries.0.kind",
        "invalid_value",
        "w:mamă",
      ],
      [
        "revision.json",
        enrichmentFile([{ ...first, revision: 0 }]),
        "entries.0.revision",
        "too_small",
        "w:mamă",
      ],
      [
        "time.json",
        enrichmentFile([{ ...first, verified_at: -1 }]),
        "entries.0.verified_at",
        "too_small",
        "w:mamă",
      ],
      [
        "blank.json",
        enrichmentFile([{ ...first, verifier: "  " }]),
        "entries.0.verifier",
        "invalid_format",
        "w:mamă",
      ],
      [
        "nul-source.json",
        enrichmentFile([{ ...first, source: "fixture\u0000source" }]),
        "entries.0.source",
        "invalid_format",
        "w:mamă",
      ],
      [
        "nul-generator.json",
        enrichmentFile([{ ...first, generator: "fixture\u0000" }]),
        "entries.0.generator",
        "invalid_format",
        "w:mamă",
      ],
      [
        "escape-verifier.json",
        enrichmentFile([{ ...first, verifier: "fixture\u001b[0m" }]),
        "entries.0.verifier",
        "invalid_format",
        "w:mamă",
      ],
      [
        "nul-id.json",
        enrichmentFile([{ ...first, entry_id: "w:mamă\u0000" }]),
        "entries.0.entry_id",
        "custom",
      ],
      [
        "nul-body.json",
        enrichmentFile([
          {
            ...first,
            body: {
              ...first.body,
              related: [
                { ro: "frate\u0000", rel: "same_group", he: "אח", en: "brother" },
              ],
            },
          },
        ]),
        "entries.0.body.related.0.ro",
        "invalid_format",
        "w:mamă",
      ],
      [
        "homework-id.json",
        enrichmentFile([{ ...first, kind: "homework" }]),
        "entries.0.entry_id",
        "custom",
        "w:mamă",
      ],
      [
        "word-id.json",
        enrichmentFile([{ ...first, entry_id: "w:Mamă" }]),
        "entries.0.entry_id",
        "custom",
      ],
      [
        "twice.json",
        enrichmentFile([first, second, { ...first, body: body("mamă again") }]),
        "entries.2.revision",
        "custom",
        "w:mamă",
      ],
    ];
    await Promise.all(
      refusals.map(async ([name, content, path, code, id]) => {
        const bad = await write(name, content);
        for (const args of [[bad], ["--apply", bad]]) {
          const refused = await run(args, { DATABASE_PATH: absent });
          assert.equal(refused.exitCode, 1, name);
          assert.equal(refused.stdout, "", name);
          if (name === "broken.json")
            assert.match(
              refused.stderr,
              /is not JSON\. Nothing was written\./u,
            );
          else {
            const [issues] = refused.stderr.split("\n}\n");
            const issue = { path, ...(id ? { entryId: id } : {}), code };
            assert.deepEqual(JSON.parse(`${issues}\n}`).issues, [issue], name);
          }
        }
      }),
    );
    assert.equal(existsSync(absent), false, "a refused file never connects");
    assert.deepEqual(await stored(), after);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a backup holds word_enrichment, a keeper without a grant skips it, and a restore brings it back", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "buna-enrichment-backup-"));
  const backups = join(directory, "backups");
  const rows = enrichmentFileSchema.parse(
    enrichmentFile([
      fileEntry("w:mamă", 1, "word", "mamă one"),
      fileEntry("w:mamă", 2, "word", "mamă two"),
      fileEntry(phrase, 1, "phrase", "phrase one"),
      fileEntry("hw:07:0123456789", 1, "homework", "homework one"),
    ]),
  );
  const tableRows = async (store: Store) =>
    (
      await store.db.query(
        "SELECT * FROM word_enrichment ORDER BY entry_id,revision",
      )
    ).rows;
  try {
    const source = await Store.open(join(directory, "source"));
    let before: unknown[];
    let full: string;
    let partial: string;
    const warnings: string[] = [];
    try {
      await source.addWordEnrichment(rows);
      before = await tableRows(source);
      assert.equal(before.length, 4);
      full = await backupDatabase(source, backups);

      await source.db.exec(`
        CREATE ROLE keeper;
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO keeper;
        REVOKE SELECT ON word_enrichment FROM keeper;
        SET ROLE keeper;
      `);
      t.mock.method(process.stderr, "write", (text: string) => {
        warnings.push(text);
        return true;
      });
      partial = await backupDatabase(source, join(backups, "keeper"));
      t.mock.restoreAll();
      await source.db.exec("RESET ROLE");
    } finally {
      t.mock.restoreAll();
      await source.close();
    }

    const fullText = await readFile(full, "utf8");
    const snapshot = JSON.parse(fullText);
    const sorted = (list: unknown[]) =>
      list
        .map((item) => item as { entry_id: string; revision: number })
        .sort((a, b) =>
          `${a.entry_id}@${a.revision}` < `${b.entry_id}@${b.revision}`
            ? -1
            : 1,
        );
    assert.deepEqual(sorted(snapshot.tables.word_enrichment), sorted(before));
    assert.equal("skippedTables" in snapshot, false);

    const partialText = await readFile(partial, "utf8");
    const kept = JSON.parse(partialText);
    assert.deepEqual(kept.skippedTables, ["word_enrichment"]);
    assert.equal("word_enrichment" in kept.tables, false);
    assert.deepEqual(warnings, [
      "Skipped, this role cannot read: word_enrichment\n",
    ]);
    assert.throws(
      () => readSnapshot(partialText, false),
      /left out: word_enrichment\./u,
    );

    const destination = await Store.open(join(directory, "destination"));
    try {
      await restoreSnapshot(destination, readSnapshot(fullText, false));
      assert.deepEqual(await tableRows(destination), before);
      assert.deepEqual(
        await destination.wordEnrichment({ keys: ["w:mamă", phrase] }),
        { "w:mamă": body("mamă two"), [phrase]: body("phrase one") },
      );
    } finally {
      await destination.close();
    }

    delete snapshot.tables.word_enrichment;
    assert.deepEqual(
      readSnapshot(JSON.stringify(snapshot), false).tables.word_enrichment,
      [],
      "a backup from before the table restores it empty",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

const planQuery = (plan: string) => `?plan=${encodeURIComponent(plan)}`;

test("GET /api/enrichment?plan gives both roles the newest valid homework entries of that plan alone", async (t) => {
  const f = await served();
  const entries = async (query: string, cookie = f.owner) => {
    const response = await f.get(query, cookie);
    assert.equal(response.status, 200, query);
    return enrichmentResponseSchema.parse(await response.json()).entries;
  };
  try {
    await f.store.insertTopicAssignments([
      { id: "fixture-family-mama", wordKey: "mamă", sphere: "family" },
    ]);
    await insertRows(f.store, [
      row("hw:07:00000000a1", 1, "homework", "a one"),
      row("hw:07:00000000a1", 10, "homework", "a ten"),
      row("hw:07:00000000a1", 9, "homework", "a nine"),
      row("hw:07:00000000b2-2", 1, "homework", "b one"),
      row("hw:07:00000000c3", 1, "homework", "c one"),
      {
        entry_id: "hw:07:00000000c3",
        revision: 2,
        kind: "homework",
        body: "not json",
      },
      row("hw:07:00000000d4", 1, "homework", "d one"),
      {
        entry_id: "hw:07:00000000d4",
        revision: 2,
        kind: "homework",
        body: JSON.stringify({ ...body("d two"), examples: [] }),
      },
      row("hw:07:00000000e5", 1, "homework", "e one"),
      row("hw:07:00000000e5", 2, "word", "e two"),
      row("hw:07b:00000000a1", 1, "homework", "other plan"),
      row("hw:syllabus:00000000a1", 1, "homework", "word plan"),
      row("w:mamă", 1, "word", "mamă one"),
    ]);

    const seven = {
      "hw:07:00000000a1": body("a ten"),
      "hw:07:00000000b2-2": body("b one"),
    };
    assert.deepEqual(await entries(planQuery("07")), seven);
    assert.deepEqual(await entries(planQuery("07"), f.teacher), seven);
    assert.deepEqual(await entries(planQuery("07b")), {
      "hw:07b:00000000a1": body("other plan"),
    });
    assert.deepEqual(await entries(planQuery("syllabus")), {
      "hw:syllabus:00000000a1": body("word plan"),
    });
    assert.deepEqual(await entries(planQuery("08")), {}, "an unknown plan");
    assert.deepEqual(await entries(planQuery("w")), {}, "a word key");
    assert.deepEqual(
      await entries("?topic=family"),
      { "w:mamă": body("mamă one") },
      "a topic holds no homework",
    );
    const [planPath] = enrichmentRequest({ plan: "07b" })?.paths ?? [];
    assert.ok(planPath?.startsWith("/api/enrichment?"));
    assert.deepEqual(
      await entries(planPath.slice("/api/enrichment".length)),
      { "hw:07b:00000000a1": body("other plan") },
      "the path a plan's cards build reads the same entries",
    );

    const compressed = await f.get(planQuery("07"), f.owner, "gzip, br");
    assert.equal(compressed.headers.get("content-encoding"), "gzip");
    assert.equal(compressed.headers.get("vary"), "Accept-Encoding");
    assert.deepEqual(
      enrichmentResponseSchema.parse(await compressed.json()).entries,
      seven,
    );

    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const older = { "hw:08:00000000a1": body("kept one") };
    await insertRows(f.store, [
      row("hw:08:00000000a1", 1, "homework", "kept one"),
    ]);
    t.mock.timers.tick(60_000);
    assert.deepEqual(await entries(planQuery("08")), older);
    await insertRows(f.store, [
      row("hw:08:00000000a1", 2, "homework", "kept two"),
    ]);
    assert.deepEqual(
      await entries(planQuery("08")),
      older,
      "a plan's answer is kept for a minute",
    );
    t.mock.timers.tick(60_000);
    assert.deepEqual(await entries(planQuery("08")), {
      "hw:08:00000000a1": body("kept two"),
    });
  } finally {
    t.mock.timers.reset();
    await f.close();
  }
});

test("GET /api/enrichment refuses a malformed plan, a plan beside another query, an anonymous caller, and homework ids as keys", async () => {
  const f = await served();
  const status = async (query: string, cookie = f.owner) =>
    (await f.get(query, cookie)).status;
  try {
    await insertRows(f.store, [
      row("hw:07:00000000a1", 1, "homework", "a one"),
    ]);
    assert.equal(await status(planQuery("07"), ""), 401);
    for (const query of [
      "?plan",
      "?plan=",
      ...[
        "7",
        "007",
        "07B",
        "07bb",
        "%",
        "0_",
        "07%",
        "hw:07",
        "07:",
        "07:00000000a1",
        " 07",
        "07 ",
        "07\n",
        "Syllabus",
        "-syllabus",
        "syl labus",
        "a".repeat(41),
      ].map(planQuery),
      "?plan=%E0%A4%A",
      "?plan=07,08",
      "?plan=07&plan=08",
      "?plan=07&topic=family",
      `?plan=07&${keys("w:mamă").slice(1)}`,
    ])
      assert.equal(await status(query), 400, query);
    assert.equal(await status(planQuery("07")), 200);
    assert.equal(await status(keys("hw:07:00000000a1")), 400);
    assert.equal(await status(keys("w:mamă", "hw:07:00000000a1")), 400);
  } finally {
    await f.close();
  }
});

test("a plan's read is shared while it runs, apart from a topic's, and gives the plan's homework only", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "buna-enrichment-plan-"));
  const store = await Store.open(join(directory, "database"));
  try {
    await insertRows(store, [
      row("hw:07:00000000a1", 1, "homework", "a one"),
      row("hw:07:00000000a1", 2, "homework", "a two"),
      row("hw:07b:00000000a1", 1, "homework", "other plan"),
      row("w:mamă", 1, "word", "mamă one"),
    ]);
    const seven = { "hw:07:00000000a1": body("a two") };
    assert.deepEqual(await store.wordEnrichment({ plan: "07" }), seven);
    assert.deepEqual(await store.wordEnrichment({ plan: "08" }), {});
    assert.deepEqual(
      await store.wordEnrichment({ plan: "0_" }),
      {},
      "a plan is matched as text, not as a pattern",
    );
    assert.deepEqual(await store.wordEnrichment({ keys: ["w:mamă"] }), {
      "w:mamă": body("mamă one"),
    });

    const reads = t.mock.method(store, "wordEnrichment");
    const load = enrichmentLoader(store);
    const [first, second] = await Promise.all([
      load({ plan: "07" }),
      load({ plan: "07" }),
    ]);
    assert.equal(reads.mock.callCount(), 1, "one read for both requests");
    assert.equal(first.body, second.body);
    assert.deepEqual(JSON.parse(first.body), { entries: seven });
    assert.equal(gunzipSync(await first.gzip()).toString(), first.body);
    await load({ plan: "07b" });
    await load({ topic: "family" });
    assert.equal(reads.mock.callCount(), 3, "each query is read on its own");
  } finally {
    t.mock.restoreAll();
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
