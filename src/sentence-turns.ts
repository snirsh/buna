import { z } from "zod";

export const sentenceTurnsKey = "buna-sentence-turns";

/** How many Sentence cards of each word, by word id, this device has finished. */
export type SentenceTurns = Readonly<Partial<Record<string, number>>>;

const sentenceTurnsSchema = z.record(
  z.string(),
  z.number().int().nonnegative(),
);

/** What the device remembered. Anything unreadable is no memory. */
export function parseSentenceTurns(raw: string | null): SentenceTurns {
  if (raw === null) return {};
  try {
    const parsed = sentenceTurnsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/** The turns after one more finished card of the word. */
export function nextTurns(turns: SentenceTurns, wordId: string): SentenceTurns {
  return { ...turns, [wordId]: (turns[wordId] ?? 0) + 1 };
}
