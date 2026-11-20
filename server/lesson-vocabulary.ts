import { z } from "zod";
import {
  createWord,
  sectionLabelSchema,
  todayInIsrael,
  type AppState,
  type Word,
} from "../src/model.ts";
import { UNSORTED } from "../src/sections.ts";

const sectionLabel = sectionLabelSchema.refine(
  (label) => label.toLocaleLowerCase() !== UNSORTED.toLocaleLowerCase(),
  `"${UNSORTED}" is shown for words without a section; leave the section out instead.`,
);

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
          section: sectionLabel.optional(),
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
          section: sectionLabel.optional(),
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

export function wordKey(value: string) {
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
  const position = new Map<string, number>(
    words.map((word, index) => [wordKey(word.romanian), index]),
  );
  const meetingSections = new Map(
    input.meetings.map((meeting) => [meeting.tabId, meeting.section]),
  );
  let added = 0;
  let sectioned = 0;
  const sources = input.words.map((candidate) => {
    const key = wordKey(candidate.romanian);
    const section =
      candidate.section ?? meetingSections.get(candidate.tabId) ?? null;
    let index = position.get(key);
    if (index === undefined) {
      index =
        words.push({
          ...createWord({ ...candidate, connection: "", section }),
          source: "lesson",
        }) - 1;
      position.set(key, index);
      added++;
    } else if (section && words[index]!.section === null) {
      // Fill an empty section only; a section chosen by hand always wins.
      words[index] = { ...words[index]!, section };
      sectioned++;
    }
    const word = words[index]!;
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
    sectioned,
    matched: input.words.length - added,
    sources,
  };
}

/** Private input for `scripts/assign-word-sections.ts`. */
const sectionAssignmentShape = z.object({
  documentId: z.string().min(1).optional(),
  tabs: z.record(z.string().min(1), sectionLabel).default({}),
  words: z.record(z.string().min(1), sectionLabel).default({}),
  /** Booklet shape: the sections, in order. `note`, `count`, `plan` are ignored. */
  sections: z
    .array(
      z.object({
        he: sectionLabel,
        en: z.string(),
        order: z.number(),
      }),
    )
    .optional(),
  /** Booklet shape: per-word Hebrew headings; wins over the English `words`. */
  words_he: z.record(z.string().min(1), sectionLabel).optional(),
});

/**
 * Accepts `{documentId?, tabs, words}` or the booklet shape
 * `{sections, words, words_he}`, where `words_he` replaces `words` (whose
 * English labels may exceed the section limit and are never read).
 */
export const sectionAssignmentInput = z
  .preprocess((raw) => {
    if (raw && typeof raw === "object" && "words_he" in raw) {
      const { words: _english, ...rest } = raw as Record<string, unknown>;
      return rest;
    }
    return raw;
  }, sectionAssignmentShape)
  .refine(
    (input) => !Object.keys(input.tabs).length || input.documentId,
    "Tab sections need the documentId whose vocabulary source names the tabs.",
  )
  .refine((input) => {
    if (!input.sections || !input.words_he) return true;
    const known = new Set(input.sections.map((section) => section.he));
    return Object.values(input.words_he).every((label) => known.has(label));
  }, "Every words_he label must be one of the listed sections.")
  .transform(({ words_he, words, ...input }) => ({
    ...input,
    words: words_he ?? words,
  }));
export type SectionAssignmentInput = z.infer<typeof sectionAssignmentInput>;

/** The parts of `lesson-vocabulary-source:<documentId>` this reads. */
export const vocabularyLedger = z.object({
  meetings: z.array(
    z.object({ tabId: z.string().min(1), date: z.iso.date() }),
  ),
  sources: z.array(
    z.object({ wordId: z.string().min(1), tabId: z.string().min(1) }),
  ),
});
export type VocabularyLedger = z.infer<typeof vocabularyLedger>;

/**
 * Gives Unsorted words a section, without touching anything else:
 * 1. a per-word override keyed by `wordKey(romanian)`;
 * 2. else the section of the earliest meeting the word came from (ties keep
 *    the ledger's meeting order);
 * 3. else the word stays Unsorted.
 * Words that already have a section are never changed.
 */
export function assignSections(
  state: AppState,
  ledger: VocabularyLedger | null,
  input: SectionAssignmentInput,
) {
  const overrides = new Map(
    Object.entries(input.words).map(([key, label]) => [wordKey(key), label]),
  );
  const meetingOrder = new Map(
    (ledger?.meetings ?? []).map((meeting, index) => [
      meeting.tabId,
      { date: meeting.date, index },
    ]),
  );
  const earliestTab = new Map<string, string>();
  for (const source of ledger?.sources ?? []) {
    const meeting = meetingOrder.get(source.tabId);
    if (!meeting) continue;
    const current = earliestTab.get(source.wordId);
    const best = current ? meetingOrder.get(current)! : null;
    if (
      !best ||
      meeting.date < best.date ||
      (meeting.date === best.date && meeting.index < best.index)
    )
      earliestTab.set(source.wordId, source.tabId);
  }
  let assigned = 0;
  let alreadySet = 0;
  let unsorted = 0;
  const bySection: Record<string, number> = {};
  const words = state.words.map((word): Word => {
    if (word.section !== null) {
      alreadySet++;
      return word;
    }
    const tab = earliestTab.get(word.id);
    const section =
      overrides.get(wordKey(word.romanian)) ??
      (tab ? input.tabs[tab] : undefined) ??
      null;
    if (!section) {
      unsorted++;
      return word;
    }
    assigned++;
    bySection[section] = (bySection[section] ?? 0) + 1;
    return { ...word, section };
  });
  return {
    state: { ...state, words },
    assigned,
    alreadySet,
    unsorted,
    bySection,
  };
}
