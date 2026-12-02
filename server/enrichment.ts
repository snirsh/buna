import { gzipSync } from "node:zlib";
import type { WordEntryId } from "../src/enrichment.ts";
import type { TopicId } from "../src/topics.ts";
import type { Store } from "./store.ts";

/** The entries `GET /api/enrichment` asks for: one topic's words, or ids. */
export type EnrichmentQuery = { topic: TopicId } | { keys: WordEntryId[] };

export type LoadedEnrichment = {
  /** The `GET /api/enrichment` body, `{ entries }`, serialised once. */
  body: string;
  gzip: Buffer;
};

const keepFor = 60_000;
const keepAtMost = 64;

/**
 * Reads enrichment from `word_enrichment` and keeps each answer for a minute,
 * at most 64 of them, dropping the oldest when full. A failed read is not
 * kept, so the next request tries again.
 */
export function enrichmentLoader(store: Store) {
  const kept = new Map<string, LoadedEnrichment & { at: number }>();
  return async (query: EnrichmentQuery): Promise<LoadedEnrichment> => {
    const key =
      "topic" in query
        ? `topic:${query.topic}`
        : `keys:${JSON.stringify([...query.keys].sort())}`;
    const cached = kept.get(key);
    if (cached && Date.now() - cached.at < keepFor) return cached;
    const body = JSON.stringify({
      entries: await store.wordEnrichment(query),
    });
    const loaded = { body, gzip: gzipSync(body), at: Date.now() };
    kept.delete(key);
    const [oldest] = kept.keys();
    if (kept.size >= keepAtMost && oldest !== undefined) kept.delete(oldest);
    kept.set(key, loaded);
    return loaded;
  };
}
