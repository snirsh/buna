import assert from "node:assert/strict";
import test from "node:test";
import fixture from "../server/writing.fixture.json" with { type: "json" };
import {
  asHomework,
  initialState,
  stateSchema,
  type Homework,
} from "./model.ts";
import {
  buildWritingHomework,
  confirmWritingSave,
  countWords,
  diffById,
  flushPendingDraft,
  formatPoints,
  isStudentWritingSubmission,
  phraseIdentity,
  phrasesForPrompt,
  placeWritingSubmission,
  promptIdentity,
  reuseWritingAttempt,
  rubricTotal,
  submissionMatchesPrompt,
  submitBlockers,
  wordCountStatus,
  WritingSaveConflict,
  writingContentSchema,
  writingSaveResult,
  writingTaskRules,
  type WritingPrompt,
} from "./writing.ts";

const content = writingContentSchema.parse(fixture);
const letter = content.prompts[0] as WritingPrompt;
const story = content.prompts[1] as WritingPrompt;

function words(count: number): string {
  return Array.from({ length: count }, (_, index) => `cuvant${index}`).join(
    " ",
  );
}

test("the fake fixture is the only writing content, and it matches the exam ranges", () => {
  assert.equal(writingTaskRules.A.minWords, 70);
  assert.equal(writingTaskRules.A.maxWords, 80);
  assert.equal(writingTaskRules.B.minWords, 90);
  assert.equal(writingTaskRules.B.maxWords, 100);
  assert.equal(content.prompts.length, 2);
  assert.equal(content.phrases.length, 2);
  assert.ok(content.prompts.every((prompt) => prompt.prompt.includes("Zuzu")));
  assert.equal(
    writingContentSchema.safeParse({
      prompts: [{ ...letter, register: "narration" }],
      phrases: [],
    }).success,
    false,
  );
  assert.equal(
    writingContentSchema.safeParse({
      prompts: [{ ...letter, minWords: 90, maxWords: 100 }],
      phrases: [],
    }).success,
    false,
  );
  assert.equal(
    writingContentSchema.safeParse({
      prompts: [letter, letter],
      phrases: [],
    }).success,
    false,
  );
  assert.equal(
    writingContentSchema.safeParse({
      prompts: [],
      phrases: [{ ...content.phrases[0], gloss: "  " }],
    }).success,
    false,
  );
});

test("word count ignores extra spaces and the counter knows the target range", () => {
  assert.equal(countWords("  "), 0);
  assert.equal(countWords("  unu   doi  "), 2);
  assert.equal(countWords("bună-ziua"), 1);
  assert.equal(wordCountStatus(69, 70, 80), "short");
  assert.equal(wordCountStatus(70, 70, 80), "ready");
  assert.equal(wordCountStatus(81, 70, 80), "long");
});

test("a letter can be submitted only inside 70 to 80 words with every point ticked", () => {
  const covered = [true, true];
  assert.deepEqual(submitBlockers(words(70), letter, covered), []);
  assert.deepEqual(submitBlockers(words(80), letter, covered), []);
  assert.deepEqual(submitBlockers(words(69), letter, [false, false]), [
    "Write at least 70 words.",
    "Tick every point the task asks you to cover.",
  ]);
  assert.deepEqual(submitBlockers(words(81), letter, [true, false]), [
    "Shorten it to 80 words or fewer.",
    "Tick the point still to cover.",
  ]);
});

test("a built submission is unmarked homework and matches its prompt", () => {
  const task = asHomework(
    buildWritingHomework({
      id: "letter-1",
      prompt: letter,
      text: `  ${words(75)}  `,
      due: "2026-11-28",
    }),
  );
  assert.equal(task.work.kind, "submitted");
  assert.equal(task.title, "Writing task A: shopping");
  assert.equal(task.minutes, 20);
  assert.equal(task.lessonTitle, "B1 writing · Informal");
  assert.equal(
    countWords(task.work.kind === "submitted" ? task.work.text : ""),
    75,
  );
  assert.equal(isStudentWritingSubmission(task), true);
  assert.equal(submissionMatchesPrompt(task, letter), true);
  assert.equal(
    submissionMatchesPrompt({ ...task, title: "Other" }, letter),
    false,
  );
  const mergedPoints = {
    ...task,
    writing: task.writing && {
      ...task.writing,
      supportPoints: [letter.supportPoints.join("\n")],
    },
  };
  assert.equal(submissionMatchesPrompt(mergedPoints, letter), false);
  assert.equal(
    isStudentWritingSubmission(
      asHomework(
        buildWritingHomework({
          id: "short",
          prompt: letter,
          text: "prea scurt",
          due: "2026-11-28",
        }),
      ),
    ),
    false,
  );
  const marked = {
    ...task,
    writing: task.writing && {
      ...task.writing,
      scores: {
        communicative: 2,
        complexity: 2.5,
        organisation: 2,
        accuracy: 1.5,
      } as const,
    },
  };
  assert.equal(isStudentWritingSubmission(marked), false);
  assert.equal(marked.writing && rubricTotal(marked.writing.scores), 8);
  assert.equal(formatPoints(2.5), "2.5");
  assert.equal(formatPoints(10), "10");
});

test("phrases for a letter include its register and neutral connectors", () => {
  assert.deepEqual(
    phrasesForPrompt(content.phrases, letter).map((phrase) => phrase.id),
    ["fixture-connector", "fixture-opening"],
  );
  assert.deepEqual(
    phrasesForPrompt(content.phrases, story).map((phrase) => phrase.id),
    ["fixture-connector"],
  );
});

