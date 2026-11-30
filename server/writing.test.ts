import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import fixture from "./writing.fixture.json" with { type: "json" };
import { createApplication, type Config } from "./index.ts";
import { ApiError, Store } from "./store.ts";
import { authorizeSave, preserveStoredLearningFields } from "./policy.ts";
import {
  asHomework,
  initialState,
  taskId,
  type AppState,
  type Homework,
} from "../src/model.ts";
import { workspaceSchema } from "../src/api.ts";
import {
  buildWritingHomework,
  writingContentSchema,
  type WritingContent,
  type WritingPrompt,
} from "../src/writing.ts";

const content = writingContentSchema.parse(fixture);
const letter = content.prompts[0];
const story = content.prompts[1];
if (!letter || !story) throw new Error("Fixture prompts missing.");

const student = {
  email: "owner@example.com",
  role: "student" as const,
  name: "Snir",
};
const teacher = {
  email: "teacher@example.com",
  role: "teacher" as const,
  name: "Teacher",
};

function words(count: number): string {
  return Array.from({ length: count }, (_, index) => `cuvant${index}`).join(
    " ",
  );
}
function submission(
  prompt: WritingPrompt,
  count: number,
  id = "writing-1",
): Homework {
  return asHomework(
    buildWritingHomework({
      id,
      prompt,
      text: words(count),
      due: "2026-11-28",
    }),
  );
}
function withHomework(homework: Homework[]): AppState {
  return { ...initialState, homework };
}
function denied(run: () => void) {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 403);
    return true;
  });
}

test("Snir can add an unmarked writing submission and cannot invent other homework", () => {
  const task = submission(letter, 70);
  authorizeSave(
    student,
    initialState,
    withHomework([...initialState.homework, task]),
  );
  authorizeSave(
    student,
    initialState,
    withHomework([
      ...initialState.homework,
      submission(story, 90, "writing-b"),
    ]),
  );
  authorizeSave(student, initialState, {
    ...initialState,
    homework: initialState.homework.map((item) =>
      item.work.kind === "todo"
        ? { ...item, work: { kind: "todo", draft: "Bună dimineața." } }
        : item,
    ),
  });
  denied(() =>
    authorizeSave(
      student,
      initialState,
      withHomework(initialState.homework.slice(1)),
    ),
  );
  denied(() =>
    authorizeSave(
      student,
      initialState,
      withHomework([
        ...initialState.homework,
        {
          id: taskId.parse("extra-task"),
          title: "Extra",
          instructions: "Write one line.",
          minutes: 10,
          due: "2026-11-28",
          lessonTitle: "Romanian practice",
          work: { kind: "todo", draft: "" },
        },
      ]),
    ),
  );
  denied(() =>
    authorizeSave(
      student,
      initialState,
      withHomework([
        ...initialState.homework,
        { ...task, title: "Not the writing title" },
      ]),
    ),
  );
  denied(() =>
    authorizeSave(
      student,
      initialState,
      withHomework([...initialState.homework, submission(letter, 69, "short")]),
    ),
  );
  denied(() =>
    authorizeSave(
      student,
      initialState,
      withHomework([...initialState.homework, submission(letter, 81, "long")]),
    ),
  );
  denied(() =>
    authorizeSave(
      student,
      initialState,
      withHomework([
        ...initialState.homework,
        {
          ...task,
          writing: task.writing && {
            ...task.writing,
            scores: {
              communicative: 2,
              complexity: null,
              organisation: null,
              accuracy: null,
            },
          },
        },
      ]),
    ),
  );
});

