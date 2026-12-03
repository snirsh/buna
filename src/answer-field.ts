import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import type { Lang } from "./homework-v2.ts";

/**
 * How a box takes Enter. `line` is an input, whose form checks the answer on
 * Enter. `sentence` is a textarea for one answer, which Enter checks. `long` is
 * free writing: Enter starts a new line and Cmd/Ctrl+Enter submits.
 */
export type AnswerKind = "line" | "sentence" | "long";

type AnswerField = {
  /** The language of the expected answer, or null when it can be either. */
  lang: Lang | null;
  kind: AnswerKind;
  /** Submits a box that is in no form. */
  submit?: () => void;
};

const enterKeyHints = {
  line: "done",
  sentence: "done",
  long: "enter",
} as const satisfies Record<
  AnswerKind,
  TextareaHTMLAttributes<never>["enterKeyHint"]
>;

/** What the Enter handler needs from a React key event, without the DOM. */
type EnterKey = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  repeat: boolean;
  nativeEvent: { isComposing: boolean; keyCode: number };
  currentTarget: { form: { requestSubmit: () => void } | null };
  preventDefault: () => void;
};

/** Enter that confirms an input method's text. Safari sends key code 229 for it. */
const isComposing = ({ nativeEvent }: EnterKey) =>
  nativeEvent.isComposing || nativeEvent.keyCode === 229;

/**
 * What every box for a typed answer shares. The browser leaves the text as
 * typed: iOS Safari otherwise corrects, capitalizes and spell-checks it.
 * Sign-in, email and password fields stay without these, so password managers
 * keep working.
 */
export function answerFieldProps({ lang, kind, submit }: AnswerField) {
  return {
    autoCorrect: "off",
    autoCapitalize: "off",
    autoComplete: "off",
    spellCheck: false,
    dir: lang === null ? "auto" : lang === "he" ? "rtl" : "ltr",
    lang: lang ?? undefined,
    enterKeyHint: enterKeyHints[kind],
    onKeyDown: (event: EnterKey) => {
      if (event.key !== "Enter") return;
      if (isComposing(event)) {
        if (kind === "line") event.preventDefault();
        return;
      }
      if (kind === "line") return;
      if (kind === "long" && !event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      if (event.repeat) return;
      if (submit) submit();
      else event.currentTarget.form?.requestSubmit();
    },
  } as const satisfies InputHTMLAttributes<HTMLInputElement> &
    TextareaHTMLAttributes<HTMLTextAreaElement>;
}
