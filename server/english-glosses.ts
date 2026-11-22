import { z } from "zod";
import { englishGlossProblem, englishGlossSchema } from "../src/english.ts";
import type { AppState } from "../src/model.ts";

export const glossOrigins = ["app-meaning", "doc", "inferred"] as const;
export type GlossOrigin = (typeof glossOrigins)[number];

/**
 * The checked-in input of `scripts/backfill-english-glosses.ts`. `romanian`
 * and `meaning` are the stored text the gloss was written for, byte for byte.
 * `app-meaning` copies an English meaning verbatim; `doc` is English the
 * booklet itself gives; `inferred` is translated and awaits Snir's review.
 */
export const glossPlanSchema = z
  .object({
    exportRevision: z.number().int().nonnegative(),
    generatedAt: z.iso.date(),
    words: z
      .array(
        z.object({
          id: z.string().min(1),
          romanian: z.string().min(1),
          meaning: z.string().min(1),
          english: englishGlossSchema,
          origin: z.enum(glossOrigins),
        }),
      )
      .min(1),
  })
  .superRefine((plan, context) => {
    const seen = new Set<string>();
    for (const [index, word] of plan.words.entries()) {
      if (seen.has(word.id))
        context.addIssue({
          code: "custom",
          path: ["words", index, "id"],
          message: `The id ${word.id} is listed twice.`,
        });
      seen.add(word.id);
      if (word.origin === "app-meaning" && word.english !== word.meaning)
        context.addIssue({
          code: "custom",
          path: ["words", index, "english"],
          message: "An app-meaning gloss copies the meaning verbatim.",
        });
    }
  });
export type GlossPlan = z.infer<typeof glossPlanSchema>;

export type GlossMismatch = {
  id: string;
  romanian: string;
  reason: "deleted" | "romanian-changed" | "meaning-changed";
};

/**
 * Adds a planned gloss to each stored word that still has the planned id,
 * Romanian and meaning and no English yet. A stored gloss is never replaced
 * and no other field or word changes, so a second run finds nothing to do.
 */
export function backfillEnglishGlosses(state: AppState, plan: GlossPlan) {
  const stored = new Map<string, AppState["words"][number]>(
    state.words.map((word) => [word.id, word]),
  );
  const glosses = new Map<string, string>();
  const byOrigin: Record<GlossOrigin, number> = {
    "app-meaning": 0,
    doc: 0,
    inferred: 0,
  };
  const mismatched: GlossMismatch[] = [];
  let alreadySet = 0;
  for (const entry of plan.words) {
    const word = stored.get(entry.id);
    const skip = (reason: GlossMismatch["reason"]) =>
      mismatched.push({ id: entry.id, romanian: entry.romanian, reason });
    if (!word) skip("deleted");
    else if (word.romanian !== entry.romanian) skip("romanian-changed");
    else if (word.meaning !== entry.meaning) skip("meaning-changed");
    else if (word.english) alreadySet++;
    else {
      glosses.set(entry.id, entry.english);
      byOrigin[entry.origin]++;
    }
  }
  const words = state.words.map((word) => {
    const english = glosses.get(word.id);
    return english === undefined ? word : { ...word, english };
  });
  const missing = (list: AppState["words"]) =>
    list.filter((word) => englishGlossProblem(word.english));
  return {
    state: { ...state, words },
    set: glosses.size,
    byOrigin,
    alreadySet,
    mismatched,
    missingBefore: missing(state.words).length,
    stillMissing: missing(words).map(({ id, romanian }) => ({ id, romanian })),
  };
}
