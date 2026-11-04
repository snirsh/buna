import { z } from "zod";
import { todayInIsrael, type Word } from "./model.ts";

export const practiceResultSchema = z.object({
  verdict: z.enum(["correct", "close", "incorrect"]),
  expected: z.string(),
});
export type PracticeResult = z.infer<typeof practiceResultSchema>;
export const practiceAliasesSchema = z.record(
  z.string(),
  z.object({
    romanian: z.string(),
    meaning: z.string(),
    answers: z.array(z.string().min(1).max(500)).max(50),
  }),
);

function normalize(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("ro")
    .replaceAll("ş", "ș")
    .replaceAll("ţ", "ț")
    .replace(/[\u0591-\u05c7]/gu, "")
    .replace(/[’‘]/gu, "'")
    .replace(/\bi'm\b/gu, "i am")
    .replace(/\byou're\b/gu, "you are")
    .replace(/\bwe're\b/gu, "we are")
    .replace(/\bthey're\b/gu, "they are")
    .replace(/\bhe's\b/gu, "he is")
    .replace(/\bshe's\b/gu, "she is")
    .replace(/[.,!?;:…"״]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^(?:it is |it's )?(?:a |an |the )/u, "")
    .replace(/^to /u, "");
}

function alternatives(expected: string) {
  const values = [expected, expected.replace(/\([^)]*\)/gu, "")];
  return values
    .flatMap((value) =>
      value.split(/[;\n]/u).flatMap((part) => {
        const options = part.split("/").map((option) => option.trim());
        // "he / she has" shares the final verb, unlike "sister / sisters".
        const last = options.at(-1) ?? "";
        const shared =
          /^(?:i|he|she|it|we|you|they|el|ea|ei|ele)\s+(.+)$/iu.exec(last)?.[1];
        return [
          part,
          ...options.map((option) =>
            shared &&
            /^(?:i|he|she|it|we|you|they|el|ea|ei|ele)$/iu.test(option)
              ? `${option} ${shared}`
              : option,
          ),
        ];
      }),
    )
    .map(normalize)
    .filter(Boolean);
}

function nearSpelling(answer: string, expected: string) {
  if (
    answer.length < 5 ||
    expected.length < 5 ||
    answer.split(" ").length !== expected.split(" ").length
  )
    return false;
  if (Math.abs(answer.length - expected.length) > 1) return false;
  for (
    let index = 0;
    index < Math.max(answer.length, expected.length);
    index++
  ) {
    if (answer[index] === expected[index]) continue;
    return (
      answer.slice(index + 1) === expected.slice(index + 1) ||
      answer.slice(index + 1) === expected.slice(index) ||
      answer.slice(index) === expected.slice(index + 1) ||
      (answer[index] === expected[index + 1] &&
        answer[index + 1] === expected[index] &&
        answer.slice(index + 2) === expected.slice(index + 2))
    );
  }
  return false;
}

export function checkPracticeAnswer({
  answer,
  expected,
  accepted = [],
  romanian = false,
}: {
  answer: string;
  expected: string;
  accepted?: string[];
  romanian?: boolean;
}): PracticeResult {
  const value = normalize(answer);
  const choices = [
    ...alternatives(expected),
    ...accepted.flatMap(alternatives),
  ];
  if (value && choices.includes(value)) return { verdict: "correct", expected };
  const withoutAccents = (text: string) =>
    text.normalize("NFD").replace(/\p{M}/gu, "");
  if (
    value &&
    choices.some(
      (choice) =>
        (romanian && withoutAccents(value) === withoutAccents(choice)) ||
        nearSpelling(value, choice),
    )
  )
    return { verdict: "close", expected };
  return { verdict: "incorrect", expected };
}

export function buildPracticeQueue({
  words,
  today = todayInIsrael(),
  random = Math.random,
}: {
  words: readonly Word[];
  today?: string;
  random?: () => number;
}): Word[] {
  const queue: Word[] = [];
  for (const word of words) {
    if (word.due <= today)
      queue.splice(Math.floor(random() * (queue.length + 1)), 0, word);
  }
  return queue;
}
