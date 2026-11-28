import { gzipSync } from "node:zlib";
import { buildSentenceIndex, type SentenceIndex } from "../src/sentences.ts";
import { ApiError, type Store } from "./store.ts";

export type PracticeSentences = {
  index: SentenceIndex;
  /** The `GET /api/practice/sentences` body, serialised once per load. */
  body: string;
  /** The same body gzipped; it is about a quarter of the size. */
  gzip: Buffer;
};

/**
 * Loads the sentences from `practice_sentences` on first use and keeps them.
 * An empty table is an error, not an empty practice mode, and is not kept, so
 * the next request after a seed loads them.
 */
export function sentenceLoader(store: Store) {
  let loading: Promise<PracticeSentences> | null = null;
  return () =>
    (loading ??= store.practiceSentences().then((entries) => {
      if (!entries.length)
        throw new ApiError(
          503,
          "Practice sentences are not available yet. Try again later.",
        );
      const body = JSON.stringify(entries);
      return { index: buildSentenceIndex(entries), body, gzip: gzipSync(body) };
    })).catch((error: unknown) => {
      loading = null;
      throw error;
    });
}
