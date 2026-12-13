import { z } from "zod";
import { speakerMarkerProblems } from "./listening.ts";
import {
  checkPracticeAnswer,
  normalizeAnswer,
  type PracticeResult,
} from "./practice.ts";

/**
 * One exam drill item. Imported exam content lives in gitignored `data/exam/`.
 * Built-in invented grammar sets live in the repo in `server/grammar-sets.ts`.
 * The shapes below are the contract for both.
 */
export const examItemTypes = [
  "tf",
  "mc",
  "gap_words",
  "bracket_form",
  "open_cloze",
  "word_bank",
  "word_formation",
  "segment_insert",
] as const;
export type ExamItemType = (typeof examItemTypes)[number];
export const examSkills = ["language", "listening", "reading"] as const;
export type ExamSkill = (typeof examSkills)[number];
export const examParts = ["A", "B", "C", "D", "E", "F"] as const;
export type ExamPart = (typeof examParts)[number];
export const examSources = ["generated", "public-domain", "teacher"] as const;
export type ExamSource = (typeof examSources)[number];

/** Official item type for a skill and part. Listening and reading stop at C. */
export const examPartType: Record<
  ExamSkill,
  Partial<Record<ExamPart, ExamItemType>>
> = {
  language: {
    A: "mc",
    B: "bracket_form",
    C: "open_cloze",
    D: "mc",
    E: "word_bank",
    F: "word_formation",
  },
  listening: { A: "tf", B: "gap_words", C: "mc" },
  reading: { A: "tf", B: "mc", C: "segment_insert" },
};

export const examTypeLabel: Record<ExamItemType, string> = {
  tf: "True or false",
  mc: "Multiple choice",
  gap_words: "Gap fill",
  bracket_form: "Word in brackets",
  open_cloze: "Open cloze",
  word_bank: "Word bank",
  word_formation: "Word formation",
  segment_insert: "Insert a segment",
};

export const skillLabel: Record<ExamSkill, string> = {
  language: "Language elements",
  listening: "Listening",
  reading: "Reading",
};

/** Original Romanian instructions. Content files copy these or write their own. */
export const recommendedInstruction: Record<ExamItemType, string> = {
  tf: "Citiți afirmația și alegeți A (adevărat) sau F (fals).",
  mc: "Încercuiți litera variantei corecte.",
  gap_words: "Completați spațiul cu unul până la trei cuvinte.",
  bracket_form: "Puneți cuvântul din paranteză la forma corectă.",
  open_cloze: "Completați spațiul liber. Nu este dat niciun cuvânt.",
  word_bank:
    "Alegeți din listă cuvântul potrivit. Cuvintele sunt deja la forma corectă.",
  word_formation:
    "Formați, de la cuvântul dat, cuvântul cerut de propoziție.",
  segment_insert: "Alegeți fragmentul care se potrivește și scrieți litera lui.",
};

const idSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
  .max(80);
const labelSchema = z.string().trim().min(1).max(80);
const instructionSchema = z.string().trim().min(1).max(400);
/**
 * A listening passage is the script read aloud. A line that opens with a
 * speaker marker, as in `[Ana] Bună ziua!`, shows the name in transcripts and
 * is read without it. The first three marked speakers each get their own
 * pitch, and later ones reuse those in turn. Unmarked lines, such as
 * `Atenție: Trenul pleacă.`, are read as written.
 */
const passageSchema = z.string().trim().min(1).max(5000).optional();
const promptSchema = z.string().trim().min(1).max(1000);
/** The whole sentence in English, shown under a typed item as a hint. */
const englishSchema = z.string().trim().min(1).max(400).optional();
const letterSchema = z.string().regex(/^[A-H]$/u);
const choiceSchema = z.strictObject({
  letter: letterSchema,
  text: z.string().trim().min(1).max(800),
});
const acceptSchema = z.strictObject({
  accept: z.array(z.string().trim().min(1).max(80)).min(1).max(8),
});
const pointsSchema = z.union([z.literal(1), z.literal(0.4)]);
const shared = {
  id: idSchema,
  /** Items that share a passage use one groupId. A lone item uses its own id. */
  groupId: idSchema,
  position: z.number().int().min(0).max(500),
  skill: z.enum(examSkills),
  part: z.enum(examParts),
  topic: labelSchema.nullable(),
  grammarPoint: labelSchema.nullable(),
  points: pointsSchema,
  source: z.enum(examSources),
  teacherChecked: z.boolean(),
  version: z.number().int().min(1).max(999),
};

