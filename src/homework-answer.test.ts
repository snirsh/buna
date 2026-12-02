import assert from "node:assert/strict";
import test from "node:test";
import fixture from "../server/lesson-homework-v2.fixture.json" with { type: "json" };
import { gradeAnswer } from "./answer-grade.ts";
import {
  blankVerdicts,
  cardMode,
  cardStatus,
  decodeAnswer,
  emptyDraft,
  encodeDraft,
  enrichmentResult,
  isDirty,
  joinTokens,
  promptLabel,
  roundTrips,
  type CardMode,
  type CardStatus,
  type Draft,
  type Write,
} from "./homework-answer.ts";
import type { HomeworkItemV2, ItemType } from "./homework-v2.ts";
import {
  homeworkV2FileSchema,
  type HomeworkAttempt,
} from "./lesson-homework.ts";

const [plan] = homeworkV2FileSchema.parse(fixture.v2).plans;
const items = plan.exercises.groups.flatMap((group) => group.items);
const keys = new Map(
  fixture.keys.keys.map((key) => [key.itemId, key.answers] as const),
);
function itemOf<T extends ItemType>(type: T) {
  const found = items.find(
    (item): item is Extract<HomeworkItemV2, { type: T }> => item.type === type,
  );
  if (!found) throw new Error(`The fixture has no ${type} item.`);
  return found;
}
const oneBlank = itemOf("fill_blank");
const twoBlanks = items.find(
  (item) => item.type === "fill_blank" && item !== oneBlank,
);
if (twoBlanks?.type !== "fill_blank") throw new Error("No second fill item.");
const words = itemOf("reorder_words");
const dialogue = itemOf("reorder_dialogue");
const match = itemOf("match");
const task = itemOf("task");
const translate = itemOf("translate");
/** An invented reorder item with a repeated token and closing punctuation. */
const repeated: HomeworkItemV2 = {
  ...words,
  tokens: ["o", "Zuzu", "are", "pâine", "și", "o", "pisică", ".", "!"],
};

const sep = "\u001f";
const attempt = (
  answer: string,
  result: HomeworkAttempt["result"] = "unchecked",
): HomeworkAttempt =>
  result === "unchecked"
    ? { itemId: "hw:09:c5923716c6", answer, ts: 1, seq: 1, result }
    : {
        itemId: "hw:09:c5923716c6",
        answer,
        ts: 1,
        seq: 1,
        result,
        accepted: ["cumpără"],
      };

test("each type's button checks with a book answer; open saves without one, free writing and tasks always save", () => {
  const modes = (type: ItemType): [CardMode, CardMode] => {
    const item = itemOf(type);
    return [
      cardMode({ ...item, hasKey: true }),
      cardMode({ ...item, hasKey: false }),
    ];
  };
  for (const type of [
    "fill_blank",
    "translate",
    "short_answer",
    "transform",
    "error_correct",
    "reorder_words",
    "reorder_dialogue",
    "read_answer",
    "match",
  ] as const)
    assert.deepEqual(modes(type), ["check", "self"], type);
  assert.deepEqual(modes("open"), ["check", "save"]);
  assert.deepEqual(modes("free_write"), ["save", "save"]);
  assert.deepEqual(modes("task"), ["save", "save"]);
});

test("a text answer saves trimmed, and nothing to save is null", () => {
  const draft = (text: string): Draft => ({ kind: "text", text });
  assert.equal(
    encodeDraft(translate, draft("  Pâinea e caldă. ")),
    "Pâinea e caldă.",
  );
  assert.equal(encodeDraft(translate, draft("   ")), null);
  assert.equal(encodeDraft(translate, draft("?!…")), null);
  assert.equal(encodeDraft(translate, draft("a".repeat(501))), null);
  assert.equal(encodeDraft(translate, draft("\u001ecumpără")), null);
  assert.equal(encodeDraft(translate, emptyDraft(translate)), null);
  assert.equal(encodeDraft(translate, { kind: "letter", letter: "a" }), null);
});

