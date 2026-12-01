import { extname } from "node:path";
import { z } from "zod";
import {
  comparePlanKeys,
  homeworkContentSchema,
  homeworkItemStyles,
  homeworkPlanSchema,
  lessonMatchersSchema,
  planKeySchema,
  type HomeworkContent,
  type HomeworkItemStyle,
  type HomeworkSource,
  type LessonMatchers,
} from "../src/lesson-homework.ts";
import { docxBlocks } from "./docx-blocks.ts";
import { homeworkItemIds } from "./lesson-homework.ts";

/*
 * Turns private exports of the lesson-plan notebook into the homework import
 * file. Every front-end (markdown, JSON, docx) produces the same Block
 * stream, `classify` reads each block once, and `homeworkRules` decides per
 * source kind where homework starts, what stops it, and what it keeps.
 * scripts/parse-lesson-homework.ts documents the rules for the operator.
 */

// ---------------------------------------------------------------- blocks

const paragraphBlockSchema = z
  .object({
    kind: z.literal("paragraph"),
    /** As typed, so `### `, `1. `, `* ` and `■ ` prefixes survive. */
    text: z.string(),
    /** A real heading style: Word Heading1..6 (Title is 1) or markdown `#` count. */
    heading: z.number().int().min(1).max(6).nullable().default(null),
    /** Real Word numbering, not a typed marker. */
    list: z.enum(["decimal", "bullet"]).nullable().default(null),
  })
  .strict();
const tableBlockSchema = z
  .object({ kind: z.literal("table"), rows: z.array(z.array(z.string())) })
  .strict();
export const blockSchema = z.discriminatedUnion("kind", [
  paragraphBlockSchema,
  tableBlockSchema,
]);
export type Block = z.output<typeof blockSchema>;

/** The JSON front-end: an extraction someone already made, `{ "blocks": [...] }`. */
export const blocksFileSchema = z
  .object({ blocks: z.array(blockSchema) })
  .strict();

/**
 * Markdown or plain text: `#`..`######` set the heading level and stay in the
 * text, `|` rows become one table (the `---` row is dropped), every other
 * non-empty line is a paragraph. Backslash escapes are removed, so an
 * exported `1\. ` reads as a typed `1. `.
 */
function fenceOpen(line: string): { marker: string; length: number } | null {
  const match = /^(?:(`{3,})([^`]*)|(~{3,})(.*))$/u.exec(line);
  if (!match) return null;
  return match[1]
    ? { marker: "`", length: match[1].length }
    : { marker: "~", length: match[3].length };
}

function fenceClose(
  line: string,
  fence: { marker: string; length: number },
): boolean {
  const marker = fence.marker.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`^${marker}{${fence.length},}\\s*$`, "u").test(line);
}

export function markdownBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let table: string[][] | null = null;
  let fence: { marker: string; length: number } | null = null;
  for (const raw of markdown.replace(/^\uFEFF/u, "").split(/\r?\n/u)) {
    const line = raw.trim();
    if (fence) {
      if (fenceClose(line, fence)) fence = null;
      table = null;
      continue;
    }
    const opened = fenceOpen(line);
    if (opened) {
      fence = opened;
      table = null;
      continue;
    }
    if (line.startsWith("|")) {
      const cells = line
        .replace(/^\|/u, "")
        .replace(/(?<!\\)\|$/u, "")
        .split(/(?<!\\)\|/u)
        .map((cell) => unescapeMarkdown(cell.trim()));
      if (cells.every((cell) => /^:?-+:?$/u.test(cell))) continue;
      if (!table) {
        table = [];
        blocks.push({ kind: "table", rows: table });
      }
      table.push(cells);
      continue;
    }
    table = null;
    if (!line) continue;
    blocks.push({
      kind: "paragraph",
      text: unescapeMarkdown(line),
      heading: /^(#{1,6})\s/u.exec(line)?.[1].length ?? null,
      list: null,
    });
  }
  return blocks;
}

function unescapeMarkdown(text: string): string {
  return text.replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/gu, "$1");
}

/** Picks the front-end by extension: .md/.markdown/.txt, .json, .docx. */
export function blocksFromFile(fileName: string, bytes: Uint8Array): Block[] {
  const extension = extname(fileName).toLowerCase();
  const text = () => new TextDecoder().decode(bytes);
  if ([".md", ".markdown", ".txt"].includes(extension))
    return markdownBlocks(text());
  if (extension === ".json")
    return blocksFileSchema.parse(JSON.parse(text())).blocks;
  if (extension === ".docx") return docxBlocks(bytes);
  throw new Error(
    `${fileName}: use a .md, .markdown, .txt, .json or .docx export.`,
  );
}