const tfSchema = z.strictObject({
  ...shared,
  itemType: z.literal("tf"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: passageSchema,
    statement: promptSchema,
  }),
  answerKey: z.strictObject({ choice: z.enum(["A", "F"]) }),
});
const mcSchema = z.strictObject({
  ...shared,
  itemType: z.literal("mc"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: passageSchema,
    stem: promptSchema,
    options: z.array(choiceSchema).min(2).max(6),
  }),
  answerKey: z.strictObject({ choice: letterSchema }),
});
const gapSchema = z.strictObject({
  ...shared,
  itemType: z.literal("gap_words"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: passageSchema,
    text: promptSchema,
    english: englishSchema,
  }),
  answerKey: acceptSchema,
});
const bracketSchema = z.strictObject({
  ...shared,
  itemType: z.literal("bracket_form"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: passageSchema,
    text: promptSchema,
    english: englishSchema,
    bracket: z.string().trim().min(1).max(80),
  }),
  answerKey: acceptSchema,
});
const clozeSchema = z.strictObject({
  ...shared,
  itemType: z.literal("open_cloze"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: passageSchema,
    text: promptSchema,
    english: englishSchema,
  }),
  answerKey: acceptSchema,
});
const bankSchema = z.strictObject({
  ...shared,
  itemType: z.literal("word_bank"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: passageSchema,
    text: promptSchema,
    english: englishSchema,
    bank: z.array(z.string().trim().min(1).max(80)).min(2).max(12),
  }),
  answerKey: acceptSchema,
});
const formationSchema = z.strictObject({
  ...shared,
  itemType: z.literal("word_formation"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: passageSchema,
    text: promptSchema,
    english: englishSchema,
    base: z.string().trim().min(1).max(80),
  }),
  answerKey: acceptSchema,
});
const segmentSchema = z.strictObject({
  ...shared,
  itemType: z.literal("segment_insert"),
  payload: z.strictObject({
    instruction: instructionSchema,
    passage: z.string().trim().min(1).max(5000),
    gap: z.string().trim().regex(/^[1-9]$/u),
    segments: z.array(choiceSchema).min(2).max(8),
  }),
  answerKey: z.strictObject({ choice: letterSchema }),
});

const examItemUnion = z.discriminatedUnion("itemType", [
  tfSchema,
  mcSchema,
  gapSchema,
  bracketSchema,
  clozeSchema,
  bankSchema,
  formationSchema,
  segmentSchema,
]);

export const examItemSchema = examItemUnion.superRefine((item, context) => {
  for (const problem of itemProblems(item))
    context.addIssue({ code: "custom", message: problem });
});
export type ExamItem = z.infer<typeof examItemUnion>;

const published = {
  answerKey: true,
  source: true,
  teacherChecked: true,
  version: true,
} as const;
export const publicExamItemSchema = z.discriminatedUnion("itemType", [
  tfSchema.omit(published),
  mcSchema.omit(published),
  gapSchema.omit(published),
  bracketSchema.omit(published),
  clozeSchema.omit(published),
  bankSchema.omit(published),
  formationSchema.omit(published),
  segmentSchema.omit(published),
]);
export type PublicExamItem = z.infer<typeof publicExamItemSchema>;

export const examDrillSchema = z.object({
  items: z.array(publicExamItemSchema),
  missedIds: z.array(z.string()),
});
export type ExamDrill = z.infer<typeof examDrillSchema>;

export const examCheckSchema = z.object({
  verdict: z.enum(["correct", "close", "incorrect"]),
  slip: z.enum(["spelling", "accents", "form"]).nullable(),
  expected: z.string(),
  match: z.string().nullable(),
  score: z.number(),
  points: z.number(),
  missed: z.boolean(),
});
export type ExamCheck = z.infer<typeof examCheckSchema>;

export function toPublicExamItem(item: ExamItem): PublicExamItem {
  const { answerKey, source, teacherChecked, version, ...rest } = item;
  return rest;
}

