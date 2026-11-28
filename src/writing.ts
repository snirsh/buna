import { z } from "zod";
import type { AppState, Homework } from "./model.ts";

/**
 * B1 writing practice. Task A is a letter of 70 to 80 words. Task B is a
 * presentation, narration or simple essay of 90 to 100 words. Each task is
 * marked on four criteria, 2.5 points each, 10 in total.
 * Official papers are linked from the screen and are not stored here.
 */
export const writingTaskRules = {
  A: { minWords: 70, maxWords: 80, minutes: 20, label: "Letter" },
  B: {
    minWords: 90,
    maxWords: 100,
    minutes: 30,
    label: "Presentation, narration or essay",
  },
} as const;
const registersByTask = {
  A: ["informal", "semi-formal"],
  B: ["presentation", "narration", "essay"],
} as const;

export const writingCriterionIds = [
  "communicative",
  "complexity",
  "organisation",
  "accuracy",
] as const;
export type WritingCriterionId = (typeof writingCriterionIds)[number];
export const writingCriterionLabels: Record<WritingCriterionId, string> = {
  communicative: "Communicative effectiveness",
  complexity: "Language complexity",
  organisation: "Organisation",
  accuracy: "Accuracy",
};
export const writingPointValues = [0, 0.5, 1, 1.5, 2, 2.5] as const;
export const WRITING_CRITERION_POINTS = 2.5;
export const WRITING_TASK_POINTS = 10;
const writingPointSchema = z.union([
  z.literal(0),
  z.literal(0.5),
  z.literal(1),
  z.literal(1.5),
  z.literal(2),
  z.literal(2.5),
]);
export const writingScoresSchema = z.object({
  communicative: writingPointSchema.nullable(),
  complexity: writingPointSchema.nullable(),
  organisation: writingPointSchema.nullable(),
  accuracy: writingPointSchema.nullable(),
});
export type WritingScores = z.infer<typeof writingScoresSchema>;

const contentIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use a lowercase id made of letters, numbers and hyphens.",
  );
const sourceSchema = z.enum(["generated", "public-domain", "teacher"]);
export const promptRegisterSchema = z.enum([
  "informal",
  "semi-formal",
  "presentation",
  "narration",
  "essay",
]);
export const phraseRegisterSchema = z.enum([
  "informal",
  "semi-formal",
  "neutral",
]);
export const phraseKindSchema = z.enum([
  "opening",
  "closing",
  "connector",
  "opinion",
  "request",
  "complaint",
  "thanks",
]);

export const promptRegisterLabels: Record<
  z.infer<typeof promptRegisterSchema>,
  string
> = {
  informal: "Informal",
  "semi-formal": "Semi-formal",
  presentation: "Presentation",
  narration: "Narration",
  essay: "Essay",
};
export const phraseKindLabels: Record<
  z.infer<typeof phraseKindSchema>,
  string
> = {
  opening: "Opening",
  closing: "Closing",
  connector: "Connector",
  opinion: "Opinion",
  request: "Request",
  complaint: "Complaint",
  thanks: "Thanks",
};

const boundsMessage =
  "Task A is an informal or semi-formal letter of 70 to 80 words. Task B is a presentation, narration or essay of 90 to 100 words.";

export function promptBounds(prompt: {
  task: "A" | "B";
  register: string;
  minWords: number;
  maxWords: number;
}): boolean {
  const rules = writingTaskRules[prompt.task];
  const registers: readonly string[] = registersByTask[prompt.task];
  return (
    prompt.minWords === rules.minWords &&
    prompt.maxWords === rules.maxWords &&
    registers.includes(prompt.register)
  );
}

const supportPointsSchema = z
  .array(z.string().trim().min(1).max(240))
  .min(1)
  .max(8);

export const writingPromptSchema = z
  .object({
    id: contentIdSchema,
    task: z.enum(["A", "B"]),
    sphere: z.string().trim().min(1).max(80),
    register: promptRegisterSchema,
    prompt: z.string().trim().min(1).max(2000),
    supportPoints: supportPointsSchema,
    minWords: z.number().int(),
    maxWords: z.number().int(),
    source: sourceSchema,
    teacherChecked: z.boolean(),
  })
  .superRefine((prompt, context) => {
    if (!promptBounds(prompt))
      context.addIssue({ code: "custom", message: boundsMessage });
  });
