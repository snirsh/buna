import { readFile } from "node:fs/promises";
import {
  classifyHomeworkItem,
  type HomeworkInputKind,
} from "../src/homework-input.ts";
import {
  comparePlanKeys,
  homeworkContentSchema,
} from "../src/lesson-homework.ts";

// Counts how the homework cards would answer each item of a homework file:
// fill, change or free. Reads the import format that
// scripts/import-lesson-homework.ts takes. Prints counts only, by kind, by
// blank count and by plan key: never item text, group labels or plan titles,
// so it is safe to run on the private file. Errors name paths, not values.
//
// node scripts/count-homework-kinds.ts [file]
// File: the first argument, or data/lesson-homework/homework.json.

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const file = process.argv[2] ?? "data/lesson-homework/homework.json";
const text = await readFile(file, "utf8").catch(() =>
  fail(`Cannot read ${file}.`),
);
let raw: unknown;
try {
  raw = JSON.parse(text);
} catch {
  fail(`${file} is not JSON.`);
}
const parsed = homeworkContentSchema.safeParse(raw);
if (!parsed.success)
  fail(
    [
      `${file} is not a lesson homework file:`,
      ...parsed.error.issues.map(
        (issue) => `  ${issue.path.join(".") || "(file)"}: ${issue.code}`,
      ),
    ].join("\n"),
  );

const none = (): Record<HomeworkInputKind, number> => ({
  fill: 0,
  change: 0,
  free: 0,
});
const kinds = none();
const fillBlanks: Record<number, number> = {};
const plans = new Map(
  [...new Set(parsed.data.plans.map((plan) => plan.planKey))]
    .sort(comparePlanKeys)
    .map((planKey) => [planKey, none()]),
);
for (const item of parsed.data.items) {
  const shape = classifyHomeworkItem(item);
  kinds[shape.kind] += 1;
  const plan = plans.get(item.planKey);
  if (plan) plan[shape.kind] += 1;
  if (shape.kind === "fill")
    fillBlanks[shape.blankCount] = (fillBlanks[shape.blankCount] ?? 0) + 1;
}
process.stdout.write(
  `${JSON.stringify(
    {
      items: parsed.data.items.length,
      kinds,
      fillBlanks,
      plans: [...plans].map(([planKey, counts]) => ({ planKey, ...counts })),
    },
    null,
    2,
  )}\n`,
);
