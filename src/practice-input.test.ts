import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parsePracticeMode,
  practiceModeStorageKey,
  writePracticeMode,
  practiceKeyAction,
  startsAtScreenEdge,
  swipeOutcome,
  swipeProgress,
  swipeThreshold,
  type PracticeKey,
  type PracticePhase,
} from "./practice-input.ts";

const body = { tag: "BODY" };
const key = (value: string, extra: Partial<PracticeKey> = {}): PracticeKey => ({
  key: value,
  target: body,
  ...extra,
});
const flip = (event: PracticeKey, phase: PracticePhase = "back") =>
  practiceKeyAction(event, { mode: "flip", phase });
const typed = (event: PracticeKey, phase: PracticePhase) =>
  practiceKeyAction(event, { mode: "type", phase });

test("flip mode: Space and Enter turn the card on either side", () => {
  for (const phase of ["front", "back"] as const)
    for (const value of [" ", "Enter"])
      assert.deepEqual(flip(key(value), phase), { kind: "flip" });
});

test("flip mode: digits and arrows grade after the card is flipped", () => {
  for (const [value, grade] of [
    ["1", "again"],
    ["ArrowLeft", "again"],
    ["2", "almost"],
    ["ArrowDown", "almost"],
    ["3", "gotIt"],
    ["ArrowRight", "gotIt"],
  ] as const)
    assert.deepEqual(flip(key(value)), { kind: "grade", grade }, value);
});

test("Shift with an arrow, Space or Enter is left to the page", () => {
  const shift = (value: string) => key(value, { shiftKey: true });
  for (const value of ["ArrowLeft", "ArrowDown", "ArrowRight", " ", "Enter"])
    for (const phase of ["front", "back"] as const)
      assert.equal(flip(shift(value), phase), null, `Shift+${value}`);
  assert.equal(typed(shift("ArrowRight"), "feedback"), null);
  assert.equal(typed(shift("Escape"), "answering"), null);
});

test("digits typed with Shift still grade, as on AZERTY keyboards", () => {
  assert.deepEqual(flip(key("1", { shiftKey: true })), {
    kind: "grade",
    grade: "again",
  });
});

test("flip mode: grade keys before the flip are blocked, not applied", () => {
  for (const value of ["1", "2", "3", "ArrowLeft", "ArrowDown", "ArrowRight"])
    assert.deepEqual(flip(key(value), "front"), { kind: "blocked" });
});

test("letters, other keys and the up arrow are never shortcuts", () => {
  for (const value of [
    "a",
    "j",
    "k",
    "4",
    "0",
    "ArrowUp",
    "Tab",
    "Escape",
    "ש",
  ])
    for (const phase of ["front", "back"] as const)
      assert.equal(flip(key(value), phase), null, value);
});

test("keys typed in fields, the section picker or contenteditable are ignored", () => {
  for (const tag of ["INPUT", "TEXTAREA", "SELECT", "input"])
    for (const value of [
      "1",
      "2",
      "3",
      " ",
      "Enter",
      "ArrowLeft",
      "ArrowRight",
    ]) {
      assert.equal(
        flip(key(value, { target: { tag } })),
        null,
        `${tag} ${value}`,
      );
      assert.equal(
        typed(key(value, { target: { tag } }), "feedback"),
        null,
        `${tag} ${value}`,
      );
    }
  assert.equal(
    flip(key("1", { target: { tag: "DIV", editable: true } })),
    null,
  );
  assert.equal(
    flip(key("1", { target: { tag: "SELECT", id: "practice-section" } })),
    null,
  );
});

test("keys inside a dialog or while the word form is open are ignored", () => {
  assert.equal(
    flip(key("3", { target: { tag: "DIV", inDialog: true } })),
    null,
  );
  assert.equal(
    flip(key(" ", { target: { tag: "BUTTON", inDialog: true } }), "front"),
    null,
  );
  assert.equal(
    practiceKeyAction(key("3"), {
      mode: "flip",
      phase: "back",
      formOpen: true,
    }),
    null,
  );
  assert.equal(
    practiceKeyAction(key("ArrowRight"), {
      mode: "type",
      phase: "feedback",
      formOpen: true,
    }),
    null,
  );
});

test("modifiers, auto-repeat, IME composition and handled events are ignored", () => {
  for (const extra of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { repeat: true },
    { isComposing: true },
    { defaultPrevented: true },
  ])
    assert.equal(flip(key("3", extra)), null, JSON.stringify(extra));
});

test("Space and Enter on a focused button or link stay native, so nothing fires twice", () => {
  for (const tag of ["BUTTON", "A", "SUMMARY"])
    for (const value of [" ", "Enter"])
      assert.equal(flip(key(value, { target: { tag } }), "front"), null);
  // Grade keys still work while the reveal button has focus.
  assert.deepEqual(flip(key("1", { target: { tag: "BUTTON" } })), {
    kind: "grade",
    grade: "again",
  });
});

test("type mode: Escape shows the answer only from the answer field", () => {
  const answer = { tag: "INPUT", id: "practice-answer" };
  assert.deepEqual(typed(key("Escape", { target: answer }), "answering"), {
    kind: "show-answer",
  });
  assert.equal(typed(key("Escape", { target: answer }), "feedback"), null);
  assert.equal(
    typed(
      key("Escape", { target: { tag: "INPUT", id: "vocabulary-search" } }),
      "answering",
    ),
    null,
  );
  assert.equal(typed(key("Escape"), "answering"), null);
  assert.equal(
    typed(key("Escape", { target: answer, isComposing: true }), "answering"),
    null,
  );
});

