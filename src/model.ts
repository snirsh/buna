import { z } from "zod";
import { englishGlossSchema } from "./english.ts";
import { writingAttachmentSchema } from "./writing.ts";

export function todayInIsrael(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export const bookingWindow = { start: 480, end: 930, step: 15 };
export function bookingStarts(duration: number): number[] {
  return Array.from(
    { length: (bookingWindow.end - bookingWindow.start) / bookingWindow.step },
    (_, index) => bookingWindow.start + index * bookingWindow.step,
  ).filter((start) => start + duration <= bookingWindow.end);
}
export const TODAY = todayInIsrael();
export const wordId = z.string().min(1).brand<"WordId">();
export const taskId = z.string().min(1).brand<"TaskId">();
export const lessonId = z.string().min(1).brand<"LessonId">();
export const durationSchema = z.union([
  z.literal(45),
  z.literal(60),
  z.literal(90),
]);
export type Duration = z.infer<typeof durationSchema>;

/** A subject label such as "Family". Words without one show as Unsorted. */
export const sectionLabelSchema = z.string().trim().min(1).max(40);

export const hebrewLetter = /[א-תיִ-ﭏ]/u;

/** More answers that Type meaning accepts for the word, by language. */
export const alsoAcceptedSchema = z.object({
  he: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(500)
        .regex(hebrewLetter, "Write the Hebrew answer in Hebrew letters."),
    )
    .max(50),
  en: z.array(englishGlossSchema.max(500)).max(50),
});
export type AlsoAccepted = z.infer<typeof alsoAcceptedSchema>;

const wordSchema = z.object({
  id: wordId,
  romanian: z.string().trim().min(1),
  meaning: z.string().trim().min(1),
  // Optional and additive: words saved before glosses existed parse to "".
  english: z.string().trim().default(""),
  example: z.string(),
  connection: z.string().default(""),
  source: z.enum(["self", "lesson"]),
  reviewedByTeacher: z.boolean(),
  stage: z.enum(["new", "learning", "familiar"]),
  due: z.iso.date(),
  successes: z.number().int().nonnegative(),
  // Optional and additive: words saved before sections existed parse to null.
  section: sectionLabelSchema.nullable().default(null),
  alsoAccepted: alsoAcceptedSchema.default({ he: [], en: [] }),
});
export type Word = z.infer<typeof wordSchema>;

const homeworkSchema = z.object({
  id: taskId,
  title: z.string().min(1),
  instructions: z.string(),
  minutes: z.number().int().positive(),
  due: z.iso.date(),
  lessonTitle: z.string(),
  work: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("todo"), draft: z.string() }),
    z.object({ kind: z.literal("submitted"), text: z.string().min(1) }),
    z.object({
      kind: z.literal("reviewed"),
      text: z.string(),
      feedback: z.string(),
    }),
  ]),
  // Absent on homework saved before B1 writing practice.
  writing: writingAttachmentSchema.optional(),
});
export type Homework = z.infer<typeof homeworkSchema>;
export function asHomework(value: unknown): Homework {
  return homeworkSchema.parse(value);
}

const lessonSchema = z.object({
  id: lessonId,
  title: z.string().min(1),
  date: z.iso.date(),
  start: z.number().int().min(0).max(1439),
  duration: durationSchema,
  status: z.enum(["booked", "completed"]),
  notes: z.string(),
  origin: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("local") }),
      z.object({
        kind: z.literal("google"),
        eventId: z.string().min(1),
        url: z.url().refine((value) => new URL(value).protocol === "https:"),
      }),
    ])
    .default({ kind: "local" }),
});
export type Lesson = z.infer<typeof lessonSchema>;

export const stateSchema = z.object({
  version: z.literal(1),
  words: z.array(wordSchema),
  homework: z.array(homeworkSchema),
  lessons: z.array(lessonSchema),
  reviewCount: z.number().int().nonnegative(),
});
export type AppState = z.infer<typeof stateSchema>;
export function studyWeekDates(date: string): string[] {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return Array.from({ length: 5 }, (_, index) =>
    addDays(date, index - weekday),
  );
}
export type Rating = "forgot" | "difficult" | "easy";
export type CalendarEvent = {
  kind: "meeting" | "lesson-unavailable" | "own-ooo" | "colleague-ooo";
  date: string;
  start: number;
  duration: number;
};

