/**
 * How close a typed answer is to a book answer. Both are folded first (see
 * `foldAnswer`); equal folds are correct. Otherwise an answer is almost when
 * it differs only by a leading unui/unei, an enclitic article, a few typos or
 * the order of its words, and wrong when it differs by more.
 */
export type Grade = "correct" | "almost" | "wrong";

/** The best of `grades`: correct, then almost, then wrong, which is also the grade of none. */
export function bestGrade(grades: readonly Grade[]): Grade {
  return grades.includes("correct")
    ? "correct"
    : grades.includes("almost")
      ? "almost"
      : "wrong";
}

/**
 * The form two answers are compared in: compatibility forms folded, ş ș as s
 * and ţ ț as t, no diacritics or niqqud, case-folded (ς as σ, ß as ss), every
 * punctuation mark a space, one space between words.
 */
export function foldAnswer(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[şșŞȘ]/gu, "s")
    .replace(/[ţțŢȚ]/gu, "t")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("ς", "σ")
    .replaceAll("ß", "ss")
    .replace(/\p{P}/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/** A leading indefinite article and what dropping it costs: un, o, niște never; unei, unui mark a case. */
const articles = new Map<string, Grade>([
  ["un", "correct"],
  ["o", "correct"],
  ["niste", "correct"],
  ["unei", "almost"],
  ["unui", "almost"],
]);
const enclitics = new Set(["ul", "l", "le", "a", "ua", "lui"]);

/** Typos allowed against a folded book answer of `length` code points. */
const allowedTypos = (length: number) =>
  length <= 2 ? 0 : length <= 6 ? 1 : length <= 20 ? 2 : 3;

/** Whether the optimal-string-alignment distance of `a` and `b` is at most `limit`, in a band of that width. */
function withinTypos(a: string, b: string, limit: number): boolean {
  const s = Array.from(a);
  const t = Array.from(b);
  if (Math.abs(s.length - t.length) > limit) return false;
  const far = limit + 1;
  let before: number[] = [];
  let previous = Array.from({ length: t.length + 1 }, (_, j) =>
    Math.min(j, far),
  );
  for (let i = 1; i <= s.length; i += 1) {
    const row = Array.from({ length: t.length + 1 }, () => far);
    row[0] = Math.min(i, far);
    let least = row[0];
    for (
      let j = Math.max(1, i - limit);
      j <= Math.min(t.length, i + limit);
      j += 1
    ) {
      let cost = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1])
        cost = Math.min(cost, before[j - 2] + 1);
      row[j] = Math.min(cost, far);
      least = Math.min(least, row[j]);
    }
    if (least > limit) return false;
    before = previous;
    previous = row;
  }
  return previous[t.length] <= limit;
}

/** "baiatul" and "baiat": one word is the other, of 3+ letters, plus an enclitic article. */
function withEnclitic(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return (
    Array.from(short).length >= 3 &&
    long.startsWith(short) &&
    enclitics.has(long.slice(short.length))
  );
}

/** Whether `typed` is almost `book`: an enclitic article, a few typos, or 2–6 words reordered. */
function isClose(typed: string[], book: string[]): boolean {
  const text = book.join(" ");
  const sorted = (words: string[]) => [...words].sort().join(" ");
  return (
    (typed.length === book.length &&
      typed.every(
        (word, at) => word === book[at] || withEnclitic(word, book[at]),
      )) ||
    withinTypos(typed.join(" "), text, allowedTypos(Array.from(text).length)) ||
    (typed.length === book.length &&
      typed.length >= 2 &&
      typed.length <= 6 &&
      sorted(typed) === sorted(book))
  );
}

/**
 * One folded answer against one folded book answer. A leading article is
 * dropped from one side at a time, never both, so "un" never equals "o".
 */
function gradeFolded(typed: string, book: string): Grade {
  if (!typed || !book) return "wrong";
  const typedWords = typed.split(" ");
  const bookWords = book.split(" ");
  const article = (words: string[]) =>
    words.length > 1 ? articles.get(words[0]) : undefined;
  const pairs: [string[], string[], Grade][] = [
    [typedWords, bookWords, "correct"],
  ];
  const typedArticle = article(typedWords);
  if (typedArticle) pairs.push([typedWords.slice(1), bookWords, typedArticle]);
  const bookArticle = article(bookWords);
  if (bookArticle) pairs.push([typedWords, bookWords.slice(1), bookArticle]);
  return bestGrade(
    pairs.map(([a, b, same]) =>
      a.join(" ") === b.join(" ") ? same : isClose(a, b) ? "almost" : "wrong",
    ),
  );
}

/**
 * The best grade of `answer` against any accepted answer. An answer whose
 * `typed` text (by default the answer; for a fill answer, its blank values)
 * has 2 letters or fewer is correct or wrong, never almost.
 */
export function gradeAnswer(
  answer: string,
  accepted: readonly string[],
  typed = answer,
): Grade {
  const given = foldAnswer(answer);
  const grade = bestGrade(
    accepted.map((option) => gradeFolded(given, foldAnswer(option))),
  );
  return grade === "almost" &&
    (foldAnswer(typed).match(/\p{L}/gu)?.length ?? 0) <= 2
    ? "wrong"
    : grade;
}
