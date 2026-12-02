import { z } from "zod";
import {
  bestGrade,
  foldAnswer,
  gradeAnswer,
  type Grade,
} from "./answer-grade.ts";
import { hebrewText } from "./hebrew.ts";
import {
  answerCandidates,
  fillSeparator,
  markedCorrect,
  type HomeworkInputShape,
} from "./homework-input.ts";

/**
 * Read-only homework from the teacher's lesson-plan notebook, keyed by plan.
 * This is a catalog, not assigned work: it never enters `workspace.homework`.
 *
 * A plan row is stored per (planKey, revision) and the highest revision wins,
 * so the title and matchers can change by importing a new revision while the
 * tables stay insert-only.
 */

export const homeworkItemStyles = [
  "numbered",
  "bullet",
  "plain",
  "table",
] as const;
export type HomeworkItemStyle = (typeof homeworkItemStyles)[number];

/** Where in the notebook a plan came from. Never the notebook's own wording. */
export const homeworkSources = ["lesson-plan", "booklet", "syllabus"] as const;
export type HomeworkSource = (typeof homeworkSources)[number];

/** "02", "06b", "20", or a word key such as "syllabus". */
export const planKeySchema = z
  .string()
  .regex(
    /^(?:\d{2}[a-z]?|[a-z][a-z0-9-]{0,39})$/,
    "Use a two-digit plan number such as 07 or 06b, or a lowercase word key.",
  );

/**
 * How a calendar lesson finds its plan. Any one rule is enough. Add a field
 * here (and to `matchesLesson`) for a new kind of rule; the UI does not change.
 * Synced Google lessons share one generic title, so `lessonDates` is the rule
 * that can tell them apart.
 */
export const lessonMatchersSchema = z
  .object({
    titleContains: z.array(z.string().trim().min(1).max(80)).max(20),
    titleRegex: z
      .string()
      .min(1)
      .max(200)
      .refine((pattern) => {
        try {
          new RegExp(pattern, "iu");
          return true;
        } catch {
          return false;
        }
      }, "titleRegex is not a valid regular expression.")
      .nullable(),
    /** Lesson dates (YYYY-MM-DD, Israel time) that used this plan. */
    lessonDates: z.array(z.iso.date()).max(500).default([]),
  })
  .strict();
export type LessonMatchers = z.infer<typeof lessonMatchersSchema>;

export const homeworkPlanSchema = z
  .object({
    planKey: planKeySchema,
    revision: z.number().int().min(1),
    title: z.string().trim().min(1).max(120),
    matchers: lessonMatchersSchema,
    source: z.enum(homeworkSources),
  })
  .strict();
export type HomeworkPlan = z.infer<typeof homeworkPlanSchema>;

export const homeworkItemIdPattern =
  /^hw:(?:\d{2}[a-z]?|[a-z][a-z0-9-]{0,39}):[0-9a-f]{10}(?:-[2-9]|-[1-9]\d+)?$/;
const homeworkItemIdSchema = z.string().regex(homeworkItemIdPattern);

export const homeworkItemSchema = z
  .object({
    id: homeworkItemIdSchema,
    planKey: planKeySchema,
    position: z.number().int().min(0),
    body: z.string().trim().min(1).max(2000),
    style: z.enum(homeworkItemStyles),
    groupLabel: z.string().trim().min(1).max(200).nullable(),
    source: z.enum(homeworkSources),
  })
  .strict();
export type HomeworkItem = z.infer<typeof homeworkItemSchema>;

/** The import file: data/lesson-homework/homework.json. */
export const homeworkContentSchema = z
  .object({
    plans: z.array(homeworkPlanSchema),
    items: z.array(homeworkItemSchema),
  })
  .strict()
  .superRefine((content, context) => {
    const planIds = new Set<string>();
    for (const plan of content.plans) {
      const key = `${plan.planKey}@${plan.revision}`;
      if (planIds.has(key))
        context.addIssue({
          code: "custom",
          message: `Plan ${key} appears twice.`,
        });
      planIds.add(key);
    }
    const planKeys = new Set(content.plans.map((plan) => plan.planKey));
    const itemIds = new Set<string>();
    for (const item of content.items) {
      if (itemIds.has(item.id))
        context.addIssue({
          code: "custom",
          message: `Item ${item.id} appears twice.`,
        });
      itemIds.add(item.id);
      if (!planKeys.has(item.planKey))
        context.addIssue({
          code: "custom",
          message: `Item ${item.id} names plan ${item.planKey}, which is not in the file.`,
        });
      if (!item.id.startsWith(`hw:${item.planKey}:`))
        context.addIssue({
          code: "custom",
          message: `Item ${item.id} does not belong to plan ${item.planKey}.`,
        });
    }
  });
export type HomeworkContent = z.infer<typeof homeworkContentSchema>;

/**
 * What GET /api/lesson-homework returns: each plan's latest revision. An item
 * says whether it has a book answer, never what the answer is.
 */
