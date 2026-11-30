import type { Rating } from "./model.ts";

/**
 * Type: the typed recall checked by the server. Flip: self-graded cards.
 * Sentence: type the blanked word of a Romanian sentence, checked like Type.
 */
export const practiceModes = [
  { value: "type", label: "Type" },
  { value: "flip", label: "Flip" },
  { value: "sentence", label: "Sentence" },
] as const;
export type PracticeMode = (typeof practiceModes)[number]["value"];

export const practiceModeStorageKey = "buna-practice-mode";

/** A stored mode, or `type` for anything this version does not know. */
export function parsePracticeMode(stored: string | null): PracticeMode {
  return practiceModes.find((mode) => mode.value === stored)?.value ?? "type";
}

/** Remember the mode so Practice remounts with it. Storage may be unavailable. */
export function writePracticeMode(
  mode: PracticeMode,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  try {
    // Resolve localStorage inside try: a blocked getter can throw SecurityError.
    const store = storage === undefined ? localStorage : storage;
    store?.setItem(practiceModeStorageKey, mode);
  } catch {
    // Private browsing can block storage; the caller can still navigate.
  }
}
export type FlipGrade = "again" | "almost" | "gotIt";
/** Flip: the card shows its front or its meaning. Type: answering or feedback. */
export type PracticePhase = "front" | "back" | "answering" | "feedback";

export const flipRatings: Record<FlipGrade, Rating> = {
  again: "forgot",
  almost: "difficult",
  gotIt: "easy",
};

export const gradeLabels: Record<FlipGrade, string> = {
  again: "Again",
  almost: "Almost",
  gotIt: "Got it",
};

export type PracticeKeyAction =
  | { kind: "flip" }
  | { kind: "grade"; grade: FlipGrade }
  /** A grade key before the card was flipped: announce, change nothing. */
  | { kind: "blocked" }
  | { kind: "show-answer" }
  | { kind: "next" };

/** What the key handler needs from a keyboard event, without the DOM. */
export type PracticeKey = {
  key: string;
  defaultPrevented?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target: {
    tag: string;
    id?: string;
    editable?: boolean;
    inDialog?: boolean;
  } | null;
};

export const answerInputId = "practice-answer";
const typingTags = new Set(["input", "textarea", "select"]);
const activatingTags = new Set(["button", "a", "summary"]);
const gradeKeys: Record<string, FlipGrade> = {
  "1": "again",
  ArrowLeft: "again",
  "2": "almost",
  ArrowDown: "almost",
  "3": "gotIt",
  ArrowRight: "gotIt",
};

/**
 * Maps a key press to a practice action, or `null` when the key belongs to
 * something else: a text field, the section picker, a dialog, the word form,
 * or a focused button that Space and Enter already activate natively.
 * Digits and arrows are matched by `event.key`, so Hebrew and Romanian
 * layouts work; letters are never shortcuts.
 */
export function practiceKeyAction(
  event: PracticeKey,
  {
    mode,
    phase,
    formOpen = false,
  }: { mode: PracticeMode; phase: PracticePhase; formOpen?: boolean },
): PracticeKeyAction | null {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    formOpen
  )
    return null;
  const target = event.target;
  if (target?.inDialog) return null;
  // Shift with an arrow, Space or Enter selects text or moves backwards.
  // Digits keep working, since some layouts (AZERTY) need Shift to type them.
  if (event.shiftKey && !/^\d$/.test(event.key)) return null;
  const tag = target?.tag.toLowerCase() ?? "";
  const typing = typingTags.has(tag) || !!target?.editable;
  if (mode !== "flip") {
    if (event.key === "Escape")
      return phase === "answering" && target?.id === answerInputId
        ? { kind: "show-answer" }
        : null;
    if (typing || phase !== "feedback") return null;
    if (event.key === "ArrowRight") return { kind: "next" };
    // Enter on a focused button (Next word, the override) stays native.
    return event.key === "Enter" && !activatingTags.has(tag)
      ? { kind: "next" }
      : null;
  }
  if (typing) return null;
  if (event.key === " " || event.key === "Enter")
    return activatingTags.has(tag) ? null : { kind: "flip" };
  const grade = gradeKeys[event.key];
  if (!grade) return null;
  return phase === "back" ? { kind: "grade", grade } : { kind: "blocked" };
}

/** Reads the parts of a DOM keyboard event that `practiceKeyAction` uses. */
export function practiceKey(event: KeyboardEvent): PracticeKey {
  const element = event.target instanceof Element ? event.target : null;
  return {
    key: event.key,
    defaultPrevented: event.defaultPrevented,
    repeat: event.repeat,
    isComposing: event.isComposing,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    target: element && {
      tag: element.tagName,
      id: element.id,
      editable: element instanceof HTMLElement && element.isContentEditable,
      inDialog: !!element.closest(
        '[role="dialog"], [role="alertdialog"], dialog[open], [aria-modal="true"]',
      ),
    },
  };
}

/** Distance that commits a swipe: 96px, or a quarter of a narrow card. */
export function swipeThreshold(width: number) {
  return Math.min(96, Math.max(0, width) * 0.25);
}

/** A committed horizontal swipe, or `null` when the card should return. */
export function swipeOutcome({
  dx,
  dy,
  width,
}: {
  dx: number;
  dy: number;
  width: number;
}): "left" | "right" | null {
  if (Math.abs(dx) < swipeThreshold(width) || Math.abs(dx) <= 2 * Math.abs(dy))
    return null;
  return dx < 0 ? "left" : "right";
}

/** Signed progress toward the threshold, from -1 (left) to 1 (right). */
export function swipeProgress({ dx, width }: { dx: number; width: number }) {
  const threshold = swipeThreshold(width);
  if (!threshold) return 0;
  return Math.max(-1, Math.min(1, dx / threshold));
}

/** Pointer-downs this close to a screen edge belong to the browser's back swipe. */
export const swipeEdge = 24;
export function startsAtScreenEdge(x: number, screenWidth: number) {
  return x < swipeEdge || x > screenWidth - swipeEdge;
}
