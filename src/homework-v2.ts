import { z } from "zod";
import { homeworkItemIdSchema, planKeySchema } from "./homework-ids.ts";

/**
 * A lesson plan's homework as exercises: groups of items, each item in the
 * shape it is answered in. Stored as JSON in lesson_homework_plans.exercises
 * on a plan revision. An item's id is its lesson_homework id, so book keys and
 * saved answers join on it.
 */

export type ItemType =
  | "fill_blank"
  | "translate"
  | "short_answer"
  | "transform"
  | "error_correct"
  | "reorder_words"
  | "reorder_dialogue"
  | "read_answer"
  | "match"
  | "open"
  | "free_write"
  | "task";
export type Lang = "he" | "ro";
export type HomeworkPlanV2 = {
  v: 2;
  planKey: string;
  groups: HomeworkGroupV2[];
};
export type HomeworkGroupV2 = {
  id: string;
  title: string;
  instruction?: string;
  examples?: string[];
  /** `reference` is a read-only table and `notes` read-only lines; neither has items. */
  kind: ItemType | "reference" | "notes";
  /** A read_answer passage or the match options, shown read-only. */
  passage?: { id: string; lines: string[] };
  reference?: { rows: string[][]; header?: string[] };
  notes?: string[];
  items: HomeworkItemV2[];
};
export type FillPart = { text: string } | { blank: number };
type Base = {
  id: string;
  prompt: string;
  promptLang: Lang;
  answerLang: Lang;
  cue?: string;
  /** Advisory when stored: the server sets it from lesson_homework_keys. */
  hasKey: boolean;
};
export type HomeworkItemV2 = Base &
  (
    | { type: "fill_blank"; parts: FillPart[]; choices?: string[] }
    | {
        type: "translate";
        direction: "he-ro" | "ro-he";
        granularity: "word" | "phrase" | "sentence";
      }
    | { type: "short_answer" }
    | { type: "open" }
    | { type: "free_write" }
    | { type: "task" }
    | {
        type: "transform";
        source: string;
        kind:
          | "gender"
          | "definite"
          | "tense_future"
          | "tense_past"
          | "negation"
          | "plural"
          | "other";
      }
    | { type: "error_correct"; given: string }
    | { type: "reorder_words"; tokens: string[] }
    | { type: "reorder_dialogue"; lines: string[] }
    | { type: "read_answer"; passageId: string }
    | { type: "match"; options: string[] }
  );

/** What the answer check reads of an item. A lesson_homework row with no v2 item is `{ type: "short_answer" }`. */
export type GradeShape = { type: ItemType; parts?: FillPart[]; given?: string };

/**
 * U+001F, the unit separator: a key cannot type it. A fill answer stores its
 * blank values joined by it, and a single value after it, so every fill answer
 * holds one and a plain answer reads apart.
 */
export const fillSeparator = "\u001f";
/** U+001E, the record separator: a key cannot type it. A stored answer that starts with it was marked correct by Snir. */
export const markedCorrect = "\u001e";

const itemTypes = [
  "fill_blank",
  "translate",
  "short_answer",
  "transform",
  "error_correct",
  "reorder_words",
  "reorder_dialogue",
  "read_answer",
  "match",
  "open",
  "free_write",
  "task",
] as const satisfies readonly ItemType[];

const sectionIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
const textSchema = z.string().min(1).max(500);
const list = <T extends z.ZodType>(entry: T) => z.array(entry).max(80);
const langSchema = z.enum(["he", "ro"]);

const base = {
  id: homeworkItemIdSchema,
  prompt: textSchema,
  promptLang: langSchema,
  answerLang: langSchema,
  cue: textSchema.optional(),
  hasKey: z.boolean(),
};
const itemSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...base,
    type: z.literal("fill_blank"),
    parts: list(
      z.union([
        z.strictObject({ text: textSchema }),
        z.strictObject({ blank: z.number().int().min(0) }),
      ]),
    ),
    choices: list(textSchema).min(1).optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("translate"),
    direction: z.enum(["he-ro", "ro-he"]),
    granularity: z.enum(["word", "phrase", "sentence"]),
  }),
  z.strictObject({ ...base, type: z.literal("short_answer") }),
  z.strictObject({ ...base, type: z.literal("open") }),
  z.strictObject({ ...base, type: z.literal("free_write") }),
  z.strictObject({ ...base, type: z.literal("task") }),
  z.strictObject({
    ...base,
    type: z.literal("transform"),
    source: textSchema,
    kind: z.enum([
      "gender",
      "definite",
      "tense_future",
      "tense_past",
      "negation",
      "plural",
      "other",
    ]),
  }),
  z.strictObject({
    ...base,
    type: z.literal("error_correct"),
    given: textSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("reorder_words"),
    tokens: list(textSchema).min(2),
  }),
  z.strictObject({
    ...base,
    type: z.literal("reorder_dialogue"),
    lines: list(textSchema).min(2),
  }),
  z.strictObject({
    ...base,
    type: z.literal("read_answer"),
    passageId: sectionIdSchema,
  }),
  z.strictObject({
    ...base,
    type: z.literal("match"),
    options: list(z.string().min(1).max(3)).min(1),
  }),
]);

