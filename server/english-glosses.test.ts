import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { englishGlossProblem } from "../src/english.ts";
import { initialState, stateSchema, type AppState } from "../src/model.ts";
import { Store } from "./store.ts";
import {
  backfillEnglishGlosses,
  glossOrigins,
  glossPlanSchema,
} from "./english-glosses.ts";

const execute = promisify(execFile);

const stored = (
  id: string,
  romanian: string,
  meaning: string,
  english = "",
) => ({
  id,
  romanian,
  meaning,
  english,
  example: `${romanian}!`,
  connection: "a memory",
  source: "lesson",
  reviewedByTeacher: true,
  stage: "learning",
  due: "2026-11-30",
  successes: 3,
  section: "Verbs",
});

// Stored words as they could stand on the day the plan is applied.
const state: AppState = stateSchema.parse({
  ...initialState,
  reviewCount: 9,
  words: [
    stored("run", "a alerga", "לרוץ"),
    stored("tomorrow", "mâine", "tomorrow"),
    stored("edited-ro", "a citi ceva", "לקרוא"),
    stored("edited-meaning", "a scrie", "לכתוב מכתב"),
    stored("glossed", "a merge", "ללכת", "to walk"),
    stored("unplanned", "a dansa", "לרקוד"),
  ],
});

const plan = glossPlanSchema.parse({
  exportRevision: 630,
  generatedAt: "2026-11-22",
  words: [
    { id: "run", romanian: "a alerga", meaning: "לרוץ", english: "to run" },
    {
      id: "tomorrow",
      romanian: "mâine",
      meaning: "tomorrow",
      english: "tomorrow",
      origin: "app-meaning",
    },
    {
      id: "edited-ro",
      romanian: "a citi",
      meaning: "לקרוא",
      english: "to read",
    },
    {
      id: "edited-meaning",
      romanian: "a scrie",
      meaning: "לכתוב",
      english: "to write",
    },
    { id: "glossed", romanian: "a merge", meaning: "ללכת", english: "to go" },
    {
      id: "deleted",
      romanian: "a pleca",
      meaning: "לעזוב",
      english: "to leave",
    },
  ].map((word) => ({ origin: "inferred", ...word })),
});

const withoutEnglish = (words: AppState["words"]) =>
  words.map(({ english: _english, ...word }) => word);

test("the backfill adds planned glosses only to unchanged words without one", () => {
  const result = backfillEnglishGlosses(state, plan);
  assert.deepEqual(
    result.state.words.map((word) => [word.id, word.english]),
    [
      ["run", "to run"],
      ["tomorrow", "tomorrow"],
      ["edited-ro", ""],
      ["edited-meaning", ""],
      ["glossed", "to walk"],
      ["unplanned", ""],
    ],
  );
  assert.equal(result.set, 2);
  assert.deepEqual(result.byOrigin, { "app-meaning": 1, doc: 0, inferred: 1 });
  assert.equal(result.alreadySet, 1);
  assert.deepEqual(result.mismatched, [
    { id: "edited-ro", romanian: "a citi", reason: "romanian-changed" },
    { id: "edited-meaning", romanian: "a scrie", reason: "meaning-changed" },
    { id: "deleted", romanian: "a pleca", reason: "deleted" },
  ]);
  assert.equal(result.missingBefore, 5);
  assert.deepEqual(result.stillMissing, [
    { id: "edited-ro", romanian: "a citi ceva" },
    { id: "edited-meaning", romanian: "a scrie" },
    { id: "unplanned", romanian: "a dansa" },
  ]);
  assert.deepEqual(
    withoutEnglish(result.state.words),
    withoutEnglish(state.words),
    "no field but english changes",
  );
  assert.deepEqual({ ...result.state, words: [] }, { ...state, words: [] });

  const again = backfillEnglishGlosses(result.state, plan);
  assert.equal(again.set, 0);
  assert.equal(again.alreadySet, 3);
  assert.deepEqual(again.state, result.state);
});

test("the backfill reports a re-worded word as mismatched even when it already has a gloss", () => {
  const reworded = stateSchema.parse({
    ...initialState,
    words: [stored("sing", "a cânta", "לשיר בקול", "to sing aloud")],
  });
  const result = backfillEnglishGlosses(
    reworded,
    glossPlanSchema.parse({
      exportRevision: 630,
      generatedAt: "2026-11-22",
      words: [
        {
          id: "sing",
          romanian: "a cânta",
          meaning: "לשיר",
          english: "to sing",
          origin: "inferred",
        },
      ],
    }),
  );
  assert.equal(result.set, 0);
  assert.equal(result.alreadySet, 0);
  assert.deepEqual(result.mismatched, [
    { id: "sing", romanian: "a cânta", reason: "meaning-changed" },
  ]);
  assert.deepEqual(result.state, reworded, "the stored gloss stays");
});