test("the teacher marks all four criteria and cannot change the prompt", () => {
  const task = submission(letter, 75);
  const before = withHomework([...initialState.homework, task]);
  const text = task.work.kind === "submitted" ? task.work.text : "";
  const scores = {
    communicative: 2,
    complexity: 2.5,
    organisation: 2,
    accuracy: 1.5,
  } as const;
  const reviewed: Homework = {
    ...task,
    writing: task.writing && { ...task.writing, scores },
    work: { kind: "reviewed", text, feedback: "The blue hats are clear." },
  };
  authorizeSave(
    teacher,
    before,
    withHomework([...initialState.homework, reviewed]),
  );
  denied(() =>
    authorizeSave(
      teacher,
      before,
      withHomework([
        ...initialState.homework,
        {
          ...reviewed,
          writing: reviewed.writing && {
            ...reviewed.writing,
            sphere: "health",
          },
        },
      ]),
    ),
  );
  denied(() =>
    authorizeSave(
      teacher,
      before,
      withHomework([
        ...initialState.homework,
        {
          ...reviewed,
          writing: reviewed.writing && {
            ...reviewed.writing,
            scores: { ...scores, accuracy: null },
          },
        },
      ]),
    ),
  );
  denied(() =>
    authorizeSave(
      teacher,
      before,
      withHomework([
        ...initialState.homework,
        {
          ...reviewed,
          work: { kind: "reviewed", text, feedback: "   " },
        },
      ]),
    ),
  );
  denied(() =>
    authorizeSave(
      teacher,
      before,
      withHomework([
        ...initialState.homework,
        {
          ...task,
          writing: task.writing && { ...task.writing, scores },
        },
      ]),
    ),
  );
  denied(() =>
    authorizeSave(
      teacher,
      before,
      withHomework([
        ...initialState.homework,
        { ...reviewed, instructions: "A different prompt." },
      ]),
    ),
  );
  denied(() =>
    authorizeSave(
      teacher,
      before,
      withHomework([
        ...initialState.homework,
        { ...task, instructions: "A different prompt." },
      ]),
    ),
  );
  const plain = asHomework({
    id: taskId.parse("plain-drill"),
    title: "Extra drill",
    instructions: "Write one sentence.",
    minutes: 10,
    due: "2026-11-29",
    lessonTitle: "Romanian practice",
    work: { kind: "todo", draft: "" },
  });
  authorizeSave(
    teacher,
    withHomework([plain, ...before.homework]),
    withHomework([
      { ...plain, instructions: "Write two sentences." },
      ...before.homework,
    ]),
  );
  authorizeSave(
    teacher,
    withHomework([plain, ...before.homework]),
    withHomework([{ ...plain, title: "Renamed drill" }, ...before.homework]),
  );
  for (const stored of [task, reviewed]) {
    for (const change of [
      { title: "Renamed writing" },
      { minutes: stored.minutes + 5 },
      { lessonTitle: "A different lesson" },
    ]) {
      denied(() =>
        authorizeSave(
          teacher,
          before,
          withHomework([...initialState.homework, { ...stored, ...change }]),
        ),
      );
    }
  }
  denied(() =>
    authorizeSave(
      student,
      before,
      withHomework([
        ...initialState.homework,
        {
          ...task,
          work: {
            kind: "submitted",
            text: words(75).replace("cuvant0", "cuvantX"),
          },
        },
      ]),
    ),
  );
  authorizeSave(
    teacher,
    before,
    withHomework([
      {
        id: taskId.parse("teacher-added"),
        title: "Extra drill",
        instructions: "Write one sentence.",
        minutes: 10,
        due: "2026-11-29",
        lessonTitle: "Romanian practice",
        work: { kind: "todo", draft: "" },
      },
      ...before.homework,
    ]),
  );
});