export function partsForSkill(skill: ExamSkill): ExamPart[] {
  return skill === "language" ? [...examParts] : ["A", "B", "C"];
}

export function partBlurb(skill: ExamSkill, part: ExamPart): string | null {
  const type = examPartType[skill][part];
  return type ? examTypeLabel[type] : null;
}

const skillOrder: Record<ExamSkill, number> = {
  language: 0,
  listening: 1,
  reading: 2,
};

/** Ids of the built-in grammar sets. Imports may not use this prefix. */
export const builtinIdPrefix = "builtin-";

const isBuiltin = (item: PublicExamItem) =>
  item.id.startsWith(builtinIdPrefix) ? 1 : 0;

/** Imported items come before built-in ones within a part. */
export function compareExamOrder(a: PublicExamItem, b: PublicExamItem): number {
  return (
    skillOrder[a.skill] - skillOrder[b.skill] ||
    a.part.localeCompare(b.part) ||
    isBuiltin(a) - isBuiltin(b) ||
    a.groupId.localeCompare(b.groupId) ||
    a.position - b.position ||
    a.id.localeCompare(b.id)
  );
}

export function filterExamItems(
  items: readonly PublicExamItem[],
  filter: {
    skill: ExamSkill;
    part: ExamPart | null;
    grammarPoint: string | null;
    missedOnly: boolean;
    missedIds: ReadonlySet<string>;
  },
): PublicExamItem[] {
  return items
    .filter((item) => {
      if (item.skill !== filter.skill) return false;
      if (filter.part && item.part !== filter.part) return false;
      if (filter.grammarPoint && item.grammarPoint !== filter.grammarPoint)
        return false;
      if (filter.missedOnly && !filter.missedIds.has(item.id)) return false;
      return true;
    })
    .sort(compareExamOrder);
}

/**
 * What the drill player shows on one card. A listening group is one step, so
 * all its questions sit under one recording, as in the exam. Every other item
 * is a step of its own.
 */
export type DrillStep = {
  key: string;
  items: [PublicExamItem, ...PublicExamItem[]];
  script: string | null;
};

/** Expects the queue in exam order, so a group's items are adjacent. */
export function drillSteps(queue: readonly PublicExamItem[]): DrillStep[] {
  const steps: DrillStep[] = [];
  for (const item of queue) {
    const last = steps.at(-1);
    if (
      item.skill === "listening" &&
      last?.items[0].skill === "listening" &&
      last.key === item.groupId
    ) {
      last.items.push(item);
      continue;
    }
    steps.push(
      item.skill === "listening"
        ? { key: item.groupId, items: [item], script: item.payload.passage ?? null }
        : { key: item.id, items: [item], script: null },
    );
  }
  return steps;
}

/** A group may mix instructions, but the card heading shows only the first. */
export function ownInstruction(
  step: DrillStep,
  item: PublicExamItem,
): string | null {
  const own = item.payload.instruction;
  return own === step.items[0].payload.instruction ? null : own;
}

export function grammarPointsFor(
  items: readonly PublicExamItem[],
  skill: ExamSkill,
  part: ExamPart | null,
): string[] {
  const names = new Set<string>();
  for (const item of items) {
    if (item.skill !== skill || (part && item.part !== part)) continue;
    if (item.grammarPoint) names.add(item.grammarPoint);
  }
  return [...names].sort((a, b) => a.localeCompare(b, "ro"));
}

export function examContentProblems(
  items: readonly ExamItem[],
): { id: string; problem: string }[] {
  const problems: { id: string; problem: string }[] = [];
  const seen = new Set<string>();
  const groups = new Map<string, ExamItem[]>();
  for (const item of items) {
    if (seen.has(item.id))
      problems.push({
        id: item.id,
        problem: "This id is listed twice. A correction needs a new id.",
      });
    seen.add(item.id);
    const list = groups.get(item.groupId) ?? [];
    list.push(item);
    groups.set(item.groupId, list);
  }
  for (const [groupId, list] of groups) {
    const first = list[0];
    if (!first) continue;
    const script = first.skill === "listening" ? passageOf(first) : null;
    for (const problem of script ? speakerMarkerProblems(script) : [])
      problems.push({ id: first.id, problem });
    if (list.length < 2) continue;
    const positions = new Set<number>();
    for (const item of list) {
      if (positions.has(item.position))
        problems.push({
          id: item.id,
          problem: `Position ${item.position} is repeated in group ${groupId}.`,
        });
      positions.add(item.position);
      if (
        item.skill !== first.skill ||
        item.part !== first.part ||
        item.itemType !== first.itemType
      )
        problems.push({
          id: item.id,
          problem: `Group ${groupId} must share one skill, part and item type.`,
        });
      if (passageOf(item) !== passageOf(first))
        problems.push({
          id: item.id,
          problem: `Group ${groupId} must share one passage.`,
        });
    }
  }
  return problems;
}

