import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { request } from "./api";
import {
  enrichmentResponseSchema,
  notesFor,
  type EnrichmentBody,
  type EnrichmentEntries,
  type Relation,
  type ReviewResult,
} from "./enrichment";
import { enrichmentRequest, type EnrichmentQuery } from "./enrichment-request";
import type { Lang } from "./homework-v2";
import { RomanianSpeech } from "./RomanianSpeech";

const relationLabels: Record<Relation, string> = {
  synonym: "Synonym",
  antonym: "Opposite",
  same_family: "Same family",
  often_confused: "Often confused",
  collocation: "Goes with",
  same_group: "Same group",
  other_form: "Other form",
};

const loads = new Map<string, Promise<EnrichmentEntries>>();
const none: EnrichmentEntries = {};

function load(cacheKey: string, paths: readonly string[]) {
  let entries = loads.get(cacheKey);
  if (!entries) {
    entries = Promise.all(
      paths.map((path) => request(path, enrichmentResponseSchema)),
    ).then((parts) =>
      Object.fromEntries(parts.flatMap((part) => Object.entries(part.entries))),
    );
    loads.set(cacheKey, entries);
    // Forget a failed load, so the next round asks again.
    entries.catch(() => loads.delete(cacheKey));
  }
  return entries;
}

/**
 * The enrichment for a round's words or a topic, loaded once per query and
 * shared by every card that asks for it. Empty until it loads, and on any
 * failure: enrichment is extra, so a miss shows nothing. A new `round` asks
 * again after a failed load; a loaded query is reused.
 */
export function useEnrichment(
  query: EnrichmentQuery | null,
  round: unknown = null,
): EnrichmentEntries {
  const planned = query && enrichmentRequest(query);
  const cacheKey = planned?.cacheKey ?? null;
  const [loaded, setLoaded] = useState<{
    cacheKey: string;
    entries: EnrichmentEntries;
  } | null>(null);
  useEffect(() => {
    if (!planned) return;
    let current = true;
    load(planned.cacheKey, planned.paths).then(
      (entries) => {
        if (current) setLoaded({ cacheKey: planned.cacheKey, entries });
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [cacheKey, round]);
  return loaded?.cacheKey === cacheKey ? loaded.entries : none;
}

/**
 * Review notes, then examples, related words and usage behind closed
 * disclosures. Renders nothing without a body. `result` picks the notes:
 * "all" for a word list, null when there is no verdict. `lang` is the language
 * of `word`.
 */
export function EnrichmentPanel({
  body,
  result,
  word,
  lang = "ro",
}: {
  body: EnrichmentBody | undefined;
  result: ReviewResult | null | "all";
  word: string;
  lang?: Lang;
}) {
  const label = useId();
  if (!body) return null;
  const notes = result === "all" ? body.review_notes : notesFor(body, result);
  return (
    <section className="enrichment" aria-labelledby={label}>
      <span id={label} className="sr-only">
        More about{" "}
        <span lang={lang} dir={lang === "he" ? "rtl" : "ltr"}>
          {word}
        </span>
      </span>
      {notes.length > 0 && (
        <div className="enrichment-notes">
          <span>{notes.length === 1 ? "Note" : "Notes"}</span>
          {notes.map((note, index) => (
            <div key={index}>
              <p lang="en">{note.en}</p>
              <p lang="he" dir="rtl">
                {note.he}
              </p>
            </div>
          ))}
        </div>
      )}
      <div className="enrichment-more">
        <Disclosure label="More examples">
          <ul className="enrichment-list">
            {body.examples.map((example, index) => (
              <li key={index}>
                <p className="enrichment-ro" lang="ro" dir="ltr">
                  {example.ro}
                </p>
                <RomanianSpeech text={example.ro} subject="example" />
                <p lang="he" dir="rtl">
                  {example.he}
                </p>
                <p className="enrichment-en" lang="en">
                  {example.en}
                </p>
              </li>
            ))}
          </ul>
        </Disclosure>
        <Disclosure label="Related words">
          <ul className="enrichment-list">
            {body.related.map((related, index) => (
              <li key={index}>
                <p>
                  <span className="enrichment-ro" lang="ro" dir="ltr">
                    {related.ro}
                  </span>
                  <span className="enrichment-relation">
                    {relationLabels[related.rel]}
                  </span>
                </p>
                <p lang="he" dir="rtl">
                  {related.he}
                </p>
                <p className="enrichment-en" lang="en">
                  {related.en}
                </p>
              </li>
            ))}
          </ul>
        </Disclosure>
        <Disclosure label="Usage & grammar">
          <p lang="en">{body.usage.en}</p>
          <p lang="he" dir="rtl">
            {body.usage.he}
          </p>
          {body.usage.grammar.length > 0 && (
            <ul className="enrichment-grammar">
              {body.usage.grammar.map((line, index) => (
                <li key={index} dir="auto">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </Disclosure>
      </div>
    </section>
  );
}

function Disclosure({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <details>
      <summary>
        {label}
        <ChevronDown size={17} strokeWidth={1.8} aria-hidden="true" />
      </summary>
      <div className="enrichment-body">{children}</div>
    </details>
  );
}
