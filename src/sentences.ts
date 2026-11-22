import { z } from "zod";
import type { Word } from "./model.ts";
import {
  checkPracticeAnswer,
  normalizeAnswer,
  type PracticeResult,
} from "./practice.ts";
import { wordKey } from "./word-key.ts";
import type { PracticeMode } from "./practice-input.ts";

const oneBlank = /^([^{}]*)\{([^{}]+)\}([^{}]*)$/u;

/** One checked-in practice sentence; `{…}` marks the blank in `ro`. */
export const sentenceEntrySchema = z.strictObject({
  /** `wordKey(word.romanian)` of the practised word. */
  key: z.string().min(1).max(120),
  /** Homonym guard: the entry applies only to a word with this exact meaning. */
  meaning: z.string().min(1).max(200).optional(),
  ro: z.string().min(3).max(200).regex(oneBlank),
  /** Other forms of the word that fit this blank just as well ("azi"). */
  also: z.array(z.string().min(1).max(120)).min(1).optional(),
  /** The whole sentence in English, blank filled. */
  en: z.string().min(1).max(240),
});
export const sentenceFileSchema = z.array(sentenceEntrySchema);
export type SentenceEntry = z.infer<typeof sentenceEntrySchema>;
export type Sentence = {
  ro: string;
  en: string;
  before: string;
  blank: string;
  after: string;
  also: readonly string[];
};
export type SentenceIndex = ReadonlyMap<
  string,
  readonly (Sentence & { meaning?: string })[]
>;

const ellipsis = /…|\.\.\./u;
const innerGap = /\p{L}[^\p{L}]*(?:…|\.\.\.)[^\p{L}]*\p{L}/u;

/**
 * The surface forms a blank may take for a word entry, normalised like the
 * answer matcher. Empty for a frame with an inner gap ("Am … de ani."),
 * which no single blank can stand for.
 */
export function blankForms(entry: string): string[] {
  const text = entry.replace(/\([^)]*\)/gu, "");
  if (ellipsis.test(text) && innerGap.test(text)) return [];
  const forms = text
    .split("/")
    .flatMap((part) => part.split(/\s[–—-]\s/u))
    .flatMap((piece) => {
      const trimmed = piece.trim();
      const infinitive = /^a\s+(.+)$/iu.exec(trimmed)?.[1];
      if (!infinitive) return [trimmed];
      const reflexive = /^se\s+(.+)$/iu.exec(infinitive)?.[1];
      return reflexive
        ? [trimmed, infinitive, reflexive]
        : [trimmed, infinitive];
    })
    .map(normalizeAnswer)
    .filter(Boolean);
  return [...new Set(forms)];
}

/** The text before the blank, the blank, and the text after it. */
export function splitSentence(
  ro: string,
): { before: string; blank: string; after: string } | null {
  const match = oneBlank.exec(ro);
  return match
    ? { before: match[1]!, blank: match[2]!, after: match[3]! }
    : null;
}

/** Lowercased letter runs, as `wordKey` normalises them. */
export function sentenceTokens(text: string): string[] {
  return wordKey(text).match(/[\p{L}\p{M}]+/gu) ?? [];
}

/** Every per-entry authoring rule this entry breaks; empty when it is fine. */
export function sentenceProblems(raw: unknown): string[] {
  const parsed = sentenceEntrySchema.safeParse(raw);
  if (!parsed.success)
    return parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "entry"}: ${issue.message}`,
    );
  const { key, ro, en, meaning, also = [] } = parsed.data;
  const problems: string[] = [];
  if (wordKey(key) !== key)
    problems.push(`key is not canonical: use "${wordKey(key)}"`);
  const { before, blank, after } = splitSentence(ro)!;
  const forms = blankForms(key);
  if (!forms.length) problems.push("the word has no blank form");
  else if (!forms.includes(normalizeAnswer(blank)))
    problems.push(
      `blank "${blank}" is not a form of the word (${forms.join(", ")})`,
    );
  for (const form of also) {
    if (!forms.includes(normalizeAnswer(form)))
      problems.push(`also "${form}" is not a form of the word`);
    else if (normalizeAnswer(form) === normalizeAnswer(blank))
      problems.push(`also "${form}" repeats the blank`);
  }
  if (new Set(also.map(normalizeAnswer)).size < also.length)
    problems.push("also lists a form twice");
  if (/[/;()\n]/u.test(blank))
    problems.push("the blank holds a slash, semicolon, parenthesis or break");
  const outside = sentenceTokens(`${before} ${after}`);
  const repeated = sentenceTokens(blank).filter((token) =>
    outside.includes(token),
  );
  if (repeated.length)
    problems.push(`the blank's words occur again: ${repeated.join(", ")}`);
  if (outside.length < 2)
    problems.push("fewer than two words stand outside the blank");
  if (ro !== ro.normalize("NFC")) problems.push("ro is not NFC");
  if (/[şţŞŢ]/u.test(ro)) problems.push("ro uses cedilla ş or ţ");
  if (/ {2}/u.test(ro)) problems.push("ro has a double space");
  if (ro !== ro.trim()) problems.push("ro has a leading or trailing space");
  if ((ro.match(/\n/gu)?.length ?? 0) > 1)
    problems.push("ro has more than one line break");
  const words = ro
    .replace(/[{}]/gu, "")
    .split(/\s+/u)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (words.length > 14) problems.push(`ro has ${words.length} words`);
  if (!/[.!?…]$/u.test(ro)) problems.push("ro does not end in . ! ? or …");
  if (en !== en.trim()) problems.push("en has a leading or trailing space");
  if (/[{}]/u.test(en)) problems.push("en has braces");
  if (meaning !== undefined && meaning !== meaning.trim())
    problems.push("meaning has a leading or trailing space");
  return problems;
}

