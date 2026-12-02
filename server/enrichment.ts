import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { z } from "zod";
import {
  ENRICHMENT_KINDS,
  enrichmentBodySchema,
  entryIdFits,
  noControl,
  type EnrichmentBody,
  type EnrichmentKind,
  type WordEntryId,
} from "../src/enrichment.ts";
import type { TopicId } from "../src/topics.ts";
import type { Store } from "./store.ts";

/**
 * The entries `GET /api/enrichment` asks for: one topic's words, ids, or one
 * plan's homework items.
 */
export type EnrichmentQuery =
  { topic: TopicId } | { keys: WordEntryId[] } | { plan: string };

export type LoadedEnrichment = {
  /** The `GET /api/enrichment` body, `{ entries }`, serialised once. */
  body: string;
  /** The body gzipped, off the main thread, on the first call only. */
  gzip(): Promise<Buffer>;
};

const keepFor = 60_000;
const keepAtMost = 64;
const compress = promisify(gzip);

/**
 * Reads enrichment from `word_enrichment` and keeps each answer for a minute,
 * at most 64 of them, dropping the oldest when full. Requests for a query
 * whose read is still running wait on that read. A failed read is not kept,
 * so the next request tries again.
 */
export function enrichmentLoader(store: Store) {
  const kept = new Map<
    string,
    { at: number; loaded: Promise<LoadedEnrichment> }
  >();
  return (query: EnrichmentQuery): Promise<LoadedEnrichment> => {
    const key =
      "topic" in query
        ? `topic:${query.topic}`
        : "plan" in query
          ? `plan:${query.plan}`
          : `keys:${JSON.stringify([...query.keys].sort())}`;
    const cached = kept.get(key);
    if (cached && Date.now() - cached.at < keepFor) return cached.loaded;
    const entry = {
      at: Date.now(),
      loaded: store
        .wordEnrichment(query)
        .then((entries) => packed(JSON.stringify({ entries }))),
    };
    kept.delete(key);
    const [oldest] = kept.keys();
    if (kept.size >= keepAtMost && oldest !== undefined) kept.delete(oldest);
    kept.set(key, entry);
    entry.loaded.catch(() => {
      if (kept.get(key) === entry) kept.delete(key);
    });
    return entry.loaded;
  };
}

function packed(body: string): LoadedEnrichment {
  let gzipped: Promise<Buffer> | undefined;
  return { body, gzip: () => (gzipped ??= compress(body)) };
}

/** One revision of one entry, as the import file gives it. */
export type EnrichmentRow = {
  entryId: string;
  revision: number;
  kind: EnrichmentKind;
  body: EnrichmentBody;
  source: string;
  generator: string;
  verifier: string;
  verifiedAt: number;
};
/** A row as `word_enrichment` stores it: the body is its JSON text. */
export type StoredEnrichment = Omit<EnrichmentRow, "body"> & { body: string };

/** The stored form of `row`. The body text is the parsed body, re-serialised. */
export function storedEnrichment(row: EnrichmentRow): StoredEnrichment {
  return { ...row, body: JSON.stringify(row.body) };
}

/** `entry_id@revision`, how reports and refusals name a row. */
export function enrichmentKey(row: { entryId: string; revision: number }) {
  return `${row.entryId}@${row.revision}`;
}

const label = z.string().min(1).max(200).regex(/\S/u).regex(noControl);
const fileEntrySchema = z.strictObject({
  entry_id: z.string().min(1).max(250),
  revision: z.number().int().min(1).max(2_147_483_647),
  kind: z.enum(ENRICHMENT_KINDS),
  body: enrichmentBodySchema,
  source: label,
  generator: label,
  verifier: label,
  verified_at: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

/**
 * The import file, data/word-enrichment/enrichment.json, parsed to rows. Each
 * id fits its kind, and no id and revision appears twice.
 */
export const enrichmentFileSchema = z
  .strictObject({
    format: z.literal("buna-word-enrichment"),
    version: z.literal(1),
    entries: z.array(fileEntrySchema).max(20000),
  })
  .superRefine((file, context) => {
    const seen = new Set<string>();
    for (const [index, entry] of file.entries.entries()) {
      if (!entryIdFits(entry.kind, entry.entry_id))
        context.addIssue({
          code: "custom",
          message: "This id does not fit its kind.",
          path: ["entries", index, "entry_id"],
        });
      const key = enrichmentKey({
        entryId: entry.entry_id,
        revision: entry.revision,
      });
      if (seen.has(key))
        context.addIssue({
          code: "custom",
          message: "This id and revision appear twice.",
          path: ["entries", index, "revision"],
        });
      seen.add(key);
    }
  })
  .transform((file): EnrichmentRow[] =>
    file.entries.map((entry) => ({
      entryId: entry.entry_id,
      revision: entry.revision,
      kind: entry.kind,
      body: entry.body,
      source: entry.source,
      generator: entry.generator,
      verifier: entry.verifier,
      verifiedAt: entry.verified_at,
    })),
  );

export type EnrichmentImportReport = {
  inFile: number;
  /** Keys (`entry_id@revision`) not stored yet. */
  insert: string[];
  /** Keys stored with every column equal. */
  skipped: string[];
  /** Keys stored with any column different. Any entry refuses the run. */
  conflicts: string[];
};

/**
 * How an insert-only import of `rows` would change `stored`. A stored row is
 * the same when every column is equal, the body compared as stored text. Pure.
 */
export function compareEnrichment(
  stored: readonly StoredEnrichment[],
  rows: readonly EnrichmentRow[],
): EnrichmentImportReport {
  const identity = (row: StoredEnrichment) =>
    JSON.stringify([
      row.kind,
      row.body,
      row.source,
      row.generator,
      row.verifier,
      row.verifiedAt,
    ]);
  const storedByKey = new Map(
    stored.map((row) => [enrichmentKey(row), identity(row)]),
  );
  const report: EnrichmentImportReport = {
    inFile: rows.length,
    insert: [],
    skipped: [],
    conflicts: [],
  };
  for (const row of rows) {
    const key = enrichmentKey(row);
    const old = storedByKey.get(key);
    if (old === undefined) report.insert.push(key);
    else if (old === identity(storedEnrichment(row))) report.skipped.push(key);
    else report.conflicts.push(key);
  }
  report.insert.sort();
  report.skipped.sort();
  report.conflicts.sort();
  return report;
}
