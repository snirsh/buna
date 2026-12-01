import { z } from "zod";
import type { Word } from "./model.ts";
import { wordKey } from "./word-key.ts";

/** How the coverage page groups the topics, in display order. */
export const TOPIC_GROUPS = [
  { id: "exam", label: "B1 exam topics" },
  { id: "everyday", label: "Everyday language" },
] as const;
export type TopicGroupId = (typeof TOPIC_GROUPS)[number]["id"];

/**
 * The B1 exam's topic spheres, then everyday-language topics. Labels only: no
 * exam items, and no assignment of the synced word list. A word joins a
 * sphere through `word_topics`.
 */
export const TOPIC_SPHERES = [
  { id: "family", group: "exam", en: "Family", he: "משפחה", ro: "Familie" },
  { id: "home", group: "exam", en: "Home", he: "בית", ro: "Casă" },
  { id: "city", group: "exam", en: "City", he: "עיר", ro: "Oraș" },
  {
    id: "shopping",
    group: "exam",
    en: "Shopping",
    he: "קניות",
    ro: "Cumpărături",
  },
  { id: "health", group: "exam", en: "Health", he: "בריאות", ro: "Sănătate" },
  { id: "travel", group: "exam", en: "Travel", he: "נסיעות", ro: "Călătorii" },
  { id: "work", group: "exam", en: "Work", he: "עבודה", ro: "Muncă" },
  {
    id: "education",
    group: "exam",
    en: "Education",
    he: "לימודים",
    ro: "Educație",
  },
  { id: "leisure", group: "exam", en: "Leisure", he: "פנאי", ro: "Timp liber" },
  { id: "food", group: "exam", en: "Food", he: "אוכל", ro: "Mâncare" },
  {
    id: "weather",
    group: "exam",
    en: "Weather",
    he: "מזג אוויר",
    ro: "Vremea",
  },
  {
    id: "services",
    group: "exam",
    en: "Services",
    he: "שירותים",
    ro: "Servicii",
  },
  {
    id: "time",
    group: "everyday",
    en: "Time, dates & routine",
    he: "זמן, תאריכים ושגרה",
    ro: "Timp, date și rutină",
  },
  {
    id: "countries",
    group: "everyday",
    en: "Countries & nationalities",
    he: "מדינות ולאומים",
    ro: "Țări și naționalități",
  },
  {
    id: "people",
    group: "everyday",
    en: "People & description",
    he: "תיאור אנשים",
    ro: "Oameni și descrieri",
  },
  {
    id: "basics",
    group: "everyday",
    en: "Basics & grammar",
    he: "יסודות ודקדוק",
    ro: "Bazele și gramatică",
  },
] as const;

export const topicIdSchema = z.enum(TOPIC_SPHERES.map((sphere) => sphere.id));
export type TopicId = z.infer<typeof topicIdSchema>;

export interface TopicSphere {
  id: TopicId;
  group: TopicGroupId;
  en: string;
  he: string;
  ro: string;
}

export const topicSpheres: readonly TopicSphere[] = TOPIC_SPHERES;

export function topicSphere(id: TopicId): TopicSphere {
  const found = TOPIC_SPHERES.find((sphere) => sphere.id === id);
  if (!found) throw new Error(`Unknown topic ${id}.`);
  return found;
}

const assignmentId = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u, "Use a stable id of letters, digits, and . _ : -.");

export const topicAssignmentSchema = z.object({
  id: assignmentId,
  wordKey: z.string().trim().min(1).max(200),
  sphere: topicIdSchema,
});
export type TopicAssignment = z.infer<typeof topicAssignmentSchema>;

export const topicPackFileSchema = z.object({
  assignments: z.array(topicAssignmentSchema).max(20000),
});
export type TopicPackFile = z.infer<typeof topicPackFileSchema>;

export const topicResponseSchema = z.object({
  assignments: z.array(topicAssignmentSchema),
});