/**
 * Grades one drill answer. Typed Romanian reuses the practice matcher, so a
 * missing accent or a one-letter slip is `close` and scores nothing. Letter
 * items (true/false, multiple choice, segment insert) match the letter.
 * `strict` is the mock rule: a near miss is incorrect. Drills pass false.
 * `rivals` are forms a bracket item's set uses elsewhere (`rivalForms`): typing
 * one, even without accents, is a wrong form, not a slip. A word bank's own
 * words play that part for word-bank items.
 */
export function checkExamAnswer(
  item: ExamItem,
  answer: string,
  strict = false,
  rivals: readonly string[] = [],
): ExamCheck {
  const points = item.points;
  if (item.itemType === "tf") {
    const picked = tfLetter(answer);
    return letterResult(picked === item.answerKey.choice, item.answerKey.choice, points);
  }
  if (item.itemType === "mc")
    return gradeLetter(answer, item.answerKey.choice, item.payload.options, points);
  if (item.itemType === "segment_insert")
    return gradeLetter(answer, item.answerKey.choice, item.payload.segments, points);
  return gradeTyped(item, answer, strict, rivals);
}

/** For each bracket item, the answers the other bracket items of its grammar point accept. */
export function rivalForms(
  items: readonly ExamItem[],
): ReadonlyMap<string, readonly string[]> {
  const bySet = new Map<string, Set<string>>();
  for (const item of items)
    if (item.itemType === "bracket_form" && item.grammarPoint) {
      const forms = bySet.get(item.grammarPoint) ?? new Set();
      for (const form of item.answerKey.accept) forms.add(form);
      bySet.set(item.grammarPoint, forms);
    }
  const rivals = new Map<string, readonly string[]>();
  for (const item of items)
    if (item.itemType === "bracket_form" && item.grammarPoint)
      rivals.set(item.id, [...(bySet.get(item.grammarPoint) ?? [])]);
  return rivals;
}

const examItemRowSchema = z.object({
  id: z.string(),
  group_id: z.string(),
  position: z.coerce.number(),
  skill: z.string(),
  part: z.string(),
  item_type: z.string(),
  topic: z.string().nullable(),
  grammar_point: z.string().nullable(),
  payload: z.string(),
  answer_key: z.string(),
  points: z.string(),
  source: z.string(),
  teacher_checked: z.coerce.number(),
  version: z.coerce.number(),
});

export function examItemToRow(item: ExamItem) {
  return {
    id: item.id,
    group_id: item.groupId,
    position: item.position,
    skill: item.skill,
    part: item.part,
    item_type: item.itemType,
    topic: item.topic,
    grammar_point: item.grammarPoint,
    payload: JSON.stringify(item.payload),
    answer_key: JSON.stringify(item.answerKey),
    points: item.points === 1 ? "1" : "0.4",
    source: item.source,
    teacher_checked: item.teacherChecked ? 1 : 0,
    version: item.version,
  };
}

export function examItemFromRow(row: unknown): ExamItem {
  const parsed = examItemRowSchema.parse(row);
  return examItemSchema.parse({
    id: parsed.id,
    groupId: parsed.group_id,
    position: parsed.position,
    skill: parsed.skill,
    part: parsed.part,
    itemType: parsed.item_type,
    topic: parsed.topic,
    grammarPoint: parsed.grammar_point,
    payload: JSON.parse(parsed.payload) as unknown,
    answerKey: JSON.parse(parsed.answer_key) as unknown,
    points: Number(parsed.points),
    source: parsed.source,
    teacherChecked: parsed.teacher_checked === 1,
    version: parsed.version,
  });
}

