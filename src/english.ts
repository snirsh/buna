import { z } from "zod";

export type GlossProblem = "missing" | "hebrew" | "no-latin";

const hebrewScript = /[\u0590-\u05FF\uFB1D-\uFB4F]/u;
const latinLetter = /[A-Za-z]/;

/** Why `text` is not a usable English gloss, or null when it is. */
export function englishGlossProblem(text: string): GlossProblem | null {
  const value = text.trim();
  if (!value) return "missing";
  if (hebrewScript.test(value)) return "hebrew";
  if (!latinLetter.test(value)) return "no-latin";
  return null;
}

export const glossProblemCopy: Record<GlossProblem, string> = {
  missing: "Add the English meaning. Every word needs one.",
  hebrew: "The English meaning has Hebrew letters. Write it in English.",
  "no-latin": "The English meaning needs at least one English letter.",
};

export const englishGlossSchema = z
  .string()
  .trim()
  .superRefine((value, context) => {
    const problem = englishGlossProblem(value);
    if (problem)
      context.addIssue({ code: "custom", message: glossProblemCopy[problem] });
  });

const comparable = (text: string) =>
  text.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");

/** The English line to show under a meaning: null when empty or the same text. */
export function englishLine(word: {
  meaning: string;
  english: string;
}): string | null {
  const english = word.english.trim();
  if (!english || comparable(english) === comparable(word.meaning)) return null;
  return english;
}