test("type mode: the right arrow moves on only after feedback; digits and Space do nothing", () => {
  assert.deepEqual(typed(key("ArrowRight"), "feedback"), { kind: "next" });
  assert.deepEqual(
    typed(key("ArrowRight", { target: { tag: "BUTTON" } }), "feedback"),
    { kind: "next" },
  );
  assert.equal(typed(key("ArrowRight"), "answering"), null);
  assert.equal(
    typed(
      key("ArrowRight", { target: { tag: "INPUT", id: "practice-answer" } }),
      "answering",
    ),
    null,
  );
  for (const value of ["1", "2", "3", " ", "ArrowLeft"])
    for (const phase of ["answering", "feedback"] as const)
      assert.equal(typed(key(value), phase), null, `${value} ${phase}`);
});

test("type mode: Enter moves on after feedback, as the hint says, unless a control has focus", () => {
  assert.deepEqual(typed(key("Enter"), "feedback"), { kind: "next" });
  assert.equal(typed(key("Enter"), "answering"), null);
  for (const tag of ["BUTTON", "A", "SUMMARY"])
    assert.equal(
      typed(key("Enter", { target: { tag } }), "feedback"),
      null,
      `Enter on ${tag} stays native`,
    );
});

test("swipes commit past 96px or a quarter of a narrow card, and only when mostly horizontal", () => {
  assert.equal(swipeThreshold(800), 96);
  assert.equal(swipeThreshold(340), 85);
  assert.equal(swipeOutcome({ dx: 120, dy: 10, width: 800 }), "right");
  assert.equal(swipeOutcome({ dx: -120, dy: 10, width: 800 }), "left");
  assert.equal(swipeOutcome({ dx: 90, dy: 0, width: 340 }), "right");
  // Below the threshold: the card returns.
  assert.equal(swipeOutcome({ dx: 95, dy: 0, width: 800 }), null);
  assert.equal(swipeOutcome({ dx: -60, dy: 0, width: 340 }), null);
  // Mostly vertical, or diagonal at exactly 2:1: a scroll, not a swipe.
  assert.equal(swipeOutcome({ dx: 20, dy: 300, width: 340 }), null);
  assert.equal(swipeOutcome({ dx: 200, dy: 100, width: 340 }), null);
  assert.equal(swipeOutcome({ dx: 201, dy: 100, width: 340 }), "right");
  assert.equal(swipeOutcome({ dx: 0, dy: 0, width: 0 }), null);
});

test("swipe progress is signed, reaches 1 at the threshold, and is clamped", () => {
  assert.equal(swipeProgress({ dx: 48, width: 800 }), 0.5);
  assert.equal(swipeProgress({ dx: -96, width: 800 }), -1);
  assert.equal(swipeProgress({ dx: 400, width: 800 }), 1);
  assert.equal(swipeProgress({ dx: -400, width: 800 }), -1);
  assert.equal(swipeProgress({ dx: 10, width: 0 }), 0);
});

test("pointer-downs within 24px of either screen edge are left to the browser", () => {
  assert.equal(startsAtScreenEdge(0, 390), true);
  assert.equal(startsAtScreenEdge(23, 390), true);
  assert.equal(startsAtScreenEdge(24, 390), false);
  assert.equal(startsAtScreenEdge(195, 390), false);
  assert.equal(startsAtScreenEdge(366, 390), false);
  assert.equal(startsAtScreenEdge(367, 390), true);
});

test("a stored practice mode round-trips; anything unknown falls back to Type", () => {
  for (const mode of ["type", "flip", "sentence"] as const)
    assert.equal(parsePracticeMode(mode), mode);
  for (const stored of [null, "", "cloze", "Sentence", "TYPE"])
    assert.equal(parsePracticeMode(stored), "type", String(stored));
});

test("writePracticeMode stores the mode under the shared key", () => {
  const store = new Map<string, string>();
  const storage = {
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
  writePracticeMode("flip", storage);
  assert.equal(store.get(practiceModeStorageKey), "flip");
  assert.equal(parsePracticeMode(store.get(practiceModeStorageKey) ?? null), "flip");
  writePracticeMode("type", storage);
  assert.equal(parsePracticeMode(store.get(practiceModeStorageKey) ?? null), "type");
});

test("writePracticeMode swallows a blocked store and ignores an explicit null", () => {
  const blocked = {
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.doesNotThrow(() => writePracticeMode("flip", blocked));
  writePracticeMode("sentence", null);
});

test("sentence mode answers keys exactly like type mode", () => {
  const answer = { tag: "INPUT", id: "practice-answer" };
  const targets = [
    body,
    answer,
    { tag: "BUTTON" },
    { tag: "A" },
    { tag: "SELECT" },
    { tag: "DIV", editable: true },
    { tag: "DIV", inDialog: true },
  ];
  const values = ["Escape", "Enter", "ArrowRight", "ArrowLeft", " ", "1", "3"];
  const extras = [
    {},
    { shiftKey: true },
    { repeat: true },
    { isComposing: true },
  ];
  for (const target of targets)
    for (const value of values)
      for (const extra of extras)
        for (const phase of ["answering", "feedback"] as const)
          for (const formOpen of [false, true]) {
            const event = key(value, { target, ...extra });
            assert.deepEqual(
              practiceKeyAction(event, { mode: "sentence", phase, formOpen }),
              practiceKeyAction(event, { mode: "type", phase, formOpen }),
              `${value} on ${target.tag} in ${phase}`,
            );
          }
});