test("a gloss plan refuses Hebrew or missing English, duplicate ids and edited app meanings", () => {
  const entry = {
    id: "run",
    romanian: "a alerga",
    meaning: "לרוץ",
    english: "to run",
    origin: "inferred",
  };
  const parses = (words: object[]) =>
    glossPlanSchema.safeParse({
      exportRevision: 1,
      generatedAt: "2026-11-22",
      words,
    }).success;
  assert.equal(parses([entry]), true);
  assert.equal(parses([{ ...entry, english: "" }]), false);
  assert.equal(parses([{ ...entry, english: "לרוץ" }]), false);
  assert.equal(parses([{ ...entry, origin: "guess" }]), false);
  assert.equal(parses([entry, { ...entry, english: "to sprint" }]), false);
  assert.equal(
    parses([
      { ...entry, meaning: "run", english: "to run", origin: "app-meaning" },
    ]),
    false,
  );
});

test("the backfill script previews by default, applies once, and reruns as a no-op", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-glosses-"));
  const databasePath = join(directory, "postgres"),
    planPath = join(directory, "plan.json");
  const environment = {
    ...process.env,
    NODE_ENV: "test",
    VERCEL: "",
    DATABASE_URL: "",
    DATABASE_PATH: databasePath,
    APP_ORIGIN: "http://127.0.0.1:3000",
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const script = fileURLToPath(
    new URL("../scripts/backfill-english-glosses.ts", import.meta.url),
  );
  const run = async (...args: string[]) => {
    const done: { stdout: string; code?: number } = await execute(
      process.execPath,
      [script, ...args],
      { env: environment },
    ).catch((failed: { stdout: string; code: number }) => failed);
    return { ...JSON.parse(done.stdout), exitCode: done.code ?? 0 };
  };
  const workspace = async () => {
    const store = await Store.open(databasePath);
    try {
      return await store.workspace();
    } finally {
      await store.close();
    }
  };
  try {
    const store = await Store.open(databasePath);
    await store.save(state, (await store.workspace()).revision);
    await store.close();
    await writeFile(planPath, JSON.stringify(plan));
    const seeded = await workspace();

    const preview = await run(planPath);
    assert.equal(preview.mode, "preview");
    assert.equal(preview.planned, 6);
    assert.equal(preview.wouldSet, 2);
    assert.equal(preview.alreadySet, 1);
    assert.deepEqual(
      preview.mismatched.map((word: { reason: string }) => word.reason),
      ["romanian-changed", "meaning-changed", "deleted"],
    );
    assert.equal(preview.missingBefore, 5);
    assert.equal(preview.stillMissing.length, 3);
    assert.equal(preview.totalWords, 6);
    assert.equal(preview.revision, seeded.revision);
    assert.deepEqual(await workspace(), seeded, "a preview writes nothing");
    assert.equal(preview.exitCode, 0, "a preview exits 0");

    const applied = await run(planPath, "--apply");
    assert.equal(applied.mode, "applied");
    assert.equal(applied.set, 2);
    assert.equal(
      applied.exitCode,
      1,
      "an apply that leaves words without English exits 1",
    );
    assert.equal(applied.revision, seeded.revision + 1);
    const after = await workspace();
    assert.equal(after.revision, seeded.revision + 1);
    assert.deepEqual(
      after.state.words.map((word) => word.english),
      ["to run", "tomorrow", "", "", "to walk", ""],
    );
    assert.deepEqual(
      withoutEnglish(after.state.words),
      withoutEnglish(state.words),
    );
    assert.deepEqual({ ...after.state, words: [] }, { ...state, words: [] });

    for (const args of [[planPath], [planPath, "--apply"]]) {
      const rerun = await run(...args);
      assert.equal(rerun.set ?? rerun.wouldSet, 0);
      assert.equal(rerun.alreadySet, 3);
      assert.equal(rerun.revision, after.revision);
    }
    assert.deepEqual(await workspace(), after, "a rerun writes nothing");

    for (const args of [[], [planPath, "--force"]])
      await assert.rejects(
        execute(process.execPath, [script, ...args], { env: environment }),
        /Usage: node scripts\/backfill-english-glosses\.ts PLAN\.json \[--apply\]/,
      );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

const planFile = JSON.parse(
  await readFile(
    new URL("../vocabulary/english-glosses-2026-11-22.json", import.meta.url),
    "utf8",
  ),
) as {
  words: { id: string; meaning: string; english: string; origin: string }[];
};
test("the checked-in gloss plan covers every word once and copies English meanings verbatim", () => {
  assert.equal(planFile.words.length, 754);
  assert.equal(new Set(planFile.words.map((word) => word.id)).size, 754);
  for (const word of planFile.words) {
    assert.ok(
      (glossOrigins as readonly string[]).includes(word.origin),
      `${word.id} has a known origin`,
    );
    if (word.origin === "app-meaning") {
      assert.equal(englishGlossProblem(word.meaning), null, word.id);
      assert.equal(word.english, word.meaning, word.id);
    } else {
      assert.notEqual(englishGlossProblem(word.meaning), null, word.id);
      assert.notEqual(englishGlossProblem(word.english), "hebrew", word.id);
    }
  }
  assert.equal(
    planFile.words.filter((word) => word.origin === "app-meaning").length,
    245,
  );
});

test("every gloss in the checked-in plan is usable English", () => {
  const plan = glossPlanSchema.parse(planFile);
  assert.equal(plan.words.length, 754);
});