const storedId = z.object({ id: z.string() });

/**
 * Stored rows as items in exam order. A row that today's rules reject, such as
 * a listening item stored before listening needed a passage, is left out and
 * its id listed, so one old row cannot take the rest of the catalog with it.
 */
export function readExamRows(rows: readonly unknown[]): {
  items: ExamItem[];
  unreadable: string[];
} {
  const items: ExamItem[] = [];
  const unreadable: string[] = [];
  for (const row of rows) {
    try {
      items.push(examItemFromRow(row));
    } catch {
      unreadable.push(storedId.safeParse(row).data?.id ?? "(no id)");
    }
  }
  return { items: items.sort(compareExamOrder), unreadable };
}

export function sameExamItem(a: ExamItem, b: ExamItem): boolean {
  return stable(a) === stable(b);
}

export type ExamImportReport = {
  inserted: number;
  unchanged: number;
  differed: string[];
};

export function formatPoints(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function itemProblems(item: ExamItem): string[] {
  const problems: string[] = [];
  const expectedType = examPartType[item.skill][item.part];
  if (expectedType !== item.itemType)
    problems.push(
      expectedType
        ? `${item.skill} part ${item.part} is ${expectedType}, not ${item.itemType}.`
        : `${item.skill} has no part ${item.part}.`,
    );
  if (item.skill === "listening" && !item.payload.passage)
    problems.push("Listening items need a passage: the script read aloud.");
  const expectedPoints = item.skill === "language" ? 0.4 : 1;
  if (item.points !== expectedPoints)
    problems.push(
      `${item.skill} items are worth ${expectedPoints} points, not ${item.points}.`,
    );
  if (item.itemType === "mc" || item.itemType === "segment_insert") {
    const options =
      item.itemType === "mc" ? item.payload.options : item.payload.segments;
    const letters = options.map((option) => option.letter);
    if (new Set(letters).size !== letters.length)
      problems.push("Option letters must be unique.");
    if (!letters.includes(item.answerKey.choice))
      problems.push(
        `The answer ${item.answerKey.choice} is not one of the letters.`,
      );
  }
  if (
    item.itemType === "segment_insert" &&
    !item.payload.passage.includes(`(${item.payload.gap})`)
  )
    problems.push(`The passage must contain (${item.payload.gap}).`);
  if (
    (item.itemType === "gap_words" ||
      item.itemType === "bracket_form" ||
      item.itemType === "open_cloze" ||
      item.itemType === "word_bank" ||
      item.itemType === "word_formation") &&
    !item.payload.text.includes("___")
  )
    problems.push('The text must mark the gap with "___".');
  if (item.itemType === "gap_words") {
    for (const accept of item.answerKey.accept) {
      const count = wordCount(accept);
      if (count < 1 || count > 3)
        problems.push(`A gap answer must be 1 to 3 words: "${accept}".`);
    }
  }
  if (item.itemType === "word_bank") {
    const bank = item.payload.bank.map((word) => normalizeAnswer(word));
    if (new Set(bank).size !== bank.length)
      problems.push("The word bank has a repeated word.");
    for (const accept of item.answerKey.accept)
      if (!bank.includes(normalizeAnswer(accept)))
        problems.push(`"${accept}" is not in the word bank.`);
  }
  if (item.itemType === "bracket_form" && !item.payload.text.includes(item.payload.bracket))
    problems.push("The bracket word must appear in the text.");
  if (item.itemType === "word_formation" && !item.payload.text.includes(item.payload.base))
    problems.push("The base word must appear in the text.");
  return problems;
}

function passageOf(item: ExamItem): string | null {
  return item.payload.passage ?? null;
}

function wordCount(value: string): number {
  const text = normalizeAnswer(value);
  return text ? text.split(" ").length : 0;
}

function bare(value: string): string {
  return normalizeAnswer(value).normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
}

function letterOf(answer: string): string | null {
  return /^([A-H])$/u.exec(answer.trim().toLocaleUpperCase("ro"))?.[1] ?? null;
}

function letterFromText(
  answer: string,
  options: readonly { letter: string; text: string }[],
): string | null {
  const value = normalizeAnswer(answer);
  if (!value) return null;
  const hits = options.filter((option) => normalizeAnswer(option.text) === value);
  return hits.length === 1 ? (hits[0]?.letter ?? null) : null;
}

function tfLetter(answer: string): "A" | "F" | null {
  const letter = letterOf(answer);
  if (letter === "A" || letter === "F") return letter;
  const word = bare(answer);
  if (word === "adevarat" || word === "adevarata") return "A";
  if (word === "fals" || word === "falsa") return "F";
  return null;
}

function letterResult(correct: boolean, choice: string, points: number): ExamCheck {
  return {
    verdict: correct ? "correct" : "incorrect",
    slip: null,
    expected: choice,
    match: null,
    score: correct ? points : 0,
    points,
    missed: !correct,
  };
}

function gradeLetter(
  answer: string,
  choice: string,
  options: readonly { letter: string; text: string }[],
  points: number,
): ExamCheck {
  const picked = letterOf(answer) ?? letterFromText(answer, options);
  return letterResult(picked === choice, choice, points);
}

function gradeTyped(
  item: Extract<
    ExamItem,
    {
      itemType:
        | "gap_words"
        | "bracket_form"
        | "open_cloze"
        | "word_bank"
        | "word_formation";
    }
  >,
  answer: string,
  strict: boolean,
  rivals: readonly string[],
): ExamCheck {
  const points = item.points;
  const display = item.answerKey.accept.join(" / ");
  const blank = (verdict: ExamCheck["verdict"], slip: ExamCheck["slip"], match: string | null): ExamCheck =>
    settle({ verdict, slip, expected: display, match }, points, strict);
  if (item.itemType === "gap_words" && wordCount(answer) > 3)
    return blank("incorrect", null, null);
  const others = item.itemType === "word_bank" ? item.payload.bank : rivals;
  if (isOtherWord(answer, others, item.answerKey.accept))
    return blank("incorrect", null, null);
  const [expected, ...accepted] = item.answerKey.accept;
  if (!expected) return blank("incorrect", null, null);
  // Romanian answers keep a leading "a", so "fost" never matches "a fost". A
  // one-letter alternative inside one entry ("e" in "este / e") is still
  // dropped by the shared matcher; the built-in sets list "este" and "e" apart.
  const fits = checkPracticeAnswer({
    answer,
    expected,
    accepted,
    keepArticles: true,
  });
  if (fits.verdict === "correct" && !fits.slip)
    return blank("correct", null, fits.match);
  const given =
    item.itemType === "bracket_form"
      ? item.payload.bracket
      : item.itemType === "word_formation"
        ? item.payload.base
        : null;
  if (given && normalizeAnswer(answer) === normalizeAnswer(given))
    return blank("close", "form", normalizeAnswer(expected));
  if (given && fits.verdict !== "correct") {
    const asGiven = checkPracticeAnswer({
      answer,
      expected: given,
    });
    if (asGiven.verdict === "correct" || asGiven.verdict === "close")
      return blank("close", "form", normalizeAnswer(expected));
  }
  const verdict =
    fits.verdict === "correct" && fits.slip ? "close" : fits.verdict;
  return blank(verdict, fits.slip, fits.match);
}

/**
 * Whether `answer` is one of `others` and not an accepted answer, compared as
 * typed and again without accents, so "vanduta" for "vândute" is a wrong form.
 */
function isOtherWord(
  answer: string,
  others: readonly string[],
  accept: readonly string[],
): boolean {
  return [normalizeAnswer, bare].some((fold) => {
    const value = fold(answer);
    const same = (word: string) => fold(word) === value;
    return others.some(same) && !accept.some(same);
  });
}

function settle(
  check: Pick<PracticeResult, "verdict" | "slip" | "expected" | "match">,
  points: number,
  strict: boolean,
): ExamCheck {
  const verdict = strict && check.verdict === "close" ? "incorrect" : check.verdict;
  const score = verdict === "correct" ? points : 0;
  return {
    verdict,
    slip: check.slip,
    expected: check.expected,
    match: check.match,
    score,
    points,
    missed: score + 1e-9 < points,
  };
}

function stable(value: unknown): string {
  return JSON.stringify(order(value));
}

function order(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(order);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, inner]) => [key, order(inner)]),
    );
  return value;
}
