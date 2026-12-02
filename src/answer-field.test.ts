import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseSync } from "vite";
import { answerFieldProps } from "./answer-field.ts";

const guarded = ["autoCorrect", "autoCapitalize", "autoComplete", "spellCheck"];
// Inputs that take no typed text. `date` and `time` open a picker.
const untyped = new Set(["checkbox", "radio", "file", "date", "time"]);

type Field = {
  component: string;
  tag: string;
  attributes: Map<string, string>;
  spreads: string[];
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
      for (const attribute of value.attributes.filter(isNode)) {
        if (attribute.type === "JSXSpreadAttribute") {
          spreads.push(named(attribute.argument) ?? "");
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
        fields.push({ component: owner, tag, attributes, spreads });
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

test("The shared answer props render all four attributes as off", () => {
  for (const tag of ["input", "textarea"]) {
    const html = renderToStaticMarkup(
      createElement(tag, answerFieldProps),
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
      `${field.id} sets none of the four itself`,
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
