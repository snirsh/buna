import type { Word } from "./model.ts";

/** Display label for words that have no section yet. */
export const UNSORTED = "Unsorted";

/**
 * The subject headings of the Google Doc tab "חוברת מתכללת", in doc order.
 * The stored section value is the Hebrew heading; `en` is a display label.
 */
export const BOOKLET_SECTIONS: readonly { he: string; en: string }[] = [
  { he: "מדינות ולאומים", en: "Countries & nationalities" },
  { he: "ימים, חודשים ושעות", en: "Days, months & time" },
  {
    he: "אוכל, שתייה והזמנות במסעדה",
    en: "Food, drink & ordering at a restaurant",
  },
  {
    he: "קניות, מחירים, צבעים ובגדים",
    en: "Shopping, prices, colors & clothes",
  },
  { he: "שגרה יומיומית ופעלים", en: "Daily routine & verbs" },
  { he: "תיאור אנשים ומקומות", en: "Describing people & places" },
  {
    he: "התמצאות בעיר, תחבורה והנחיות",
    en: "Getting around town, transport & directions",
  },
  { he: "הבית שלי: חדרים ורהיטים", en: "My home: rooms & furniture" },
  { he: "מזג האוויר ועונות השנה", en: "Weather & seasons" },
  { he: "זמן פנוי ותחביבים", en: "Free time & hobbies" },
  { he: "הגוף והבריאות: אצל הרופא", en: "Body & health: at the doctor" },
  { he: "תוכניות לעתיד", en: "Future plans" },
  { he: "מה עשית אתמול? זמן עבר", en: "What did you do yesterday? Past tense" },
  { he: "נסיעות: שדה התעופה והמלון", en: "Travel: airport & hotel" },
  { he: "חזרה מסכמת ומבחן עצמי לרמת A1", en: "Final review & A1 self-test" },
];

/**
 * Ends a section name with a left-to-right mark (U+200E) for native <option>
 * text, which cannot hold markup. A Hebrew name keeps its own direction and
 * the English count after it stays in order, while the option still starts
 * with the name so keyboard type-ahead keeps working.
 */
export const optionName = (label: string) => `${label}\u200E`;

const bookletRank = (label: string) =>
  BOOKLET_SECTIONS.findIndex((item) => item.he === label);

/** English label of a booklet section; undefined for any other label. */
export function bookletEnglish(section: string | null | undefined) {
  return BOOKLET_SECTIONS.find((item) => item.he === section)?.en;
}

/** Booklet headings first, then the given existing sections, without repeats. */
export function sectionSuggestions(existing: readonly string[]) {
  return [
    ...new Set([...BOOKLET_SECTIONS.map((item) => item.he), ...existing]),
  ];
}

export type SectionSummary = {
  /** Display label; `UNSORTED` for words without a section. */
  label: string;
  /** Value stored on words, `null` for Unsorted. */
  section: string | null;
  count: number;
  due: number;
};

export function sectionOf(word: Pick<Word, "section">): string {
  return word.section ?? UNSORTED;
}

/**
 * Turns free text from a form into a stored section value. Blank text and the
 * reserved Unsorted label both mean "no section".
 */
export function normalizeSection(value: string | null | undefined) {
  const label = (value ?? "").normalize("NFC").trim().replace(/\s+/gu, " ");
  if (!label || label.toLocaleLowerCase() === UNSORTED.toLocaleLowerCase())
    return null;
  // The schema caps 40 UTF-16 units; never leave half a surrogate pair.
  return label
    .slice(0, 40)
    .replace(/[\uD800-\uDBFF]$/u, "")
    .trim();
}

/**
 * Booklet sections in booklet order, then other sections in the order they
 * first appear in the vocabulary, with Unsorted last. Only sections that hold at least one word are listed.
 */
export function listSections(
  words: readonly Word[],
  today: string,
): SectionSummary[] {
  const sections = new Map<string, SectionSummary>();
  let unsorted: SectionSummary | null = null;
  for (const word of words) {
    let summary: SectionSummary;
    if (word.section === null || word.section === UNSORTED) {
      unsorted ??= { label: UNSORTED, section: null, count: 0, due: 0 };
      summary = unsorted;
    } else {
      summary = sections.get(word.section) ?? {
        label: word.section,
        section: word.section,
        count: 0,
        due: 0,
      };
      sections.set(word.section, summary);
    }
    summary.count++;
    if (word.due <= today) summary.due++;
  }
  const listed = [...sections.values()];
  const ordered = [
    ...listed
      .filter((item) => bookletRank(item.label) >= 0)
      .sort((a, b) => bookletRank(a.label) - bookletRank(b.label)),
    ...listed.filter((item) => bookletRank(item.label) < 0),
  ];
  return unsorted ? [...ordered, unsorted] : ordered;
}

/** `label === null` selects every word; `UNSORTED` selects words without one. */
export function wordsInSection<T extends Pick<Word, "section">>(
  words: readonly T[],
  label: string | null,
): T[] {
  if (label === null) return [...words];
  return words.filter((word) => sectionOf(word) === label);
}
