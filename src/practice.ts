import { z } from "zod";
import { todayInIsrael, type Rating, type Word } from "./model.ts";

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

export { normalize as normalizeAnswer };

function normalize(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("ro")
    .replaceAll("ş", "ș")
    .replaceAll("ţ", "ț")
    .replace(/[\u0591-\u05c7]/gu, "")
    .replace(/[’‘]/gu, "'")
    .replace(/\bi'm\b/gu, "i am")
    .replace(/\byou're\b/gu, "you are")
    .replace(/\bwe're\b/gu, "we are")
    .replace(/\bthey're\b/gu, "they are")
    .replace(/\bhe's\b/gu, "he is")
    .replace(/\bshe's\b/gu, "she is")
    .replace(/[.,!?;:…"״]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^(?:it is |it's )?(?:a |an |the )/u, "")
    .replace(/^to /u, "");
}

function alternatives(expected: string) {
  const values = [expected, expected.replace(/\([^)]*\)/gu, "")];
  return values
    .flatMap((value) =>
      value.split(/[;\n]/u).flatMap((part) => {
        const options = part.split("/").map((option) => option.trim());
        // "he / she has" shares the final verb, unlike "sister / sisters".
        const last = options.at(-1) ?? "";
        const shared =
          /^(?:i|he|she|it|we|you|they|el|ea|ei|ele)\s+(.+)$/iu.exec(last)?.[1];
        return [
          part,
          ...options.map((option) =>
            shared &&
            /^(?:i|he|she|it|we|you|they|el|ea|ei|ele)$/iu.test(option)
              ? `${option} ${shared}`
              : option,
          ),
        ];
      }),
    )
    .map(normalize)
    .filter(Boolean);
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

function allowedEdits(target: string) {
  const length = Array.from(target).length;
  if (exactWords.has(target)) return 0;
  return length >= 9 ? 2 : length >= 4 ? 1 : 0;
}

function withinTolerance(answer: string, target: string) {
  const answerWords = answer.split(" "),
    targetWords = target.split(" ");
  if (answerWords.length !== targetWords.length) return false;
  return targetWords.every((word, index) => {
    const typed = answerWords[index] ?? "";
    if (typed === word) return true;
    if (typed === `${word}s` || word === `${typed}s`) return false;
    const allowed = allowedEdits(word);
    return allowed > 0 && distance(typed, word) <= allowed;
  });
}

const withoutAccents = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");

export function markDifferences(
  answer: string,
  target: string,
): { text: string; changed: boolean }[] {
  const a = Array.from(normalize(answer)),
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

export function checkPracticeAnswer({
  answer,
  expected,
  accepted = [],
  romanian = false,
}: {
  answer: string;
  expected: string;
  accepted?: string[];
  romanian?: boolean;
}): PracticeResult {
  const value = normalize(answer);
  const choices = [
    ...alternatives(expected),
    ...accepted.flatMap(alternatives),
  ];
  const result = (
    verdict: PracticeResult["verdict"],
    slip: PracticeResult["slip"] = null,
    match: string | null = null,
  ): PracticeResult => ({ verdict, slip, expected, match });
  if (!value) return result("incorrect");
  if (choices.includes(value)) return result("correct");
  if (romanian) {
    const bare = withoutAccents(value);
    const accents = choices.find((choice) => withoutAccents(choice) === bare);
    if (accents) return result("close", "accents", accents);
    const spelling = choices.find((choice) =>
      withinTolerance(bare, withoutAccents(choice)),
    );
    if (spelling) return result("close", "spelling", spelling);
    return result("incorrect");
  }
  const typo = choices.find((choice) => withinTolerance(value, choice));
  return typo ? result("correct", "spelling", typo) : result("incorrect");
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
