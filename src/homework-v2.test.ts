import assert from "node:assert/strict";
import test from "node:test";
import { parseHomeworkV2 } from "./homework-v2.ts";

const id = (n: number) => `hw:09:${n.toString(16).padStart(10, "0")}`;
const item = (n: number, type: string, extra: object = {}) => ({
  id: id(n),
  prompt: `Zuzu ${n}`,
  promptLang: "ro",
  answerLang: "ro",
  hasKey: false,
  type,
  ...extra,
});

type Loose = Record<string, unknown>;
type Group = Loose & { id: string; items: Loose[] };
type Plan = Loose & { groups: Group[] };

/** A plan with one group of every kind. Each call builds a fresh copy to change. */
function plan(): Plan {
  return {
    v: 2,
    planKey: "09",
    groups: [
      {
        id: "fill",
        title: "Completează",
        instruction: "Scrie cuvântul care lipsește.",
        examples: ["Zuzu are o pălărie."],
        kind: "fill_blank",
        items: [
          item(1, "fill_blank", {
            parts: [{ text: "Zuzu " }, { blank: 0 }, { text: " pâine." }],
            choices: ["cumpără", "vinde"],
          }),
          item(2, "fill_blank", {
            parts: [{ blank: 0 }, { text: " și " }, { blank: 1 }],
            cue: "două verbe",
          }),
        ],
      },
      {
        id: "translate",
        title: "Tradu",
        kind: "translate",
        items: [
          item(3, "translate", {
            promptLang: "he",
            direction: "he-ro",
            granularity: "sentence",
          }),
        ],
      },
      {
        id: "short",
        title: "Răspunde",
        kind: "short_answer",
        items: [item(4, "short_answer")],
      },
      {
        id: "transform",
        title: "Pune la plural",
        kind: "transform",
        items: [item(5, "transform", { source: "o pâine", kind: "plural" })],
      },
      {
        id: "errors",
        title: "Corectează",
        kind: "error_correct",
        items: [item(6, "error_correct", { given: "Zuzu mănânc." })],
      },
      {
        id: "words",
        title: "Ordonează",
        kind: "reorder_words",
        items: [item(7, "reorder_words", { tokens: ["este", "pâinea"] })],
      },
      {
        id: "dialogue",
        title: "Dialog",
        kind: "reorder_dialogue",
        items: [item(8, "reorder_dialogue", { lines: ["— Da.", "— Bună!"] })],
      },
      {
        id: "read",
        title: "Citește",
        kind: "read_answer",
        passage: { id: "bakery", lines: ["Zuzu merge la brutărie."] },
        items: [item(9, "read_answer", { passageId: "bakery" })],
      },
      {
        id: "match",
        title: "Potrivește",
        kind: "match",
        passage: { id: "options", lines: ["a) pâine", "b) lapte"] },
        items: [item(10, "match", { promptLang: "he", options: ["a", "b"] })],
      },
      { id: "open", title: "Spune", kind: "open", items: [item(11, "open")] },
      {
        id: "free",
        title: "Scrie",
        kind: "free_write",
        items: [item(12, "free_write")],
      },
      {
        id: "task",
        title: "Desenează",
        kind: "task",
        items: [item(13, "task")],
      },
      {
        id: "table",
        title: "Cuvinte",
        kind: "reference",
        reference: {
          header: ["română", "עברית"],
          rows: [
            ["pâine", "לחם"],
            ["lapte", ""],
          ],
        },
        items: [],
      },
      {
        id: "notes",
        title: "De reținut",
        kind: "notes",
        notes: ["Brutăria se deschide la șapte."],
        items: [],
      },
    ],
  };
}
const group = (p: Plan, groupId: string) => {
  const found = p.groups.find((entry) => entry.id === groupId);
  if (!found) throw new Error(`No group ${groupId}`);
  return found;
};
const first = (p: Plan, groupId: string) => group(p, groupId).items[0] ?? {};
const passage = (p: Plan, groupId: string) =>
  group(p, groupId).passage as Loose;

function rejects(why: string, change: (p: Plan) => unknown) {
  const p = plan();
  change(p);
  assert.equal(parseHomeworkV2(JSON.stringify(p)), null, why);
}

test("a plan with every item type and both read-only kinds parses to itself", () => {
  const p = plan();
  assert.deepEqual(parseHomeworkV2(JSON.stringify(p)), p);
  const kinds = new Set(p.groups.map((entry) => entry.kind));
  assert.equal(kinds.size, 14);
});

test("text that is not a v2 plan gives null and never throws", () => {
  const deep = "[".repeat(100_000) + "]".repeat(100_000);
  for (const text of [
    "",
    "{",
    "null",
    "[]",
    "2",
    '"plan"',
    "{}",
    deep,
    '{"v":2}',
  ])
    assert.equal(parseHomeworkV2(text), null, text.slice(0, 20));
});

