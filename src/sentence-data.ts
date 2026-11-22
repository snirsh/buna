import { request } from "./api";
import {
  buildSentenceIndex,
  sentenceFileSchema,
  type SentenceIndex,
} from "./sentences";

let loading: Promise<SentenceIndex> | null = null;
let loaded: SentenceIndex | null = null;

/** The sentences, once a load has finished, so a return to Practice needn't wait. */
export const loadedSentences = () => loaded;

/**
 * The practice sentences, fetched once per page load and only when Sentence
 * mode is used. A stalled request fails after 15 seconds. A failed load is
 * forgotten, so Try again fetches again.
 */
export function loadSentences() {
  loading ??= request(
    "/api/practice/sentences",
    sentenceFileSchema,
    undefined,
    "GET",
    AbortSignal.timeout(15_000),
  )
    .then((entries) => (loaded = buildSentenceIndex(entries)))
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}
