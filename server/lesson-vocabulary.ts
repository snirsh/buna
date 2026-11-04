import { z } from "zod";
import {
  createWord,
  todayInIsrael,
  type AppState,
  type Word,
} from "../src/model.ts";

export const lessonVocabularyInput = z
  .object({
    documentId: z.string().min(1),
    revisionId: z.string().min(1),
    title: z.string().min(1),
    retrievedAt: z.iso.datetime(),
    meetings: z
      .array(
        z.object({
          tabId: z.string().min(1),
          title: z.string().regex(/^מפגש\s+\d+/u),
          date: z.iso
            .date()
            .refine(
              (date) => date <= todayInIsrael(),
              "Future meeting notes cannot enter the current study list.",
            ),
          paragraphs: z.array(z.string()),
        }),
      )
      .min(1),
    words: z
      .array(
        z.object({
          romanian: z.string().trim().min(1),
          meaning: z.string().trim().min(1),
          example: z.string(),
          acceptedAnswers: z
            .array(z.string().min(1).max(500))
            .max(50)
            .default([]),
          tabId: z.string(),
          paragraph: z.number().int().nonnegative(),
        }),
      )
      .min(1),
  })
  .superRefine((input, context) => {
    if (
      new Set(input.meetings.map((meeting) => meeting.tabId)).size !==
      input.meetings.length
    )
      context.addIssue({
        code: "custom",
        message: "Meeting tab IDs must be unique.",
      });
    for (const [index, word] of input.words.entries()) {
      const meeting = input.meetings.find(
        (meeting) => meeting.tabId === word.tabId,
      );
      if (!meeting || !meeting.paragraphs[word.paragraph]?.trim())
        context.addIssue({
          code: "custom",
          path: ["words", index],
          message:
            "Each word needs an existing meeting paragraph as its source.",
        });
    }
  });

function wordKey(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("ro")
    .replaceAll("ş", "ș")
    .replaceAll("ţ", "ț")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/\s*\/\s*/gu, " / ")
    .replace(/[.!?…]+$/u, "");
}

export function mergeLessonVocabulary(
  state: AppState,
  input: z.infer<typeof lessonVocabularyInput>,
) {
  const words = [...state.words];
  const known = new Map<string, Word>(
    words.map((word) => [wordKey(word.romanian), word]),
  );
  let added = 0;
  const sources = input.words.map((candidate) => {
    const key = wordKey(candidate.romanian);
    let word = known.get(key);
    if (!word) {
      word = {
        ...createWord({ ...candidate, connection: "" }),
        source: "lesson",
      };
      words.push(word);
      known.set(key, word);
      added++;
    }
    return {
      wordId: word.id,
      romanian: word.romanian,
      tabId: candidate.tabId,
      paragraph: candidate.paragraph,
    };
  });
  return {
    state: { ...state, words },
    added,
    matched: input.words.length - added,
    sources,
  };
}