/** Rules across entries: a repeated key needs a distinct `meaning` on each. */
export function duplicateProblems(entries: readonly SentenceEntry[]) {
  const byKey = new Map<string, SentenceEntry[]>();
  for (const entry of entries)
    byKey.set(entry.key, [...(byKey.get(entry.key) ?? []), entry]);
  return [...byKey]
    .filter(([, group]) => group.length > 1)
    .flatMap(([key, group]) => {
      const meanings = group.map((entry) => entry.meaning);
      if (meanings.includes(undefined))
        return [{ key, problem: "a repeated key needs meaning on each entry" }];
      return new Set(meanings).size < meanings.length
        ? [{ key, problem: "two entries share key and meaning" }]
        : [];
    });
}

export function buildSentenceIndex(
  entries: readonly SentenceEntry[],
): SentenceIndex {
  const index = new Map<string, (Sentence & { meaning?: string })[]>();
  for (const { key, meaning, ro, en, also = [] } of entries) {
    const parts = splitSentence(ro);
    if (!parts) continue;
    const list = index.get(key) ?? [];
    list.push({ ro, en, ...parts, also, ...(meaning ? { meaning } : {}) });
    index.set(key, list);
  }
  return index;
}

/**
 * The word's sentence, or `null`. An entry with `meaning` applies only to the
 * word with that meaning, so each homonym gets its own sentence.
 */
export function sentenceFor(
  index: SentenceIndex,
  word: Pick<Word, "romanian" | "meaning">,
): Sentence | null {
  const meaning = word.meaning.trim();
  return (
    index
      .get(wordKey(word.romanian))
      ?.find((entry) => !entry.meaning || entry.meaning === meaning) ?? null
  );
}

/** The words a Sentence round can use: those with a sentence. */
export function withSentences<T extends Pick<Word, "romanian" | "meaning">>(
  words: readonly T[],
  index: SentenceIndex,
): T[] {
  return words.filter((word) => sentenceFor(index, word));
}

/**
 * The words a round in this mode can use. Type and Flip use them all; Sentence
 * uses those with a sentence, and none until the sentences have loaded.
 */
export function roundScope<T extends Pick<Word, "romanian" | "meaning">>(
  words: readonly T[],
  mode: PracticeMode,
  index: SentenceIndex | null,
): readonly T[] {
  if (mode !== "sentence") return words;
  return index ? withSentences(words, index) : [];
}

/**
 * Grades a typed blank with Type mode's Romanian matcher. The blank and the
 * forms that also fit it count; so does the whole entry typed out. Any other
 * form of the word ("el" for "{Ea}", "mare" for "{mic}") is Almost, so the
 * learner gets one more try at the form the sentence needs.
 */
export function checkSentenceAnswer(
  answer: string,
  sentence: Pick<Sentence, "blank" | "also">,
  entry: string,
): PracticeResult {
  const fits = checkPracticeAnswer({
    answer,
    expected: sentence.blank,
    accepted: [...sentence.also],
    romanian: true,
  });
  if (fits.verdict === "correct") return fits;
  if (normalizeAnswer(answer) === normalizeAnswer(entry))
    return { ...fits, verdict: "correct" };
  const otherForm = checkPracticeAnswer({
    answer,
    expected: entry,
    romanian: true,
  }).verdict;
  // A real form of the word ("alb" for "{albă}") is a form slip, even when it
  // is also one letter from the blank.
  if (
    otherForm === "correct" ||
    (otherForm === "close" && fits.verdict !== "close")
  )
    return {
      verdict: "close",
      slip: "form",
      expected: sentence.blank,
      match: normalizeAnswer(sentence.blank),
    };
  return fits;
}
