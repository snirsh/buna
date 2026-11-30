import { englishGlossProblem, glossProblemCopy } from "../src/english.ts";
import {
  sameWordText,
  type AppState,
  type Homework,
  type Word,
} from "../src/model.ts";
import {
  isStudentWritingSubmission,
  rubricComplete,
  sameWritingMeta,
} from "../src/writing.ts";
import { ApiError, type Actor } from "./store.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const preservedWordFields = ["section", "english", "alsoAccepted"] as const;

/**
 * A browser still running an older bundle drops word keys it does not know,
 * and its next save would clear them on every word. For each incoming word
 * with no own key for one of these fields, keep the stored value. An explicit
 * value from a current client (`null`, `""`, text or a list) is respected. A
 * stored English meaning belongs to the stored text, so a re-worded word loses
 * it and the gloss gate asks for a new one. The other accepted answers are
 * synonyms of the meaning and stay with the word through a re-wording.
 */
export function preserveStoredWordFields(
  rawWords: unknown,
  currentWords: readonly Word[],
): unknown {
  if (!Array.isArray(rawWords)) return rawWords;
  const stored = new Map<string, Word>(
    currentWords.map((word) => [word.id, word]),
  );
  return rawWords.map((word) => {
    if (!isRecord(word) || typeof word.id !== "string") return word;
    const old = stored.get(word.id);
    if (!old) return word;
    const reworded =
      word.romanian !== old.romanian || word.meaning !== old.meaning;
    const kept = preservedWordFields.filter(
      (key) =>
        !Object.hasOwn(word, key) &&
        old[key] &&
        !(key === "english" && reworded),
    );
    return kept.length
      ? { ...word, ...Object.fromEntries(kept.map((key) => [key, old[key]])) }
      : word;
  });
}

/** Applies `preserveStoredWordFields` to a `{ state: { words } }` body. */
export function preserveStoredWordFieldsInBody(
  raw: unknown,
  currentWords: readonly Word[],
): unknown {
  if (!isRecord(raw) || !isRecord(raw.state)) return raw;
  return {
    ...raw,
    state: {
      ...raw.state,
      words: preserveStoredWordFields(raw.state.words, currentWords),
    },
  };
}

/**
 * An older bundle does not send `writing`. Keep the stored rubric so a draft
 * save cannot wipe a submission's marks. An explicit `writing` value is kept.
 */
export function preserveStoredWriting(
  rawHomework: unknown,
  current: readonly Homework[],
): unknown {
  if (!Array.isArray(rawHomework)) return rawHomework;
  const stored = new Map<string, Homework>(
    current.map((task) => [task.id, task]),
  );
  return rawHomework.map((task) => {
    if (!isRecord(task) || typeof task.id !== "string") return task;
    const old = stored.get(task.id);
    if (!old?.writing || Object.hasOwn(task, "writing")) return task;
    return { ...task, writing: old.writing };
  });
}

/** Keeps stored word glosses and writing rubrics the incoming body omitted. */
export function preserveStoredLearningFields(
  raw: unknown,
  current: { words: readonly Word[]; homework: readonly Homework[] },
): unknown {
  const withWords = preserveStoredWordFieldsInBody(raw, current.words);
  if (!isRecord(withWords) || !isRecord(withWords.state)) return withWords;
  return {
    ...withWords,
    state: {
      ...withWords.state,
      homework: preserveStoredWriting(
        withWords.state.homework,
        current.homework,
      ),
    },
  };
}

/**
 * Refuses a save that adds a word, or changes a word's Romanian, meaning or
 * English, without a usable English meaning. Words the save leaves as they
 * were are not judged, so words stored before glosses existed never block an
 * unrelated save such as a rating or a teacher's check.
 */
export function requireEnglishGlosses(
  previous: readonly Word[],
  next: readonly Word[],
) {
  const stored = new Map(previous.map((word) => [word.id, word]));
  for (const word of next) {
    const old = stored.get(word.id);
    const problem =
      !old || !sameWordText(old, word)
        ? englishGlossProblem(word.english)
        : null;
    if (problem)
      throw new ApiError(
        400,
        problem === "missing"
          ? `“${word.romanian}” needs an English meaning. Reload Bună, add it in the word form and save again.`
          : `“${word.romanian}” was not saved. ${glossProblemCopy[problem]}`,
      );
  }
}