const groupSchema = z.strictObject({
  id: sectionIdSchema,
  title: z.string().min(1).max(200),
  instruction: textSchema.optional(),
  examples: list(textSchema).optional(),
  kind: z.enum([...itemTypes, "reference", "notes"]),
  passage: z
    .strictObject({ id: sectionIdSchema, lines: list(textSchema).min(1) })
    .optional(),
  reference: z
    .strictObject({
      rows: list(list(z.string().max(500))).min(1),
      header: list(textSchema).optional(),
    })
    .optional(),
  notes: list(textSchema).min(1).optional(),
  items: z.array(itemSchema).max(80),
});

const duplicates = (values: readonly string[]) =>
  values.filter((value, at) => values.indexOf(value) !== at);
const unique = (values: readonly string[]) => duplicates(values).length === 0;

/** Why `group` breaks a rule no single field shows, or null. Names no text. */
function groupProblem(group: z.infer<typeof groupSchema>): string | null {
  const readOnly = group.kind === "reference" || group.kind === "notes";
  if (readOnly && group.items.length > 0) return "has items";
  if (!readOnly && group.items.length === 0) return "has no items";
  if ((group.kind === "reference") !== (group.reference !== undefined))
    return "reference belongs to a reference group";
  if ((group.kind === "notes") !== (group.notes !== undefined))
    return "notes belong to a notes group";
  if (readOnly && group.passage) return "a read-only group has no passage";
  if (group.reference) {
    const { rows, header = rows[0] ?? [] } = group.reference;
    const width = header.length;
    if (width < 1 || width > 8 || rows.some((row) => row.length !== width))
      return "reference rows and header differ in width";
  }
  for (const item of group.items) {
    if (item.type !== group.kind) return `item ${item.id} is not ${group.kind}`;
    switch (item.type) {
      case "fill_blank": {
        const blanks = item.parts.flatMap((part) =>
          "blank" in part ? [part.blank] : [],
        );
        if (blanks.length === 0 || blanks.some((blank, at) => blank !== at))
          return `item ${item.id} numbers its blanks out of order`;
        if (item.choices && !unique(item.choices))
          return `item ${item.id} repeats a choice`;
        break;
      }
      case "read_answer":
        if (item.passageId !== group.passage?.id)
          return `item ${item.id} names no passage of its group`;
        break;
      case "match":
        if (!group.passage) return `item ${item.id} has no options passage`;
        if (!unique(item.options)) return `item ${item.id} repeats an option`;
        break;
    }
  }
  return null;
}

/** A v2 plan as stored. Text that breaks any rule here is not a v2 plan. */
export const homeworkPlanV2Schema: z.ZodType<HomeworkPlanV2> = z
  .strictObject({
    v: z.literal(2),
    planKey: planKeySchema,
    groups: z.array(groupSchema).min(1).max(60),
  })
  .superRefine((plan, context) => {
    const problem = (message: string) =>
      context.addIssue({ code: "custom", message });
    const items = plan.groups.flatMap((group) => group.items);
    if (items.length > 400) problem("More than 400 items.");
    for (const [kind, ids] of [
      ["Group", plan.groups.map((group) => group.id)],
      ["Passage", plan.groups.flatMap((group) => group.passage?.id ?? [])],
      ["Item", items.map((item) => item.id)],
    ] as const)
      for (const id of new Set(duplicates(ids)))
        problem(`${kind} ${id} appears twice.`);
    for (const group of plan.groups) {
      const found = groupProblem(group);
      if (found) problem(`Group ${group.id}: ${found}.`);
    }
  });

/** The v2 plan stored in `text`, or null when it is not one. Never throws. */
export function parseHomeworkV2(text: string): HomeworkPlanV2 | null {
  try {
    const parsed = homeworkPlanV2Schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