export type WritingPrompt = z.infer<typeof writingPromptSchema>;

export const phraseSchema = z.object({
  id: contentIdSchema,
  kind: phraseKindSchema,
  register: phraseRegisterSchema,
  romanian: z.string().trim().min(1).max(400),
  gloss: z.string().trim().min(1).max(400),
  hebrew: z.string().trim().min(1).max(400).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
});
export type Phrase = z.infer<typeof phraseSchema>;

export const writingAttachmentSchema = z
  .object({
    promptId: contentIdSchema,
    task: z.enum(["A", "B"]),
    sphere: z.string().trim().min(1).max(80),
    register: promptRegisterSchema,
    supportPoints: supportPointsSchema,
    minWords: z.number().int(),
    maxWords: z.number().int(),
    scores: writingScoresSchema,
  })
  .superRefine((writing, context) => {
    if (!promptBounds(writing))
      context.addIssue({
        code: "custom",
        message:
          "The writing task does not match the B1 word range or register.",
      });
  });
export type WritingAttachment = z.infer<typeof writingAttachmentSchema>;

function duplicateIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return [...duplicates].sort();
}

export const writingContentSchema = z
  .object({
    prompts: z.array(writingPromptSchema),
    phrases: z.array(phraseSchema),
  })
  .superRefine((content, context) => {
    const prompts = duplicateIds(content.prompts.map((prompt) => prompt.id));
    const phrases = duplicateIds(content.phrases.map((phrase) => phrase.id));
    if (prompts.length)
      context.addIssue({
        code: "custom",
        path: ["prompts"],
        message: `Duplicate prompt ids: ${prompts.join(", ")}`,
      });
    if (phrases.length)
      context.addIssue({
        code: "custom",
        path: ["phrases"],
        message: `Duplicate phrase ids: ${phrases.join(", ")}`,
      });
  });
export type WritingContent = z.infer<typeof writingContentSchema>;

export type WritingImportDiff = {
  inFile: number;
  insert: number;
  unchanged: number;
  differed: string[];
  notInFile: number;
};
export type WritingImportPlan = {
  prompts: WritingImportDiff;
  phrases: WritingImportDiff;
};

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/u).length;
}

export function wordCountStatus(
  count: number,
  min: number,
  max: number,
): "short" | "ready" | "long" {
  if (count < min) return "short";
  if (count > max) return "long";
  return "ready";
}

export function blankScores(): WritingScores {
  return {
    communicative: null,
    complexity: null,
    organisation: null,
    accuracy: null,
  };
}

export function scoresUnset(scores: WritingScores): boolean {
  return writingCriterionIds.every((id) => scores[id] === null);
}

export function rubricComplete(
  scores: WritingScores | null | undefined,
): scores is WritingScores {
  return !!scores && writingCriterionIds.every((id) => scores[id] !== null);
}

export function rubricTotal(scores: WritingScores): number | null {
  if (!rubricComplete(scores)) return null;
  const total = writingCriterionIds.reduce(
    (sum, id) => sum + (scores[id] ?? 0),
    0,
  );
  return Math.round(total * 10) / 10;
}

