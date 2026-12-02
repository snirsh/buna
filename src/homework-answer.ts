import { foldAnswer } from "./answer-grade.ts";
import type { ReviewResult } from "./enrichment.ts";
import {
  fillSeparator,
  type FillPart,
  type HomeworkItemV2,
  type ItemType,
} from "./homework-v2.ts";
import {
  homeworkAnswerSchema,
  type HomeworkAttempt,
} from "./lesson-homework.ts";

/**
 * What Snir has typed or chosen on one exercise, in the shape its item is
 * answered in, and the one stored answer each shape turns into and back.
 */
export type Draft =
  | { kind: "text"; text: string }
  /** One value per blank; a chosen chip is its value. */
  | { kind: "blanks"; values: string[] }
  /** Token indices (reorder_words) or line indices (reorder_dialogue), in answer order. */
  | { kind: "order"; placed: number[] }
  | { kind: "letter"; letter: string | null }
  | { kind: "task"; done: boolean; note: string };

/** `check` grades against the book, `self` saves for Snir to judge, `save` only keeps it. */
export type CardMode = "check" | "self" | "save";

type Item<T extends ItemType> = Extract<HomeworkItemV2, { type: T }>;

/** One item's draft shape. `encode` is null for a draft the server would refuse. */
type Codec = {
  empty: Draft;
  encode: (draft: Draft) => string | null;
  decode: (answer: string) => Draft;
};

/** `answer` as the server stores it, or null when the server would refuse it. */
function storable(answer: string): string | null {
  const parsed = homeworkAnswerSchema.safeParse(answer);
  return parsed.success ? parsed.data : null;
}

const text: Codec = {
  empty: { kind: "text", text: "" },
  encode: (draft) => (draft.kind === "text" ? storable(draft.text) : null),
  decode: (answer) => ({ kind: "text", text: answer }),
};

const blankCount = (parts: readonly FillPart[]) =>
  parts.filter((part) => "blank" in part).length;

/** Blank values joined by `fillSeparator`, and one value after it, as answer-grade reads them. */
function blanks(item: Item<"fill_blank">): Codec {
  const count = blankCount(item.parts);
  const empty: Draft = {
    kind: "blanks",
    values: Array.from({ length: count }, () => ""),
  };
  return {
    empty,
    encode(draft) {
      if (draft.kind !== "blanks" || draft.values.length !== count) return null;
      const values = draft.values.map((value) => value.trim());
      if (values.some((value) => !value || value.includes(fillSeparator)))
        return null;
      return storable(
        (count === 1 ? fillSeparator : "") + values.join(fillSeparator),
      );
    },
    decode(answer) {
      const values = answer.split(fillSeparator);
      if (count === 1 && values.shift() !== "") return empty;
      return values.length === count ? { kind: "blanks", values } : empty;
    },
  };
}

/** A token of only closing or final punctuation (. , ! ? ” »): it follows the word before it with no space. */
const attaches = (token: string) => /^[\p{Pe}\p{Pf}\p{Po}]+$/u.test(token);

/** Tokens as one sentence: a space between words, none before closing punctuation. */
export function joinTokens(tokens: readonly string[]): string {
  return tokens
    .map((token, at) => (at > 0 && !attaches(token) ? ` ${token}` : token))
    .join("");
}

const isPlacement = (placed: readonly number[], count: number) =>
  placed.length > 0 &&
  new Set(placed).size === placed.length &&
  placed.every((at) => Number.isInteger(at) && at >= 0 && at < count);

/**
 * The token indices that `joinTokens` turns into `answer`, or null. Equal
 * tokens are placed lowest index first, so a sentence has one placement.
 */
function placeTokens(tokens: readonly string[], answer: string) {
  const placed: number[] = [];
  const walk = (at: number): boolean => {
    if (at === answer.length) return placed.length > 0;
    const tried = new Set<string>();
    for (const [index, token] of tokens.entries()) {
      if (placed.includes(index) || tried.has(token)) continue;
      tried.add(token);
      const next = (placed.length > 0 && !attaches(token) ? " " : "") + token;
      if (!answer.startsWith(next, at)) continue;
      placed.push(index);
      if (walk(at + next.length)) return true;
      placed.pop();
    }
    return false;
  };
  return walk(0) ? placed : null;
}

const unplaced: Draft = { kind: "order", placed: [] };