/** Refuses an import whose new words lack a usable English meaning. */
export function requireEnglishOnImport(
  stored: readonly Word[],
  imported: readonly Word[],
) {
  const known = new Set(stored.map((word) => word.id));
  for (const word of imported) {
    const problem = known.has(word.id)
      ? null
      : englishGlossProblem(word.english);
    if (problem)
      throw new ApiError(
        400,
        problem === "missing"
          ? `Import stopped. “${word.romanian}” has no English meaning. Add an "english" value to each new word in the file.`
          : `Import stopped. “${word.romanian}” was not imported. ${glossProblemCopy[problem]}`,
      );
  }
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
function requirePolicy(ok: boolean) {
  if (!ok)
    throw new ApiError(403, "This change is not permitted for your account.");
}
function requireStableWritingLabels(old: Homework, task: Homework) {
  requirePolicy(task.instructions === old.instructions);
  requirePolicy(task.title === old.title);
  requirePolicy(task.minutes === old.minutes);
  requirePolicy(task.lessonTitle === old.lessonTitle);
}
export function authorizeSave(
  actor: Actor,
  previous: AppState,
  next: AppState,
) {
  for (const list of [next.words, next.homework, next.lessons])
    requirePolicy(new Set(list.map((x) => x.id)).size === list.length);
  requirePolicy(
    same(
      previous.lessons.map(({ notes, ...x }) => x),
      next.lessons.map(({ notes, ...x }) => x),
    ),
  );
  const oldWords = new Map(previous.words.map((x) => [x.id, x]));
  if (actor.role === "student") {
    for (const word of next.words) {
      const old = oldWords.get(word.id);
      if (!old) requirePolicy(!word.reviewedByTeacher);
      else if (!sameWordText(old, word)) requirePolicy(!word.reviewedByTeacher);
      else requirePolicy(old.reviewedByTeacher === word.reviewedByTeacher);
    }
    requirePolicy(
      previous.homework.every((task) =>
        next.homework.some((item) => item.id === task.id),
      ),
    );
    for (const task of next.homework) {
      const old = previous.homework.find((x) => x.id === task.id);
      if (!old) {
        requirePolicy(isStudentWritingSubmission(task));
        continue;
      }
      requirePolicy(same({ ...old, work: null }, { ...task, work: null }));
      if (old.writing) {
        requirePolicy(same(task.work, old.work));
        continue;
      }
      requirePolicy(task.work.kind !== "reviewed" || same(task.work, old.work));
      if (old.work.kind === "reviewed")
        requirePolicy(same(task.work, old.work));
    }
  } else {
    requirePolicy(next.reviewCount === previous.reviewCount);
    for (const word of next.words) {
      const old = oldWords.get(word.id);
      if (old)
        requirePolicy(
          same(
            [old.stage, old.due, old.successes],
            [word.stage, word.due, word.successes],
          ),
        );
      else requirePolicy(word.stage === "new" && word.successes === 0);
    }
    for (const task of next.homework) {
      const old = previous.homework.find((x) => x.id === task.id);
      if (!old) {
        requirePolicy(task.work.kind === "todo" && task.work.draft === "");
        requirePolicy(task.writing === undefined);
        continue;
      }
      if (task.work.kind === "reviewed") {
        requirePolicy(
          old.work.kind === "submitted" || old.work.kind === "reviewed",
        );
        if (old.work.kind !== "todo")
          requirePolicy(task.work.text === old.work.text);
        requirePolicy(sameWritingMeta(old.writing, task.writing));
        if (old.writing) requireStableWritingLabels(old, task);
        if (task.writing) {
          requirePolicy(rubricComplete(task.writing.scores));
          requirePolicy(task.work.feedback.trim().length > 0);
        }
      } else {
        requirePolicy(same(task.work, old.work));
        requirePolicy(same(old.writing, task.writing));
        if (old.writing) requireStableWritingLabels(old, task);
      }
    }
  }
}
