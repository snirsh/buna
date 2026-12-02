import {
  decodeFillAnswer,
  encodeFillAnswer,
  initialAnswer,
  type HomeworkInputShape,
} from "./homework-input.ts";
import {
  homeworkAnswerSchema,
  savedAfter,
  type CatalogItem,
  type HomeworkAttempt,
} from "./lesson-homework.ts";

/**
 * Snir's lesson homework while he answers it. Every answer is one string, as
 * the server stores it: fill values joined by `fillSeparator`, or the text.
 */

type ItemId = CatalogItem["id"];
export type SheetItem = { id: ItemId; shape: HomeworkInputShape };
export type AnswerEntry = { itemId: ItemId; answer: string };
/** `sent` is the draft as it was when the save started. */
export type SaveState =
  { kind: "saving"; sent: string } | { kind: "failed"; message: string };

export type HomeworkSheet = {
  /** The latest saved answer per item. */
  answers: ReadonlyMap<ItemId, HomeworkAttempt>;
  /** What Snir is editing. With none, a card shows the saved answer. */
  drafts: ReadonlyMap<ItemId, string>;
  saves: ReadonlyMap<ItemId, SaveState>;
};

export type SheetEvent =
  | { type: "loaded"; attempts: readonly HomeworkAttempt[] }
  | { type: "edited"; itemId: ItemId; answer: string }
  | { type: "saving"; entries: readonly AnswerEntry[] }
  | { type: "saved"; attempts: readonly HomeworkAttempt[] }
  | { type: "failed"; itemIds: readonly ItemId[]; message: string };

export const emptySheet: HomeworkSheet = {
  answers: new Map(),
  drafts: new Map(),
  saves: new Map(),
};

function withNewer(
  answers: HomeworkSheet["answers"],
  attempts: readonly HomeworkAttempt[],
): HomeworkSheet["answers"] {
  const next = new Map(answers);
  for (const attempt of attempts)
    if (savedAfter(attempt, next.get(attempt.itemId)))
      next.set(attempt.itemId, attempt);
  return next;
}

/**
 * An edit clears a failed save of its item. A save keeps each draft, and once
 * saved drops only a draft that has not changed since, so text typed while
 * the request was out stays unsaved.
 */
export function sheetReducer(
  sheet: HomeworkSheet,
  event: SheetEvent,
): HomeworkSheet {
  switch (event.type) {
    case "loaded":
      return { ...sheet, answers: withNewer(sheet.answers, event.attempts) };
    case "edited": {
      const drafts = new Map(sheet.drafts).set(event.itemId, event.answer);
      if (sheet.saves.get(event.itemId)?.kind !== "failed")
        return { ...sheet, drafts };
      const saves = new Map(sheet.saves);
      saves.delete(event.itemId);
      return { ...sheet, drafts, saves };
    }
    case "saving": {
      const saves = new Map(sheet.saves);
      for (const { itemId, answer } of event.entries)
        saves.set(itemId, {
          kind: "saving",
          sent: sheet.drafts.get(itemId) ?? answer,
        });
      return { ...sheet, saves };
    }
    case "saved": {
      const drafts = new Map(sheet.drafts);
      const saves = new Map(sheet.saves);
      for (const { itemId } of event.attempts) {
        const save = saves.get(itemId);
        if (save?.kind === "saving" && drafts.get(itemId) === save.sent)
          drafts.delete(itemId);
        saves.delete(itemId);
      }
      return {
        answers: withNewer(sheet.answers, event.attempts),
        drafts,
        saves,
      };
    }
    case "failed": {
      const saves = new Map(sheet.saves);
      for (const itemId of event.itemIds)
        saves.set(itemId, { kind: "failed", message: event.message });
      return { ...sheet, saves };
    }
    default: {
      const unhandled: never = event;
      return unhandled;
    }
  }
}

/** What a card holds: the draft, else the saved answer, else where the item starts. */
export function cardAnswer(sheet: HomeworkSheet, item: SheetItem): string {
  const saved = sheet.answers.get(item.id)?.answer;
  return (
    sheet.drafts.get(item.id) ??
    (saved === undefined
      ? initialAnswer(item.shape)
      : stored(item.shape, saved))
  );
}

/** The answer as the server would store it: each blank trimmed, or the text trimmed. */
function stored(shape: HomeworkInputShape, answer: string): string {
  const values = shape.kind === "fill" ? decodeFillAnswer(shape, answer) : null;
  return values ? encodeFillAnswer(values) : answer.trim();
}

export type CardChange =
  | { kind: "saving" }
  /** The card holds its saved answer, or with none saved, where it started. */
  | { kind: "unchanged"; saved: boolean }
  /** Changed, but not an answer the server takes: blank, punctuation, or too long. */
  | { kind: "refused"; tooLong: boolean }
  | { kind: "unsaved"; answer: string };

export function cardChange(sheet: HomeworkSheet, item: SheetItem): CardChange {
  if (sheet.saves.get(item.id)?.kind === "saving") return { kind: "saving" };
  const saved = sheet.answers.get(item.id)?.answer;
  const draft = sheet.drafts.get(item.id);
  if (draft === undefined)
    return { kind: "unchanged", saved: saved !== undefined };
  const answer = stored(item.shape, draft);
  if (answer === stored(item.shape, saved ?? initialAnswer(item.shape)))
    return { kind: "unchanged", saved: saved !== undefined };
  const parsed = homeworkAnswerSchema.safeParse(answer);
  return parsed.success
    ? { kind: "unsaved", answer: parsed.data }
    : {
        kind: "refused",
        tooLong: parsed.error.issues.some((issue) => issue.code === "too_big"),
      };
}

/** Each of `items` with a changed answer the server takes and no save under way. */
export function unsavedEntries(
  sheet: HomeworkSheet,
  items: readonly SheetItem[],
): AnswerEntry[] {
  return items.flatMap((item) => {
    const change = cardChange(sheet, item);
    return change.kind === "unsaved"
      ? [{ itemId: item.id, answer: change.answer }]
      : [];
  });
}

/**
 * Whether leaving now could lose an answer typed into one of `items`: one
 * waiting, saving, not saved after a failure, or too long to save. A draft
 * refused as blank or punctuation holds nothing to lose.
 */
export function hasUnsavedChange(
  sheet: HomeworkSheet,
  items: readonly SheetItem[],
): boolean {
  return items.some((item) => {
    const change = cardChange(sheet, item);
    return change.kind === "refused"
      ? change.tooLong
      : change.kind !== "unchanged";
  });
}