export const sampleEvents: CalendarEvent[] = [
  { kind: "meeting", date: "2026-11-01", start: 630, duration: 60 },
  { kind: "meeting", date: "2026-11-02", start: 630, duration: 60 },
  { kind: "meeting", date: "2026-11-03", start: 510, duration: 60 },
  { kind: "meeting", date: "2026-11-03", start: 630, duration: 60 },
  { kind: "meeting", date: "2026-11-04", start: 630, duration: 60 },
  { kind: "own-ooo", date: "2026-11-05", start: 0, duration: 1440 },
  { kind: "meeting", date: "2026-11-05", start: 720, duration: 30 },
  { kind: "colleague-ooo", date: "2026-11-02", start: 0, duration: 1440 },
  { kind: "meeting", date: "2026-11-08", start: 630, duration: 60 },
  { kind: "meeting", date: "2026-11-09", start: 600, duration: 60 },
];

export const initialState: AppState = stateSchema.parse({
  version: 1,
  reviewCount: 0,
  words: [
    {
      id: "w1",
      romanian: "împreună",
      meaning: "together",
      english: "together",
      alsoAccepted: { he: ["ביחד"], en: [] },
      example: "Învățăm împreună.",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "learning",
      due: TODAY,
      successes: 1,
    },
    {
      id: "w2",
      romanian: "a învăța",
      meaning: "to learn",
      english: "to learn",
      alsoAccepted: { he: ["ללמוד"], en: [] },
      example: "Învăț limba română.",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "learning",
      due: TODAY,
      successes: 1,
    },
    {
      id: "w3",
      romanian: "o întrebare",
      meaning: "a question",
      english: "a question",
      alsoAccepted: { he: ["שאלה"], en: [] },
      example: "Am o întrebare.",
      source: "self",
      reviewedByTeacher: false,
      stage: "new",
      due: TODAY,
      successes: 0,
    },
    {
      id: "w4",
      romanian: "mâine",
      meaning: "tomorrow",
      english: "tomorrow",
      alsoAccepted: { he: ["מחר"], en: [] },
      example: "Mâine avem o lecție.",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "familiar",
      due: "2026-11-04",
      successes: 3,
    },
    {
      id: "w5",
      romanian: "uneori",
      meaning: "sometimes",
      english: "sometimes",
      alsoAccepted: { he: ["לפעמים"], en: [] },
      example: "",
      source: "self",
      reviewedByTeacher: false,
      stage: "new",
      due: TODAY,
      successes: 0,
    },
    {
      id: "w6",
      romanian: "dimineață",
      meaning: "morning",
      english: "morning",
      alsoAccepted: { he: ["בוקר"], en: [] },
      example: "",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "learning",
      due: TODAY,
      successes: 1,
    },
    {
      id: "w7",
      romanian: "încet",
      meaning: "slowly",
      english: "slowly",
      alsoAccepted: { he: ["לאט"], en: [] },
      example: "Vorbesc încet.",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "familiar",
      due: "2026-11-05",
      successes: 3,
    },
    {
      id: "w8",
      romanian: "astăzi",
      meaning: "today",
      english: "today",
      alsoAccepted: { he: ["היום"], en: [] },
      example: "",
      source: "self",
      reviewedByTeacher: false,
      stage: "new",
      due: TODAY,
      successes: 0,
    },
  ],
  homework: [
    {
      id: "t1",
      title: "Write about your morning routine",
      instructions:
        "Write 5–6 sentences about your morning. Use the verbs from our last lesson. Bring one question for us to discuss.",
      minutes: 15,
      due: "2026-11-02",
      lessonTitle: "Your everyday routine",
      work: { kind: "todo", draft: "" },
    },
    {
      id: "t2",
      title: "Listen and collect unfamiliar words",
      instructions:
        "Choose a short Romanian clip from your lesson materials. Listen twice and add three unfamiliar words to your vocabulary.",
      minutes: 10,
      due: "2026-11-03",
      lessonTitle: "Your everyday routine",
      work: { kind: "todo", draft: "" },
    },
    {
      id: "t3",
      title: "Introduce yourself in Romanian",
      instructions:
        "Write a short introduction with your name, where you live, and why you are learning Romanian.",
      minutes: 10,
      due: "2026-10-30",
      lessonTitle: "First conversations",
      work: {
        kind: "reviewed",
        text: "Bună! Mă numesc Snir. Învăț limba română.",
        feedback:
          "Clear introduction. Keep practicing the Romanian sounds ă and â.",
      },
    },
  ],
  lessons: [],
});

