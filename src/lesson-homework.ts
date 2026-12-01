import { z } from "zod";
import { hebrewText } from "./hebrew.ts";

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

export const homeworkItemSchema = z
  .object({
    id: z.string().regex(homeworkItemIdPattern),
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

/** What GET /api/lesson-homework returns: each plan's latest revision. */
export const catalogItemSchema = homeworkItemSchema.pick({
  id: true,
  position: true,
  body: true,
  style: true,
  groupLabel: true,
});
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