export const catalogItemSchema = homeworkItemSchema
  .pick({
    id: true,
    position: true,
    body: true,
    style: true,
    groupLabel: true,
  })
  .extend({ hasKey: z.boolean() });
export type CatalogItem = z.infer<typeof catalogItemSchema>;
export const catalogPlanSchema = homeworkPlanSchema
  .pick({ planKey: true, title: true, matchers: true, source: true })
  .extend({ items: z.array(catalogItemSchema) });
export type CatalogPlan = z.infer<typeof catalogPlanSchema>;
export const homeworkCatalogSchema = z.object({
  plans: z.array(catalogPlanSchema),
});
export type HomeworkCatalog = z.infer<typeof homeworkCatalogSchema>;

/** Numbered plans in number order ("06" before "06b" before "07"), word keys last. */
export function comparePlanKeys(a: string, b: string): number {
  const numeric = (key: string) => /^\d/.test(key);
  if (numeric(a) !== numeric(b)) return numeric(a) ? -1 : 1;
  return a.localeCompare(b, "en", { numeric: true });
}

function normalizeTitle(value: string): string {
  return value
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase();
}

/**
 * True when `needle` occurs in `haystack` with no letter or digit touching
 * either end, so "lesson 1" does not match "lesson 12" or "lesson 1b".
 */
function containsWhole(haystack: string, needle: string): boolean {
  const word = /[\p{L}\p{N}]/u;
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + 1)
  ) {
    const before = Array.from(haystack.slice(0, at)).at(-1) ?? "";
    const after = Array.from(haystack.slice(at + needle.length))[0] ?? "";
    if (!word.test(before) && !word.test(after)) return true;
  }
  return false;
}

/** The parts of a lesson that matchers read. */
export type MatchableLesson = { title: string; date: string };

/** Whether a calendar lesson belongs to a plan, by that plan's matchers. */
export function matchesLesson(
  matchers: LessonMatchers,
  { title, date }: MatchableLesson,
): boolean {
  if (matchers.lessonDates.includes(date)) return true;
  const normalized = normalizeTitle(title);
  if (!normalized) return false;
  if (
    matchers.titleContains.some((needle) => {
      const wanted = normalizeTitle(needle);
      return wanted.length > 0 && containsWhole(normalized, wanted);
    })
  )
    return true;
  return (
    matchers.titleRegex !== null &&
    new RegExp(matchers.titleRegex, "iu").test(title.normalize("NFC").trim())
  );
}

/** The syllabus covers the whole course, so it belongs to no single lesson. */
export function isSyllabusPlan(
  plan: Pick<CatalogPlan, "planKey" | "source">,
): boolean {
  return plan.planKey === "syllabus" || plan.source === "syllabus";
}

/**
 * Every plan whose matchers accept the lesson, in plan order. Never the
 * syllabus, whatever its matchers say; the index still lists it.
 */
export function plansForLesson<
  T extends Pick<CatalogPlan, "planKey" | "matchers" | "source">,
>(lesson: MatchableLesson, plans: readonly T[]): T[] {
  return plans.filter(
    (plan) => !isSyllabusPlan(plan) && matchesLesson(plan.matchers, lesson),
  );
}

/**
 * The language to tag an item with. Hebrew when its first strong letter is
 * Hebrew; otherwise Romanian, the language the notebook teaches.
 */
export function homeworkItemLang(body: string): "he" | "ro" {
  const letter = /\p{L}/u.exec(body)?.[0];
  return letter && hebrewText.test(letter) ? "he" : "ro";
}

/**
 * What a saved answer shows: its grade against the item's book answers,
 * `marked` when Snir counted an answer the check did not take, or `unchecked`
 * when the item has none. The database stores only correct, incorrect or
 * unchecked, so the store grades again on every read.
 */
export const homeworkResults = [
  "correct",
  "marked",
  "almost",
  "wrong",
  "unchecked",
] as const;
export type HomeworkResult = (typeof homeworkResults)[number];

