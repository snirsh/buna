import { z } from "zod";
import { englishGlossProblem } from "./english.ts";
import { hebrewText } from "./hebrew.ts";
import type { Word } from "./model.ts";
import {
  checkPracticeAnswer,
  foldAnswer,
  normalizeAnswer,
  type AnswerIndex,
  type PracticeResult,
} from "./practice.ts";
import { wordKey } from "./word-key.ts";
import type { PracticeMode } from "./practice-input.ts";

const oneBlank = /^([^{}]*)\{([^{}]+)\}([^{}]*)$/u;

/** One practice sentence; `{…}` marks the blank in `ro`. */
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
 * The pieces around a frame's inner gaps ("Am … de ani." gives "am" and
 * "de ani"), normalised like the answer matcher; empty for any other entry.
 */
export function framePieces(entry: string): string[] {
  const text = entry.replace(/\([^)]*\)/gu, "");
  if (!innerGap.test(text)) return [];
  return text.split(ellipsis).map(normalizeAnswer).filter(Boolean);
}

/**
 * The surface forms a blank may take for a word entry, normalised like the
 * answer matcher. A frame with an inner gap ("Am … de ani.") blanks one of
 * its pieces, and the sentence holds the others.
 */
export function blankForms(entry: string): string[] {
  const pieces = framePieces(entry);
  if (pieces.length) return pieces;
  const text = entry.replace(/\([^)]*\)/gu, "");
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

type Span = readonly [start: number, end: number];

/**
 * Where each frame piece sits among the sentence's tokens, in order and with
 * at least one word in each gap; null when the sentence misses a piece.
 */