test("every object is strict and v is 2", () => {
  rejects("v 1", (p) => Object.assign(p, { v: 1 }));
  rejects("v as text", (p) => Object.assign(p, { v: "2" }));
  rejects("plan key", (p) => Object.assign(p, { extra: 1 }));
  rejects("group key", (p) => Object.assign(group(p, "short"), { extra: 1 }));
  rejects("item key", (p) =>
    Object.assign(first(p, "short"), { answer: "da" }),
  );
  rejects("a v1 field on an item", (p) =>
    Object.assign(first(p, "short"), { body: "x" }),
  );
  rejects("passage key", (p) =>
    Object.assign(passage(p, "read"), { extra: 1 }),
  );
  rejects("reference key", (p) =>
    Object.assign(group(p, "table").reference as Loose, { extra: 1 }),
  );
  rejects("fill part key", (p) => {
    (first(p, "fill").parts as object[]).push({ text: "x", blank: 2 });
  });
  rejects("hasKey missing", (p) => delete first(p, "short").hasKey);
  rejects("unknown item type", (p) =>
    Object.assign(first(p, "short"), { type: "essay" }),
  );
  rejects("unknown group kind", (p) =>
    Object.assign(group(p, "short"), { kind: "essay" }),
  );
  rejects("lang", (p) =>
    Object.assign(first(p, "short"), { answerLang: "en" }),
  );
  rejects("direction", (p) =>
    Object.assign(first(p, "translate"), { direction: "ro-en" }),
  );
  rejects("granularity", (p) =>
    Object.assign(first(p, "translate"), { granularity: "text" }),
  );
  rejects("transform kind", (p) =>
    Object.assign(first(p, "transform"), { kind: "case" }),
  );
});

test("plan keys, section ids and item ids keep their formats and are unique", () => {
  rejects("plan key", (p) => Object.assign(p, { planKey: "Plan 9" }));
  rejects("group id case", (p) =>
    Object.assign(group(p, "short"), { id: "Short" }),
  );
  rejects("group id length", (p) =>
    Object.assign(group(p, "short"), { id: "s".repeat(41) }),
  );
  rejects("passage id", (p) => {
    Object.assign(passage(p, "read"), { id: "-bakery" });
    Object.assign(first(p, "read"), { passageId: "-bakery" });
  });
  rejects("item id", (p) =>
    Object.assign(first(p, "short"), { id: "09:0000000004" }),
  );
  rejects("group twice", (p) =>
    Object.assign(group(p, "open"), { id: "short" }),
  );
  rejects("passage twice", (p) => {
    Object.assign(passage(p, "match"), { id: "bakery" });
  });
  rejects("item twice across groups", (p) =>
    Object.assign(first(p, "open"), { id: id(4) }),
  );
  const longest = plan();
  Object.assign(group(longest, "short"), { id: "s".repeat(40) });
  assert.notEqual(parseHomeworkV2(JSON.stringify(longest)), null);
});

test("each group holds items of its own kind, and read-only groups hold none", () => {
  rejects("item of another type", (p) =>
    group(p, "short").items.push(item(40, "open")),
  );
  rejects("no items", (p) => (group(p, "short").items = []));
  rejects("reference with an item", (p) =>
    group(p, "table").items.push(item(40, "open")),
  );
  rejects("notes with an item", (p) =>
    group(p, "notes").items.push(item(40, "open")),
  );
  rejects("reference missing", (p) => delete group(p, "table").reference);
  rejects("reference on an item group", (p) =>
    Object.assign(group(p, "short"), { reference: { rows: [["a"]] } }),
  );
  rejects("notes missing", (p) => delete group(p, "notes").notes);
  rejects("notes empty", (p) =>
    Object.assign(group(p, "notes"), { notes: [] }),
  );
  rejects("notes on an item group", (p) =>
    Object.assign(group(p, "short"), { notes: ["a"] }),
  );
  rejects("passage on a notes group", (p) =>
    Object.assign(group(p, "notes"), { passage: { id: "x", lines: ["a"] } }),
  );
  rejects("no groups", (p) => (p.groups = []));
});

test("a reference table has 1 to 8 columns, the same in every row and the header", () => {
  const table = (rows: string[][], header?: string[]) => (p: Plan) =>
    Object.assign(group(p, "table"), {
      reference: { rows, ...(header ? { header } : {}) },
    });
  rejects("no rows", table([]));
  rejects("ragged rows", table([["a", "b"], ["c"]]));
  rejects("header wider", table([["a"]], ["x", "y"]));
  rejects("empty row", table([[]]));
  rejects("nine columns", table([Array(9).fill("a")]));
  const eight = plan();
  table([Array(8).fill("a")])(eight);
  assert.notEqual(parseHomeworkV2(JSON.stringify(eight)), null);
});