const trailingPunctuation = /[\s.,!?;:…'"”“„«»’‘׳״׃]+$/u;

/**
 * The form two answers are compared in: compatibility forms folded, lower
 * case, no diacritics, niqqud or cantillation (so ş, ș and s are one letter),
 * a maqaf read as a space, one space between words, and no punctuation or
 * quotes at the end. Punctuation inside stays: "da, sigur" is not "da sigur".
 *
 * Lower case is case-folded too, without a locale: final ς is σ and ß is ss,
 * the Unicode full folds that lowercasing misses for letters a student types.
 */
export function normalizeAnswer(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ς", "σ")
    .replaceAll("ß", "ss")
    .replaceAll("־", " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(trailingPunctuation, "");
}

/**
 * The best grade of any reading of the answer for its item's shape (see
 * `answerCandidates`): a fill answer with an empty blank is wrong. A fill
 * answer is almost only when its blank values have 3+ letters, and a changed
 * sentence never is when it is still the given one.
 */
export function gradeHomeworkAnswer(
  shape: HomeworkInputShape,
  answer: string,
  accepted: readonly string[],
): Grade {
  const typed = answer.replaceAll(fillSeparator, " ");
  const grade = bestGrade(
    answerCandidates(shape, answer).map((candidate) =>
      gradeAnswer(candidate, accepted, typed),
    ),
  );
  return grade === "almost" &&
    shape.kind === "change" &&
    foldAnswer(answer) === foldAnswer(shape.given)
    ? "wrong"
    : grade;
}

/**
 * An answer as typed, trimmed. Punctuation alone is not an answer, and
 * neither is a fill answer whose blanks are all empty.
 */
export const homeworkAnswerSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (answer) => normalizeAnswer(answer.replaceAll(fillSeparator, " ")) !== "",
    "Type an answer.",
  )
  .refine(
    (answer) => !answer.includes(markedCorrect),
    "An answer cannot hold a record separator.",
  );

/** The body of POST /api/lesson-homework/attempts. */
export const homeworkAttemptInputSchema = z
  .object({ itemId: homeworkItemIdSchema, answer: homeworkAnswerSchema })
  .strict();
export type HomeworkAttemptInput = z.infer<typeof homeworkAttemptInputSchema>;

/** The body of POST /api/lesson-homework/attempts/mark-correct. */
export const homeworkMarkInputSchema = z
  .object({ itemId: homeworkItemIdSchema })
  .strict();

const attemptFields = {
  itemId: homeworkItemIdSchema,
  answer: z.string(),
  ts: z.number(),
  seq: z.number().int(),
};
/**
 * One saved answer. A checked answer carries the book answers it was checked
 * against; an unchecked one never does.
 */
export const homeworkAttemptSchema = z.discriminatedUnion("result", [
  z.object({
    ...attemptFields,
    result: z.enum(homeworkResults).exclude(["unchecked"]),
    accepted: z.array(z.string()).min(1),
  }),
  z.object({ ...attemptFields, result: z.literal("unchecked") }),
]);
export type HomeworkAttempt = z.infer<typeof homeworkAttemptSchema>;

/**
 * True when `attempt` was saved after `other`: a later `ts`, or the same
 * millisecond and a later server `seq`, the order the server shows.
 */
export function savedAfter(
  attempt: HomeworkAttempt,
  other: HomeworkAttempt | undefined,
): boolean {
  return (
    !other ||
    attempt.ts > other.ts ||
    (attempt.ts === other.ts && attempt.seq > other.seq)
  );
}

/** What a POST does. The teacher's writes nothing and checks nothing. */
export const homeworkAttemptWriteSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), attempt: homeworkAttemptSchema }),
  z.object({ status: z.literal("teacher-skipped") }),
]);
export type HomeworkAttemptWrite = z.infer<typeof homeworkAttemptWriteSchema>;

/** The body of POST /api/lesson-homework/attempts/batch: each item at most once. */
export const homeworkAttemptBatchInputSchema = z
  .object({ attempts: z.array(homeworkAttemptInputSchema).min(1).max(200) })
  .strict()
  .superRefine((batch, context) => {
    const seen = new Set<string>();
    for (const [index, { itemId }] of batch.attempts.entries()) {
      if (seen.has(itemId))
        context.addIssue({
          code: "custom",
          message: "This item id appears twice.",
          path: ["attempts", index, "itemId"],
        });
      seen.add(itemId);
    }
  });
export type HomeworkAttemptBatchInput = z.infer<
  typeof homeworkAttemptBatchInputSchema
>;

/** What a batch POST does: every answer saved, in input order, or nothing for the teacher. */
export const homeworkAttemptBatchWriteSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("recorded"),
    attempts: z.array(homeworkAttemptSchema),
  }),
  z.object({ status: z.literal("teacher-skipped") }),
]);
export type HomeworkAttemptBatchWrite = z.infer<
  typeof homeworkAttemptBatchWriteSchema
>;

/** GET /api/lesson-homework/attempts: the latest answer per item. */
export const homeworkAttemptsSchema = z.object({
  attempts: z.array(homeworkAttemptSchema),
});

export const homeworkKeySchema = z
  .object({
    itemId: homeworkItemIdSchema,
    answers: z.array(homeworkAnswerSchema).min(1).max(50),
  })
  .strict();
export type HomeworkKey = z.infer<typeof homeworkKeySchema>;

/** The key import file: `{ "keys": [{ "itemId": "hw:…", "answers": ["…"] }] }`. */
export const homeworkKeysFileSchema = z
  .object({ keys: z.array(homeworkKeySchema) })
  .strict()
  .superRefine((file, context) => {
    const seen = new Set<string>();
    for (const [index, { itemId }] of file.keys.entries()) {
      if (seen.has(itemId))
        context.addIssue({
          code: "custom",
          message: "This item id appears twice.",
          path: ["keys", index, "itemId"],
        });
      seen.add(itemId);
    }
  });
