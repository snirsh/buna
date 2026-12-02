import { isWordEntryId } from "./enrichment.ts";
import type { TopicId } from "./topics.ts";

/** One topic's entries, one lesson plan's homework, or a list of entry ids. */
export type EnrichmentQuery =
  { topic: TopicId } | { plan: string } | { keys: readonly string[] };

/** The server reads at most this many keys per request. */
export const MAX_ENRICHMENT_KEYS = 100;

/**
 * The cache key and GET paths for a query, or null when there is nothing to
 * ask for. A key the API would refuse is left out, so one odd word cannot fail
 * the round's request. Keys are deduplicated and sorted, so the same words in
 * another order share one cache entry. Each key is encoded on its own and the
 * list is joined with a literal comma, because phrase keys can hold commas.
 */
export function enrichmentRequest(
  query: EnrichmentQuery,
): { cacheKey: string; paths: string[] } | null {
  if ("topic" in query)
    return {
      cacheKey: `topic:${query.topic}`,
      paths: [`/api/enrichment?topic=${encodeURIComponent(query.topic)}`],
    };
  if ("plan" in query)
    return {
      cacheKey: `plan:${query.plan}`,
      paths: [`/api/enrichment?plan=${encodeURIComponent(query.plan)}`],
    };
  const keys = [...new Set(query.keys.filter(isWordEntryId))]
    .sort()
    .map(encodeURIComponent);
  if (!keys.length) return null;
  const paths: string[] = [];
  for (let start = 0; start < keys.length; start += MAX_ENRICHMENT_KEYS)
    paths.push(
      `/api/enrichment?keys=${keys.slice(start, start + MAX_ENRICHMENT_KEYS).join(",")}`,
    );
  return { cacheKey: `keys:${keys.join(",")}`, paths };
}