/** The spelling key the overlay stores. Blank after normalisation is unusable. */
const normalizedWordKeyLimit = 200;

export function normalizeTopicAssignment(
  assignment: TopicAssignment,
): TopicAssignment {
  const normalized = wordKey(assignment.wordKey);
  if (normalized.length > normalizedWordKeyLimit)
    throw new Error(
      `${assignment.id} has a word key longer than 200 characters after normalisation.`,
    );
  return { ...assignment, wordKey: normalized };
}

/**
 * Problems in the file itself, before it is compared with the database.
 * Duplicate ids, and two ids for the same spelling in the same sphere, are refused.
 */
export function topicFileProblems(file: TopicPackFile): string[] {
  const problems: string[] = [];
  const seenIds = new Set<string>();
  const seenPairs = new Map<string, string>();
  for (const row of file.assignments) {
    let assignment: TopicAssignment;
    try {
      assignment = normalizeTopicAssignment(row);
    } catch (error) {
      problems.push(
        error instanceof Error ? error.message : "The word key is unusable.",
      );
      assignment = { ...row, wordKey: wordKey(row.wordKey) };
    }
    if (!assignment.wordKey)
      problems.push(`${row.id} has an empty word key.`);
    if (seenIds.has(assignment.id))
      problems.push(`Duplicate id ${assignment.id}.`);
    seenIds.add(assignment.id);
    const pair = `${assignment.sphere}\u0000${assignment.wordKey}`;
    const existing = seenPairs.get(pair);
    if (existing)
      problems.push(
        `${assignment.id} repeats ${existing} for ${assignment.sphere}.`,
      );
    else seenPairs.set(pair, assignment.id);
  }
  return problems;
}

export interface TopicImportPlan {
  /** Rows whose id is absent and whose spelling is free in that sphere. */
  insert: TopicAssignment[];
  unchanged: number;
  /** Same id, different spelling or sphere. Left untouched. */
  differed: {
    id: string;
    stored: { wordKey: string; sphere: TopicId };
    incoming: { wordKey: string; sphere: TopicId };
  }[];
  /** New id, but that spelling is already in the sphere under another id. */
  conflicts: {
    id: string;
    wordKey: string;
    sphere: TopicId;
    existingId: string;
  }[];
}

/**
 * Add-only plan. An existing id is never updated or deleted. A correction
 * ships as a new id; a changed id is reported and skipped.
 */
export function planTopicImport(
  existing: readonly TopicAssignment[],
  incoming: readonly TopicAssignment[],
): TopicImportPlan {
  const byId = new Map(existing.map((row) => [row.id, row]));
  const byPair = new Map(
    existing.map((row) => [`${row.sphere}\u0000${row.wordKey}`, row]),
  );
  const plan: TopicImportPlan = {
    insert: [],
    unchanged: 0,
    differed: [],
    conflicts: [],
  };
  for (const row of incoming) {
    const assignment = normalizeTopicAssignment(row);
    const stored = byId.get(assignment.id);
    if (stored) {
      if (
        stored.wordKey === assignment.wordKey &&
        stored.sphere === assignment.sphere
      )
        plan.unchanged += 1;
      else
        plan.differed.push({
          id: assignment.id,
          stored: { wordKey: stored.wordKey, sphere: stored.sphere },
          incoming: { wordKey: assignment.wordKey, sphere: assignment.sphere },
        });
      continue;
    }
    const pair = byPair.get(`${assignment.sphere}\u0000${assignment.wordKey}`);
    if (pair) {
      plan.conflicts.push({
        id: assignment.id,
        wordKey: assignment.wordKey,
        sphere: assignment.sphere,
        existingId: pair.id,
      });
      continue;
    }
    plan.insert.push(assignment);
    byId.set(assignment.id, assignment);
    byPair.set(`${assignment.sphere}\u0000${assignment.wordKey}`, assignment);
  }
  return plan;
}

