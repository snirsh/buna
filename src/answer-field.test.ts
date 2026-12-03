import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseSync } from "vite";
import { answerFieldProps, type AnswerKind } from "./answer-field.ts";

const guarded = [
  "autoCorrect",
  "autoCapitalize",
  "autoComplete",
  "spellCheck",
  "dir",
  "lang",
  "enterKeyHint",
  "onKeyDown",
];
// Inputs that take no typed text. `date` and `time` open a picker.
const untyped = new Set(["checkbox", "radio", "file", "date", "time"]);

type Field = {
  component: string;
  tag: string;
  attributes: Map<string, string>;
  spreads: string[];
  /** The source of the options each answer field passes. */
  options: string;
};

type Node = { type: string; [key: string]: unknown };
const isNode = (value: unknown): value is Node =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  typeof value.type === "string";
const named = (value: unknown) =>
  isNode(value) && typeof value.name === "string" ? value.name : null;

function fieldsIn(file: string): Field[] {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const { program, errors } = parseSync(file, source);
  assert.deepEqual(errors, [], `${file} parses`);
  const fields: Field[] = [];
  const sourceOf = (value: unknown) =>
    isNode(value) &&
    typeof value.start === "number" &&
    typeof value.end === "number"
      ? source.slice(value.start, value.end)
      : "";
  function visit(value: unknown, component: string) {
    if (Array.isArray(value)) {
      for (const child of value) visit(child, component);
      return;
    }
    if (!isNode(value)) return;
    const declared =
      value.type === "FunctionDeclaration" ? named(value.id) : null;
    const owner = declared && /^[A-Z]/u.test(declared) ? declared : component;
    const tag = named(value.name);
    if (
      value.type === "JSXOpeningElement" &&
      (tag === "input" || tag === "textarea") &&
      Array.isArray(value.attributes)
    ) {
      const attributes = new Map<string, string>();
      const spreads: string[] = [];
      let options = "";
      for (const attribute of value.attributes.filter(isNode)) {
        if (attribute.type === "JSXSpreadAttribute") {
          const { argument } = attribute;
          if (isNode(argument) && argument.type === "CallExpression") {
            spreads.push(named(argument.callee) ?? "");
            options = sourceOf(
              Array.isArray(argument.arguments) && argument.arguments[0],
            );
          } else spreads.push(named(argument) ?? "");
          continue;
        }
        const { value } = attribute;
        attributes.set(
          named(attribute.name) ?? "",
          isNode(value) && typeof value.value === "string"
            ? value.value
            : sourceOf(value),
        );
      }
      if (!untyped.has(attributes.get("type") ?? ""))
        fields.push({ component: owner, tag, attributes, spreads, options });
    }
    for (const child of Object.values(value)) visit(child, owner);
  }
  visit(program, "");
  return fields;
}

const fields = readdirSync(new URL(".", import.meta.url))
  .filter((file) => file.endsWith(".tsx"))
  .sort()
  .flatMap((file) =>
    fieldsIn(file).map((field) => ({
      ...field,
      id: `${file}:${field.component} ${field.tag}`,
    })),
  );
const isAnswer = (field: Field) => field.spreads.includes("answerFieldProps");

const kinds: AnswerKind[] = ["line", "sentence", "long"];
const boxes = kinds.map((kind) => ({
  kind,
  tag: kind === "line" ? ("input" as const) : ("textarea" as const),
}));

test("The shared answer props render all four attributes as off", () => {
  for (const { kind, tag } of boxes) {
    const html = renderToStaticMarkup(
      createElement(tag, answerFieldProps({ lang: null, kind })),
    ).toLowerCase();
    for (const attribute of [
      'autocorrect="off"',
      'autocapitalize="off"',
      'autocomplete="off"',
      'spellcheck="false"',
    ])
      assert.ok(html.includes(attribute), `${tag} renders ${attribute}`);
  }
});

test("A box takes the direction and language of its expected answer", () => {
  for (const { kind, tag } of boxes)
    for (const [lang, expected] of [
      ["he", 'dir="rtl" lang="he"'],
      ["ro", 'dir="ltr" lang="ro"'],
      [null, 'dir="auto"'],
    ] as const) {
      const html = renderToStaticMarkup(
        createElement(tag, answerFieldProps({ lang, kind })),
      );
      assert.ok(html.includes(expected), `${kind} ${lang}: ${html}`);
      assert.equal(html.includes("lang="), lang !== null, `${kind} ${lang}`);
    }
});

test("The phone keyboard labels Enter by what it does in the box", () => {
  for (const [kind, hint] of [
    ["line", "done"],
    ["sentence", "done"],
    ["long", "enter"],
  ] as const)
    assert.equal(answerFieldProps({ lang: "ro", kind }).enterKeyHint, hint);
});

/** A key press in one box: submits of its form, and whether its default is kept. */
function press(
  kind: AnswerKind,
  key: {
    key?: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    repeat?: boolean;
    isComposing?: boolean;
    keyCode?: number;
  },
  submit?: () => void,
) {
  let submits = 0;
  let native = true;
  const { isComposing = false, keyCode = 13, ...rest } = key;
  answerFieldProps({ lang: "ro", kind, submit }).onKeyDown({
    key: "Enter",
    metaKey: false,
    ctrlKey: false,
    repeat: false,
    ...rest,
    nativeEvent: { isComposing, keyCode },
    currentTarget: { form: { requestSubmit: () => (submits += 1) } },
    preventDefault: () => (native = false),
  });
  return { submits, native };
}

