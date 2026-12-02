import { createHash } from "node:crypto";
import { parseHomeworkV2, type HomeworkPlanV2 } from "../src/homework-v2.ts";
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

export type HomeworkV2Plan = HomeworkPlan & { exercises: HomeworkPlanV2 };
export type StoredHomeworkPlan = HomeworkPlan & { exercises: string | null };

export type HomeworkV2Report = {
  plans: { inFile: number; insert: number; unchanged: number };
  items: { total: number; keyed: number };
  /** Plan revisions (`key@revision`) stored with different content. Any entry refuses the run. */
  conflicts: string[];
  /** Item ids that are not lesson_homework items of their plan. Any entry refuses the run. */
  unknownIds: string[];
  /** Other reasons to refuse, naming plan revisions only. Any entry refuses the run. */
  refused: string[];
};

/** JSON with every object's keys sorted, so equal content reads equal whatever the key order. */
const canonical = (value: unknown) =>
  JSON.stringify(value, (_, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : entry,
  );
const v2Identity = (
  plan: HomeworkPlan,
  exercises: HomeworkPlanV2 | string | null,
) =>
  canonical([
    plan.title,
    plan.matchers,
    plan.source,
    typeof exercises === "string" ? parseHomeworkV2(exercises) : exercises,
  ]);

/**
 * How an insert-only import of v2 plan revisions would change
 * lesson_homework_plans, given the stored revisions of the same plans, each
 * plan's lesson_homework item ids, and the keyed item ids. A new revision must
 * come after every stored one of its plan. Pure.
 */
export function compareHomeworkV2(
  stored: readonly StoredHomeworkPlan[],
  planItems: ReadonlyMap<string, ReadonlySet<string>>,
  keyed: ReadonlySet<string>,
  plans: readonly HomeworkV2Plan[],
): HomeworkV2Report {
  const report: HomeworkV2Report = {
    plans: { inFile: plans.length, insert: 0, unchanged: 0 },
    items: { total: 0, keyed: 0 },
    conflicts: [],
    unknownIds: [],
    refused: [],
  };
  const byRevision = new Map(
    stored.map((plan) => [`${plan.planKey}@${plan.revision}`, plan]),
  );
  const latest = new Map<string, number>();
  for (const plan of stored)
    latest.set(
      plan.planKey,
      Math.max(plan.revision, latest.get(plan.planKey) ?? 0),
    );
  const seen = new Set<string>();
  for (const plan of plans) {
    const key = `${plan.planKey}@${plan.revision}`;
    if (seen.has(key)) report.refused.push(`${key} appears twice`);
    seen.add(key);
    if (plan.exercises.planKey !== plan.planKey)
      report.refused.push(`${key} holds exercises for another plan`);
    const items = plan.exercises.groups.flatMap((group) => group.items);
    report.items.total += items.length;
    report.items.keyed += items.filter((item) => keyed.has(item.id)).length;
    for (const { id } of items)
      if (!planItems.get(plan.planKey)?.has(id)) report.unknownIds.push(id);
    const old = byRevision.get(key);
    const after = latest.get(plan.planKey) ?? 0;
    if (!old) {
      if (plan.revision > after) report.plans.insert += 1;
      else report.refused.push(`${key} does not come after revision ${after}`);
    } else if (
      v2Identity(old, old.exercises) === v2Identity(plan, plan.exercises)
    )
      report.plans.unchanged += 1;
    else report.conflicts.push(key);
  }
  report.conflicts.sort();
  report.unknownIds = [...new Set(report.unknownIds)].sort();
  return report;
}
