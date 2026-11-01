import { type AppState } from "../src/model.ts";
import { ApiError, type Actor } from "./store.ts";
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
function requirePolicy(ok: boolean) {
  if (!ok)
    throw new ApiError(403, "This change is not permitted for your account.");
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
      else if (old.romanian !== word.romanian || old.meaning !== word.meaning)
        requirePolicy(!word.reviewedByTeacher);
      else requirePolicy(old.reviewedByTeacher === word.reviewedByTeacher);
    }
    requirePolicy(previous.homework.length === next.homework.length);
    for (const task of next.homework) {
      const old = previous.homework.find((x) => x.id === task.id);
      requirePolicy(!!old);
      if (!old) continue;
      requirePolicy(same({ ...old, work: null }, { ...task, work: null }));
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
        continue;
      }
      if (task.work.kind === "reviewed") {
        requirePolicy(
          old.work.kind === "submitted" || old.work.kind === "reviewed",
        );
        if (old.work.kind !== "todo")
          requirePolicy(task.work.text === old.work.text);
      } else requirePolicy(same(task.work, old.work));
    }
  }
}