test("Enter submits a one-answer textarea, and adds no newline", () => {
  assert.deepEqual(press("sentence", {}), { submits: 1, native: false });
});

test("Enter in a one-line box is left to its form, which submits once", () => {
  assert.deepEqual(press("line", {}), { submits: 0, native: true });
});

test("Enter adds a newline in a long box, and Cmd or Ctrl with it submits", () => {
  assert.deepEqual(press("long", {}), { submits: 0, native: true });
  for (const key of [{ metaKey: true }, { ctrlKey: true }])
    assert.deepEqual(press("long", key), { submits: 1, native: false });
});

test("A long box outside a form submits with its own action", () => {
  let sent = 0;
  const submit = () => (sent += 1);
  assert.deepEqual(press("long", {}, submit), { submits: 0, native: true });
  assert.equal(sent, 0);
  assert.deepEqual(press("long", { metaKey: true }, submit), {
    submits: 0,
    native: false,
  });
  assert.equal(sent, 1);
});

test("Enter that ends a composition never submits", () => {
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    assert.deepEqual(press("line", composing), { submits: 0, native: false });
    assert.deepEqual(press("sentence", composing), {
      submits: 0,
      native: true,
    });
    for (const key of [{}, { metaKey: true }, { ctrlKey: true }])
      assert.deepEqual(press("long", { ...composing, ...key }), {
        submits: 0,
        native: true,
      });
  }
});

test("A held Enter submits once, and no other key submits", () => {
  for (const [kind, key] of [
    ["sentence", {}],
    ["long", { metaKey: true }],
  ] as const) {
    assert.deepEqual(press(kind, { ...key, repeat: true }), {
      submits: 0,
      native: false,
    });
    assert.deepEqual(press(kind, { ...key, key: "a" }), {
      submits: 0,
      native: true,
    });
  }
});

// A new text field fails one of the two lists below until it is put in one.
test("Every answer field takes the shared answer props and overrides none", () => {
  const answers = fields.filter(isAnswer);
  assert.deepEqual(
    answers.map((field) => field.id),
    [
      "App.tsx:StudentDraft textarea",
      "ExamDrills.tsx:AnswerControl input",
      "HomeworkExercises.tsx:Field textarea",
      "HomeworkExercises.tsx:Field input",
      "HomeworkExercises.tsx:TaskAnswer textarea",
      "LessonPlanHomework.tsx:AnswerForm input",
      "WritingPractice.tsx:Editor textarea",
      "written-answer.tsx:AnswerForm input",
    ],
  );
  for (const field of answers) {
    assert.equal(
      field.spreads.at(-1),
      "answerFieldProps",
      `${field.id} spreads nothing after the shared props`,
    );
    assert.deepEqual(
      guarded.filter((name) => field.attributes.has(name)),
      [],
      `${field.id} sets none of them itself`,
    );
    assert.equal(
      /kind: "line"/u.test(field.options),
      field.tag === "input",
      `${field.id} is a line exactly when it is an input`,
    );
  }
});

test("No other text field takes the shared answer props", () => {
  assert.deepEqual(
    fields.filter((field) => !isAnswer(field)).map((field) => field.id),
    [
      ...Array<string>(6).fill("App.tsx:CaptureForm input"),
      "App.tsx:Vocabulary input",
      "App.tsx:ReviewFeedback textarea",
      "App.tsx:HomeworkView input",
      "App.tsx:HomeworkView textarea",
      "App.tsx:Lessons textarea",
      "CancellationControls.tsx:CancelLesson textarea",
      "Connection.tsx:SignIn input",
      "Connection.tsx:SignIn input",
      "Connection.tsx:ForgotPassword input",
      "Connection.tsx:ResetPassword input",
      "Rescheduling.tsx:ProposalSharing input",
      "SharedSettings.tsx:SharedSettings input",
      "SharedSettings.tsx:SharedSettings input",
    ],
  );
});

test("Sign-in, reset and settings fields stay open to password managers", () => {
  const account = fields.filter((field) =>
    /^(?:Connection|SharedSettings)\.tsx:/u.test(field.id),
  );
  assert.deepEqual(
    account.map(({ id, attributes }) => [
      id,
      attributes.get("type"),
      attributes.get("autoComplete"),
    ]),
    [
      ["Connection.tsx:SignIn input", "email", "username"],
      [
        "Connection.tsx:SignIn input",
        "password",
        '{token ? "new-password" : "current-password"}',
      ],
      ["Connection.tsx:ForgotPassword input", "email", "email"],
      ["Connection.tsx:ResetPassword input", "password", "new-password"],
      ["SharedSettings.tsx:SharedSettings input", "email", undefined],
      ["SharedSettings.tsx:SharedSettings input", undefined, undefined],
    ],
  );
  for (const { id, attributes, spreads } of account) {
    assert.deepEqual(spreads, [], `${id} spreads no props`);
    for (const name of ["autoCorrect", "autoCapitalize", "spellCheck"])
      assert.equal(attributes.has(name), false, `${id} sets no ${name}`);
  }
});