export type CoverageWord = Pick<Word, "romanian" | "stage" | "successes" | "due">;

export interface TopicCoverage {
  sphere: TopicId;
  /** Vocabulary words whose spelling is assigned to this sphere. */
  words: number;
  /** Familiar words: three Easy reviews in a row. Shown as Known. */
  known: number;
  learning: number;
  /** Never reviewed. */
  new: number;
  /**
   * Reviewed at least once. A forgotten word stays here, because its stage
   * is learning even when the Easy streak has dropped to zero.
   */
  practiceDone: number;
  /** Matched words that are due on `today`. */
  due: number;
  /** Assigned spellings that are not on the vocabulary list. */
  missing: number;
}

export interface CoverageReport {
  topics: TopicCoverage[];
  /** Vocabulary words that belong to no sphere. */
  unassigned: number;
}

/**
 * Counts each vocabulary word once per sphere it is assigned to. Two
 * assignments of the same spelling in one sphere still count as one word.
 * `known` is the familiar stage.
 */
export function topicCoverage(
  words: readonly CoverageWord[],
  assignments: readonly Pick<TopicAssignment, "wordKey" | "sphere">[],
  today: string,
): CoverageReport {
  const keys = new Map<TopicId, Set<string>>(
    TOPIC_SPHERES.map((sphere) => [sphere.id, new Set()]),
  );
  for (const row of assignments) {
    const key = wordKey(row.wordKey);
    if (!key || !keys.has(row.sphere)) continue;
    keys.get(row.sphere)?.add(key);
  }
  const assigned = new Set<string>();
  for (const set of keys.values()) for (const key of set) assigned.add(key);
  const byKey = new Map<string, CoverageWord[]>();
  let unassigned = 0;
  for (const word of words) {
    const key = wordKey(word.romanian);
    if (!assigned.has(key)) {
      unassigned += 1;
      continue;
    }
    const list = byKey.get(key);
    if (list) list.push(word);
    else byKey.set(key, [word]);
  }
  const topics = TOPIC_SPHERES.map((sphere): TopicCoverage => {
    const coverage: TopicCoverage = {
      sphere: sphere.id,
      words: 0,
      known: 0,
      learning: 0,
      new: 0,
      practiceDone: 0,
      due: 0,
      missing: 0,
    };
    for (const key of keys.get(sphere.id) ?? []) {
      const matched = byKey.get(key);
      if (!matched?.length) {
        coverage.missing += 1;
        continue;
      }
      for (const word of matched) {
        coverage.words += 1;
        if (word.stage === "familiar") coverage.known += 1;
        else if (word.stage === "learning") coverage.learning += 1;
        else coverage.new += 1;
        if (word.stage !== "new") coverage.practiceDone += 1;
        if (word.due <= today) coverage.due += 1;
      }
    }
    return coverage;
  });
  return { topics, unassigned };
}

/**
 * The sphere with the smallest share of known words, when at least one
 * assigned word is not yet familiar. Fully known lists have no weak sphere.
 */
export function weakestTopic(report: CoverageReport): TopicCoverage | null {
  const ranked = report.topics.filter((topic) => topic.words > 0);
  ranked.sort((a, b) => {
    const share = a.known / a.words - b.known / b.words;
    if (share !== 0) return share;
    return b.new - a.new;
  });
  const weakest = ranked[0];
  if (!weakest || weakest.known === weakest.words) return null;
  return weakest;
}

/** Vocabulary rows assigned to one sphere, in their existing list order. */
export function wordsInTopic<T extends Pick<Word, "romanian">>(
  words: readonly T[],
  assignments: readonly Pick<TopicAssignment, "wordKey" | "sphere">[],
  sphere: TopicId,
): T[] {
  const keys = new Set(
    assignments
      .filter((row) => row.sphere === sphere)
      .map((row) => wordKey(row.wordKey)),
  );
  return words.filter((word) => keys.has(wordKey(word.romanian)));
}