export function formatPoints(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function registerLabel(
  register: WritingPrompt["register"] | Phrase["register"],
): string {
  if (register === "neutral") return "Any task";
  return promptRegisterLabels[register];
}

export function sameWritingMeta(
  previous: WritingAttachment | undefined,
  next: WritingAttachment | undefined,
): boolean {
  if (!previous || !next) return !previous && !next;
  return (
    previous.promptId === next.promptId &&
    previous.task === next.task &&
    previous.sphere === next.sphere &&
    previous.register === next.register &&
    previous.minWords === next.minWords &&
    previous.maxWords === next.maxWords &&
    sameList(previous.supportPoints, next.supportPoints)
  );
}

type SubmissionLike = {
  title: string;
  instructions: string;
  minutes: number;
  lessonTitle: string;
  work:
    | { kind: "todo"; draft: string }
    | { kind: "submitted"; text: string }
    | { kind: "reviewed"; text: string; feedback: string };
  writing?: WritingAttachment;
};

export function buildWritingHomework(input: {
  id: string;
  prompt: WritingPrompt;
  text: string;
  due: string;
}): {
  id: string;
  title: string;
  instructions: string;
  minutes: number;
  due: string;
  lessonTitle: string;
  work: { kind: "submitted"; text: string };
  writing: WritingAttachment;
} {
  const text = input.text.trim();
  const rules = writingTaskRules[input.prompt.task];
  return {
    id: input.id,
    title: `Writing task ${input.prompt.task}: ${input.prompt.sphere}`,
    instructions: input.prompt.prompt,
    minutes: rules.minutes,
    due: input.due,
    lessonTitle: `B1 writing · ${registerLabel(input.prompt.register)}`,
    work: { kind: "submitted", text },
    writing: {
      promptId: input.prompt.id,
      task: input.prompt.task,
      sphere: input.prompt.sphere,
      register: input.prompt.register,
      supportPoints: [...input.prompt.supportPoints],
      minWords: input.prompt.minWords,
      maxWords: input.prompt.maxWords,
      scores: blankScores(),
    },
  };
}

export function isStudentWritingSubmission(task: SubmissionLike): boolean {
  if (task.work.kind !== "submitted" || !task.writing) return false;
  const text = task.work.text;
  if (!text || text.length > 4000 || text !== text.trim()) return false;
  if (task.title.length > 200 || task.instructions.length > 2000) return false;
  if (!scoresUnset(task.writing.scores) || !promptBounds(task.writing))
    return false;
  const words = countWords(text);
  if (words < task.writing.minWords || words > task.writing.maxWords)
    return false;
  const expected = buildWritingHomework({
    id: "check",
    prompt: {
      id: task.writing.promptId,
      task: task.writing.task,
      sphere: task.writing.sphere,
      register: task.writing.register,
      prompt: task.instructions,
      supportPoints: task.writing.supportPoints,
      minWords: task.writing.minWords,
      maxWords: task.writing.maxWords,
      source: "generated",
      teacherChecked: false,
    },
    text,
    due: "2020-01-01",
  });
  return (
    task.title === expected.title &&
    task.minutes === expected.minutes &&
    task.lessonTitle === expected.lessonTitle &&
    task.instructions === expected.instructions
  );
}

export function submissionMatchesPrompt(
  task: SubmissionLike,
  prompt: WritingPrompt,
): boolean {
  if (!isStudentWritingSubmission(task) || !task.writing) return false;
  return (
    task.writing.promptId === prompt.id &&
    task.instructions === prompt.prompt &&
    task.writing.task === prompt.task &&
    task.writing.sphere === prompt.sphere &&
    task.writing.register === prompt.register &&
    task.writing.minWords === prompt.minWords &&
    task.writing.maxWords === prompt.maxWords &&
    sameList(task.writing.supportPoints, prompt.supportPoints)
  );
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length &&
    left.every((item, index) => item === right[index])
  );
}

/** Adds a writing submission once. A second call with the same id leaves the list as it is. */
export function placeWritingSubmission(
  state: AppState,
  task: Homework,
): AppState {
  if (state.homework.some((item) => item.id === task.id)) return state;
  return { ...state, homework: [task, ...state.homework] };
}

export class WritingSaveConflict extends Error {
  readonly task: Homework;
  constructor(task: Homework) {
    super(
      "The workspace changed before this letter was saved. Your text is still in the editor.",
    );
    this.name = "WritingSaveConflict";
    this.task = task;
  }
}

interface SavedWorkspace {
  state: AppState;
  revision: number;
}

function isConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status: unknown }).status === 409
  );
}

/**
 * Saves a writing submission. A stale revision reloads the workspace and
 * retries once with the letter added on top. The letter is not reported as
 * saved until a response says so.
 */
export async function confirmWritingSave(input: {
  task: Homework;
  state: AppState;
  revision: number;
  put: (state: AppState, revision: number) => Promise<SavedWorkspace>;
  load: () => Promise<SavedWorkspace>;
}): Promise<SavedWorkspace> {
  try {
    return await input.put(
      placeWritingSubmission(input.state, input.task),
      input.revision,
    );
  } catch (error) {
    if (!isConflict(error)) throw error;
  }
  const latest = await input.load();
  if (latest.state.homework.some((item) => item.id === input.task.id))
    return latest;
  try {
    return await input.put(
      placeWritingSubmission(latest.state, input.task),
      latest.revision,
    );
  } catch (error) {
    if (isConflict(error)) throw new WritingSaveConflict(input.task);
    throw error;
  }
}

/**
 * Keeps a later workspace edit when a writing save returns. The accepted
 * letter is still present, and the caller must not mark those edits saved.
 */