test("an import diff inserts missing ids, reports edits, and never counts a deletion", () => {
  const stored = [letter];
  const edited = { ...letter, prompt: `${letter.prompt} Edited.` };
  const diff = diffById(stored, [edited, story], promptIdentity);
  assert.deepEqual(diff, {
    inFile: 2,
    insert: 1,
    unchanged: 0,
    differed: ["fixture-task-a"],
    notInFile: 0,
  });
  assert.equal(
    diffById(content.phrases, [content.phrases[0]], phraseIdentity).notInFile,
    1,
  );
});

test("a conflicting save keeps the letter and retries on the latest workspace", async () => {
  const task = asHomework(
    buildWritingHomework({
      id: "letter-1",
      prompt: letter,
      text: words(72),
      due: "2026-11-28",
    }),
  );
  const other: Homework = {
    ...task,
    id: task.id.replace("letter-1", "other-drill") as Homework["id"],
    title: "Extra drill",
    instructions: "Write one sentence.",
    minutes: 10,
    lessonTitle: "Romanian practice",
    work: { kind: "todo", draft: "" },
    writing: undefined,
  };
  const newer = { ...initialState, homework: [other] };
  let puts = 0;
  const saved = await confirmWritingSave({
    task,
    state: initialState,
    revision: 1,
    put: (state, revision) => {
      puts += 1;
      if (puts === 1) {
        assert.equal(revision, 1);
        throw Object.assign(new Error("stale"), { status: 409 });
      }
      assert.equal(revision, 2);
      assert.equal(state.homework[0]?.id, task.id);
      assert.ok(state.homework.some((item) => item.id === other.id));
      return Promise.resolve({ state, revision: 3 });
    },
    load: () => Promise.resolve({ state: newer, revision: 2 }),
  });
  assert.equal(saved.revision, 3);
  assert.equal(puts, 2);
  assert.equal(
    placeWritingSubmission(saved.state, task).homework.filter(
      (item) => item.id === task.id,
    ).length,
    1,
  );
});

test("a second conflict leaves the letter unsent", async () => {
  const task = asHomework(
    buildWritingHomework({
      id: "letter-2",
      prompt: letter,
      text: words(72),
      due: "2026-11-28",
    }),
  );
  await assert.rejects(
    () =>
      confirmWritingSave({
        task,
        state: initialState,
        revision: 1,
        put: () =>
          Promise.reject(Object.assign(new Error("stale"), { status: 409 })),
        load: () => Promise.resolve({ state: initialState, revision: 4 }),
      }),
    (error: unknown) => {
      assert.ok(error instanceof WritingSaveConflict);
      assert.equal(error.task.id, task.id);
      assert.match(error.message, /still in the editor/);
      return true;
    },
  );
});

test("a writing save keeps an edit made after the request started", () => {
  const task = asHomework(
    buildWritingHomework({
      id: "letter-kept",
      prompt: letter,
      text: words(72),
      due: "2026-11-28",
    }),
  );
  const saved = placeWritingSubmission(initialState, task);
  assert.deepEqual(
    writingSaveResult({
      baseline: initialState,
      current: initialState,
      saved,
      task,
    }),
    { state: saved, pending: false },
  );
  const edited = {
    ...initialState,
    homework: initialState.homework.map((item, index) =>
      index === 0
        ? { ...item, title: "Edited while the letter was saving" }
        : item,
    ),
  };
  const applied = writingSaveResult({
    baseline: initialState,
    current: edited,
    saved,
    task,
  });
  assert.equal(applied.pending, true);
  assert.equal(applied.state.homework[0]?.id, task.id);
  assert.ok(
    applied.state.homework.some(
      (item) => item.title === "Edited while the letter was saving",
    ),
  );
});

test("a letter save flushes a pending edit and stops when that edit fails", async () => {
  let dirty = true;
  let timer = true;
  let failed = false;
  let persists = 0;
  const flushed = await flushPendingDraft({
    isDirty: () => dirty,
    isSaving: () => false,
    hasTimer: () => timer,
    clearTimer: () => {
      timer = false;
    },
    hasFailed: () => failed,
    persist: () => {
      persists += 1;
      dirty = false;
      return Promise.resolve(true);
    },
    wait: () => Promise.resolve(),
  });
  assert.equal(flushed, true);
  assert.equal(persists, 1);
  assert.equal(timer, false);

  dirty = true;
  const stopped = await flushPendingDraft({
    isDirty: () => dirty,
    isSaving: () => false,
    hasTimer: () => false,
    clearTimer: () => undefined,
    hasFailed: () => failed,
    persist: () => {
      failed = true;
      return Promise.resolve(false);
    },
    wait: () => Promise.resolve(),
  });
  assert.equal(stopped, false);
  assert.equal(dirty, true);
});

test("an uncertain letter save reuses the same homework id", () => {
  const task = asHomework(
    buildWritingHomework({
      id: "letter-kept",
      prompt: letter,
      text: words(72),
      due: "2026-11-28",
    }),
  );
  assert.equal(
    reuseWritingAttempt(task, letter, `  ${words(72)}  `)?.id,
    task.id,
  );
  assert.equal(reuseWritingAttempt(task, letter, words(73)), null);
  assert.equal(reuseWritingAttempt(null, letter, words(72)), null);
});

test("homework saved before writing practice still parses", () => {
  const raw = JSON.parse(JSON.stringify(initialState)) as {
    homework: { writing?: unknown }[];
  };
  assert.equal("writing" in raw.homework[0], false);
  assert.equal(stateSchema.parse(raw).homework[0]?.writing, undefined);
});