export function addDays(date: string, amount: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

export type LessonGroupId =
  "today" | "tomorrow" | "this-week" | "next-week" | "later" | "past";

const lessonGroupLabels: Record<LessonGroupId, string> = {
  today: "Today",
  tomorrow: "Tomorrow",
  "this-week": "This week",
  "next-week": "Next week",
  later: "Later",
  past: "Past lessons",
};

/**
 * Buckets lessons by when they happen relative to `today` (weeks start on
 * Sunday). Upcoming groups run soonest-first; past lessons come last, most
 * recent first. Empty groups are omitted.
 */
export function groupLessons(
  lessons: Lesson[],
  today: string,
): { id: LessonGroupId; label: string; lessons: Lesson[] }[] {
  const tomorrow = addDays(today, 1);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const endOfWeek = addDays(today, 6 - weekday);
  const endOfNextWeek = addDays(endOfWeek, 7);
  const groupOf = (lesson: Lesson): LessonGroupId => {
    if (lesson.status === "completed" || lesson.date < today) return "past";
    if (lesson.date === today) return "today";
    if (lesson.date === tomorrow) return "tomorrow";
    if (lesson.date <= endOfWeek) return "this-week";
    if (lesson.date <= endOfNextWeek) return "next-week";
    return "later";
  };
  const chronological = [...lessons].sort(
    (a, b) => a.date.localeCompare(b.date) || a.start - b.start,
  );
  return (Object.keys(lessonGroupLabels) as LessonGroupId[])
    .map((id) => {
      const members = chronological.filter((lesson) => groupOf(lesson) === id);
      return {
        id,
        label: lessonGroupLabels[id],
        lessons: id === "past" ? members.reverse() : members,
      };
    })
    .filter((group) => group.lessons.length > 0);
}

export function formatTime(minutes: number): string {
  return `${Math.floor(minutes / 60)
    .toString()
    .padStart(2, "0")}:${(minutes % 60).toString().padStart(2, "0")}`;
}

export function dateLabel(
  date: string,
  style: "long" | "short" = "short",
): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: style,
    day: "numeric",
    month: style,
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

export function overlaps(
  a: { start: number; duration: number },
  b: { start: number; duration: number },
): boolean {
  return a.start < b.start + b.duration && b.start < a.start + a.duration;
}

export function availableSlots({
  date,
  duration,
  lessons,
  events = sampleEvents,
}: {
  date: string;
  duration: Duration;
  lessons: Lesson[];
  events?: CalendarEvent[];
}): number[] {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (weekday === 5 || weekday === 6) return [];
  const blockers = [
    ...events.filter(
      (event) =>
        event.date === date &&
        (event.kind === "meeting" || event.kind === "lesson-unavailable"),
    ),
    ...lessons.filter((lesson) => lesson.date === date),
  ];
  return bookingStarts(duration).filter(
    (start) => !blockers.some((block) => overlaps({ start, duration }, block)),
  );
}

export function rateWord(
  word: Word,
  rating: Rating,
  today = todayInIsrael(),
): Word {
  const successes = rating === "easy" ? word.successes + 1 : 0;
  const stage = rating === "easy" && successes >= 3 ? "familiar" : "learning";
  const delay =
    rating === "forgot"
      ? 0
      : rating === "difficult"
        ? 1
        : ([1, 3, 7, 14, 30][Math.min(successes - 1, 4)] ?? 1);
  return { ...word, successes, stage, due: addDays(today, delay) };
}

/**
 * Whether two versions of a word say the same thing: the text a teacher's
 * check covers and a gloss is written for.
 */
export const sameWordText = (
  a: Pick<Word, "romanian" | "meaning" | "english">,
  b: Pick<Word, "romanian" | "meaning" | "english">,
) =>
  a.romanian === b.romanian &&
  a.meaning === b.meaning &&
  a.english === b.english;

const newWordSchema = wordSchema.extend({ english: englishGlossSchema });

export function createWord(fields: {
  romanian: string;
  meaning: string;
  english: string;
  example: string;
  connection: string;
  section?: string | null;
  alsoAccepted?: AlsoAccepted;
}): Word {
  return newWordSchema.parse({
    ...fields,
    id: crypto.randomUUID(),
    source: "self",
    reviewedByTeacher: false,
    stage: "new",
    due: TODAY,
    successes: 0,
  });
}

export function createLesson(fields: {
  date: string;
  start: number;
  duration: Duration;
}): Lesson {
  return lessonSchema.parse({
    ...fields,
    id: crypto.randomUUID(),
    title: "Romanian lesson",
    status: "booked",
    notes: "",
  });
}