export function writingSaveResult(input: {
  baseline: AppState;
  current: AppState;
  saved: AppState;
  task: Homework;
}): { state: AppState; pending: boolean } {
  if (input.current === input.baseline)
    return { state: input.saved, pending: false };
  return {
    state: placeWritingSubmission(input.current, input.task),
    pending: true,
  };
}

/**
 * Writes a debounced draft before a letter is saved. A failed write stops the
 * letter save so the unsaved edit stays dirty.
 */
export async function flushPendingDraft(input: {
  isDirty: () => boolean;
  isSaving: () => boolean;
  hasTimer: () => boolean;
  clearTimer: () => void;
  hasFailed: () => boolean;
  persist: () => Promise<boolean>;
  wait: () => Promise<void>;
}): Promise<boolean> {
  while (input.isDirty() || input.hasTimer() || input.isSaving()) {
    while (input.isSaving()) await input.wait();
    if (input.hasTimer()) input.clearTimer();
    if (!input.isDirty()) return true;
    const saved = await input.persist();
    if (saved) continue;
    if (input.hasFailed()) return false;
  }
  return true;
}

/** Reuses the previous homework id when the same letter is submitted again. */
export function reuseWritingAttempt(
  previous: Homework | null,
  prompt: Pick<WritingPrompt, "id" | "prompt">,
  text: string,
): Homework | null {
  const trimmed = text.trim();
  if (!previous || previous.work.kind !== "submitted" || !previous.writing)
    return null;
  if (
    previous.writing.promptId === prompt.id &&
    previous.instructions === prompt.prompt &&
    previous.work.text === trimmed
  )
    return previous;
  return null;
}

export function submitBlockers(
  text: string,
  prompt: Pick<WritingPrompt, "minWords" | "maxWords" | "supportPoints">,
  covered: readonly boolean[],
): string[] {
  const blockers: string[] = [];
  if (text.trim().length > 4000) blockers.push("Shorten the text.");
  const words = countWords(text);
  if (words < prompt.minWords)
    blockers.push(`Write at least ${prompt.minWords} words.`);
  else if (words > prompt.maxWords)
    blockers.push(`Shorten it to ${prompt.maxWords} words or fewer.`);
  const uncovered = prompt.supportPoints.filter(
    (_, index) => !covered[index],
  ).length;
  if (uncovered === 1) blockers.push("Tick the point still to cover.");
  else if (uncovered > 1)
    blockers.push("Tick every point the task asks you to cover.");
  return blockers;
}

export function phrasesForPrompt(
  phrases: readonly Phrase[],
  prompt: WritingPrompt | null,
): Phrase[] {
  if (!prompt) return [...phrases];
  return phrases.filter(
    (phrase) =>
      phrase.register === "neutral" || phrase.register === prompt.register,
  );
}

export function promptIdentity(prompt: WritingPrompt): string {
  return JSON.stringify({
    id: prompt.id,
    task: prompt.task,
    sphere: prompt.sphere,
    register: prompt.register,
    prompt: prompt.prompt,
    supportPoints: prompt.supportPoints,
    minWords: prompt.minWords,
    maxWords: prompt.maxWords,
    source: prompt.source,
    teacherChecked: prompt.teacherChecked,
  });
}

export function phraseIdentity(phrase: Phrase): string {
  return JSON.stringify({
    id: phrase.id,
    kind: phrase.kind,
    register: phrase.register,
    romanian: phrase.romanian,
    gloss: phrase.gloss,
    hebrew: phrase.hebrew ?? null,
    tags: phrase.tags,
  });
}

export function diffById<T extends { id: string }>(
  stored: readonly T[],
  incoming: readonly T[],
  identity: (row: T) => string,
): WritingImportDiff {
  const byId = new Map(stored.map((row) => [row.id, row]));
  const differed: string[] = [];
  let insert = 0;
  let unchanged = 0;
  for (const row of incoming) {
    const old = byId.get(row.id);
    if (!old) insert += 1;
    else if (identity(old) === identity(row)) unchanged += 1;
    else differed.push(row.id);
  }
  const incomingIds = new Set(incoming.map((row) => row.id));
  return {
    inFile: incoming.length,
    insert,
    unchanged,
    differed: differed.sort(),
    notInFile: stored.filter((row) => !incomingIds.has(row.id)).length,
  };
}