function frameSpans(
  pieces: readonly string[],
  tokens: readonly string[],
): Span[] | null {
  const spans: Span[] = [];
  let from = 0;
  for (const piece of pieces) {
    const want = sentenceTokens(piece);
    let start = from;
    while (
      start + want.length <= tokens.length &&
      !want.every((token, at) => tokens[start + at] === token)
    )
      start++;
    if (start + want.length > tokens.length) return null;
    spans.push([start, start + want.length]);
    from = start + want.length + 1;
  }
  return spans;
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
  const tokens = sentenceTokens(`${before} ${blank} ${after}`);
  const blankStart = sentenceTokens(before).length;
  const blankSpan: Span = [
    blankStart,
    blankStart + sentenceTokens(blank).length,
  ];
  const pieces = framePieces(key);
  const spans = pieces.length ? frameSpans(pieces, tokens) : [blankSpan];
  if (!spans) problems.push("the sentence does not hold the whole frame");
  else if (
    !spans.some(
      ([start, end]) => start === blankSpan[0] && end === blankSpan[1],
    )
  )
    problems.push("the blank is not the frame's own piece");
  // A frame's other pieces may share the blank's words ("de la", "până la").
  const rest = tokens.filter(
    (_, at) =>
      !(spans ?? [blankSpan]).some(([start, end]) => at >= start && at < end),
  );
  const repeated = sentenceTokens(blank).filter((token) =>
    rest.includes(token),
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

/** The sentence as plain words, so two entries compare whatever they blank. */
export function sentenceText(ro: string): string {
  return sentenceTokens(ro.replace(/[{}]/gu, "")).join(" ");
}

/**
 * Rules across entries. A key may have many sentences, but when one entry of a
 * key names a `meaning` (a homonym), every entry of that key must. No sentence
 * may be written twice, under any key or blank.
 */
export function duplicateProblems(
  entries: readonly SentenceEntry[],
): { key: string; problem: string }[] {
  const problems: { key: string; problem: string }[] = [];
  const homonyms = new Set(
    entries.flatMap(({ key, meaning }) => (meaning ? [key] : [])),
  );
  for (const key of homonyms)
    if (entries.some((entry) => entry.key === key && !entry.meaning))
      problems.push({
        key,
        problem: "a key with meaning on one entry needs it on every entry",
      });
  const seen = new Map<string, string>();
  for (const { key, ro } of entries) {
    const text = sentenceText(ro);
    const first = seen.get(text);
    if (first === undefined) seen.set(text, key);
    else
      problems.push({
        key,
        problem: `the sentence is written twice (also under ${first})`,
      });
  }
  return problems;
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
 * Every sentence written for the word, in file order. An entry with `meaning`
 * applies only to the word with that meaning, so each homonym has its own.
 */
export function sentencesFor(
  index: SentenceIndex,
  word: Pick<Word, "romanian" | "meaning">,
): readonly Sentence[] {
  const meaning = word.meaning.trim();
  return (
    index
      .get(wordKey(word.romanian))
      ?.filter((entry) => !entry.meaning || entry.meaning === meaning) ?? []
  );
}

/**
 * The word's sentence for its `turn`-th showing: its sentences in file order,
 * wrapping round, so consecutive showings differ when it has two or more.
 */
export function sentenceFor(
  index: SentenceIndex,
  word: Pick<Word, "romanian" | "meaning">,
  turn = 0,
): Sentence | null {
  const sentences = sentencesFor(index, word);
  return sentences[turn % sentences.length] ?? null;
}

/** The words a Sentence round can use: those with a sentence. */
export function withSentences<T extends Pick<Word, "romanian" | "meaning">>(
  words: readonly T[],
  index: SentenceIndex,
): T[] {
  return words.filter((word) => sentencesFor(index, word).length > 0);
}

/** The hint under a sentence, with the language and direction to render it in. */
export type SentenceHint = (
  | { text: string; lang: "en"; dir: "ltr" }
  | { text: string; lang: "he"; dir: "rtl" }
) & {
  /** The saved Hebrew meaning, shown under an English hint once answered. */
  hebrew: string | null;
};

/** The word's English gloss, or its saved meaning when the gloss is unusable. */
export function sentenceHint(
  word: Pick<Word, "meaning" | "english">,
): SentenceHint {
  const meaning = word.meaning.trim();
  const hebrew = hebrewText.test(meaning);
  if (englishGlossProblem(word.english) === null)
    return {
      text: word.english.trim(),
      lang: "en",
      dir: "ltr",
      hebrew: hebrew ? meaning : null,
    };
  return hebrew
    ? { text: meaning, lang: "he", dir: "rtl", hebrew: null }
    : { text: meaning, lang: "en", dir: "ltr", hebrew: null };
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
 * Grades a typed blank with the shared matcher. The blank and the forms that
 * also fit it count, accents optional; so does the whole entry typed out. Any
 * other form of the word ("el" for "{Ea}", "mare" for "{mic}") is Almost, so
 * the learner gets one more try at the form the sentence needs, even when it
 * is also one letter from the blank. A typo of the blank is correct.
 */
export function checkSentenceAnswer(
  answer: string,
  sentence: Pick<Sentence, "blank" | "also">,
  entry: string,
  others?: { index: AnswerIndex; wordId: string },
): PracticeResult {
  const fits = checkPracticeAnswer({
    answer,
    expected: sentence.blank,
    accepted: [...sentence.also],
    others,
  });
  if (fits.verdict === "correct" && fits.slip !== "spelling") return fits;
  const form = checkPracticeAnswer({ answer, expected: entry, others });
  const whole = normalizeAnswer(entry),
    typed = normalizeAnswer(answer);
  if (form.verdict === "correct" && foldAnswer(typed) === foldAnswer(whole))
    return typed === whole
      ? { ...fits, verdict: "correct", slip: null, match: null }
      : { ...fits, verdict: "correct", slip: "accents", match: whole };
  const formSlip: PracticeResult = {
    verdict: "close",
    slip: "form",
    expected: sentence.blank,
    match: normalizeAnswer(sentence.blank),
  };
  if (form.verdict === "correct" && form.slip !== "spelling") return formSlip;
  if (fits.verdict === "correct") return fits;
  return form.verdict === "correct" ? formSlip : fits;
}
