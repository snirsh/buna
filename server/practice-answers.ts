import { spawnSync } from "node:child_process";
import { relative, resolve, isAbsolute } from "node:path";
import { z } from "zod";
import { englishGlossProblem } from "../src/english.ts";
import { hebrewLetter, type AppState, type Word } from "../src/model.ts";
import {
  answerKeys,
  answerLanguages,
  foldAnswer,
  meaningAnswers,
  normalizeAnswer,
  type PracticeAliases,
} from "../src/practice.ts";

/** The private input of `scripts/add-practice-answers.ts`, keyed by word id. */
export const answerFillSchema = z.array(
  z.object({
    id: z.string().min(1),
    addHebrew: z.array(z.string()).default([]),
    addEnglish: z.array(z.string()).default([]),
  }),
);
export type AnswerFill = z.infer<typeof answerFillSchema>;

const limit = { entries: 50, length: 500 };
type Language = "he" | "en";
export type RejectedAnswer = {
  id: string;
  language: Language;
  text: string;
  reason: "language" | "length" | "limit";
};

const languageProblem = (language: Language, text: string) =>
  language === "he"
    ? !hebrewLetter.test(text)
    : englishGlossProblem(text) !== null;

/**
 * Adds the fill's answers to each live word's `alsoAccepted` by id. Never
 * edits or removes a stored value or any other field, skips ids that are not
 * in the workspace, and skips an answer the word already accepts (after
 * normalization), so a second run adds nothing.
 */
export function addPracticeAnswers(
  state: AppState,
  fill: AnswerFill,
  aliases: PracticeAliases,
) {
  const stored = new Map<string, Word>(
    state.words.map((word) => [word.id, word]),
  );
  const additions = new Map<string, Word["alsoAccepted"]>();
  const unmatched: string[] = [],
    rejected: RejectedAnswer[] = [];
  const add = { he: 0, en: 0 },
    alreadyPresent = { he: 0, en: 0 };
  let matched = 0;
  for (const entry of fill) {
    const word = stored.get(entry.id);
    if (!word) {
      unmatched.push(entry.id);
      continue;
    }
    matched++;
    const next = additions.get(word.id) ?? {
      he: [...word.alsoAccepted.he],
      en: [...word.alsoAccepted.en],
    };
    // Each alternative the word accepts exactly, as the matcher splits
    // them: a meaning "mother / mom" already accepts "mom". No typo match.
    const known = answerKeys(
      meaningAnswers({ ...word, alsoAccepted: next }, aliases),
    );
    for (const [language, texts] of [
      ["he", entry.addHebrew],
      ["en", entry.addEnglish],
    ] as const)
      for (const raw of texts) {
        const text = raw.trim();
        const reject = (reason: RejectedAnswer["reason"]) =>
          rejected.push({ id: entry.id, language, text, reason });
        if (languageProblem(language, text)) reject("language");
        else if (text.length > limit.length) reject("length");
        else if (known.has(foldAnswer(normalizeAnswer(text))))
          alreadyPresent[language]++;
        else if (next[language].length >= limit.entries) reject("limit");
        else {
          next[language].push(text);
          for (const key of answerKeys([text])) known.add(key);
          add[language]++;
        }
      }
    additions.set(word.id, next);
  }
  const words = state.words.map((word) => {
    const alsoAccepted = additions.get(word.id);
    return alsoAccepted &&
      (alsoAccepted.he.length > word.alsoAccepted.he.length ||
        alsoAccepted.en.length > word.alsoAccepted.en.length)
      ? { ...word, alsoAccepted }
      : word;
  });
  const lacking = (language: Language) =>
    words
      .filter((word) => !answerLanguages(word, aliases)[language])
      .map((word) => word.id);
  return {
    state: { ...state, words },
    matched,
    unmatched,
    add,
    alreadyPresent,
    rejected,
    lacking: { he: lacking("he"), en: lacking("en") },
  };
}

/**
 * Refuses a fill file inside the repository unless Git ignores it: the file
 * holds lesson vocabulary, which never belongs in the public repository.
 * When Git cannot answer (no git binary, or a checkout without .git), a path
 * inside the repository is refused too, since nothing proves it is ignored.
 */
export function requirePrivatePath(path: string, repository: string) {
  const inside = relative(resolve(repository), resolve(path));
  if (inside.startsWith("..") || isAbsolute(inside)) return;
  const { status } = spawnSync("git", ["check-ignore", "-q", "--", inside], {
    cwd: repository,
    stdio: "ignore",
  });
  if (status === 0) return;
  throw new Error(
    status === 1
      ? `${path} is inside the repository and not ignored by Git. Keep the answers file under data/ or outside the repository.`
      : `${path} is inside the repository, and Git could not confirm that it is ignored (git is missing or this is not a Git checkout). Keep the answers file outside the repository.`,
  );
}
