import { z } from "zod";

/**
 * Which lesson plan a calendar lesson date used. Synced lessons share one
 * generic title, so this is how such a lesson finds its plan. Only numbered
 * plans: the syllabus belongs to no lesson.
 */
export const lessonPlanDateSchema = z
  .object({
    lessonDate: z.iso.date(),
    planKey: z.string().regex(/^\d{2}[a-z]?$/),
    source: z.literal("csv"),
  })
  .strict();
export type LessonPlanDate = z.infer<typeof lessonPlanDateSchema>;

export type ParsedLessonPlanDates = {
  /** One row per date. A repeated identical row counts once. */
  rows: LessonPlanDate[];
  /** Rows with a date and no plan yet. */
  skippedBlank: number;
  /** Each names its row by line number, date cell and plan cell only. */
  refused: string[];
};

/** A cell as a refusal shows it: quoted, at most 20 characters. */
function shown(cell: string): string {
  const characters = Array.from(cell);
  return JSON.stringify(
    characters.length > 20 ? `${characters.slice(0, 20).join("")}…` : cell,
  );
}

/**
 * Reads the private `date,plan` file. Blank lines, a byte order mark, CRLF
 * and spaces around cells are fine. Any refusal refuses the whole file.
 */
export function parseLessonPlanDatesCsv(text: string): ParsedLessonPlanDates {
  const byDate = new Map<string, { planKey: string; line: number }>();
  const refused: string[] = [];
  let skippedBlank = 0;
  let header = false;
  for (const [index, raw] of text
    .replace(/^﻿/u, "")
    .split(/\r?\n/u)
    .entries()) {
    const line = index + 1;
    const cells = raw.split(",").map((cell) => cell.trim());
    if (cells.every((cell) => cell === "")) continue;
    if (!header) {
      header = true;
      if (cells.length !== 2 || cells[0] !== "date" || cells[1] !== "plan")
        refused.push(`line ${line}: the header must be "date,plan".`);
      continue;
    }
    const [date = "", planKey = ""] = cells;
    const row = `line ${line} (${shown(date)}, ${shown(planKey)})`;
    if (cells.length !== 2) {
      refused.push(`${row}: a row has exactly two cells, date and plan.`);
      continue;
    }
    if (planKey === "") {
      skippedBlank += 1;
      continue;
    }
    const parsed = lessonPlanDateSchema.safeParse({
      lessonDate: date,
      planKey,
      source: "csv",
    });
    if (!parsed.success) {
      refused.push(
        parsed.error.issues.some((issue) => issue.path[0] === "lessonDate")
          ? `${row}: the date is not a real YYYY-MM-DD date.`
          : `${row}: the plan must be a lesson plan number such as 07 or 06b.`,
      );
      continue;
    }
    const earlier = byDate.get(date);
    if (!earlier) byDate.set(date, { planKey, line });
    else if (earlier.planKey !== planKey)
      refused.push(
        `${row}: line ${earlier.line} maps this date to ${earlier.planKey}.`,
      );
  }
  if (!header) refused.push(`line 1: the header must be "date,plan".`);
  return {
    rows: [...byDate].map(([lessonDate, { planKey }]) => ({
      lessonDate,
      planKey,
      source: "csv",
    })),
    skippedBlank,
    refused,
  };
}

export type LessonPlanDatesReport = {
  inFile: number;
  insert: number;
  unchanged: number;
  /** Dates stored with a different plan, sorted. Any entry refuses the run. */
  conflicts: string[];
};

/** How an insert-only import of `rows` would change `stored`. Pure. */
export function compareLessonPlanDates(
  stored: readonly LessonPlanDate[],
  rows: readonly LessonPlanDate[],
): LessonPlanDatesReport {
  const storedPlan = new Map(
    stored.map((row) => [row.lessonDate, row.planKey]),
  );
  let insert = 0;
  let unchanged = 0;
  const conflicts: string[] = [];
  for (const row of rows) {
    const planKey = storedPlan.get(row.lessonDate);
    if (planKey === undefined) insert += 1;
    else if (planKey === row.planKey) unchanged += 1;
    else conflicts.push(row.lessonDate);
  }
  return {
    inFile: rows.length,
    insert,
    unchanged,
    conflicts: conflicts.sort(),
  };
}