test("blanks save as answer-grade reads them, only when every blank is filled", () => {
  assert.equal(
    encodeDraft(oneBlank, { kind: "blanks", values: [" cumpără "] }),
    `${sep}cumpără`,
  );
  const both = encodeDraft(twoBlanks, {
    kind: "blanks",
    values: ["mănâncă", "bea"],
  });
  assert.equal(both, `mănâncă${sep}bea`);
  assert.equal(
    gradeAnswer(twoBlanks, both ?? "", keys.get(twoBlanks.id) ?? null),
    "correct",
  );
  assert.equal(
    gradeAnswer(
      oneBlank,
      encodeDraft(oneBlank, { kind: "blanks", values: ["cumpără"] }) ?? "",
      keys.get(oneBlank.id) ?? null,
    ),
    "correct",
  );
  for (const values of [
    ["mănâncă", ""],
    ["mănâncă"],
    ["", "bea"],
    [" ", "bea"],
    [`mă${sep}nâncă`, "bea"],
  ])
    assert.equal(encodeDraft(twoBlanks, { kind: "blanks", values }), null);
  assert.deepEqual(emptyDraft(twoBlanks), { kind: "blanks", values: ["", ""] });
});

test("closing punctuation joins the word before it, and nothing placed is null", () => {
  assert.equal(
    joinTokens(["Pâinea", "este", "caldă", "."]),
    "Pâinea este caldă.",
  );
  assert.equal(joinTokens(["Da", ",", "sigur", "!"]), "Da, sigur!");
  assert.equal(joinTokens(["—", "Bună", "ziua", "!"]), "— Bună ziua!");
  assert.equal(joinTokens(["„", "Bună", "”"]), "„ Bună”");
  assert.equal(
    encodeDraft(words, { kind: "order", placed: [2, 1, 0] }),
    "pâinea este caldă",
  );
  assert.equal(encodeDraft(words, { kind: "order", placed: [2] }), "pâinea");
  assert.equal(encodeDraft(words, { kind: "order", placed: [] }), null);
  assert.equal(encodeDraft(words, { kind: "order", placed: [0, 0] }), null);
  assert.equal(encodeDraft(words, { kind: "order", placed: [3] }), null);
  assert.equal(
    gradeAnswer(
      words,
      encodeDraft(words, { kind: "order", placed: [2, 1, 0] }) ?? "",
      keys.get(words.id) ?? null,
    ),
    "correct",
  );
});

test("a saved sentence reads back as the same tokens, repeated ones lowest first", () => {
  assert.deepEqual(decodeAnswer(repeated, "o pisică și o pâine!"), {
    kind: "order",
    placed: [0, 6, 4, 5, 3, 8],
  });
  assert.deepEqual(decodeAnswer(repeated, "Zuzu are o pâine."), {
    kind: "order",
    placed: [1, 2, 0, 3, 7],
  });
  // Another shape: the empty draft, never a throw.
  for (const answer of [
    "Pâinea este caldă.",
    "pâinea pâinea",
    "",
    "pâinea  este",
    "pâinea este caldă .",
  ])
    assert.deepEqual(decodeAnswer(words, answer), {
      kind: "order",
      placed: [],
    });
});

test("dialogue lines save one per line and read back by line", () => {
  const answer = encodeDraft(dialogue, { kind: "order", placed: [1, 0] });
  assert.equal(answer, `${dialogue.lines[1]}\n${dialogue.lines[0]}`);
  assert.equal(
    gradeAnswer(dialogue, answer ?? "", keys.get(dialogue.id) ?? null),
    "correct",
  );
  assert.deepEqual(decodeAnswer(dialogue, answer ?? ""), {
    kind: "order",
    placed: [1, 0],
  });
  assert.deepEqual(decodeAnswer(dialogue, "Bună ziua! Un corn."), {
    kind: "order",
    placed: [],
  });
});

test("a match answer is one of the item's letters", () => {
  assert.equal(encodeDraft(match, { kind: "letter", letter: "b" }), "b");
  assert.equal(encodeDraft(match, { kind: "letter", letter: "z" }), null);
  assert.equal(encodeDraft(match, emptyDraft(match)), null);
  assert.deepEqual(decodeAnswer(match, "A)"), { kind: "letter", letter: "a" });
  assert.deepEqual(decodeAnswer(match, "pâine"), {
    kind: "letter",
    letter: null,
  });
});

test("a task saves Done or Not done with its note, and reads an older answer as a note", () => {
  const draft = (done: boolean, note: string): Draft => ({
    kind: "task",
    done,
    note,
  });
  assert.equal(encodeDraft(task, draft(true, "")), "Done");
  assert.equal(
    encodeDraft(task, draft(true, " trei corn ")),
    "Done: trei corn",
  );
  assert.equal(encodeDraft(task, draft(false, "mâine")), "Not done: mâine");
  assert.equal(encodeDraft(task, draft(false, "  ")), "Not done");
  assert.deepEqual(
    decodeAnswer(task, "Am desenat brutăria."),
    draft(false, "Am desenat brutăria."),
  );
  assert.deepEqual(decodeAnswer(task, "Done: a\nb"), draft(true, "a\nb"));
});

