/**
 * How Snir answers a lesson homework item, read from the item's own text:
 * blanks to fill, a given sentence to change, or free text. The card and the
 * server check both read it from here, so they agree on the blanks.
 */

/** A run of the body's text, or the blank at `blank` (0-based, in reading order). */
export type HomeworkInputPart = { text: string } | { blank: number };
export type HomeworkInputShape =
  | { kind: "fill"; parts: HomeworkInputPart[]; blankCount: number }
  | { kind: "change"; given: string }
  | { kind: "free" };
export type HomeworkInputKind = HomeworkInputShape["kind"];

/**
 * A gap: an empty bracket pair, 2+ underscores, 3+ dashes, or an ellipsis that
 * stands apart from the word before it. Brackets come first, so "(...)" is one
 * blank; "merge..." ends a word and is not a gap.
 */
const blankPattern =
  /\([\s._…]*\)|\[[\s._…]*\]|_{2,}|[-‐‑‒–—―]{3,}|(?<=^|[\s([„“"«‘'])(?:…|\.{3,})(?=$|[\s)\]”"»’'.,!?;:])/gu;
const maxBlanks = 20;
const letter = /\p{L}/u;

const rewriteVerb =
  /^(?:change|rewrite|make|turn|put in order|put|transform(?:a|ati)?|correct(?! or(?!\p{L}))|arrange|reorder|schimb(?:a|ati)|rescrie(?:ti)?|trece(?:ti)?|pune(?:ti)?|corecteaza|corectati|ordon(?:eaza|ati)|aranj(?:eaza|ati)|שנה|שני|שנו|הפוך|הפכי|הפכו|כתוב מחדש|כתבי מחדש|כתבו מחדש|העבר|העבירי|העבירו|תקן|תקני|תקנו|סדר(?= את(?!\p{L}))|סדרי|סדרו|(?:add|adauga(?:ti)?|הוסף|הוסיפי|הוסיפו)(?= \p{L}))(?![\p{L}\p{N}])/u;
/** Verbs that often ask for something else ("Make sentences: …"). They count only beside a hint word. */
const weakVerbs = new Set([
  "make",
  "put",
  "turn",
  "pune",
  "puneti",
  "trece",
  "treceti",
]);
/** A Hebrew hint may carry a one-letter prefix: ברבים, לשאלה. */
const hintWord =
  /^(?:plural(?:ul)?|singular(?:ul)?|negative|negativ|negativa|negation|negatia|questions?|interogativ|interogativa|intrebare|intrebari|past|present|future|trecut(?:ul)?|prezent(?:ul)?|viitor(?:ul)?|feminine?|masculine?|[בלהו]?(?:רבים|יחיד|שלילה|שאלה|שאלות|עבר|הווה|עתיד|נקבה|זכר))$/u;
/** "Exercițiul 4 – ", "תרגיל 2:", "Exercise B -": a group label's lead before its topic, folded. */
const exercisePrefix =
  /^(?:exercises?|exercitii(?:le)?|exercitiu(?:l)?|תרגיל|תרגול)(?:\s+(?:\p{N}+\p{L}?|\p{L})(?![\p{L}\p{N}]))?\s*[.)]?\s*[-‐‑‒–—―:]?\s*/u;
/** A topic word that asks for an answer, not a change: writing, translating, reading, questions, vocabulary, expressions, matching, finding. */
const answerWord =
  /^(?:writ\p{L}*|translat\p{L}*|comprehension|reading|questions?|answers?|vocabulary|words?|expressions?|phrases?|match\p{L}*|find|what|scri\p{L}*|tradu\p{L}*|intelegere\p{L}*|intrebar[ei]|raspuns\p{L}*|vocabular|cuvinte|expresi\p{L}*|potrivi\p{L}*|gasi\p{L}*|ce|[הו]?(?:כת[וי]?ב\p{L}*|תרג\p{L}*|הבנ\p{L}*|שאלה|שאלות|תשובות|ענו|מילים|ביטוי|ביטויי|ביטויים|התא\p{L}*|מצא\p{L}*|מה))$/u;
/** "Arrange the dialogue": an order verb whose object is the dialogue orders lines across items, not within one. */
const dialogueOrder =
  /^(?:arrange|reorder|put in order|ordon(?:eaza|ati)|aranj(?:eaza|ati)|סדר|סדרי|סדרו)(?: the| את)? (?:dialog\p{L}*|conversati\p{L}*|ה?(?:דיאלוג\p{L}*|שיח\p{L}*))/u;

const colonInstruction = /^([^\r\n:„“”"«»]+):\s*([\s\S]+)$/u;
const quotedSpan = /[„“"«]([^„“”"«»]+)[”“"»]/u;
const firstLine = /^([^\r\n]+)\r?\n([\s\S]+)$/u;
const arrowCue = /\s*(?:→|⇒|=>|-{1,2}>)\s*/u;
const trailingParens = /^([\s\S]*?)\s*\(([^()]*)\)\s*([.!?…]*)\s*$/u;
const wrappingQuotes = /^[„“”"«»]\s*([^„“”"«»]*?)\s*[„“”"«»]([.!?…]*)$/u;

/** Lower case, no diacritics or niqqud, one space between words. */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

function hasHintWord(words: readonly string[]): boolean {
  return words.some((word) => hintWord.test(word));
}

/** "plural", "la trecut", "(ברבים)": up to three words, one a hint word. */
function isHint(text: string): boolean {
  const words = fold(text).match(/\p{L}+/gu) ?? [];
  return (
    /^\(?[\p{L}\p{M}\s]+\)?[.!?:]*$/u.test(text.trim()) &&
    words.length <= 3 &&
    hasHintWord(words)
  );
}

function isRewriteInstruction(text: string): boolean {
  const folded = fold(text);
  const verb = rewriteVerb.exec(folded)?.[0];
  return (
    verb !== undefined &&
    (!weakVerbs.has(verb) || hasHintWord(folded.match(/\p{L}+/gu) ?? []))
  );
}

function asksForAnswer(text: string): boolean {
  return (text.match(/\p{L}+/gu) ?? []).some((word) => answerWord.test(word));
}

/**
 * A group label that asks to change each item, read after any "Exercise 4 –":
 * one hint to another ("prezent → trecut"), or, unless it orders the dialogue
 * ("Arrange the dialogue (past)"), a rewrite instruction, a bare hint
 * ("שלילה", "Past forms") or a topic with a trailing "(hint)", when no word
 * outside the parentheses asks for an answer ("ביטויי זמן (עבר)" asks for
 * one).
 */
function isChangeLabel(label: string): boolean {
  const topic = fold(label)
    .replace(exercisePrefix, "")
    .replace(/[\s:]+$/u, "");
  const [from, to, ...more] = topic.split(arrowCue);
  const unhinted = withoutTrailingHint(topic);
  return (
    (!dialogueOrder.test(topic) &&
      (isRewriteInstruction(topic) ||
        (unhinted !== null && !asksForAnswer(unhinted)) ||
        (isHint(topic) && !asksForAnswer(topic)))) ||
    (to !== undefined && more.length === 0 && isHint(from) && isHint(to))
  );
}

/** `text` without a trailing "(hint)", or null when it does not end in one. */
function withoutTrailingHint(text: string): string | null {
  const match = trailingParens.exec(text);
  return match && isHint(match[2]) ? `${match[1]}${match[3]}`.trim() : null;
}

/**
 * The text before a closing arrow ("… →", "… => plural"), or null when there
 * is no arrow. An arrow with more than a hint after it pairs two texts, so it
 * returns null as well, and so does a second arrow.
 */
function beforeArrow(text: string): string | null {
  const [left, right, ...more] = text.split(arrowCue);
  return right !== undefined &&
    more.length === 0 &&
    (right === "" || isHint(right))
    ? left
    : null;
}

/** The sentence a rewrite instruction hands over, as written, or null. */
function changeSource(body: string, groupLabel: string | null): string | null {
  const colon = colonInstruction.exec(body);
  if (colon && isRewriteInstruction(colon[1])) return colon[2];
  const quoted = quotedSpan.exec(body);
  if (quoted && isRewriteInstruction(body.slice(0, quoted.index)))
    return quoted[1];
  const lines = firstLine.exec(body);
  if (lines && isRewriteInstruction(lines[1])) return lines[2];
  if (arrowCue.test(body)) {
    const left = beforeArrow(body);
    const lead = left === null ? null : colonInstruction.exec(left);
    return lead && (isRewriteInstruction(lead[1]) || isHint(lead[1]))
      ? lead[2]
      : left;
  }
  const hinted = withoutTrailingHint(body);
  if (hinted !== null) return hinted;
  return groupLabel !== null &&
    isChangeLabel(groupLabel) &&
    !/[:\r\n]/u.test(body)
    ? body
    : null;
}

/** "--- Zuzu merge…": a dash run that opens a line before a space marks the line. */
function isLineMarker(body: string, start: number, end: number): boolean {
  return (
    /^[-‐‑‒–—―]+$/u.test(body.slice(start, end)) &&
    /(?:^|\n)[^\S\n]*$/u.test(body.slice(0, start)) &&
    /^\s/u.test(body.slice(end))
  );
}

function fillParts(body: string): HomeworkInputPart[] {
  const parts: HomeworkInputPart[] = [];
  let at = 0;
  let blank = 0;
  for (const match of body.matchAll(blankPattern)) {
    if (isLineMarker(body, match.index, match.index + match[0].length))
      continue;
    if (match.index > at) parts.push({ text: body.slice(at, match.index) });
    parts.push({ blank: blank++ });
    at = match.index + match[0].length;
  }
  if (at < body.length) parts.push({ text: body.slice(at) });
  return parts;
}

/**
 * Fill when the body has blanks and some words around them; otherwise change
 * when a rewrite instruction (in the body or its group label) hands over a
 * sentence; otherwise free. A table row is never change. When unsure, free.
 */
export function classifyHomeworkItem({
  body,
  style,
  groupLabel = null,
}: {
  body: string;
  style: string;
  groupLabel?: string | null;
}): HomeworkInputShape {
  const parts = fillParts(body);
  const blankCount = parts.filter((part) => "blank" in part).length;
  if (blankCount > 0)
    return blankCount <= maxBlanks &&
      parts.some((part) => "text" in part && letter.test(part.text))
      ? { kind: "fill", parts, blankCount }
      : { kind: "free" };
  if (style === "table") return { kind: "free" };
  const source = changeSource(body.trim(), groupLabel);
  if (source === null) return { kind: "free" };
  const trimmed = (beforeArrow(source) ?? source).trim();
  const unhinted = withoutTrailingHint(trimmed) ?? trimmed;
  const quoted = wrappingQuotes.exec(unhinted);
  const given = quoted ? `${quoted[1]}${quoted[2]}` : unhinted;
  return letter.test(given) ? { kind: "change", given } : { kind: "free" };
}

/** U+001F, the unit separator: a key cannot type it. Fill answers store blank values joined by it. */
export const fillSeparator = "\u001f";

/** U+001E, the record separator: a key cannot type it. A stored answer that starts with it was marked correct by Snir. */
export const markedCorrect = "\u001e";

/** A stored answer without its marker, and whether Snir marked it correct. */
export function decodeStoredAnswer(stored: string): {
  answer: string;
  marked: boolean;
} {
  return stored.startsWith(markedCorrect)
    ? { answer: stored.slice(markedCorrect.length), marked: true }
    : { answer: stored, marked: false };
}

/** Blank values as one stored answer. Control characters, the separator among them, become a space. */
export function encodeFillAnswer(values: readonly string[]): string {
  return values
    .map((value) => value.replace(/\p{Cc}+/gu, " ").trim())
    .join(fillSeparator);
}

type FillShape = Extract<HomeworkInputShape, { kind: "fill" }>;

/**
 * The blank values in a stored answer, or null when it holds a different
 * number of them (a plain answer to an item with 2+ blanks). With one blank,
 * a plain answer is that blank's value, or, when it is the whole sentence as
 * saved before the blanks existed, the words in the blank's place.
 */
export function decodeFillAnswer(
  shape: FillShape,
  answer: string,
): string[] | null {
  const values = answer.split(fillSeparator).map((value) => value.trim());
  if (values.length !== shape.blankCount) return null;
  return shape.blankCount === 1
    ? [blankInSentence(shape.parts, values[0]) ?? values[0]]
    : values;
}

/** Lower case without diacritics, one UTF-16 unit for one, so offsets still point into `text`. */
const foldInPlace = (text: string) =>
  text.replace(/./gsu, (char) => {
    const base = char.normalize("NFD")[0].toLowerCase();
    return char.length === 1 && base.length === 1 ? base : char;
  });

/** `text` as a pattern, folded, any run of spaces matching any run. */
const textPattern = (text: string) =>
  foldInPlace(text.normalize("NFC").trim())
    .split(/\s+/u)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("\\s+");

/**
 * What stands in the one blank when `answer` is the whole sentence ("Zuzu
 * coboară din autobuz." for "Zuzu ___ din autobuz."), or null. Case and
 * diacritics aside, the text around the blank must match, spaced as in the
 * body, its closing punctuation optional.
 */
function blankInSentence(
  parts: readonly HomeworkInputPart[],
  answer: string,
): string | null {
  const blank = parts.findIndex((part) => "blank" in part);
  const textOf = (side: readonly HomeworkInputPart[]) =>
    side.map((part) => ("text" in part ? part.text : "")).join("");
  const before = textOf(parts.slice(0, blank));
  const after = textOf(parts.slice(blank + 1)).replace(/[.!?…\s]+$/u, "");
  const gap = (space: boolean) => (space ? "\\s+" : "");
  const lead = before.trim() && textPattern(before) + gap(/\s$/u.test(before));
  const close = after.trim() && gap(/^\s/u.test(after)) + textPattern(after);
  const text = answer.normalize("NFC");
  const at = new RegExp(`^${lead}(\\S.*?)${close}[.!?…]*$`, "dsu").exec(
    foldInPlace(text),
  )?.indices?.[1];
  return at ? text.slice(...at) : null;
}

/** The body with each blank replaced by its value ("___" while empty), on one line. */
export function fillSentence(
  parts: readonly HomeworkInputPart[],
  values: readonly string[],
): string {
  return parts
    .map((part) =>
      "text" in part ? part.text : values[part.blank]?.trim() || "___",
    )
    .join("")
    .replace(/\s+/gu, " ")
    .trim();
}

/** The answer as a person reads it: a fill answer as the filled sentence, anything else as stored (separators shown as " / " if it does not decode). */
export function displayAnswer(
  shape: HomeworkInputShape,
  answer: string,
): string {
  const values = shape.kind === "fill" ? decodeFillAnswer(shape, answer) : null;
  return shape.kind === "fill" && values
    ? fillSentence(shape.parts, values)
    : answer.replaceAll(fillSeparator, " / ");
}

/**
 * The texts a check compares against the book answers. A fill answer reads as
 * its values joined by " ", ", " or " / ", and as the filled sentence; one
 * that does not decode reads with each separator as a space. A fill answer
 * with an empty value, decoded or not, has no reading, so it is never correct.
 */
export function answerCandidates(
  shape: HomeworkInputShape,
  answer: string,
): string[] {
  if (shape.kind !== "fill") return [answer];
  const values = decodeFillAnswer(shape, answer);
  if (!values) {
    const separated = answer.split(fillSeparator);
    return separated.length > 1 &&
      separated.some((value) => value.trim() === "")
      ? []
      : [separated.join(" ")];
  }
  if (values.includes("")) return [];
  return [
    ...new Set([
      values.join(" "),
      values.join(", "),
      values.join(" / "),
      fillSentence(shape.parts, values),
    ]),
  ];
}

/** The text a person starts from: "" (free), `given` (change), blankCount empty values encoded (fill). */
export function initialAnswer(shape: HomeworkInputShape): string {
  switch (shape.kind) {
    case "fill":
      return fillSeparator.repeat(shape.blankCount - 1);
    case "change":
      return shape.given;
    case "free":
      return "";
  }
}
