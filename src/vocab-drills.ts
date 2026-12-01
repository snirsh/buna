import { z } from "zod";
import type { Rating, Word } from "./model.ts";
import { ratingReschedules } from "./practice.ts";

const tileSchema = z.object({ id: z.string().min(1), text: z.string().min(1) });
/** A prompt is the word's Hebrew meaning, or its English one when it has no Hebrew. */
const meaningLangSchema = z.enum(["he", "en"]);
const meaningTileSchema = tileSchema.extend({ lang: meaningLangSchema });
export const vocabCardSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("choice"),
    wordId: z.string().min(1),
    hebrew: z.string().min(1),
    lang: meaningLangSchema,
    options: z.array(tileSchema).length(4),
  }),
  z.object({
    kind: z.literal("match"),
    hebrew: z.array(meaningTileSchema).length(4),
    romanian: z.array(tileSchema).length(4),
  }),
]);
export const vocabRoundSchema = z.object({
  eligible: z.number().int().nonnegative(),
  cards: z.array(vocabCardSchema),
});
export type VocabTile = z.infer<typeof tileSchema>;
export type MeaningLang = z.infer<typeof meaningLangSchema>;
export type MeaningTile = z.infer<typeof meaningTileSchema>;
export type VocabCard = z.infer<typeof vocabCardSchema>;
export type ChoiceCard = Extract<VocabCard, { kind: "choice" }>;
export type MatchCard = Extract<VocabCard, { kind: "match" }>;
export type VocabRound = z.infer<typeof vocabRoundSchema>;
export type Graded = { wordId: string; rating: Rating };

export function choiceRating(card: ChoiceCard, optionId: string): Rating {
  return optionId === card.wordId ? "easy" : "forgot";
}

export type Side = "he" | "ro";
export type MatchState = {
  picked: { side: Side; id: string } | null;
  matched: ReadonlySet<string>;
  /** Misses per word, charged to the tile tapped first. */
  misses: ReadonlyMap<string, number>;
  last:
    | { kind: "pair"; id: string }
    | { kind: "miss"; he: string; ro: string }
    | null;
};
export const startMatch: MatchState = {
  picked: null,
  matched: new Set(),
  misses: new Map(),
  last: null,
};

export function tapTile(state: MatchState, side: Side, id: string): MatchState {
  const { picked } = state;
  if (state.matched.has(id)) return state;
  if (!picked || picked.side === side) {
    const same = picked?.id === id;
    return { ...state, picked: same ? null : { side, id }, last: null };
  }
  if (picked.id === id)
    return {
      ...state,
      picked: null,
      matched: new Set(state.matched).add(id),
      last: { kind: "pair", id },
    };
  return {
    ...state,
    picked: null,
    misses: new Map(state.misses).set(
      picked.id,
      (state.misses.get(picked.id) ?? 0) + 1,
    ),
    last:
      side === "he"
        ? { kind: "miss", he: id, ro: picked.id }
        : { kind: "miss", he: picked.id, ro: id },
  };
}

export function matchDone(card: MatchCard, state: MatchState) {
  return card.hebrew.every(({ id }) => state.matched.has(id));
}

/**
 * Mirrors `ratingFor`: right first time is easy, right after one miss is
 * difficult, and more misses mean the pair was found by elimination.
 */
export function pairRating(misses: number): Rating {
  return misses === 0 ? "easy" : misses === 1 ? "difficult" : "forgot";
}

export function matchRatings(card: MatchCard, state: MatchState): Graded[] {
  return card.hebrew.map(({ id }) => ({
    wordId: id,
    rating: pairRating(state.misses.get(id) ?? 0),
  }));
}

const worstFirst: readonly Rating[] = ["forgot", "difficult", "easy"];

export function worstRating(ratings: readonly Rating[]): Rating {
  return worstFirst.find((rating) => ratings.includes(rating)) ?? "easy";
}

/**
 * The marks that move a review date, by Type practice's rule: an easy word
 * that isn't due yet keeps its date, and a slip always brings a word back.
 */
export function reschedulable(
  marks: readonly Graded[],
  words: readonly Word[],
  today: string,
): Graded[] {
  const byId = new Map<string, Word>(words.map((word) => [word.id, word]));
  return marks.filter(({ wordId, rating }) => {
    const word = byId.get(wordId);
    return word !== undefined && ratingReschedules(word, rating, today);
  });
}