/** A small deterministic generator, so a failure names its seed. */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state % below;
  };
}
const samples = [
  "pâine",
  "Bună ziua!",
  "מאפייה",
  "ș ț ă î â",
  "a / b",
  "Zuzu, vă rog",
];

/** Valid drafts of `item`: what a card can hold and save, in read-back form. */
function validDrafts(
  item: HomeworkItemV2,
  pick: (below: number) => number,
): Draft[] {
  const sample = () => samples[pick(samples.length)];
  const order = (count: number) => {
    const left = Array.from({ length: count }, (_, at) => at);
    return Array.from(
      { length: 1 + pick(count) },
      () => left.splice(pick(left.length), 1)[0],
    );
  };
  switch (item.type) {
    case "fill_blank": {
      const count = item.parts.filter((part) => "blank" in part).length;
      const value = () =>
        item.choices ? item.choices[pick(item.choices.length)] : sample();
      return [{ kind: "blanks", values: Array.from({ length: count }, value) }];
    }
    case "reorder_words":
    case "reorder_dialogue": {
      const count =
        item.type === "reorder_words" ? item.tokens.length : item.lines.length;
      return [{ kind: "order", placed: order(count) }];
    }
    case "match":
      return item.options.map((letter) => ({ kind: "letter", letter }));
    case "task":
      return [
        { kind: "task", done: true, note: "" },
        { kind: "task", done: pick(2) === 0, note: sample() },
      ];
    default:
      return [{ kind: "text", text: sample() }];
  }
}

test("every valid draft of every fixture item reads back as itself", () => {
  const pick = random(9);
  for (const item of [...items, repeated])
    for (let round = 0; round < 25; round += 1)
      for (const draft of validDrafts(item, pick)) {
        const answer = encodeDraft(item, draft);
        assert.ok(answer !== null, `${item.id} ${JSON.stringify(draft)}`);
        const back = decodeAnswer(item, answer);
        if (
          item === repeated &&
          back.kind === "order" &&
          draft.kind === "order"
        )
          // Equal tokens read back lowest index first: the same sentence.
          assert.equal(encodeDraft(item, back), answer);
        else assert.deepEqual(back, draft, `${item.id} ${answer}`);
        assert.ok(roundTrips(item, answer));
      }
});

test("an answer in another shape reads back empty, or as text for a text item", () => {
  assert.deepEqual(decodeAnswer(oneBlank, "cumpără"), {
    kind: "blanks",
    values: [""],
  });
  assert.deepEqual(decodeAnswer(twoBlanks, `a${sep}b${sep}c`), {
    kind: "blanks",
    values: ["", ""],
  });
  assert.deepEqual(decodeAnswer(translate, `x${sep}y`), {
    kind: "text",
    text: `x${sep}y`,
  });
  assert.equal(roundTrips(oneBlank, "cumpără"), false);
  assert.equal(roundTrips(translate, "Pâinea e caldă."), true);
});

test("a draft is unsaved when it would save something other than the saved answer", () => {
  const blanks = (value: string): Draft => ({
    kind: "blanks",
    values: [value],
  });
  assert.equal(isDirty(oneBlank, emptyDraft(oneBlank), undefined), false);
  assert.equal(isDirty(oneBlank, blanks("x"), undefined), true);
  assert.equal(
    isDirty(twoBlanks, { kind: "blanks", values: ["x", ""] }, undefined),
    true,
  );
  const saved = attempt(`${sep}cumpără`, "correct");
  assert.equal(isDirty(oneBlank, blanks(" cumpără "), saved), false);
  assert.equal(isDirty(oneBlank, blanks("vinde"), saved), true);
  assert.equal(isDirty(oneBlank, blanks(""), saved), true);
  // An answer from before the exercises opens as an empty draft: no change.
  const older = attempt("cumpără", "correct");
  assert.equal(
    isDirty(oneBlank, decodeAnswer(oneBlank, older.answer), older),
    false,
  );
  assert.equal(isDirty(oneBlank, blanks("cumpără"), older), true);
  assert.equal(
    isDirty(task, { kind: "task", done: false, note: "" }, undefined),
    false,
  );
  const done = attempt("Done", "unchecked");
  assert.equal(
    isDirty(task, { kind: "task", done: false, note: "" }, done),
    true,
  );
});