// ----------------------------------------------------------------- rules

export type StopLine =
  "banner" | "homework-heading" | "lesson-heading" | "structural-heading";

export type SourceRules = {
  /** Each banner starts a new copy of the plan it names (booklet). Otherwise a banner can only stop a block. */
  bannersSplitCopies: boolean;
  /** Lines that end an open homework block. */
  stops: readonly StopLine[];
  /**
   * After a stop: wait for the next homework heading, or leave everything up
   * to the next banner unattributed (counted, never given to the plan).
   */
  afterStop: "next-heading" | "unattributed";
  /** Item styles a block keeps. Other lines inside it are skipped and counted. */
  keep: readonly HomeworkItemStyle[];
  /** Inside a block every `■` line is a group label, never a stop. */
  squareLinesAreLabels: boolean;
  /** A typed-`###` block of more than `largeBlockItems` items that follows a collected block may be a pasted copy. */
  trailingMarkdownIsCopy: boolean;
};

export type HomeworkRules = {
  /** A title that merely contains שיעורי בית is a homework heading up to this length. */
  homeworkTitleMax: number;
  /** `שיעור N` / `Lesson N` is a lesson heading up to this length. */
  lessonTitleMax: number;
  largeBlockItems: number;
  /** The booklet's content before its first banner belongs to this plan. */
  leadingPlanKey: string;
  sources: Record<HomeworkSource, SourceRules>;
};

const lessonPlanRules: SourceRules = {
  bannersSplitCopies: false,
  stops: ["homework-heading", "lesson-heading", "banner", "structural-heading"],
  afterStop: "next-heading",
  keep: ["numbered", "bullet", "plain", "table"],
  squareLinesAreLabels: false,
  trailingMarkdownIsCopy: true,
};

/** Every stop and include rule, per source kind. Pass a changed copy as `options.rules`. */
export const homeworkRules: HomeworkRules = {
  homeworkTitleMax: 45,
  lessonTitleMax: 60,
  largeBlockItems: 8,
  leadingPlanKey: "06b",
  sources: {
    "lesson-plan": lessonPlanRules,
    syllabus: lessonPlanRules,
    booklet: {
      bannersSplitCopies: true,
      stops: ["homework-heading", "lesson-heading", "structural-heading"],
      afterStop: "unattributed",
      keep: ["numbered", "bullet", "table"],
      squareLinesAreLabels: true,
      trailingMarkdownIsCopy: false,
    },
  },
};

// -------------------------------------------------------------- classify

/** What one block is. `square` is the group label a `■` line names ("" for a bare ■), null without ■. */
export type Line =
  | { kind: "banner"; planKey: string }
  | { kind: "homework-heading"; square: string | null; typedHashes: boolean }
  | { kind: "lesson-heading" }
  | { kind: "structural-heading"; square: string | null }
  | { kind: "subhead"; square: string }
  | { kind: "item"; style: "numbered" | "bullet" | "plain"; body: string }
  | { kind: "table"; rows: string[] };

const homeworkPhrase = "שיעורי בית";
const bannerPattern =
  /PLANURI\s+DE\s+LEC[ȚŢT]IE\s+(\d{1,2})([a-z]?)(?![\p{L}\p{N}])/iu;
const hashMarks = /^#{1,6}\s+/u;
const squareMark = /^■\s*/u;
const numberMark = /^\d{1,3}[.)]\s+/u;
const bulletMark = /^[*\-•·▪◦●]\s+/u;
const trailingColon = /\s*:$/u;
const dashTitle = new RegExp(`^${homeworkPhrase}\\s*[–—-]`, "u");
const numberedTitle = new RegExp(
  `^(?:שיעור|חלק)\\s+\\d{1,2}[a-z]?\\s*[–—-]\\s*${homeworkPhrase}$`,
  "u",
);
const lessonTitle = /^(?:שיעור|lesson)\s+\d{1,2}[a-z]?(?![\p{L}\p{N}])/iu;

