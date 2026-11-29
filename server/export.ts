import { createHash, timingSafeEqual } from "node:crypto";
import type { AppState } from "../src/model.ts";
import { practiceAliasesSchema } from "../src/practice.ts";

// Allow-list: only these word fields ever leave the server through the export.
// New fields added to the word schema stay private until listed here.
const exportedWordFields = [
  "id",
  "romanian",
  "meaning",
  "english",
  "example",
  "connection",
  "source",
  "reviewedByTeacher",
  "stage",
  "due",
  "successes",
  "alsoAccepted",
] as const;

// `savedAliases` is the raw practice-accepted-answers value. Entries apply only
// while they still match the word's current text, as in the practice check.
export function exportWords(
  state: AppState,
  revision: number,
  savedAliases: string | null = null,
) {
  let aliases: ReturnType<typeof practiceAliasesSchema.parse> = {};
  try {
    if (savedAliases)
      aliases = practiceAliasesSchema.parse(JSON.parse(savedAliases));
  } catch {
    aliases = {};
  }
  const words = state.words.map((word) => {
    const entry = aliases[word.id];
    return {
      ...Object.fromEntries(exportedWordFields.map((key) => [key, word[key]])),
      acceptedAnswers:
        entry?.romanian === word.romanian && entry.meaning === word.meaning
          ? [...entry.answers]
          : [],
    };
  });
  return { revision, count: words.length, words };
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

// Compares fixed-length hashes so neither length nor content leaks via timing.
export function bearerMatches(
  header: string | undefined,
  expected: string | null | undefined,
) {
  if (!expected) return false;
  const match = /^Bearer (\S+)$/.exec(header ?? "");
  return !!match && timingSafeEqual(sha256(match[1] ?? ""), sha256(expected));
}