test("blanks are marked one by one only when a book answer splits into one value per blank", () => {
  const verdicts = (values: string[], ...accepted: string[]) =>
    blankVerdicts(twoBlanks, values, accepted);
  assert.deepEqual(verdicts(["mananca", "lapte"], "mănâncă, bea"), [
    "correct",
    "wrong",
  ]);
  assert.deepEqual(verdicts(["vinde", "Bea"], "mănâncă ... bea"), [
    "wrong",
    "correct",
  ]);
  assert.deepEqual(verdicts(["vinde", "bea"], "mănâncă bea"), [
    "wrong",
    "correct",
  ]);
  assert.deepEqual(verdicts(["vinde", "bea"], "cumpără, ia / mănâncă, bea"), [
    "wrong",
    "correct",
  ]);
  assert.deepEqual(verdicts(["vinde", "lapte"], "mănâncă, bea", "vinde, apă"), [
    "correct",
    "wrong",
  ]);
  assert.equal(verdicts(["vinde", "bea"], "mănâncă un corn și bea"), null);
  assert.equal(verdicts(["vinde"], "mănâncă, bea"), null);
  assert.deepEqual(blankVerdicts(oneBlank, ["cumpara"], ["cumpără"]), [
    "correct",
  ]);
});

test("a card shows its save first, then an unsaved change, then the saved verdict", () => {
  const status = (
    mode: CardMode,
    latest: HomeworkAttempt | undefined,
    dirty = false,
    write: Write = { kind: "idle" },
  ) => cardStatus({ mode, latest, dirty, write });
  const failed: Write = {
    kind: "failed",
    message: "Your answer was not saved. Try again.",
  };
  assert.deepEqual(
    status("check", attempt("x", "correct"), true, { kind: "saving" }),
    { kind: "saving" },
  );
  assert.deepEqual(status("check", undefined, true, failed), failed);
  assert.deepEqual(status("check", attempt("x", "correct"), true), {
    kind: "unsaved",
  });
  assert.deepEqual(status("check", undefined), { kind: "empty" });
  assert.deepEqual(status("check", attempt("x", "correct")), {
    kind: "correct",
  });
  assert.deepEqual(status("check", attempt("x", "marked")), { kind: "marked" });
  assert.deepEqual(status("check", attempt("x", "almost")), {
    kind: "almost",
    accepted: ["cumpără"],
  });
  assert.deepEqual(status("check", attempt("x", "wrong")), {
    kind: "wrong",
    accepted: ["cumpără"],
  });
  assert.deepEqual(status("self", attempt("x")), { kind: "self-check" });
  assert.deepEqual(status("self", attempt("x", "marked")), { kind: "marked" });
  assert.deepEqual(status("save", attempt("x", "wrong")), { kind: "saved" });
  assert.deepEqual(status("save", attempt("x")), { kind: "saved" });
});

test("enrichment shows for a sent answer with that answer's notes, and for a wrong one only with the book answer", () => {
  const accepted = ["cumpără"];
  const failed = "Your answer was not saved. Try again.";
  const expected: [CardStatus, ReturnType<typeof enrichmentResult>][] = [
    [{ kind: "empty" }, "hidden"],
    [{ kind: "unsaved" }, "hidden"],
    [{ kind: "saving" }, "hidden"],
    [{ kind: "failed", message: failed }, "hidden"],
    [{ kind: "saved" }, null],
    [{ kind: "correct" }, "correct"],
    [{ kind: "marked" }, null],
    [{ kind: "almost", accepted }, "near_miss"],
    [{ kind: "wrong", accepted }, "hidden"],
    [{ kind: "self-check" }, null],
  ];
  for (const [status, result] of expected) {
    assert.equal(enrichmentResult(status, false), result, status.kind);
    assert.equal(
      enrichmentResult(status, true),
      status.kind === "wrong" ? "wrong" : result,
      `${status.kind}, book answer shown`,
    );
  }
});

test("a prompt's label is the prompt, or its start cut after a whole word", () => {
  assert.equal(promptLabel("Zuzu ___ pâine."), "Zuzu ___ pâine.");
  assert.equal(promptLabel(" Zuzu\nare\u00a0 un corn. "), "Zuzu are un corn.");
  const sixty = "ă".repeat(55) + " unul";
  assert.equal(promptLabel(sixty), sixty);
  assert.equal(promptLabel(`${sixty} doi`), `${sixty}…`);
  assert.equal(promptLabel(`${sixty}e doi`), `${"ă".repeat(55)}…`);
  assert.equal(promptLabel("ל".repeat(61)), `${"ל".repeat(60)}…`);
});
