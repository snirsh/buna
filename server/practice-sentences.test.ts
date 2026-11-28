import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
