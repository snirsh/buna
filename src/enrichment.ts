import { z } from "zod";
import { homeworkItemIdPattern } from "./lesson-homework.ts";
import { wordKey } from "./word-key.ts";

/**
 * Extra material for one word, phrase or homework item, stored insert-only in
 * `word_enrichment` and shown after an answer. The app reads the highest
 * revision of each entry. Words and phrases use `w:` + wordKey(romanian);
 * homework uses its lesson_homework id.
 */
export const ENRICHMENT_KINDS = ["word", "phrase", "homework"] as const;
export type EnrichmentKind = (typeof ENRICHMENT_KINDS)[number];

export const RELATIONS = [
  "synonym",
  "antonym",
  "same_family",
  "often_confused",
  "collocation",
  "same_group",
  "other_form",
] as const;
export type Relation = (typeof RELATIONS)[number];

export const NOTE_TIMES = [
  "after_correct",
  "after_near_miss",
  "after_wrong",
  "always",
] as const;

/** How the answer went: green, amber or red feedback. */
export type ReviewResult = "correct" | "near_miss" | "wrong";

const cedilla = /[şţŞŢ]/u;

/**
 * No C0 control character (U+0000 to U+001F). PostgreSQL TEXT cannot hold NUL,
 * and the rest have no place in a word, a body or a label.
 */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point
export const noControl = /^[^\u0000-\u001f]*$/u;

/** Some visible text, no control characters or cedilla letters (ș and ț take a comma). */
const text = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/\S/u)
    .regex(noControl)
    .refine((value) => !cedilla.test(value));

const exampleSchema = z.strictObject({
  ro: text(300),
  he: text(300),
  en: text(300),
});
const relatedSchema = z.strictObject({
  ro: text(120),
  rel: z.enum(RELATIONS),
  he: text(200),
  en: text(200),
});
const noteSchema = z.strictObject({
  when: z.enum(NOTE_TIMES),
  en: text(400),
  he: text(400),
});

export const enrichmentBodySchema = z.strictObject({
  examples: z.array(exampleSchema).min(2).max(3),
  related: z.array(relatedSchema).min(1).max(5),
  usage: z.strictObject({
    en: text(600),
    he: text(600),
    grammar: z.array(text(200)).max(4),
  }),
  review_notes: z.array(noteSchema).min(1).max(3),
});
export type EnrichmentBody = z.infer<typeof enrichmentBodySchema>;
export type ReviewNote = EnrichmentBody["review_notes"][number];

/** A stored body, or null when it is not JSON or breaks a rule. Never throws. */
export function parseEnrichment(value: string): EnrichmentBody | null {
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  const parsed = enrichmentBodySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export type WordEntryId = `w:${string}`;

/** The entry id of a word or phrase on the list. */
export function wordEntryId(romanian: string): WordEntryId {
  return `w:${wordKey(romanian)}`;
}

/** `w:` and a key that wordKey leaves unchanged, with no control characters. */
export function isWordEntryId(value: string): value is WordEntryId {
  if (!value.startsWith("w:")) return false;
  const key = value.slice(2);
  return (
    key.length > 0 &&
    key.length <= 200 &&
    noControl.test(key) &&
    wordKey(key) === key
  );
}

/** Whether `id` has the form its `kind` stores. */
export function entryIdFits(kind: EnrichmentKind, id: string) {
  return kind === "homework"
    ? homeworkItemIdPattern.test(id)
    : isWordEntryId(id);
}

export const enrichmentResponseSchema = z.object({
  entries: z.record(z.string(), enrichmentBodySchema),
});
export type EnrichmentEntries = z.infer<
  typeof enrichmentResponseSchema
>["entries"];

const noteTime = {
  correct: "after_correct",
  near_miss: "after_near_miss",
  wrong: "after_wrong",
} as const satisfies Record<ReviewResult, ReviewNote["when"]>;

/**
 * The review notes to show after an answer: those for its result and those
 * marked "always". With no result (a flip card before grading), only "always".
 */
export function notesFor(
  body: EnrichmentBody,
  result: ReviewResult | null,
): ReviewNote[] {
  return body.review_notes.filter(
    (note) =>
      note.when === "always" || (result !== null && note.when === noteTime[result]),
  );
}

/**
 * The path of the first string or object key holding ş, ţ, Ş or Ţ (cedilla
 * letters, where Romanian takes ș and ț), or null. The path names array
 * indexes and keys only, never the text.
 */
export function findCedilla(value: unknown, path = ""): string | null {
  if (typeof value === "string") return cedilla.test(value) ? path : null;
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = findCedilla(item, join(path, String(index)));
      if (found !== null) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (cedilla.test(key)) return join(path, "(key)");
      const found = findCedilla(item, join(path, key));
      if (found !== null) return found;
    }
  }
  return null;
}

function join(path: string, part: string) {
  return path ? `${path}.${part}` : part;
}