function words({ tokens }: Item<"reorder_words">): Codec {
  return {
    empty: unplaced,
    encode: (draft) =>
      draft.kind === "order" && isPlacement(draft.placed, tokens.length)
        ? storable(joinTokens(draft.placed.map((at) => tokens[at])))
        : null,
    decode(answer) {
      const placed = placeTokens(tokens, answer);
      return placed ? { kind: "order", placed } : unplaced;
    },
  };
}

/** Placed dialogue lines, one per line of the answer. */
function lines({ lines }: Item<"reorder_dialogue">): Codec {
  return {
    empty: unplaced,
    encode: (draft) =>
      draft.kind === "order" && isPlacement(draft.placed, lines.length)
        ? storable(draft.placed.map((at) => lines[at]).join("\n"))
        : null,
    decode(answer) {
      const placed: number[] = [];
      for (const typed of answer.split("\n")) {
        const at = lines.findIndex(
          (line, index) => line === typed && !placed.includes(index),
        );
        if (at < 0) return unplaced;
        placed.push(at);
      }
      return { kind: "order", placed };
    },
  };
}

/** One option letter. A saved "A" or "a)" reads as option "a". */
function letter({ options }: Item<"match">): Codec {
  return {
    empty: { kind: "letter", letter: null },
    encode: (draft) =>
      draft.kind === "letter" &&
      draft.letter !== null &&
      options.includes(draft.letter)
        ? storable(draft.letter)
        : null,
    decode: (answer) => ({
      kind: "letter",
      letter:
        options.find((option) => foldAnswer(option) === foldAnswer(answer)) ??
        null,
    }),
  };
}

const taskAnswer = /^(Done|Not done)(?:: ([\s\S]+))?$/u;
/** "Done" or "Not done", then ": " and the note when there is one, so the teacher reads it as it is. */
const task: Codec = {
  empty: { kind: "task", done: false, note: "" },
  encode(draft) {
    if (draft.kind !== "task") return null;
    const note = draft.note.trim();
    return storable(
      `${draft.done ? "Done" : "Not done"}${note && `: ${note}`}`,
    );
  },
  decode(answer) {
    const found = taskAnswer.exec(answer);
    return found
      ? { kind: "task", done: found[1] === "Done", note: found[2] ?? "" }
      : { kind: "task", done: false, note: answer };
  },
};

const graded = { keyed: "check", unkeyed: "self" } as const;
/**
 * Each item type's card: what its button does with and without a book
 * answer, and its draft codec.
 */
const types: {
  [T in ItemType]: {
    keyed: "check" | "save";
    unkeyed: "self" | "save";
    codec: (item: Item<T>) => Codec;
  };
} = {
  fill_blank: { ...graded, codec: blanks },
  translate: { ...graded, codec: () => text },
  short_answer: { ...graded, codec: () => text },
  transform: { ...graded, codec: () => text },
  error_correct: { ...graded, codec: () => text },
  reorder_words: { ...graded, codec: words },
  reorder_dialogue: { ...graded, codec: lines },
  read_answer: { ...graded, codec: () => text },
  match: { ...graded, codec: letter },
  open: { keyed: "check", unkeyed: "save", codec: () => text },
  free_write: { keyed: "save", unkeyed: "save", codec: () => text },
  task: { keyed: "save", unkeyed: "save", codec: () => task },
};

function bind<T extends ItemType>(item: Item<T> & { type: T }): Codec {
  return types[item.type].codec(item);
}

export function cardMode(item: HomeworkItemV2): CardMode {
  return types[item.type][item.hasKey ? "keyed" : "unkeyed"];
}

export function emptyDraft(item: HomeworkItemV2): Draft {
  return bind(item).empty;
}

/** The answer `draft` saves as, or null when there is none to save. */
export function encodeDraft(item: HomeworkItemV2, draft: Draft): string | null {
  return bind(item).encode(draft);
}

/**
 * The draft a saved answer reads back as. Never throws: an answer in another
 * shape (one typed before the item had exercises) is the empty draft, the
 * text itself for a text item, or a task's note.
 */
export function decodeAnswer(item: HomeworkItemV2, answer: string): Draft {
  return bind(item).decode(answer);
}

/** Whether a saved answer reads back as a draft that saves as the same answer. */
export function roundTrips(item: HomeworkItemV2, answer: string): boolean {
  return encodeDraft(item, decodeAnswer(item, answer)) === answer;
}

/**
 * Whether `draft` would save something other than the saved answer. A saved
 * answer that does not read back (see `roundTrips`) counts as its read-back
 * draft, so opening it is not a change.
 */