/** NFC, no bidi marks, single spaces, trimmed. */
function clean(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function bannerKey(text: string): string | null {
  const match = bannerPattern.exec(text);
  return match ? match[1].padStart(2, "0") + match[2].toLowerCase() : null;
}

/**
 * The one place a block gets its meaning, in this order: banner, homework
 * heading, lesson heading, structural heading (level 1 or 2), `■` subhead,
 * list item, plain line.
 */
export function classify(
  block: Block,
  rules: HomeworkRules = homeworkRules,
): Line {
  if (block.kind === "table") {
    const rows = block.rows.map((row) => row.map(clean));
    const planKey = rows
      .flat()
      .map(bannerKey)
      .find((key) => key !== null);
    if (planKey) return { kind: "banner", planKey };
    return {
      kind: "table",
      rows: rows.map((row) => row.filter(Boolean).join(" · ")).filter(Boolean),
    };
  }
  const text = clean(block.text);
  const planKey = bannerKey(text);
  if (planKey) return { kind: "banner", planKey };

  const unhashed = text.replace(hashMarks, "");
  const square = squareMark.test(unhashed)
    ? unhashed.replace(squareMark, "").replace(trailingColon, "")
    : null;
  const typed = numberMark.test(unhashed)
    ? "numbered"
    : bulletMark.test(unhashed)
      ? "bullet"
      : null;
  const listItem = block.list !== null || typed !== null;

  const title = unhashed
    .replace(squareMark, "")
    .replace(numberMark, "")
    .replace(trailingColon, "");
  if (
    title === homeworkPhrase ||
    dashTitle.test(title) ||
    numberedTitle.test(title) ||
    (!listItem &&
      title.length <= rules.homeworkTitleMax &&
      title.includes(homeworkPhrase))
  )
    return {
      kind: "homework-heading",
      square,
      typedHashes: /^###(?!#)\s/u.test(text),
    };
  if (
    !listItem &&
    unhashed.length <= rules.lessonTitleMax &&
    lessonTitle.test(unhashed)
  )
    return { kind: "lesson-heading" };
  if (block.heading === 1 || block.heading === 2)
    return { kind: "structural-heading", square };
  if (square !== null) return { kind: "subhead", square };

  const style =
    block.list === "bullet"
      ? "bullet"
      : block.list === "decimal"
        ? "numbered"
        : (typed ?? "plain");
  const body =
    typed === null
      ? unhashed
      : unhashed.replace(typed === "numbered" ? numberMark : bulletMark, "");
  return { kind: "item", style, body };
}

// --------------------------------------------------------------- collect

export type HomeworkSourceInput = { name: string; blocks: Block[] } & (
  | { kind: "lesson-plan"; planKey?: string }
  | { kind: "booklet" }
  | { kind: "syllabus" }
);

type DraftItem = {
  style: HomeworkItemStyle;
  body: string;
  groupLabel: string | null;
};

export type HomeworkCopyReport = {
  /** The source's name, such as the manifest file path. */
  source: string;
  kind: HomeworkSource;
  /** Booklet only: 0 is the content before the first banner, n the nth banner. */
  segment: number | null;
  items: Record<HomeworkItemStyle, number>;
  groups: number;
  /** Lines inside a block whose style the kind does not keep (booklet plain lines). */
  skippedLines: number;
  /** Item counts of trailing `###` blocks left out. */
  skippedTrailingBlocks: number[];
  /** Booklet only: blocks after the homework ended, up to the next banner. */
  unattributedBlocks: number;
};

type Copy = {
  planKey: string;
  kind: HomeworkSource;
  items: DraftItem[];
  report: HomeworkCopyReport;
};

type Segment = { planKey: string; segment: number | null; lines: Line[] };

function sourceSegments(
  source: HomeworkSourceInput,
  lines: Line[],
  rules: HomeworkRules,
): Segment[] {
  if (rules.sources[source.kind].bannersSplitCopies) {
    const segments: Segment[] = [
      { planKey: rules.leadingPlanKey, segment: 0, lines: [] },
    ];
    for (const line of lines)
      if (line.kind === "banner")
        segments.push({
          planKey: line.planKey,
          segment: segments.length,
          lines: [],
        });
      else segments[segments.length - 1].lines.push(line);
    return segments;
  }
  if (source.kind === "syllabus")
    return [{ planKey: "syllabus", segment: null, lines }];
  const banner = lines.find((line) => line.kind === "banner");
  const planKey =
    (source.kind === "lesson-plan" ? source.planKey : undefined) ??
    (banner?.kind === "banner" ? banner.planKey : undefined);
  if (!planKey)
    throw new Error(
      `${source.name} has no planKey and no PLANURI DE LECȚIE banner. Set planKey for it in the manifest.`,
    );
  return [{ planKey, segment: null, lines }];
}

type OpenBlock = {
  items: DraftItem[];
  typedHashes: boolean;
  groupLabel: string | null;
};

/** One segment's homework, or null when it has no homework heading (then it is not a copy). */
function collectSegment(
  lines: Line[],
  kindRules: SourceRules,
  rules: HomeworkRules,
  skipTrailingMarkdown: boolean,
) {
  const blocks: OpenBlock[] = [];
  let open: OpenBlock | null = null;
  let unattributed: number | null = null;
  let skippedLines = 0;
  for (const line of lines) {
    if (unattributed !== null) {
      unattributed += 1;
      continue;
    }
    if (open) {
      if (
        kindRules.squareLinesAreLabels &&
        "square" in line &&
        line.square !== null
      ) {
        open.groupLabel = line.square || null;
        continue;
      }
      if (!kindRules.stops.some((stop) => stop === line.kind)) {
        const block: OpenBlock = open;
        const add = (style: HomeworkItemStyle, body: string) => {
          if (!body) return;
          if (kindRules.keep.includes(style))
            block.items.push({ style, body, groupLabel: block.groupLabel });
          else skippedLines += 1;
        };
        if (line.kind === "subhead") block.groupLabel = line.square || null;
        else if (line.kind === "item") add(line.style, line.body);
        else if (line.kind === "table")
          for (const row of line.rows) add("table", row);
        continue;
      }
      open = null;
      if (kindRules.afterStop === "unattributed") {
        unattributed = 1;
        continue;
      }
    }
    if (line.kind === "homework-heading") {
      open = { items: [], typedHashes: line.typedHashes, groupLabel: null };
      blocks.push(open);
    }
  }
  if (blocks.length === 0) return null;

  const items: DraftItem[] = [];
  const skippedTrailingBlocks: number[] = [];
  for (const block of blocks) {
    if (
      skipTrailingMarkdown &&
      kindRules.trailingMarkdownIsCopy &&
      block.typedHashes &&
      items.length > 0 &&
      block.items.length > rules.largeBlockItems
    )
      skippedTrailingBlocks.push(block.items.length);
    else items.push(...block.items);
  }
  return {
    items,
    skippedLines,
    skippedTrailingBlocks,
    unattributedBlocks: unattributed ?? 0,
  };
}

function sourceCopies(
  source: HomeworkSourceInput,
  rules: HomeworkRules,
  skipTrailingMarkdown: boolean,
): Copy[] {
  const lines = source.blocks
    .filter((block) => block.kind === "table" || block.text.trim() !== "")
    .map((block) => classify(block, rules));
  return sourceSegments(source, lines, rules).flatMap(
    ({ planKey, segment, lines: segmentLines }) => {
      const collected = collectSegment(
        segmentLines,
        rules.sources[source.kind],
        rules,
        skipTrailingMarkdown,
      );
      if (!collected) return [];
      const { items } = collected;
      const styles = Object.fromEntries(
        homeworkItemStyles.map((style) => [
          style,
          items.filter((item) => item.style === style).length,
        ]),
      ) as Record<HomeworkItemStyle, number>;
      return [
        {
          planKey,
          kind: source.kind,
          items,
          report: {
            source: source.name,
            kind: source.kind,
            segment,
            items: styles,
            groups: new Set(
              items.map((item) => item.groupLabel).filter(Boolean),
            ).size,
            skippedLines: collected.skippedLines,
            skippedTrailingBlocks: collected.skippedTrailingBlocks,
            unattributedBlocks: collected.unattributedBlocks,
          },
        },
      ];
    },
  );
}

// ---------------------------------------------------------------- output

export type CopyPick = "first" | "last";
export type CopyMismatch = "refuse" | CopyPick;

export type HomeworkPlanReport = {
  planKey: string;
  copies: HomeworkCopyReport[];
  /** single: one copy. identical: every copy agreed. refused/first/last: copies disagreed. */
  resolution: "single" | "identical" | "refused" | "first" | "last";
  /** Index into `copies` of the copy written, null when refused. */
  kept: number | null;
};

/** Counts and plan keys only, never item text. */
export type HomeworkParseReport = { plans: HomeworkPlanReport[] };

/** Copies of a plan disagree and neither `copyMismatchByPlan` nor `copyMismatch` picks one. Nothing should be written. */
export class HomeworkCopyMismatchError extends Error {
  readonly report: HomeworkParseReport;
  constructor(report: HomeworkParseReport) {
    const keys = report.plans
      .filter((plan) => plan.resolution === "refused")
      .map((plan) => plan.planKey);
    super(
      `Copies of plan ${keys.join(", ")} disagree. Pick one with copyMismatchByPlan, or with copyMismatch "first" or "last".`,
    );
    this.name = "HomeworkCopyMismatchError";
    this.report = report;
  }
}

export type HomeworkParseOptions = {
  /** Plan title by key. Default: `defaultTitles` (06b–20, syllabus), else `Lesson plan 02`. */
  titles?: Record<string, string>;
  /** Matchers by key. Default `lesson 7`, `plan 07`, `שיעור 7`; none for word keys. */
  matchers?: Record<string, LessonMatchers>;
  revision?: number;
  /** For a plan whose copies disagree and that has no pick in `copyMismatchByPlan`. Default "refuse". */
  copyMismatch?: CopyMismatch;
  /** The copy to keep by plan key when that plan's copies disagree. No effect on agreeing or single copies. */
  copyMismatchByPlan?: Readonly<Record<string, CopyPick>>;
  /** Leave out a large trailing typed-`###` block that may be a pasted copy. */
  skipTrailingMarkdown?: boolean;
  rules?: HomeworkRules;
};

/** Public English labels of the vocabulary sections (docs/VOCABULARY-SYNC.md). */
const defaultTitles = new Map([
  ["06b", "Countries & nationalities"],
  ["07", "Days, months & time"],
  ["08", "Food, drink & ordering at a restaurant"],
  ["09", "Shopping, prices, colors & clothes"],
  ["10", "Daily routine & verbs"],
  ["11", "Describing people & places"],
  ["12", "Getting around town, transport & directions"],
  ["13", "My home: rooms & furniture"],
  ["14", "Weather & seasons"],
  ["15", "Free time & hobbies"],
  ["16", "Body & health: at the doctor"],
  ["17", "Future plans"],
  ["18", "What did you do yesterday? Past tense"],
  ["19", "Travel: airport & hotel"],
  ["20", "Final review & A1 self-test"],
  ["syllabus", "Course syllabus"],
]);

const sameItems = (a: readonly DraftItem[], b: readonly DraftItem[]) =>
  JSON.stringify(a.map((item) => [item.style, item.body, item.groupLabel])) ===
  JSON.stringify(b.map((item) => [item.style, item.body, item.groupLabel]));

function defaultMatchers(planKey: string): LessonMatchers {
  const number = /^0*(\d+[a-z]?)$/u.exec(planKey)?.[1];
  return {
    titleContains: number
      ? [`lesson ${number}`, `plan ${planKey}`, `שיעור ${number}`]
      : [],
    titleRegex: null,
    lessonDates: [],
  };
}

/**
 * Parses every source into the import file. Throws HomeworkCopyMismatchError
 * when copies of a plan disagree, unless `copyMismatchByPlan` or
 * `copyMismatch` picks one. The result holds only plans with at least one
 * item, sorted by plan key.
 */
export function parseLessonHomework(
  sources: readonly HomeworkSourceInput[],
  options: HomeworkParseOptions = {},
): { content: HomeworkContent; report: HomeworkParseReport } {
  const rules = options.rules ?? homeworkRules;
  const copyMismatch = options.copyMismatch ?? "refuse";
  const picks = options.copyMismatchByPlan ?? {};
  const byPlan = new Map<string, Copy[]>();
  for (const source of sources)
    for (const copy of sourceCopies(
      source,
      rules,
      options.skipTrailingMarkdown ?? false,
    ))
      byPlan.set(copy.planKey, [...(byPlan.get(copy.planKey) ?? []), copy]);

  const planKeys = [...byPlan.keys()].sort(comparePlanKeys);
  const kept = new Map<string, Copy>();
  const plans: HomeworkPlanReport[] = planKeys.map((planKey) => {
    const copies = byPlan.get(planKey) ?? [];
    const agree = copies.every((copy) =>
      sameItems(copy.items, copies[0].items),
    );
    const resolution: HomeworkPlanReport["resolution"] =
      copies.length === 1
        ? "single"
        : agree
          ? "identical"
          : Object.hasOwn(picks, planKey)
            ? picks[planKey]
            : copyMismatch === "refuse"
              ? "refused"
              : copyMismatch;
    const index =
      resolution === "refused"
        ? null
        : resolution === "last"
          ? copies.length - 1
          : 0;
    if (index !== null) kept.set(planKey, copies[index]);
    return {
      planKey,
      copies: copies.map((copy) => copy.report),
      resolution,
      kept: index,
    };
  });
  const report = { plans };
  if (plans.some((plan) => plan.resolution === "refused"))
    throw new HomeworkCopyMismatchError(report);

  const titles = options.titles ?? {};
  const matchers = options.matchers ?? {};
  const content: HomeworkContent = { plans: [], items: [] };
  for (const [planKey, copy] of kept) {
    if (copy.items.length === 0) continue;
    content.plans.push({
      planKey,
      revision: options.revision ?? 1,
      title: Object.hasOwn(titles, planKey)
        ? titles[planKey]
        : (defaultTitles.get(planKey) ?? `Lesson plan ${planKey}`),
      matchers: Object.hasOwn(matchers, planKey)
        ? matchers[planKey]
        : defaultMatchers(planKey),
      source: copy.kind,
    });
    const ids = homeworkItemIds(
      planKey,
      copy.items.map((item) => item.body),
    );
    copy.items.forEach((item, position) =>
      content.items.push({
        id: ids[position],
        planKey,
        position,
        body: item.body,
        style: item.style,
        groupLabel: item.groupLabel,
        source: copy.kind,
      }),
    );
  }
  return { content: homeworkContentSchema.parse(content), report };
}

/** The report as text for the CLI: counts, sources and plan keys, never item text. */
export function formatHomeworkReport(report: HomeworkParseReport): string {
  const lines: string[] = [];
  for (const plan of report.plans) {
    const copies = `${plan.copies.length} ${plan.copies.length === 1 ? "copy" : "copies"}`;
    const verdict = {
      single: "",
      identical: ", identical",
      refused: ", DISAGREE: refused",
      first: ", DISAGREE: kept the first",
      last: ", DISAGREE: kept the last",
    }[plan.resolution];
    lines.push(`plan ${plan.planKey}: ${copies}${verdict}`);
    plan.copies.forEach((copy, index) => {
      const where =
        copy.segment === null
          ? ""
          : copy.segment === 0
            ? " (before the first banner)"
            : ` (banner ${copy.segment})`;
      const parts = [
        ...homeworkItemStyles.map((style) => `${copy.items[style]} ${style}`),
        `${copy.groups} groups`,
      ];
      if (copy.skippedLines)
        parts.push(`${copy.skippedLines} plain lines skipped`);
      for (const size of copy.skippedTrailingBlocks)
        parts.push(
          `skipped a trailing ### block of ${size} items (--skip-trailing-markdown)`,
        );
      if (copy.unattributedBlocks)
        parts.push(
          `${copy.unattributedBlocks} blocks after the homework not attributed`,
        );
      lines.push(
        `  ${index === plan.kept ? "*" : "-"} ${copy.kind} ${copy.source}${where}: ${parts.join(", ")}`,
      );
    });
  }
  return lines.join("\n");
}

// -------------------------------------------------------------- manifest

const manifestFile = z.string().trim().min(1);

/** data/lesson-homework/sources.json. File paths are relative to the manifest. */
export const homeworkManifestSchema = z
  .object({
    sources: z
      .array(
        z.discriminatedUnion("kind", [
          z
            .object({
              file: manifestFile,
              kind: z.literal("lesson-plan"),
              planKey: planKeySchema.optional(),
            })
            .strict(),
          z.object({ file: manifestFile, kind: z.literal("booklet") }).strict(),
          z
            .object({ file: manifestFile, kind: z.literal("syllabus") })
            .strict(),
        ]),
      )
      .min(1),
    titles: z.record(planKeySchema, homeworkPlanSchema.shape.title).optional(),
    matchers: z.record(planKeySchema, lessonMatchersSchema).optional(),
    revision: homeworkPlanSchema.shape.revision.optional(),
  })
  .strict();
export type HomeworkManifest = z.output<typeof homeworkManifestSchema>;
