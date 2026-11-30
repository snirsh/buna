import { addDays, createWord, type Word } from "../src/model.ts";
import type { PracticeAliases } from "../src/practice.ts";

/**
 * The preview's disposable vocabulary. verify-practice-ui.mjs depends on the
 * seven due words and their order. verify-sentence-ui.mjs needs
 * server/practice-sentences.fixture.json to hold a sentence for each of them
 * and for luni, ploaia, bucătăria and uneori; astăzi is the one word without
 * a sentence. Every word has a Hebrew and an English answer for Type meaning.
 */
export function previewWords(today: string): Word[] {
  const practiceWords = (
    [
      // Sections are subject headings of the doc tab "חוברת מתכללת".
      ["mamă", "mother", "family breakfast", "תיאור אנשים ומקומות", []],
      ["pisică", "cat", "", "הבית שלי: חדרים ורהיטים", ["חתול"]],
      ["a avea", "to have", "", "שגרה יומיומית ופעלים", ["שיש"]],
      ["frate", "brother", "", "תיאור אנשים ומקומות", ["אח"]],
      ["fată", "daughter", "", "תיאור אנשים ומקומות", ["בת"]],
      ["tată", "father", "", "תיאור אנשים ומקומות", ["אבא"]],
      [
        "bunic",
        "grandfather",
        "a favourite story",
        "תיאור אנשים ומקומות",
        ["סבא"],
      ],
    ] as const
  ).map(([romanian, meaning, connection, section, he]) =>
    createWord({
      romanian,
      meaning,
      english: meaning,
      connection,
      section,
      example: "Familia mea.",
      alsoAccepted: {
        he: [...he],
        en: romanian === "bunic" ? ["grandpa"] : [],
      },
    }),
  );
  // Self-added words that are not due yet, so today's round is unchanged:
  // five in booklet sections and two without a section (shown as Unsorted).
  // verify-english-ui.mjs needs "a alerga" (a Hebrew meaning with an English
  // gloss) and "a citi" (saved before glosses existed, so it has none).
  const laterWords = (
    [
      ["luni", "Monday", "Monday", "ימים, חודשים ושעות", ["יום שני"], []],
      [
        "ploaia",
        "the rain",
        "the rain",
        "מזג האוויר ועונות השנה",
        ["הגשם"],
        [],
      ],
      [
        "bucătăria",
        "the kitchen",
        "the kitchen",
        "הבית שלי: חדרים ורהיטים",
        ["המטבח"],
        [],
      ],
      ["uneori", "sometimes", "sometimes", null, ["לפעמים"], []],
      ["astăzi", "today", "today", null, ["היום"], []],
      ["a alerga", "לרוץ", "to run", "שגרה יומיומית ופעלים", [], []],
      ["a citi", "לקרוא", "", "שגרה יומיומית ופעלים", [], ["to read"]],
    ] as const
  ).map(([romanian, meaning, english, section, he, en]) => ({
    ...createWord({
      romanian,
      meaning,
      english: english || "to read",
      connection: "",
      example: "",
      section,
      alsoAccepted: { he: [...he], en: [...en] },
    }),
    english,
    due: addDays(today, 3),
  }));
  return [...practiceWords, ...laterWords];
}

/** The preview's private aliases: the first word's Hebrew and nicknames. */
export function previewAliases(words: readonly Word[]): PracticeAliases {
  const mother = words[0]!;
  return {
    [mother.id]: {
      romanian: mother.romanian,
      meaning: mother.meaning,
      answers: ["אמא", "mom", "mum"],
    },
  };
}
