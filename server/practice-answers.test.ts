import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { initialState, stateSchema, type AppState } from "../src/model.ts";
import { Store } from "./store.ts";
import {
  addPracticeAnswers,
  answerFillSchema,
  requirePrivatePath,
} from "./practice-answers.ts";

const execute = promisify(execFile);
const repository = fileURLToPath(new URL("..", import.meta.url));

const stored = (
  id: string,
  romanian: string,
  meaning: string,
  english: string,
  alsoAccepted = { he: [] as string[], en: [] as string[] },
) => ({
  id,
  romanian,
  meaning,
  english,
  alsoAccepted,
  example: "",
  connection: "a memory",
  source: "lesson",
  reviewedByTeacher: true,
  stage: "learning",
  due: "2026-11-30",
  successes: 3,
  section: "Family",
});

const state: AppState = stateSchema.parse({
  ...initialState,
  reviewCount: 4,
  words: [
    stored("mother", "mamă", "mother", "mother", { he: [], en: ["mom"] }),
    stored("water", "apă", "מים", "water"),
    stored("run", "a alerga", "לרוץ", "to run"),
    stored("read", "a citi", "לקרוא", ""),
  ],
});

const fill = answerFillSchema.parse([
  { id: "mother", addHebrew: ["אמא", "אִמָּא"], addEnglish: ["Mom", "mum"] },
  { id: "water", addHebrew: ["המים"], addEnglish: ["the water", "H2O"] },
  { id: "read", addHebrew: ["read"], addEnglish: ["to read", "לקרוא"] },
  { id: "gone", addHebrew: ["משהו"], addEnglish: ["something"] },
]);

test("the fill adds new answers by id, skips known ones and refuses the wrong language", () => {
  const result = addPracticeAnswers(state, fill, {});
  assert.equal(result.matched, 3);
  assert.deepEqual(result.unmatched, ["gone"]);
  assert.deepEqual(result.add, { he: 1, en: 3 });
  assert.deepEqual(
    result.alreadyPresent,
    { he: 2, en: 2 },
    "niqqud, case and articles make no new answer",
  );
  assert.deepEqual(
    result.rejected.map(({ id, language, reason }) => [id, language, reason]),
    [
      ["read", "he", "language"],
      ["read", "en", "language"],
    ],
  );
  const words = new Map<string, AppState["words"][number]>(
    result.state.words.map((word) => [word.id, word]),
  );
  assert.deepEqual(words.get("mother")?.alsoAccepted, {
    he: ["אמא"],
    en: ["mom", "mum"],
  });
  assert.deepEqual(words.get("water")?.alsoAccepted, { he: [], en: ["H2O"] });
  assert.deepEqual(words.get("read")?.alsoAccepted, {
    he: [],
    en: ["to read"],
  });
  assert.strictEqual(
    words.get("run"),
    state.words[2],
    "a word the fill does not name is untouched",
  );
  for (const word of result.state.words) {
    const before = state.words.find(({ id }) => id === word.id)!;
    const { alsoAccepted: _after, ...rest } = word;
    const { alsoAccepted: _before, ...was } = before;
    assert.deepEqual(rest, was, "no other field changes");
  }
  assert.deepEqual(result.lacking, { he: [], en: [] });
  assert.deepEqual(
    addPracticeAnswers(result.state, fill, {}).add,
    { he: 0, en: 0 },
    "a second run adds nothing",
  );
});

test("the fill counts each listed alternative as present, but not a typo of one", () => {
  const listed = stateSchema.parse({
    ...state,
    words: [
      stored("mother", "mamă", "mother / mom", "mother"),
      stored("water", "apă", "מים, מי שתייה", "water"),
    ],
  });
  const result = addPracticeAnswers(
    listed,
    [
      {
        id: "mother",
        addHebrew: [],
        addEnglish: ["mom", "MOM!", "momm", "mum"],
      },
      { id: "mother", addHebrew: [], addEnglish: ["mum"] },
      {
        id: "water",
        addHebrew: ["מי שתייה", "מַיִם", "מי ברז"],
        addEnglish: [],
      },
    ],
    {},
  );
  assert.deepEqual(result.alreadyPresent, { he: 2, en: 3 });
  assert.deepEqual(result.add, { he: 1, en: 2 });
  const words = new Map<string, AppState["words"][number]>(
    result.state.words.map((word) => [word.id, word]),
  );
  assert.deepEqual(words.get("mother")?.alsoAccepted.en, ["momm", "mum"]);
  assert.deepEqual(words.get("water")?.alsoAccepted.he, ["מי ברז"]);
});

test("the fill counts the private aliases as answers and keeps each list to 50", () => {
  const aliases = {
    water: { romanian: "apă", meaning: "מים", answers: ["H2O"] },
  };
  assert.deepEqual(addPracticeAnswers(state, fill, aliases).add, {
    he: 1,
    en: 2,
  });
  const full = stateSchema.parse({
    ...state,
    words: [
      stored("water", "apă", "מים", "water", {
        he: Array.from({ length: 50 }, (_, index) => `מים ${index}`),
        en: [],
      }),
    ],
  });
  const result = addPracticeAnswers(
    full,
    [{ id: "water", addHebrew: ["מי שתייה"], addEnglish: [] }],
    {},
  );
  assert.deepEqual(result.add, { he: 0, en: 0 });
  assert.equal(result.rejected[0]?.reason, "limit");
});

const gitMissing =
  spawnSync("git", ["--version"]).status !== 0 && "git is not installed";

