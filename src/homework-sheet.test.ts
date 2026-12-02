import assert from "node:assert/strict";
import test from "node:test";
import { classifyHomeworkItem, fillSeparator } from "./homework-input.ts";
import {
  cardAnswer,
  cardChange,
  emptySheet,
  hasUnsavedChange,
  sheetReducer,
  unsavedEntries,
  type HomeworkSheet,
  type SheetEvent,
  type SheetItem,
} from "./homework-sheet.ts";
import type { HomeworkAttempt } from "./lesson-homework.ts";

const item = (id: string, body: string): SheetItem => ({
  id,
  shape: classifyHomeworkItem({ body, style: "numbered" }),
});
const oneBlank = item("hw:05:0000000001", "Zuzu ___ din autobuz.");
const twoBlanks = item(
  "hw:05:0000000002",
  "Zuzu ___ un bilet și ___ la fereastră.",
);
const change = item(
  "hw:05:0000000003",
  "Rewrite in the plural: Pisica urcă în autobuz.",
);
const free = item("hw:05:0000000004", "Scrie despre drumul lui Zuzu.");
const all = [oneBlank, twoBlanks, change, free];
const blanks = (...values: string[]) => values.join(fillSeparator);

const saved = (
  itemId: string,
  answer: string,
  ts = 1000,
  seq = 1,
): HomeworkAttempt => ({ itemId, answer, ts, seq, result: "unchecked" });

const run = (...events: SheetEvent[]): HomeworkSheet =>
  events.reduce(sheetReducer, emptySheet);

test("a card starts empty, from the given sentence, or from its blanks", () => {
  assert.equal(cardAnswer(emptySheet, free), "");
  assert.equal(cardAnswer(emptySheet, change), "Pisica urcă în autobuz.");
  assert.equal(cardAnswer(emptySheet, twoBlanks), blanks("", ""));
  assert.deepEqual(unsavedEntries(emptySheet, all), []);
  for (const each of all)
    assert.deepEqual(cardChange(emptySheet, each), {
      kind: "unchanged",
      saved: false,
    });
});

test("a load shows each saved answer, and an older one never replaces a newer", () => {
  const sheet = run(
    { type: "loaded", attempts: [saved(free.id, "Zuzu merge.", 2000)] },
    { type: "loaded", attempts: [saved(free.id, "Zuzu stă.", 1000)] },
  );
  assert.equal(cardAnswer(sheet, free), "Zuzu merge.");
  assert.deepEqual(cardChange(sheet, free), { kind: "unchanged", saved: true });
});

test("only changed answers the server takes are unsaved, as it would store them", () => {
  const sheet = run(
    { type: "edited", itemId: oneBlank.id, answer: " coboară " },
    { type: "edited", itemId: twoBlanks.id, answer: blanks("cumpără ", "") },
    { type: "edited", itemId: change.id, answer: "Pisica urcă în autobuz. " },
    { type: "edited", itemId: free.id, answer: " ... " },
  );
  assert.deepEqual(unsavedEntries(sheet, all), [
    { itemId: oneBlank.id, answer: "coboară" },
    { itemId: twoBlanks.id, answer: blanks("cumpără", "") },
  ]);
  assert.deepEqual(cardChange(sheet, change), {
    kind: "unchanged",
    saved: false,
  });
  assert.deepEqual(cardChange(sheet, free), {
    kind: "refused",
    tooLong: false,
  });
  const long = run({
    type: "edited",
    itemId: free.id,
    answer: "a".repeat(501),
  });
  assert.deepEqual(cardChange(long, free), { kind: "refused", tooLong: true });
});

test("blanks emptied again are refused, not saved", () => {
  const sheet = run(
    { type: "loaded", attempts: [saved(twoBlanks.id, blanks("ia", "stă"))] },
    { type: "edited", itemId: twoBlanks.id, answer: blanks(" ", "") },
  );
  assert.deepEqual(cardChange(sheet, twoBlanks), {
    kind: "refused",
    tooLong: false,
  });
  assert.deepEqual(unsavedEntries(sheet, all), []);
});

test("a draft that matches the saved answer is not unsaved", () => {
  const sheet = run(
    { type: "loaded", attempts: [saved(free.id, "Zuzu merge.")] },
    { type: "edited", itemId: free.id, answer: "Zuzu merge.  " },
  );
  assert.deepEqual(unsavedEntries(sheet, all), []);
});

test("an answer marked correct reads as its text, so the same draft is not unsaved", () => {
  const marked: HomeworkAttempt = {
    itemId: twoBlanks.id,
    answer: blanks("ia", "doarme"),
    ts: 2000,
    seq: 2,
    result: "marked",
    accepted: ["Zuzu cumpără un bilet și stă la fereastră."],
  };
  const sheet = run(
    { type: "loaded", attempts: [saved(twoBlanks.id, blanks("ia", "doarme"))] },
    { type: "saved", attempts: [marked] },
  );
  assert.equal(sheet.answers.get(twoBlanks.id), marked);
  assert.equal(cardAnswer(sheet, twoBlanks), blanks("ia", "doarme"));
  const same = sheetReducer(sheet, {
    type: "edited",
    itemId: twoBlanks.id,
    answer: blanks(" ia", "doarme "),
  });
  assert.deepEqual(cardChange(same, twoBlanks), {
    kind: "unchanged",
    saved: true,
  });
  const other = sheetReducer(sheet, {
    type: "edited",
    itemId: twoBlanks.id,
    answer: blanks("ia", "stă"),
  });
  assert.deepEqual(unsavedEntries(other, all), [
    { itemId: twoBlanks.id, answer: blanks("ia", "stă") },
  ]);
});

