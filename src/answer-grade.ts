import {
  fillSeparator,
  type FillPart,
  type GradeShape,
  type ItemType,
} from "./homework-v2.ts";

/**
 * A typed answer against an item's book answers: `correct`, `almost` (close,
 * but not counted), `wrong`, or `unchecked` when the item has none.
 */
export type Grade = "correct" | "almost" | "wrong" | "unchecked";

/**
 * What each item type forgives besides an equal fold. `articles`: a leading
 * un/o/unei/unui or Hebrew ה before a single word. `almost`: a few typos.
 * `otherOrder`: what the same words in another order earn, if anything. An
 * error item's mistake can be the order itself, so there it is only almost.
 */
const rules: Record<
  ItemType,
  { articles: boolean; almost: boolean; otherOrder?: "correct" | "almost" }
> = {
  fill_blank: { articles: false, almost: true },
  translate: { articles: true, almost: true, otherOrder: "correct" },
  short_answer: { articles: true, almost: true, otherOrder: "correct" },
  transform: { articles: false, almost: true, otherOrder: "correct" },
  error_correct: { articles: false, almost: true, otherOrder: "almost" },
  reorder_words: { articles: false, almost: false },
  reorder_dialogue: { articles: false, almost: false },
  read_answer: { articles: true, almost: true, otherOrder: "correct" },
  match: { articles: false, almost: false },
  open: { articles: true, almost: true, otherOrder: "correct" },
  free_write: { articles: true, almost: true, otherOrder: "correct" },
  task: { articles: true, almost: true, otherOrder: "correct" },
};

/**
 * The form two answers are compared in: compatibility forms folded, ş ș as s
 * and ţ ț as t, no diacritics, niqqud or cantillation, case-folded (ς as σ,
 * ß as ss), every punctuation mark or control character a space, one space
 * between words.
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
    .replace(/[\p{P}\p{Cc}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

const length = (text: string) => Array.from(text).length;
const articles = new Set(["un", "o", "unei", "unui"]);

/** `text` without its leading un/o/unei/unui word or Hebrew ה, when one word of 2+ letters is left; else null. */
function withoutArticle(text: string): string | null {
  const [first = "", ...rest] = text.split(" ");
  const left = articles.has(first)
    ? rest.join(" ")
    : text.startsWith("ה")
      ? text.slice(1)
      : null;
  return left !== null &&
    !left.includes(" ") &&
    (left.match(/\p{L}/gu)?.length ?? 0) >= 2
    ? left
    : null;
}

/** Typos allowed against a folded book answer of `bookLength` code points. */
const typoLimit = (bookLength: number) =>
  bookLength <= 5 ? 1 : bookLength <= 12 ? 2 : 3;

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

const sameWords = (a: string, b: string) =>
  a.split(" ").sort().join(" ") === b.split(" ").sort().join(" ");

/** One folded reading of the answer against one folded book answer. */
function gradeFolded(
  type: ItemType,
  typed: string,
  book: string,
): "correct" | "almost" | "wrong" {
  const rule = rules[type];
  const pairs: [string, string][] = [[typed, book]];
  const typedBare = rule.articles ? withoutArticle(typed) : null;
  const bookBare = rule.articles ? withoutArticle(book) : null;
  if (typedBare !== null || bookBare !== null)
    pairs.push([typedBare ?? typed, bookBare ?? book]);
  if (pairs.some(([a, b]) => a === b)) return "correct";
  if (rule.otherOrder && pairs.some(([a, b]) => sameWords(a, b)))
    return rule.otherOrder;
  if (!rule.almost || length(typed) < 3) return "wrong";
  return pairs.some(([a, b]) => withinTypos(a, b, typoLimit(length(b))))
    ? "almost"
    : "wrong";
}

/** The blank values in a fill answer (see `fillSeparator`), or null when it holds a different number of them. */
function fillValues(parts: readonly FillPart[], answer: string) {
  const blanks = parts.filter((part) => "blank" in part).length;
  const values = answer.split(fillSeparator);
  if (blanks === 1 && values.shift() !== "") return null;
  return values.length === blanks ? values : null;
}

/**
 * The folded texts an answer is graded as. A fill answer reads as its blank
 * values joined by a space (", ", " / " and " ... " fold the same) and as the
 * filled sentence; one with an empty blank, or the wrong number of blanks, has
 * none. A plain answer to a fill item, typed before it had blanks, reads as
 * typed.
 */
function readings(item: GradeShape, answer: string): string[] {
  if (
    item.type !== "fill_blank" ||
    !item.parts ||
    !answer.includes(fillSeparator)
  )
    return [foldAnswer(answer)];
  const values = fillValues(item.parts, answer);
  if (!values || values.some((value) => foldAnswer(value) === "")) return [];
  const sentence = item.parts
    .map((part) => ("text" in part ? part.text : values[part.blank]))
    .join("");
  return [foldAnswer(values.join(" ")), foldAnswer(sentence)];
}

function gradeKeyed(
  item: GradeShape,
  answer: string,
  accepted: readonly string[],
): "correct" | "almost" | "wrong" {
  if (
    item.type === "error_correct" &&
    item.given !== undefined &&
    foldAnswer(answer) === foldAnswer(item.given)
  )
    return "wrong";
  const blanks =
    item.type === "fill_blank"
      ? (item.parts?.filter((part) => "blank" in part).length ?? 0)
      : 0;
  const books = new Set(
    accepted
      .flatMap((option) => [
        foldAnswer(option),
        ...option
          .split(" / ")
          .map(foldAnswer)
          .filter((piece) => piece.split(" ").length >= blanks),
      ])
      .filter(Boolean),
  );
  let best: "almost" | "wrong" = "wrong";
  for (const typed of readings(item, answer).filter(Boolean))
    for (const book of books) {
      const grade = gradeFolded(item.type, typed, book);
      if (grade === "correct") return grade;
      if (grade === "almost") best = grade;
    }
  return best;
}

/**
 * The grade of `answer` against the item's book answers, each also read as
 * its " / " alternatives, except a piece with fewer words than the item has
 * blanks: that one fills a blank, not the answer. No book answer is `unchecked`. A `marked` answer
 * (Snir counted it) stays `correct` when it is, and is `marked` otherwise.
 */
export function gradeAnswer(
  item: GradeShape,
  answer: string,
  accepted: readonly string[] | null,
  options: { marked?: boolean } = {},
): Grade | "marked" {
  const grade = accepted?.length
    ? gradeKeyed(item, answer, accepted)
    : "unchecked";
  return options.marked && grade !== "correct" ? "marked" : grade;
}
