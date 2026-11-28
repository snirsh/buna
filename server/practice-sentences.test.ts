import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import data from "./practice-sentences.fixture.json" with { type: "json" };
import {
  duplicateProblems,
  sentenceFileSchema,
  sentenceProblems,
  type SentenceEntry,
} from "../src/sentences.ts";
import { Store } from "./store.ts";

const entries = sentenceFileSchema.parse(data);

test("every fixture sentence blanks a form of its word, once, and none is written twice", () => {
  assert.deepEqual(
    entries
      .map((entry) => ({ key: entry.key, problems: sentenceProblems(entry) }))
      .filter(({ problems }) => problems.length),
    [],
  );
  assert.deepEqual(duplicateProblems(entries), []);
});

async function store() {
  const directory = await mkdtemp(join(tmpdir(), "buna-sentences-"));
  const opened = await Store.open(join(directory, "database"));
  return {
    store: opened,
    async close() {
      await opened.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test("Store.open creates an empty practice_sentences table", async () => {
  const f = await store();
  try {
    assert.deepEqual(await f.store.practiceSentences(), []);
  } finally {
    await f.close();
  }
});

test("seeding upserts in seed order, a rerun changes nothing, and a reseed updates in place", async () => {
  const f = await store();
  try {
    assert.deepEqual(await f.store.comparePracticeSentences(entries), {
      inserted: entries.length,
      updated: 0,
      unchanged: 0,
    });
    assert.deepEqual(
      await f.store.practiceSentences(),
      [],
      "a comparison writes nothing",
    );
    assert.deepEqual(await f.store.upsertPracticeSentences(entries), {
      inserted: entries.length,
      updated: 0,
      unchanged: 0,
    });
    assert.deepEqual(await f.store.practiceSentences(), entries);
    assert.deepEqual(await f.store.upsertPracticeSentences(entries), {
      inserted: 0,
      updated: 0,
      unchanged: entries.length,
    });

    const [first, second, ...rest] = entries as [
      SentenceEntry,
      SentenceEntry,
      ...SentenceEntry[],
    ];
    const edited = { ...first, en: `${first.en} (edited)` };
    const added: SentenceEntry = {
      key: "masă",
      ro: "Cartea este pe {masă}.",
      en: "The book is on the table.",
    };
    const reseed = [second, edited, ...rest, added];
    assert.deepEqual(await f.store.upsertPracticeSentences(reseed), {
      inserted: 1,
      updated: 2,
      unchanged: entries.length - 2,
    });
    assert.deepEqual(
      await f.store.practiceSentences(),
      reseed,
      "edits and moves update the row; nothing is duplicated",
    );

    assert.deepEqual(await f.store.upsertPracticeSentences([added]), {
      inserted: 0,
      updated: 1,
      unchanged: 0,
    });
    assert.equal(
      (await f.store.practiceSentences()).length,
      reseed.length,
      "a partial seed never deletes",
    );
  } finally {
    await f.close();
  }
});

test("the seed script previews by default, applies once, reruns as a no-op, and refuses broken files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-seed-"));
  const databasePath = join(directory, "database"),
    file = join(directory, "sentences.json"),
    broken = join(directory, "broken.json");
  await writeFile(file, JSON.stringify(entries));
  await writeFile(
    broken,
    JSON.stringify([
      ...entries,
      { key: "masă", ro: "Un {scaun} nou.", en: "A new chair." },
    ]),
  );
  const script = fileURLToPath(
    new URL("../scripts/seed-practice-sentences.ts", import.meta.url),
  );
  const run = async (path: string, ...args: string[]) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          BUNA_KEEPER_DATABASE_URL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          PRACTICE_SENTENCES_PATH: path,
        },
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const stored = async () => {
    const store = await Store.open(databasePath);
    try {
      return await store.practiceSentences();
    } finally {
      await store.close();
    }
  };
  try {
    const early = await run(file, "--apply");
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /does not exist yet\. Deploy the app first/);
    const store = await Store.connect(databasePath);
    try {
      assert.deepEqual(
        (await store.db.query("SELECT to_regclass('practice_sentences') AS t"))
          .rows,
        [{ t: null }],
        "the seed creates no table",
      );
    } finally {
      await store.close();
    }
    await (await Store.open(databasePath)).close();

    const preview = await run(file);
    assert.equal(preview.exitCode, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout), {
      mode: "dry-run",
      target: `local ${databasePath}`,
      file,
      entries: entries.length,
      wouldInsert: entries.length,
      wouldUpdate: 0,
      unchanged: 0,
    });
    assert.deepEqual(await stored(), [], "a dry run writes nothing");

    const applied = JSON.parse((await run(file, "--apply")).stdout);
    assert.equal(applied.mode, "applied");
    assert.equal(applied.inserted, entries.length);
    assert.deepEqual(await stored(), entries);

    const rerun = JSON.parse((await run(file, "--apply")).stdout);
    assert.deepEqual(
      [rerun.inserted, rerun.updated, rerun.unchanged],
      [0, 0, entries.length],
    );

    const refused = await run(broken, "--apply");
    assert.equal(refused.exitCode, 1);
    assert.match(refused.stderr, /breaks the sentence rules/);
    assert.match(refused.stderr, /is not a form of the word/);
    assert.deepEqual(await stored(), entries, "a broken file writes nothing");

    assert.match((await run(file, "--force")).stderr, /Usage:/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
