import { createHash } from "node:crypto";
import type {
  HomeworkContent,
  HomeworkItem,
  HomeworkKey,
  HomeworkPlan,
} from "../src/lesson-homework.ts";

/** Whitespace and Unicode form do not change an item's id. */
export function normalizeHomeworkBody(body: string): string {
  return body.normalize("NFC").replace(/\s+/gu, " ").trim();
}

/** `hw:{planKey}:{first 10 hex of sha256(normalized body)}`, without a suffix. */
export function homeworkItemBaseId(planKey: string, body: string): string {
  const hash = createHash("sha256")
    .update(normalizeHomeworkBody(body))
    .digest("hex")
    .slice(0, 10);
  return `hw:${planKey}:${hash}`;
}

/**
 * Ids for one plan's bodies, in order. A repeated body gets `-2`, `-3`, ...
 * so an item added later never changes the ids of the items before it.
 */
export function homeworkItemIds(
  planKey: string,
  bodies: readonly string[],
): string[] {
  const seen = new Map<string, number>();
  return bodies.map((body) => {
    const base = homeworkItemBaseId(planKey, body);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
  });
}

/** Items whose id does not come from their own body. Their ids, in file order. */
export function mismatchedItemIds(items: readonly HomeworkItem[]): string[] {
  return items
    .filter(
      (item) =>
        item.id.replace(/-\d+$/, "") !==
        homeworkItemBaseId(item.planKey, item.body),
    )
    .map((item) => item.id);
}

const planIdentity = (plan: HomeworkPlan) =>
  JSON.stringify([
    plan.title,
    plan.matchers.titleContains,
    plan.matchers.titleRegex,
    plan.matchers.lessonDates,
    plan.source,
  ]);
/** Position is an ordering hint, not identity: see `moved`. */
const itemIdentity = (item: HomeworkItem) =>
  JSON.stringify([
    item.planKey,
    normalizeHomeworkBody(item.body),
    item.style,
    item.groupLabel,
    item.source,
  ]);

export type HomeworkImportReport = {
  plans: { inFile: number; insert: number; unchanged: number };
  items: {
    inFile: number;
    insert: number;
    unchanged: number;
    /** Same content, different position. The stored position is kept. */
    moved: string[];
  };
  /** Ids (plan `key@revision` or item id) stored with different content. Any entry refuses the run. */
  conflicts: string[];
};

/** How an insert-only import of `content` would change `stored`. Pure. */
export function compareHomeworkContent(
  stored: { plans: readonly HomeworkPlan[]; items: readonly HomeworkItem[] },
  content: HomeworkContent,
): HomeworkImportReport {
  const conflicts: string[] = [];
  const storedPlans = new Map(
    stored.plans.map((plan) => [`${plan.planKey}@${plan.revision}`, plan]),
  );
  let planInsert = 0;
  let planUnchanged = 0;
  for (const plan of content.plans) {
    const key = `${plan.planKey}@${plan.revision}`;
    const old = storedPlans.get(key);
    if (!old) planInsert += 1;
    else if (planIdentity(old) === planIdentity(plan)) planUnchanged += 1;
    else conflicts.push(key);
  }
  const storedItems = new Map(stored.items.map((item) => [item.id, item]));
  let itemInsert = 0;
  let itemUnchanged = 0;
  const moved: string[] = [];
  for (const item of content.items) {
    const old = storedItems.get(item.id);
    if (!old) itemInsert += 1;
    else if (itemIdentity(old) !== itemIdentity(item)) conflicts.push(item.id);
    else {
      itemUnchanged += 1;
      if (old.position !== item.position) moved.push(item.id);
    }
  }
  return {
    plans: {
      inFile: content.plans.length,
      insert: planInsert,
      unchanged: planUnchanged,
    },
    items: {
      inFile: content.items.length,
      insert: itemInsert,
      unchanged: itemUnchanged,
      moved: moved.sort(),
    },
    conflicts: conflicts.sort(),
  };
}

export type HomeworkKeysReport = {
  inFile: number;
  insert: number;
  unchanged: number;
  /** Item ids stored with different answers. Any entry refuses the run. */
  conflicts: string[];
  /** Item ids that are not in lesson_homework. Any entry refuses the run. */
  unknownItems: string[];
};

/**
 * How an insert-only import of `keys` would change the stored keys. A key's
 * identity is its answers array exactly, order included, so reordering a
 * stored key's answers is a conflict. Pure.
 */
export function compareHomeworkKeys(
  stored: ReadonlyMap<string, readonly string[]>,
  catalogIds: ReadonlySet<string>,
  keys: readonly HomeworkKey[],
): HomeworkKeysReport {
  const report: HomeworkKeysReport = {
    inFile: keys.length,
    insert: 0,
    unchanged: 0,
    conflicts: [],
    unknownItems: [],
  };
  for (const { itemId, answers } of keys) {
    const old = stored.get(itemId);
    if (!catalogIds.has(itemId)) report.unknownItems.push(itemId);
    else if (!old) report.insert += 1;
    else if (JSON.stringify(old) === JSON.stringify(answers))
      report.unchanged += 1;
    else report.conflicts.push(itemId);
  }
  report.conflicts.sort();
  report.unknownItems.sort();
  return report;
}