test("an older save that omits writing keeps the stored rubric", () => {
  const task = submission(letter, 70);
  const stored = withHomework([...initialState.homework, task]);
  const preserved = preserveStoredLearningFields(
    {
      revision: 3,
      state: {
        ...stored,
        homework: stored.homework.map((item) => {
          if (item.id !== task.id) return item;
          const { writing: _writing, ...rest } = item;
          return rest;
        }),
      },
    },
    stored,
  ) as { state: AppState };
  assert.equal(
    preserved.state.homework.find((item) => item.id === task.id)?.writing
      ?.promptId,
    letter.id,
  );
  const marked: Homework = {
    ...task,
    writing: task.writing && {
      ...task.writing,
      scores: {
        communicative: 2,
        complexity: 2,
        organisation: 2,
        accuracy: 2,
      },
    },
  };
  const explicit = preserveStoredLearningFields(
    {
      revision: 4,
      state: {
        ...stored,
        homework: stored.homework.map((item) =>
          item.id === task.id ? marked : item,
        ),
      },
    },
    stored,
  ) as { state: AppState };
  assert.equal(
    explicit.state.homework.find((item) => item.id === task.id)?.writing?.scores
      .communicative,
    2,
  );
  const word = stored.words[0];
  if (!word) throw new Error("missing word");
  const { english: _english, ...rawWord } = word;
  const glosses = preserveStoredLearningFields(
    {
      revision: 1,
      state: { ...stored, words: [rawWord, ...stored.words.slice(1)] },
    },
    stored,
  ) as { state: AppState };
  assert.equal(glosses.state.words[0]?.english, word.english);
});

function sorted(value: WritingContent): WritingContent {
  return {
    prompts: [...value.prompts].sort(
      (a, b) =>
        a.task.localeCompare(b.task) ||
        a.sphere.localeCompare(b.sphere) ||
        a.register.localeCompare(b.register) ||
        a.id.localeCompare(b.id),
    ),
    phrases: [...value.phrases].sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) ||
        a.register.localeCompare(b.register) ||
        a.id.localeCompare(b.id),
    ),
  };
}

