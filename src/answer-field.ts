import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";

/**
 * Keeps the browser from rewriting a typed answer. iOS Safari otherwise
 * corrects, capitalizes and spell-checks it. Sign-in, email and password
 * fields stay without these, so password managers keep working.
 */
export const answerFieldProps = {
  autoCorrect: "off",
  autoCapitalize: "off",
  autoComplete: "off",
  spellCheck: false,
} as const satisfies InputHTMLAttributes<HTMLInputElement> &
  TextareaHTMLAttributes<HTMLTextAreaElement>;
