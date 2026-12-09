import { z } from "zod";
import { englishGlossProblem } from "./english.ts";
import {
  hebrewLetter,
  todayInIsrael,
  type Rating,
  type Word,
} from "./model.ts";

export const practiceResultSchema = z.object({
  verdict: z.enum(["correct", "close", "incorrect"]),
  /** `form`: another form of the word than the one a sentence needs. */
  slip: z.enum(["spelling", "accents", "form"]).nullable(),
  expected: z.string(),
  match: z.string().nullable(),
});
export type PracticeResult = z.infer<typeof practiceResultSchema>;
export const practiceAliasesSchema = z.record(
  z.string(),
  z.object({
    romanian: z.string(),
    meaning: z.string(),
    answers: z.array(z.string().min(1).max(500)).max(50),
  }),
);

export type PracticeAliases = z.infer<typeof practiceAliasesSchema>;

export type Miss = { text: string; result: PracticeResult };
export type Done = {
  kind: "done";
  text: string;
  miss: Miss | null;
  result: PracticeResult | null;
  overridden: boolean;
};

export function isCorrect(done: Done) {
  return done.overridden || done.result?.verdict === "correct";
}

export function ratingFor(done: Done, hintUsed: boolean): Rating {
  if (done.overridden) return hintUsed ? "difficult" : "easy";
  if (done.result?.verdict === "correct")
    return hintUsed || done.miss || done.result.slip ? "difficult" : "easy";
  if (done.result?.verdict === "close") return "difficult";
  return "forgot";
}

export { normalize as normalizeAnswer, fold as foldAnswer };

const hebrewFinals: Record<string, string> = {
  ך: "כ",
  ם: "מ",
  ן: "נ",
  ף: "פ",
  ץ: "צ",
};

/** The answer as shown back: case, punctuation and filler words ignored. */
function normalize(value: string) {
  return normalizeText(value)
    .replace(/^(?:it is )?(?:a |an |the )/u, "")
    .replace(/^to /u, "");
}

