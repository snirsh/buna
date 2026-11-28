import assert from "node:assert/strict";
import test from "node:test";
import fixture from "../server/writing.fixture.json" with { type: "json" };
import { asHomework, initialState, stateSchema } from "./model.ts";
import {
  buildWritingHomework,
  countWords,
  diffById,
  formatPoints,
  isStudentWritingSubmission,
  phraseIdentity,
  phrasesForPrompt,
  promptIdentity,
  rubricTotal,
  submissionMatchesPrompt,
  submitBlockers,
  wordCountStatus,
  writingContentSchema,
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

test("homework saved before writing practice still parses", () => {
  const raw = JSON.parse(JSON.stringify(initialState)) as {
    homework: { writing?: unknown }[];
  };
  assert.equal("writing" in raw.homework[0], false);
  assert.equal(stateSchema.parse(raw).homework[0]?.writing, undefined);
});