test("a save in flight is not sent again, and text typed meanwhile stays unsaved", () => {
  const sent = run(
    { type: "edited", itemId: oneBlank.id, answer: "coboară" },
    { type: "edited", itemId: free.id, answer: "Zuzu merge" },
  );
  const entries = unsavedEntries(sent, all);
  const saving = sheetReducer(sent, { type: "saving", entries });
  assert.deepEqual(cardChange(saving, free), { kind: "saving" });
  assert.deepEqual(unsavedEntries(saving, all), []);
  const typed = sheetReducer(saving, {
    type: "edited",
    itemId: free.id,
    answer: "Zuzu merge acasă.",
  });
  assert.deepEqual(unsavedEntries(typed, all), []);
  const done = sheetReducer(typed, {
    type: "saved",
    attempts: [saved(oneBlank.id, "coboară"), saved(free.id, "Zuzu merge")],
  });
  assert.equal(cardAnswer(done, oneBlank), "coboară");
  assert.equal(cardAnswer(done, free), "Zuzu merge acasă.");
  assert.equal(done.answers.get(free.id)?.answer, "Zuzu merge");
  assert.deepEqual(unsavedEntries(done, all), [
    { itemId: free.id, answer: "Zuzu merge acasă." },
  ]);
  assert.equal(done.drafts.has(oneBlank.id), false);
});

test("a failed save keeps every draft and says why until the next edit", () => {
  const sheet = run(
    { type: "edited", itemId: change.id, answer: "Pisicile urcă." },
    { type: "edited", itemId: free.id, answer: "Zuzu merge." },
  );
  const entries = unsavedEntries(sheet, all);
  const failed = [
    { type: "saving", entries },
    {
      type: "failed",
      itemIds: entries.map((entry) => entry.itemId),
      message: "Not saved.",
    },
  ] satisfies SheetEvent[];
  const after = failed.reduce(sheetReducer, sheet);
  assert.deepEqual(after.saves.get(free.id), {
    kind: "failed",
    message: "Not saved.",
  });
  assert.equal(entries.length, 2);
  assert.deepEqual(unsavedEntries(after, all), entries);
  const edited = sheetReducer(after, {
    type: "edited",
    itemId: free.id,
    answer: "Zuzu merge acasă.",
  });
  assert.equal(edited.saves.has(free.id), false);
  assert.equal(edited.saves.get(change.id)?.kind, "failed");
});

test("leaving warns while a draft waits, is saving, failed or is too long, and not once saved or left blank", () => {
  assert.equal(hasUnsavedChange(emptySheet, all), false);
  const typed = run({ type: "edited", itemId: free.id, answer: "Zuzu merge." });
  assert.equal(hasUnsavedChange(typed, all), true);
  const saving = sheetReducer(typed, {
    type: "saving",
    entries: unsavedEntries(typed, all),
  });
  assert.equal(hasUnsavedChange(saving, all), true, "saving");
  const failed = sheetReducer(saving, {
    type: "failed",
    itemIds: [free.id],
    message: "Not saved.",
  });
  assert.equal(hasUnsavedChange(failed, all), true, "failed");
  const done = sheetReducer(saving, {
    type: "saved",
    attempts: [saved(free.id, "Zuzu merge.")],
  });
  assert.equal(hasUnsavedChange(done, all), false, "saved");
  const long = run({
    type: "edited",
    itemId: free.id,
    answer: "a".repeat(501),
  });
  assert.equal(hasUnsavedChange(long, all), true, "too long");
  const emptied = run(
    { type: "loaded", attempts: [saved(twoBlanks.id, "cumpără, stă")] },
    { type: "edited", itemId: twoBlanks.id, answer: blanks("", "") },
  );
  assert.equal(hasUnsavedChange(emptied, all), false, "blanks left empty");
});

test("a plain answer saved before the blanks existed shows as it was written", () => {
  const sheet = run({
    type: "loaded",
    attempts: [saved(twoBlanks.id, "cumpără, stă")],
  });
  assert.equal(cardAnswer(sheet, twoBlanks), "cumpără, stă");
  assert.deepEqual(cardChange(sheet, twoBlanks), {
    kind: "unchanged",
    saved: true,
  });
  const edited = sheetReducer(sheet, {
    type: "edited",
    itemId: twoBlanks.id,
    answer: "cumpără, stă jos ",
  });
  assert.deepEqual(unsavedEntries(edited, all), [
    { itemId: twoBlanks.id, answer: "cumpără, stă jos" },
  ]);
});

test("a one-blank answer saved as the whole sentence fills its blank, and edits from there", () => {
  const sheet = run({
    type: "loaded",
    attempts: [saved(oneBlank.id, "Zuzu coboară din autobuz.")],
  });
  assert.equal(cardAnswer(sheet, oneBlank), "coboară");
  assert.deepEqual(cardChange(sheet, oneBlank), {
    kind: "unchanged",
    saved: true,
  });
  const edited = sheetReducer(sheet, {
    type: "edited",
    itemId: oneBlank.id,
    answer: "coboară repede",
  });
  assert.deepEqual(unsavedEntries(edited, all), [
    { itemId: oneBlank.id, answer: "coboară repede" },
  ]);
});