test("the writing import defaults to data/writing, outside the exam directory", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-writing-default-"));
  const script = fileURLToPath(
    new URL("../scripts/import-writing-content.ts", import.meta.url),
  );
  const env = { ...process.env };
  delete env.WRITING_CONTENT_PATH;
  env.BUNA_KEEPER_DATABASE_URL = "";
  env.DATABASE_URL = "";
  env.DATABASE_PATH = join(directory, "database");
  const done: { stdout: string; stderr: string; code?: number } =
    await promisify(execFile)(process.execPath, [script], {
      cwd: directory,
      env,
    }).catch(
      (failed: { stdout: string; stderr: string; code: number }) => failed,
    );
  try {
    assert.equal(done.code ?? 0, 1);
    assert.match(
      done.stderr,
      /No writing content at data\/writing\/writing\.json/,
    );
    assert.doesNotMatch(done.stderr, /data\/exam/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the import is add-only: preview writes nothing, edits are reported, rows stay", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-writing-"));
  const databasePath = join(directory, "database");
  const file = join(directory, "writing.json");
  const broken = join(directory, "broken.json");
  const edited = join(directory, "edited.json");
  await writeFile(file, JSON.stringify(content));
  await writeFile(
    broken,
    JSON.stringify({
      prompts: [{ ...letter, register: "narration" }],
      phrases: [],
    }),
  );
  const connector = content.phrases.find(
    (phrase) => phrase.id === "fixture-connector",
  );
  if (!connector) throw new Error("Fixture connector missing.");
  const editedContent = writingContentSchema.parse({
    prompts: content.prompts.map((prompt) =>
      prompt.id === letter.id ? { ...prompt, teacherChecked: true } : prompt,
    ),
    phrases: [
      connector,
      {
        id: "fixture-thanks",
        kind: "thanks",
        register: "informal",
        romanian: "Mulțumesc, Zuzu.",
        gloss: "Thank you, Zuzu.",
        tags: ["fixture"],
      },
    ],
  });
  await writeFile(edited, JSON.stringify(editedContent));
  const script = fileURLToPath(
    new URL("../scripts/import-writing-content.ts", import.meta.url),
  );
  const run = async (path: string, ...args: string[]) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env: {
          ...process.env,
          BUNA_KEEPER_DATABASE_URL: "",
          DATABASE_URL: "",
          DATABASE_PATH: databasePath,
          WRITING_CONTENT_PATH: path,
        },
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const stored = async () => {
    const store = await Store.open(databasePath);
    try {
      return {
        prompts: await store.writingPrompts(),
        phrases: await store.phraseBank(),
      };
    } finally {
      await store.close();
    }
  };
  try {
    const early = await run(file, "--apply");
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /does not exist yet\. Deploy the app first/);
    const bare = await Store.connect(databasePath);
    try {
      assert.deepEqual(
        (
          await bare.db.query(
            "SELECT to_regclass('writing_prompts') AS prompts, to_regclass('phrase_bank') AS phrases",
          )
        ).rows,
        [{ prompts: null, phrases: null }],
      );
    } finally {
      await bare.close();
    }
    await (await Store.open(databasePath)).close();

    const preview = JSON.parse((await run(file)).stdout);
    assert.equal(preview.mode, "dry-run");
    assert.equal(preview.deletes, 0);
    assert.deepEqual(preview.prompts, {
      inFile: 2,
      wouldInsert: 2,
      unchanged: 0,
      differed: [],
      notInFile: 0,
    });
    assert.deepEqual(await stored(), { prompts: [], phrases: [] });

    const applied = JSON.parse((await run(file, "--apply")).stdout);
    assert.equal(applied.mode, "applied");
    assert.equal(applied.prompts.inserted, 2);
    assert.equal(applied.phrases.inserted, 2);
    assert.deepEqual(await stored(), sorted(content));

    const again = JSON.parse((await run(file, "--apply")).stdout);
    assert.equal(again.prompts.inserted, 0);
    assert.equal(again.prompts.unchanged, 2);
    assert.equal(again.phrases.unchanged, 2);

    const previewEdit = JSON.parse((await run(edited)).stdout);
    assert.deepEqual(previewEdit.prompts.differed, [letter.id]);
    assert.equal(previewEdit.prompts.wouldInsert, 0);
    assert.equal(previewEdit.phrases.wouldInsert, 1);
    assert.equal(previewEdit.phrases.notInFile, 1);
    assert.match(previewEdit.note, /new id/);
    assert.equal((await stored()).prompts[0]?.teacherChecked, false);

    const appliedEdit = JSON.parse((await run(edited, "--apply")).stdout);
    assert.deepEqual(appliedEdit.prompts.differed, [letter.id]);
    assert.equal(appliedEdit.phrases.inserted, 1);
    const after = await stored();
    assert.equal(
      after.prompts.find((prompt) => prompt.id === letter.id)?.teacherChecked,
      false,
    );
    assert.ok(after.phrases.some((phrase) => phrase.id === "fixture-opening"));
    assert.ok(after.phrases.some((phrase) => phrase.id === "fixture-thanks"));
    assert.equal(
      after.phrases.find((phrase) => phrase.id === "fixture-connector")?.hebrew,
      "בנוסף, זוזו מחכה.",
    );

    const refused = await run(broken, "--apply");
    assert.equal(refused.exitCode, 1);
    assert.match(refused.stderr, /breaks the writing content rules/);
    assert.equal((await stored()).phrases.length, after.phrases.length);
    assert.match((await run(file, "--force")).stderr, /Usage:/);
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

test("submitting writing goes through homework and the teacher fills the rubric", async () => {
  const dir = await mkdtemp(join(tmpdir(), "buna-writing-http-"));
  const config = settings(join(dir, "database"));
  const app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  async function call(
    path: string,
    method = "GET",
    data?: unknown,
    cookie = "",
  ) {
    return fetch(config.origin + path, {
      method,
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  }
  async function claim(email: string, role: "student" | "teacher") {
    const response = await call("/api/claim", "POST", {
      token: await app.store.invite(email, role),
      password: "long-enough-password",
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  }
  try {
    assert.equal((await call("/api/writing")).status, 401);
    const owner = await claim("owner@example.com", "student");
    const reviewer = await claim("teacher@example.com", "teacher");
    const empty = await call("/api/writing", "GET", undefined, owner);
    assert.equal(empty.status, 200);
    assert.equal(empty.headers.get("cache-control"), "no-store");
    assert.deepEqual(await empty.json(), { prompts: [], phrases: [] });
    assert.equal(
      (await call("/api/writing", "GET", undefined, reviewer)).status,
      200,
    );

    const current = workspaceSchema.parse(
      await (await call("/api/state", "GET", undefined, owner)).json(),
    );
    const forged = submission(
      { ...letter, id: "missing-prompt" },
      70,
      "forged",
    );
    const rejected = await call(
      "/api/state",
      "PUT",
      {
        revision: current.revision,
        state: { ...current.state, homework: [forged] },
      },
      owner,
    );
    assert.equal(rejected.status, 400);
    assert.match(await rejected.text(), /not in the app/);
    assert.equal(
      workspaceSchema.parse(
        await (await call("/api/state", "GET", undefined, owner)).json(),
      ).state.homework.length,
      0,
    );

    const short = await call(
      "/api/state",
      "PUT",
      {
        revision: current.revision,
        state: {
          ...current.state,
          homework: [submission(letter, 10, "short")],
        },
      },
      owner,
    );
    assert.equal(short.status, 403);

    assert.equal(
      (await app.store.applyWritingContent(content)).prompts.insert,
      2,
    );
    const catalog = writingContentSchema.parse(
      await (await call("/api/writing", "GET", undefined, owner)).json(),
    );
    assert.deepEqual(
      catalog.prompts.map((prompt) => prompt.id),
      [letter.id, story.id],
    );

    const saved = await call(
      "/api/state",
      "PUT",
      {
        revision: current.revision,
        state: {
          ...current.state,
          homework: [submission(letter, 72, "submitted-letter")],
        },
      },
      owner,
    );
    assert.equal(saved.status, 200, await saved.clone().text());
    const workspace = workspaceSchema.parse(await saved.json());
    const task = workspace.state.homework[0];
    assert.equal(task?.work.kind, "submitted");
    assert.equal(task?.writing?.scores.communicative, null);
    assert.equal(task?.writing?.promptId, letter.id);

    if (!task?.writing || task.work.kind !== "submitted")
      throw new Error("submission missing");
    const marked = await call(
      "/api/state",
      "PUT",
      {
        revision: workspace.revision,
        state: {
          ...workspace.state,
          homework: [
            {
              ...task,
              writing: {
                ...task.writing,
                scores: {
                  communicative: 2,
                  complexity: 2.5,
                  organisation: 2,
                  accuracy: 1.5,
                },
              },
              work: {
                kind: "reviewed",
                text: task.work.text,
                feedback: "The blue hats are clear.",
              },
            },
          ],
        },
      },
      reviewer,
    );
    assert.equal(marked.status, 200, await marked.clone().text());
    const reviewed = workspaceSchema.parse(await marked.json());
    assert.equal(reviewed.state.homework[0]?.work.kind, "reviewed");
    assert.equal(reviewed.state.homework[0]?.writing?.scores.accuracy, 1.5);

    const changed = await call(
      "/api/state",
      "PUT",
      {
        revision: reviewed.revision,
        state: {
          ...reviewed.state,
          homework: [
            {
              ...reviewed.state.homework[0],
              work: {
                kind: "submitted",
                text: words(72),
              },
            },
          ],
        },
      },
      owner,
    );
    assert.equal(changed.status, 403);

    const body = structuredClone(reviewed);
    const kept = body.state.homework[0];
    if (kept) delete kept.writing;
    const restored = await call(
      "/api/state",
      "PUT",
      { revision: reviewed.revision, state: body.state },
      owner,
    );
    assert.equal(restored.status, 200, await restored.clone().text());
    const roundTrip = workspaceSchema.parse(await restored.json());
    assert.equal(roundTrip.state.homework[0]?.writing?.promptId, letter.id);
    assert.equal(roundTrip.state.homework[0]?.writing?.scores.accuracy, 1.5);

    const head = workspaceSchema.parse(
      await (await call("/api/state", "GET", undefined, owner)).json(),
    );
    const bumped = await call(
      "/api/state",
      "PUT",
      {
        revision: head.revision,
        state: {
          ...head.state,
          homework: [
            {
              id: "teacher-drill",
              title: "Extra drill",
              instructions: "Write one sentence.",
              minutes: 10,
              due: "2026-11-28",
              lessonTitle: "Romanian practice",
              work: { kind: "todo", draft: "" },
            },
            ...head.state.homework,
          ],
        },
      },
      reviewer,
    );
    assert.equal(bumped.status, 200, await bumped.clone().text());
    const stale = await call(
      "/api/state",
      "PUT",
      {
        revision: head.revision,
        state: {
          ...head.state,
          homework: [
            submission(letter, 72, "rebased-letter"),
            ...head.state.homework,
          ],
        },
      },
      owner,
    );
    assert.equal(stale.status, 409);
    const latest = workspaceSchema.parse(
      await (await call("/api/state", "GET", undefined, owner)).json(),
    );
    assert.equal(
      latest.state.homework.some((item) => item.id === "rebased-letter"),
      false,
    );
    const retry = await call(
      "/api/state",
      "PUT",
      {
        revision: latest.revision,
        state: {
          ...latest.state,
          homework: [
            submission(letter, 72, "rebased-letter"),
            ...latest.state.homework,
          ],
        },
      },
      owner,
    );
    assert.equal(retry.status, 200, await retry.clone().text());
    const merged = workspaceSchema.parse(await retry.json());
    assert.ok(
      merged.state.homework.some((item) => item.id === "rebased-letter"),
    );
    assert.ok(
      merged.state.homework.some((item) => item.id === "teacher-drill"),
    );

    const forgedImport = await call(
      "/api/import",
      "POST",
      {
        revision: merged.revision,
        state: {
          ...merged.state,
          homework: [
            submission(
              { ...letter, id: "missing-prompt" },
              72,
              "missing-letter",
            ),
            ...merged.state.homework,
          ],
        },
      },
      owner,
    );
    assert.equal(forgedImport.status, 400);
    assert.equal(
      workspaceSchema.parse(
        await (await call("/api/state", "GET", undefined, owner)).json(),
      ).revision,
      merged.revision,
    );
    const scored = submission(letter, 73, "imported-letter");
    const acceptedImport = await call(
      "/api/import",
      "POST",
      {
        revision: merged.revision,
        state: {
          ...merged.state,
          homework: [
            {
              ...scored,
              writing: scored.writing && {
                ...scored.writing,
                scores: {
                  communicative: 2,
                  complexity: 2,
                  organisation: 2,
                  accuracy: 2,
                },
              },
            },
            {
              id: "imported-drill",
              title: "Imported drill",
              instructions: "Write one sentence.",
              minutes: 10,
              due: "2026-11-28",
              lessonTitle: "Romanian practice",
              work: { kind: "todo", draft: "" },
            },
            ...merged.state.homework,
          ],
        },
      },
      owner,
    );
    assert.equal(
      acceptedImport.status,
      200,
      await acceptedImport.clone().text(),
    );
    const imported = workspaceSchema.parse(await acceptedImport.json());
    const row = imported.state.homework.find(
      (item) => item.id === "imported-letter",
    );
    assert.equal(row?.work.kind, "submitted");
    assert.equal(row?.writing?.scores.communicative, null);
    assert.equal(
      imported.state.homework.find((item) => item.id === "submitted-letter")
        ?.writing?.scores.accuracy,
      1.5,
    );
    assert.ok(
      imported.state.homework.some((item) => item.id === "imported-drill"),
    );
    assert.equal(
      imported.state.homework.find((item) => item.id === "rebased-letter")
        ?.writing?.scores.communicative,
      null,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