/** `normalize` without dropping a leading "a", "an", "the" or "to". */
function normalizeText(value: string) {
  return (
    value
      .normalize("NFC")
      .toLowerCase()
      .replaceAll("ş", "ș")
      .replaceAll("ţ", "ț")
      // Maqaf and the verse marks join or end words; the rest are niqqud.
      .replace(/[־׀׃׆]/gu, " ")
      .replace(/[֑-ׇ]/gu, "")
      .replace(/[’‘`´]/gu, "'")
      .replace(/\bi'm\b/gu, "i am")
      .replace(/\byou're\b/gu, "you are")
      .replace(/\bwe're\b/gu, "we are")
      .replace(/\bthey're\b/gu, "they are")
      .replace(/\bhe's\b/gu, "he is")
      .replace(/\bshe's\b/gu, "she is")
      .replace(/(?<=[א-ת])"(?=[א-ת])/gu, "")
      .replace(/['׳״]/gu, "")
      .replace(/(\d),(?=\d)/gu, "$1.")
      .replace(/(?<!\d)\.|\.(?!\d)/gu, " ")
      .replace(/(?<!\p{L})[-‐‑]|[-‐‑](?!\p{L})/gu, " ")
      .replace(/[,!?;:…"“”„«»()[\]/\\‒–—―]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
  );
}

const hasMarks = (text: string) => /\p{M}/u.test(text.normalize("NFD"));

/**
 * The comparison key of a normalized answer: Romanian accents optional,
 * Hebrew final letters as their plain form and a leading ה article optional.
 */
function fold(normalized: string) {
  return normalized
    .replace(/[-‐‑]/gu, " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .normalize("NFC")
    .replace(/[ךםןףץ]/gu, (letter) => hebrewFinals[letter] ?? letter)
    .replace(/^ה(?=[א-ת]{2})/u, "");
}

const pronoun = /^(?:i|he|she|it|we|you|they|el|ea|ei|ele)$/iu;
const pronounPhrase = /^(?:i|he|she|it|we|you|they|el|ea|ei|ele)\s+(.+)$/iu;

/** Splits on `separators` outside parentheses and never inside a number. */
function splitTopLevel(text: string, separators: string) {
  if (!Array.from(separators).some((separator) => text.includes(separator)))
    return [text.trim()].filter(Boolean);
  const letters = Array.from(text);
  const parts: string[] = [];
  let depth = 0,
    current = "";
  letters.forEach((letter, index) => {
    if (letter === "(") depth++;
    if (letter === ")") depth = Math.max(0, depth - 1);
    const decimal =
      letter === "," &&
      /\d/u.test(letters[index - 1] ?? "") &&
      /\d/u.test(letters[index + 1] ?? "");
    if (depth === 0 && separators.includes(letter) && !decimal) {
      parts.push(current);
      current = "";
    } else current += letter;
  });
  return [...parts, current].map((part) => part.trim()).filter(Boolean);
}

/**
 * "he / she has" shares the final verb, so the bare pronoun becomes "he has";
 * a bare pronoun is never an answer of its own next to such a phrase.
 * "sister / sisters" and "el / ea" have no shared phrase and stay as written.
 */
function sharePhrase(options: string[]) {
  if (options.length < 2) return options;
  const shared = options
    .map((option) => pronounPhrase.exec(option)?.[1])
    .filter(Boolean)
    .at(-1);
  return options.map((option) =>
    shared && pronoun.test(option) ? `${option} ${shared}` : option,
  );
}

/**
 * Whether a split-off alternative can stand alone: a number, or at least two
 * letters. A stray letter ("a", "ה") left by a split is never an answer.
 */
const standsAlone = (text: string) =>
  /\p{N}/u.test(text) || Array.from(text.replace(/\P{L}/gu, "")).length >= 2;

/** Every spelling an entry accepts, normalized, whole entry first. */
function alternatives(expected: string, clean = normalize) {
  return [
    ...new Set(acceptedPhrases(expected, clean).map((phrase) => clean(phrase))),
  ].filter(Boolean);
}

/** The phrases an entry accepts, as written, whole entry first. */
function acceptedPhrases(expected: string, clean: (value: string) => string) {
  const whole = expected.includes("(")
    ? [expected, expected.replace(/\([^)]*\)/gu, " ")]
    : [expected];
  const parts = whole.flatMap((value) =>
    sharePhrase(splitTopLevel(value, ";\n,")).flatMap((part) => [
      part,
      ...sharePhrase(splitTopLevel(part, "/")),
    ]),
  );
  const [first = "", ...rest] = [...whole, ...parts];
  return [first, ...rest.filter((phrase) => standsAlone(clean(phrase)))];
}

/**
 * The comparison keys of every alternative the answers accept, the same
 * expansion the matcher uses: "mother / mom" yields keys for both.
 */
export function answerKeys(answers: readonly string[]) {
  return new Set(answers.flatMap((answer) => alternatives(answer)).map(fold));
}

// Short words and function words differ by one letter from other real words.
const exactWords = new Set([
  "they",
  "them",
  "their",
  "this",
  "that",
  "these",
  "those",
  "your",
  "yours",
  "mine",
  "ours",
  "hers",
  "his",
  "not",
  "none",
]);

function editTable(answer: string[], target: string[]) {
  const table = Array.from({ length: answer.length + 1 }, (_, i) =>
    Array.from({ length: target.length + 1 }, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );
  for (let i = 1; i <= answer.length; i++)
    for (let j = 1; j <= target.length; j++) {
      const cost = answer[i - 1] === target[j - 1] ? 0 : 1;
      table[i]![j] = Math.min(
        table[i - 1]![j]! + 1,
        table[i]![j - 1]! + 1,
        table[i - 1]![j - 1]! + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        answer[i - 1] === target[j - 2] &&
        answer[i - 2] === target[j - 1]
      )
        table[i]![j] = Math.min(table[i]![j]!, table[i - 2]![j - 2]! + 1);
    }
  return table;
}

function distance(answer: string, target: string) {
  const a = Array.from(answer),
    b = Array.from(target);
  return editTable(a, b)[a.length]![b.length]!;
}

/** Typos allowed in one word: none up to 3 letters, 1 up to 6, then 2. */
function allowedEdits(target: string) {
  const length = Array.from(target).length;
  if (exactWords.has(target) || /\d/u.test(target)) return 0;
  return length >= 7 ? 2 : length >= 4 ? 1 : 0;
}

/** The edits from a folded answer to a folded target, or null past the limit. */
function typoDistance(answer: string, target: string) {
  const answerWords = answer.split(" "),
    targetWords = target.split(" ");
  if (answerWords.length !== targetWords.length) return null;
  let total = 0;
  for (const [index, word] of targetWords.entries()) {
    const typed = answerWords[index] ?? "";
    if (typed === word) continue;
    if (typed === `${word}s` || word === `${typed}s`) return null;
    const edits = distance(typed, word);
    if (edits > allowedEdits(word)) return null;
    total += edits;
  }
  return total;
}

/** Other words' answers in one direction, for telling a typo from a word. */
export type AnswerIndex = {
  display: ReadonlyMap<string, ReadonlySet<string>>;
  folded: ReadonlyMap<string, ReadonlySet<string>>;
  candidates: readonly { wordId: string; folded: string; length: number }[];
};

export function buildAnswerIndex(
  entries: readonly { wordId: string; answers: readonly string[] }[],
): AnswerIndex {
  const display = new Map<string, Set<string>>(),
    folded = new Map<string, Set<string>>(),
    candidates: AnswerIndex["candidates"][number][] = [];
  const add = (map: Map<string, Set<string>>, key: string, id: string) => {
    const ids = map.get(key) ?? new Set();
    map.set(key, ids.add(id));
  };
  for (const { wordId, answers } of entries)
    for (const choice of new Set(answers.flatMap((answer) => alternatives(answer)))) {
      const key = fold(choice);
      add(display, choice, wordId);
      if (!folded.has(key) || !folded.get(key)!.has(wordId))
        candidates.push({
          wordId,
          folded: key,
          length: Array.from(key).length,
        });
      add(folded, key, wordId);
    }
  return { display, folded, candidates };
}

const otherWord = (
  map: ReadonlyMap<string, ReadonlySet<string>>,
  key: string,
  wordId: string,
) => [...(map.get(key) ?? [])].some((id) => id !== wordId);

function nearerOtherWord(
  { index, wordId }: { index: AnswerIndex; wordId: string },
  key: string,
  edits: number,
) {
  const length = Array.from(key).length;
  return index.candidates.some(
    (candidate) =>
      candidate.wordId !== wordId &&
      Math.abs(candidate.length - length) < edits &&
      distance(key, candidate.folded) < edits,
  );
}

export function markDifferences(
  answer: string,
  target: string,
  keepArticles = false,
): { text: string; changed: boolean }[] {
  const a = Array.from((keepArticles ? normalizeText : normalize)(answer)),
    b = Array.from(target);
  const table = editTable(a, b);
  const changed = b.map(() => false);
  let i = a.length,
    j = b.length;
  while (i > 0 || j > 0) {
    const here = table[i]![j]!;
    if (
      i > 0 &&
      j > 0 &&
      a[i - 1] === b[j - 1] &&
      here === table[i - 1]![j - 1]
    ) {
      i--;
      j--;
    } else if (
      i > 1 &&
      j > 1 &&
      a[i - 1] === b[j - 2] &&
      a[i - 2] === b[j - 1] &&
      here === table[i - 2]![j - 2]! + 1
    ) {
      changed[j - 1] = changed[j - 2] = true;
      i -= 2;
      j -= 2;
    } else if (i > 0 && j > 0 && here === table[i - 1]![j - 1]! + 1) {
      changed[j - 1] = true;
      i--;
      j--;
    } else if (j > 0 && here === table[i]![j - 1]! + 1) {
      changed[j - 1] = true;
      j--;
    } else i--;
  }
  const segments: { text: string; changed: boolean }[] = [];
  b.forEach((letter, index) => {
    const last = segments.at(-1);
    if (last && last.changed === changed[index]) last.text += letter;
    else segments.push({ text: letter, changed: changed[index]! });
  });
  return segments;
}

/**
 * The one lenient matcher of every typed answer, Romanian, Hebrew or
 * English. An answer that differs only in accents is correct with the
 * `accents` slip, a small typo is correct with `spelling`, and `match` names
 * the saved spelling. With `others`, an answer that is another word's answer
 * (or nearer to one than to this word) is incorrect, not a typo.
 * `keepArticles` keeps a leading "a", "an", "the" or "to" in the answer and in
 * every accepted spelling, for Romanian answers such as "a fost".
 */
export function checkPracticeAnswer({
  answer,
  expected,
  accepted = [],
  others,
  keepArticles = false,
}: {
  answer: string;
  expected: string;
  accepted?: readonly string[];
  others?: { index: AnswerIndex; wordId: string };
  keepArticles?: boolean;
}): PracticeResult {
  const clean = keepArticles ? normalizeText : normalize;
  const value = clean(answer);
  const result = (
    verdict: PracticeResult["verdict"],
    slip: PracticeResult["slip"] = null,
    match: string | null = null,
  ): PracticeResult => ({ verdict, slip, expected, match });
  if (!value) return result("incorrect");
  const choices = [
    ...new Set(
      [expected, ...accepted].flatMap((entry) => alternatives(entry, clean)),
    ),
  ];
  if (choices.includes(value)) return result("correct");
  if (others && otherWord(others.index.display, value, others.wordId))
    return result("incorrect");
  const key = fold(value);
  const same = choices.find((choice) => fold(choice) === key);
  if (same)
    return hasMarks(value) || hasMarks(same)
      ? result("correct", "accents", same)
      : result("correct");
  if (others && otherWord(others.index.folded, key, others.wordId))
    return result("incorrect");
  let nearest: { choice: string; edits: number } | null = null;
  for (const choice of choices) {
    const edits = typoDistance(key, fold(choice));
    if (edits !== null && (!nearest || edits < nearest.edits))
      nearest = { choice, edits };
  }
  if (!nearest || (others && nearerOtherWord(others, key, nearest.edits)))
    return result("incorrect");
  return result("correct", "spelling", nearest.choice);
}

/** The private alias entry of a word, while it still matches its text. */
export function aliasAnswers(
  word: Pick<Word, "id" | "romanian" | "meaning">,
  aliases: PracticeAliases,
): string[] {
  const entry = aliases[word.id];
  return entry?.romanian === word.romanian && entry.meaning === word.meaning
    ? [...entry.answers]
    : [];
}

/** Every answer Type meaning accepts for a word, in Hebrew or English. */
export function meaningAnswers(word: Word, aliases: PracticeAliases) {
  return [
    word.meaning,
    word.english,
    ...aliasAnswers(word, aliases),
    ...word.alsoAccepted.he,
    ...word.alsoAccepted.en,
  ].filter((answer) => answer.trim());
}

/** Whether Type meaning accepts some Hebrew and some English answer. */
export function answerLanguages(word: Word, aliases: PracticeAliases) {
  const answers = meaningAnswers(word, aliases);
  return {
    he: answers.some((answer) => hebrewLetter.test(answer)),
    en: answers.some((answer) => englishGlossProblem(answer) === null),
  };
}

export function buildPracticeQueue({
  words,
  today = todayInIsrael(),
  random = Math.random,
  includeNotDue = false,
}: {
  words: readonly Word[];
  today?: string;
  random?: () => number;
  /** Go over every word, earliest due first, instead of shuffling due ones. */
  includeNotDue?: boolean;
}): Word[] {
  if (includeNotDue)
    return [...words].sort((a, b) => a.due.localeCompare(b.due));
  const queue: Word[] = [];
  for (const word of words) {
    if (word.due <= today)
      queue.splice(Math.floor(random() * (queue.length + 1)), 0, word);
  }
  return queue;
}

export type PracticeAttempt = {
  wordId: Word["id"];
  rating: Rating;
  again: boolean;
};

export type PracticeSession = {
  items: { word: Word; again: boolean }[];
  index: number;
  outcomes: ReadonlyMap<Word["id"], Rating>;
  attempts: readonly PracticeAttempt[];
};

/**
 * Whether a rating should reschedule the word. Going over a word before its
 * review date and remembering it keeps the date it already has, so repeated
 * early rounds can't promote a word to familiar in one sitting. A slip still
 * brings an early word back sooner.
 */
export function ratingReschedules(
  word: Pick<Word, "due">,
  rating: Rating,
  today: string,
) {
  return rating !== "easy" || word.due <= today;
}

export function startPracticeSession(
  words: readonly Word[],
  random = Math.random,
  {
    includeNotDue = false,
    today,
  }: { includeNotDue?: boolean; today?: string } = {},
): PracticeSession {
  return {
    items: buildPracticeQueue({ words, random, includeNotDue, today })
      .slice(0, 10)
      .map((word) => ({
        word,
        again: false,
      })),
    index: 0,
    outcomes: new Map(),
    attempts: [],
  };
}

export function advancePracticeSession(
  session: PracticeSession,
  rating: Rating,
  random = Math.random,
): PracticeSession {
  const current = session.items[session.index];
  if (!current) return session;
  let items = session.items;
  if (rating === "forgot" && !current.again) {
    const from = Math.max(
      items.filter((item) => !item.again).length,
      session.index + 1,
    );
    const at = from + Math.floor(random() * (items.length - from + 1));
    items = [
      ...items.slice(0, at),
      { word: current.word, again: true },
      ...items.slice(at),
    ];
  }
  return {
    items,
    index: session.index + 1,
    outcomes: new Map(session.outcomes).set(current.word.id, rating),
    attempts: [
      ...session.attempts,
      { wordId: current.word.id, rating, again: current.again },
    ],
  };
}

export function scorePracticeSession(session: PracticeSession) {
  let xp = 0;
  let streak = 0;
  let bestStreak = 0;
  const missed = new Set<Word["id"]>();
  const recovered = new Set<Word["id"]>();
  for (const attempt of session.attempts) {
    xp +=
      attempt.rating === "easy" ? 10 : attempt.rating === "difficult" ? 5 : 0;
    streak = attempt.rating === "easy" ? streak + 1 : 0;
    bestStreak = Math.max(bestStreak, streak);
    if (attempt.rating === "forgot") missed.add(attempt.wordId);
    else if (missed.has(attempt.wordId)) recovered.add(attempt.wordId);
  }
  return { xp, streak, bestStreak, recovered: recovered.size };
}