export function isDirty(
  item: HomeworkItemV2,
  draft: Draft,
  latest: HomeworkAttempt | undefined,
): boolean {
  const baseline = latest
    ? decodeAnswer(item, latest.answer)
    : emptyDraft(item);
  const encoded = encodeDraft(item, draft);
  if (encoded !== null)
    return (
      encoded !== latest?.answer && encoded !== encodeDraft(item, baseline)
    );
  return JSON.stringify(draft) !== JSON.stringify(baseline);
}

export type BlankVerdict = "correct" | "wrong";
const blankSeparators = [", ", " ... ", " "];

/**
 * Each blank against the book, when a book answer (or one of its " / "
 * alternatives) splits into exactly one value per blank on ", ", " ... " or
 * " ", tried in that order. The split with the most matching blanks wins.
 * Null when none splits, so no blank is marked.
 */
export function blankVerdicts(
  item: { parts: readonly FillPart[] },
  values: readonly string[],
  accepted: readonly string[],
): BlankVerdict[] | null {
  const count = blankCount(item.parts);
  if (values.length !== count) return null;
  let best: BlankVerdict[] | null = null;
  let bestRight = -1;
  for (const option of accepted.flatMap((option) => [
    option,
    ...option.split(" / "),
  ])) {
    const split = blankSeparators
      .map((separator) => option.split(separator))
      .find((parts) => parts.length === count);
    if (!split) continue;
    const verdicts = values.map((value, at): BlankVerdict =>
      foldAnswer(value) === foldAnswer(split[at]) ? "correct" : "wrong",
    );
    const right = verdicts.filter((verdict) => verdict === "correct").length;
    if (right > bestRight) [best, bestRight] = [verdicts, right];
  }
  return best;
}

/** A card's save in flight or its failure; idle otherwise. */
export type Write =
  { kind: "idle" } | { kind: "saving" } | { kind: "failed"; message: string };

/** What a card shows. The one place that decides it. */
export type CardStatus =
  | { kind: "empty" }
  | { kind: "unsaved" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  /** Kept with no verdict to give (mode `save`). */
  | { kind: "saved" }
  | { kind: "correct" }
  | { kind: "marked" }
  | { kind: "almost"; accepted: string[] }
  | { kind: "wrong"; accepted: string[] }
  /** Saved with no book answer, for Snir to judge (mode `self`). */
  | { kind: "self-check" };

/**
 * A save in flight or failed wins; then a changed draft is unsaved, because
 * the saved verdict belongs to the saved answer; then the saved answer's
 * verdict, which the server grades again on every read.
 */
export function cardStatus({
  mode,
  latest,
  dirty,
  write,
}: {
  mode: CardMode;
  latest: HomeworkAttempt | undefined;
  dirty: boolean;
  write: Write;
}): CardStatus {
  if (write.kind !== "idle") return write;
  if (dirty) return { kind: "unsaved" };
  if (!latest) return { kind: "empty" };
  if (mode === "save") return { kind: "saved" };
  switch (latest.result) {
    case "correct":
    case "marked":
      return { kind: latest.result };
    case "almost":
    case "wrong":
      return { kind: latest.result, accepted: latest.accepted };
    case "unchecked":
      return { kind: "self-check" };
    default: {
      const unhandled: never = latest;
      return unhandled;
    }
  }
}

/**
 * The result a card's enrichment shows notes for, null for an answer with no
 * verdict from the book, or "hidden". It waits for an answer that was sent,
 * and for a wrong one until the book answer shows, because it can explain it.
 */
export function enrichmentResult(
  status: CardStatus,
  revealed: boolean,
): ReviewResult | null | "hidden" {
  switch (status.kind) {
    case "correct":
      return "correct";
    case "almost":
      return "near_miss";
    case "wrong":
      return revealed ? "wrong" : "hidden";
    case "marked":
    case "saved":
    case "self-check":
      return null;
    case "empty":
    case "unsaved":
    case "saving":
    case "failed":
      return "hidden";
    default: {
      const unhandled: never = status;
      return unhandled;
    }
  }
}

/** A prompt as a short label: its first 60 characters or fewer, cut after a whole word. */
export function promptLabel(prompt: string): string {
  const line = prompt.trim().replace(/\s+/gu, " ");
  const start = /^.{1,60}(?= |$)|^.{60}/u.exec(line)?.[0] ?? line;
  return start === line ? line : `${start}…`;
}