test(
  "a fill file inside the repository must be ignored by Git",
  { skip: gitMissing },
  async () => {
    // Its own repository and .gitignore, so the test holds in a checkout
    // without .git, such as a deploy builder's.
    const outside = await mkdtemp(join(tmpdir(), "buna-private-path-"));
    const root = join(outside, "repo");
    try {
      await mkdir(root);
      execFileSync("git", ["init", "-q"], { cwd: root });
      await writeFile(join(root, ".gitignore"), "data/\n");
      assert.throws(
        () => requirePrivatePath(join(root, "src", "fill.json"), root),
        /inside the repository and not ignored by Git/,
      );
      assert.doesNotThrow(() =>
        requirePrivatePath(join(root, "data", "fill.json"), root),
      );
      assert.doesNotThrow(() =>
        requirePrivatePath(join(outside, "fill.json"), root),
      );
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  },
);

test("a fill file inside the repository is refused when Git cannot check it", async () => {
  const outside = await mkdtemp(join(tmpdir(), "buna-private-path-"));
  const root = join(outside, "checkout");
  const environment = { ...process.env };
  try {
    await mkdir(root);
    // A checkout without .git: stop Git from finding a repository above it.
    process.env.GIT_CEILING_DIRECTORIES = outside;
    assert.throws(
      () => requirePrivatePath(join(root, "data", "fill.json"), root),
      /Git could not confirm that it is ignored/,
    );
    assert.doesNotThrow(() =>
      requirePrivatePath(join(outside, "fill.json"), root),
    );
    // No git binary at all.
    process.env.PATH = "";
    assert.throws(
      () => requirePrivatePath(join(root, "data", "fill.json"), root),
      /Git could not confirm that it is ignored/,
    );
  } finally {
    process.env = environment;
    await rm(outside, { recursive: true, force: true });
  }
});

test("the fill script previews by default, backs up and applies once, and reruns as a no-op", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-answers-"));
  const databasePath = join(directory, "postgres"),
    fillPath = join(directory, "fill.json"),
    backups = join(directory, "backups");
  const environment = {
    ...process.env,
    NODE_ENV: "test",
    VERCEL: "",
    DATABASE_URL: "",
    DATABASE_PATH: databasePath,
    BACKUP_DIRECTORY: backups,
    APP_ORIGIN: "http://127.0.0.1:3000",
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const script = fileURLToPath(
    new URL("../scripts/add-practice-answers.ts", import.meta.url),
  );
  const run = async (...args: string[]) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await execute(process.execPath, [script, ...args], {
        env: environment,
      }).catch((failed) => failed);
    return { done, report: done.stdout ? JSON.parse(done.stdout) : null };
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
    await writeFile(fillPath, JSON.stringify(fill));
    const seeded = await workspace();

    const { report: preview } = await run(fillPath);
    assert.equal(preview.mode, "preview");
    assert.equal(preview.matched, 3);
    assert.deepEqual(preview.unmatched, ["gone"]);
    assert.deepEqual(preview.wouldAdd, { he: 1, en: 3 });
    assert.deepEqual(preview.alreadyPresent, { he: 2, en: 2 });
    assert.equal(preview.rejected.length, 2);
    assert.equal(preview.totalWords, 4);
    assert.equal(preview.revision, seeded.revision);
    assert.deepEqual(preview.stillLacking, { he: [], en: [] });
    assert.deepEqual(await workspace(), seeded, "a preview writes nothing");
    assert.deepEqual(await readdir(directory), ["fill.json", "postgres"]);

    const { report: applied } = await run(fillPath, "--apply");
    assert.equal(applied.mode, "applied");
    assert.deepEqual(applied.added, { he: 1, en: 3 });
    assert.equal(applied.revision, seeded.revision + 1);
    assert.equal((await readdir(backups)).length, 1, "the apply backs up");
    const after = await workspace();
    assert.deepEqual(
      after.state.words.find(({ id }) => id === "mother")?.alsoAccepted,
      { he: ["אמא"], en: ["mom", "mum"] },
    );
    assert.deepEqual(
      { ...after.state, words: [] },
      { ...seeded.state, words: [] },
      "nothing but words changes",
    );

    const { report: again } = await run(fillPath);
    assert.deepEqual(again.wouldAdd, { he: 0, en: 0 });
    const { report: reapplied } = await run(fillPath, "--apply");
    assert.deepEqual(reapplied.added, { he: 0, en: 0 });
    assert.equal(reapplied.revision, applied.revision, "a no-op saves nothing");

    const inside = join(repository, "src", "fill.json");
    const { done: refused } = await run(inside);
    assert.equal(refused.code, 1);
    assert.match(refused.stderr, /is inside the repository/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the fill script stops before saving when the backup fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-answers-"));
  const databasePath = join(directory, "postgres"),
    fillPath = join(directory, "fill.json");
  try {
    const store = await Store.open(databasePath);
    await store.save(state, (await store.workspace()).revision);
    await store.close();
    await writeFile(fillPath, JSON.stringify(fill));
    // A file where the backup directory should be makes mkdir fail.
    await writeFile(join(directory, "blocked"), "");
    const failed = await execute(
      process.execPath,
      [
        fileURLToPath(
          new URL("../scripts/add-practice-answers.ts", import.meta.url),
        ),
        fillPath,
        "--apply",
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: "test",
          VERCEL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          BACKUP_DIRECTORY: join(directory, "blocked", "backups"),
          APP_ORIGIN: "http://127.0.0.1:3000",
          TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        },
      },
    ).catch((error: { code: number; stdout: string }) => error);
    assert.equal((failed as { code: number }).code, 1);
    const reopened = await Store.open(databasePath);
    try {
      assert.deepEqual(
        (await reopened.workspace()).state,
        state,
        "nothing is saved",
      );
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