test("fill blanks count from 0 in reading order and choices are unique", () => {
  const parts = (value: object[]) => (p: Plan) =>
    Object.assign(first(p, "fill"), { parts: value });
  rejects("no blank", parts([{ text: "Zuzu." }]));
  rejects("starts at 1", parts([{ blank: 1 }]));
  rejects("out of order", parts([{ blank: 1 }, { text: " " }, { blank: 0 }]));
  rejects("twice", parts([{ blank: 0 }, { text: " " }, { blank: 0 }]));
  rejects("gap", parts([{ blank: 0 }, { text: " " }, { blank: 2 }]));
  rejects("fractional", parts([{ blank: 0.5 }]));
  rejects("empty text part", parts([{ text: "" }, { blank: 0 }]));
  rejects("choices empty", (p) =>
    Object.assign(first(p, "fill"), { choices: [] }),
  );
  rejects("choice twice", (p) =>
    Object.assign(first(p, "fill"), { choices: ["da", "da"] }),
  );
});

test("read and match items need their group's passage, and match options are short and unique", () => {
  rejects("read without passage", (p) => delete group(p, "read").passage);
  rejects("read names another passage", (p) =>
    Object.assign(first(p, "read"), { passageId: "other" }),
  );
  rejects("passage without lines", (p) =>
    Object.assign(passage(p, "read"), { lines: [] }),
  );
  rejects("match without passage", (p) => delete group(p, "match").passage);
  rejects("no options", (p) =>
    Object.assign(first(p, "match"), { options: [] }),
  );
  rejects("option twice", (p) =>
    Object.assign(first(p, "match"), { options: ["a", "a"] }),
  );
  rejects("option of 4", (p) =>
    Object.assign(first(p, "match"), { options: ["abcd"] }),
  );
  rejects("empty option", (p) =>
    Object.assign(first(p, "match"), { options: [""] }),
  );
  rejects("one token", (p) =>
    Object.assign(first(p, "words"), { tokens: ["pâinea"] }),
  );
  rejects("one line", (p) =>
    Object.assign(first(p, "dialogue"), { lines: ["— Da."] }),
  );
});

test("sizes stop at their limits", () => {
  const long = (n: number) => "a".repeat(n);
  const fits = (change: (p: Plan) => unknown) => {
    const p = plan();
    change(p);
    assert.notEqual(parseHomeworkV2(JSON.stringify(p)), null);
  };
  for (const [field, max] of [
    ["prompt", 500],
    ["cue", 500],
  ] as const) {
    fits((p) => Object.assign(first(p, "short"), { [field]: long(max) }));
    rejects(field, (p) =>
      Object.assign(first(p, "short"), { [field]: long(max + 1) }),
    );
  }
  fits((p) => Object.assign(group(p, "short"), { title: long(200) }));
  rejects("title", (p) =>
    Object.assign(group(p, "short"), { title: long(201) }),
  );
  rejects("empty prompt", (p) =>
    Object.assign(first(p, "short"), { prompt: "" }),
  );
  rejects("instruction", (p) =>
    Object.assign(group(p, "fill"), { instruction: long(501) }),
  );
  rejects("example", (p) =>
    Object.assign(group(p, "fill"), { examples: [long(501)] }),
  );
  rejects("note", (p) =>
    Object.assign(group(p, "notes"), { notes: [long(501)] }),
  );
  rejects("passage line", (p) =>
    Object.assign(passage(p, "read"), { lines: [long(501)] }),
  );
  rejects("cell", (p) =>
    Object.assign(group(p, "table"), { reference: { rows: [[long(501)]] } }),
  );
  fits((p) =>
    Object.assign(group(p, "fill"), { examples: Array(80).fill("a") }),
  );
  rejects("81 examples", (p) =>
    Object.assign(group(p, "fill"), { examples: Array(81).fill("a") }),
  );
  rejects("81 tokens", (p) =>
    Object.assign(first(p, "words"), { tokens: Array(81).fill("a") }),
  );

  const many = (count: number, start: number) =>
    Array.from({ length: count }, (_, at) => item(start + at, "open"));
  fits((p) => (group(p, "open").items = many(80, 100)));
  rejects(
    "81 items in a group",
    (p) => (group(p, "open").items = many(81, 100)),
  );
  const groups = (count: number, perGroup: number) => (p: Plan) => {
    p.groups = Array.from({ length: count }, (_, at) => ({
      id: `g${at}`,
      title: "Spune",
      kind: "open",
      items: many(perGroup, 1000 + at * 100),
    }));
  };
  fits(groups(60, 1));
  rejects("61 groups", groups(61, 1));
  fits(groups(5, 80));
  rejects("401 items", (p) => {
    groups(5, 80)(p);
    p.groups.push({
      id: "last",
      title: "Spune",
      kind: "open",
      items: many(1, 9000),
    });
  });
});
