import { z } from "zod";
import importedCalendarData from "./calendar-lessons.json" with { type: "json" };

export const DEMO_TODAY = "2026-11-01";
export const wordId = z.string().min(1).brand<"WordId">();
export const taskId = z.string().min(1).brand<"TaskId">();
export const lessonId = z.string().min(1).brand<"LessonId">();
export const durationSchema = z.union([
  z.literal(45),
  z.literal(60),
  z.literal(90),
]);
export type Duration = z.infer<typeof durationSchema>;

const wordSchema = z.object({
  id: wordId,
  romanian: z.string().trim().min(1),
  meaning: z.string().trim().min(1),
  example: z.string(),
  connection: z.string().default(""),
  source: z.enum(["self", "lesson"]),
  reviewedByTeacher: z.boolean(),
  stage: z.enum(["new", "learning", "familiar"]),
  due: z.iso.date(),
  successes: z.number().int().nonnegative(),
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
});
export type Homework = z.infer<typeof homeworkSchema>;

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

export const calendarSnapshot = z
  .object({
    schemaVersion: z.literal(1),
    calendarId: z.string().min(1),
    timeZone: z.string().min(1),
    importedOn: z.iso.date(),
    importedAt: z.iso.datetime({ offset: true }),
    windowStart: z.iso.datetime({ offset: true }),
    windowEnd: z.iso.datetime({ offset: true }),
    events: z.array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        start: z.iso.datetime({ offset: true }),
        end: z.iso.datetime({ offset: true }),
        url: z.url(),
      }),
    ),
  })
  .parse(importedCalendarData);

export const calendarLessons: Lesson[] = calendarSnapshot.events.map(
  (event) => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: calendarSnapshot.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(event.start));
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((value) => value.type === type)?.value;
    const date = `${part("year")}-${part("month")}-${part("day")}`;
    return lessonSchema.parse({
      id: `google:${calendarSnapshot.calendarId}:${event.id}`,
      title: event.title,
      date,
      start: Number(part("hour")) * 60 + Number(part("minute")),
      duration:
        (new Date(event.end).getTime() - new Date(event.start).getTime()) /
        60000,
      status:
        new Date(event.end).getTime() <=
        new Date(calendarSnapshot.importedAt).getTime()
          ? "completed"
          : "booked",
      notes: "",
      origin: { kind: "google", eventId: event.id, url: event.url },
    });
  },
);

export const stateSchema = z.object({
  version: z.literal(1),
  words: z.array(wordSchema),
  homework: z.array(homeworkSchema),
  lessons: z.array(lessonSchema),
  reviewCount: z.number().int().nonnegative(),
});
export type AppState = z.infer<typeof stateSchema>;
const placeholderLessonIds = new Set(["l1", "l2", "l3", "l4"]);

export function mergeCalendarLessons(state: AppState): AppState {
  const existing = new Map(
    state.lessons
      .filter((lesson) => !placeholderLessonIds.has(lesson.id))
      .map((lesson) => [lesson.id, lesson]),
  );
  for (const imported of calendarLessons) {
    const saved = existing.get(imported.id);
    existing.set(imported.id, {
      ...imported,
      notes: saved?.notes ?? imported.notes,
    });
  }
  return {
    ...state,
    lessons: [...existing.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.start - b.start,
    ),
  };
}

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
      example: "Învățăm împreună.",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "learning",
      due: DEMO_TODAY,
      successes: 1,
    },
    {
      id: "w2",
      romanian: "a învăța",
      meaning: "to learn",
      example: "Învăț limba română.",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "learning",
      due: DEMO_TODAY,
      successes: 1,
    },
    {
      id: "w3",
      romanian: "o întrebare",
      meaning: "a question",
      example: "Am o întrebare.",
      source: "self",
      reviewedByTeacher: false,
      stage: "new",
      due: DEMO_TODAY,
      successes: 0,
    },
    {
      id: "w4",
      romanian: "mâine",
      meaning: "tomorrow",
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
      example: "",
      source: "self",
      reviewedByTeacher: false,
      stage: "new",
      due: DEMO_TODAY,
      successes: 0,
    },
    {
      id: "w6",
      romanian: "dimineață",
      meaning: "morning",
      example: "",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "learning",
      due: DEMO_TODAY,
      successes: 1,
    },
    {
      id: "w7",
      romanian: "încet",
      meaning: "slowly",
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
      example: "",
      source: "self",
      reviewedByTeacher: false,
      stage: "new",
      due: DEMO_TODAY,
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
  lessons: calendarLessons,
});

export function addDays(date: string, amount: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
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
  return Array.from({ length: 27 }, (_, index) => 480 + index * 15).filter(
    (start) =>
      start + duration <= 870 &&
      !blockers.some((block) => overlaps({ start, duration }, block)),
  );
}

export function rateWord(word: Word, rating: Rating): Word {
  const successes = rating === "easy" ? word.successes + 1 : 0;
  const stage = rating === "easy" && successes >= 3 ? "familiar" : "learning";
  const delay =
    rating === "forgot"
      ? 0
      : rating === "difficult"
        ? 1
        : ([1, 3, 7, 14, 30][Math.min(successes - 1, 4)] ?? 1);
  return { ...word, successes, stage, due: addDays(DEMO_TODAY, delay) };
}

const STORAGE_KEY = "buna-companion-v1";

export function readState(): { state: AppState; message: string | null } {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { state: initialState, message: null };
    const result = stateSchema.safeParse(JSON.parse(stored));
    if (result.success) {
      if (
        result.data.lessons.some((lesson) =>
          placeholderLessonIds.has(lesson.id),
        )
      ) {
        try {
          const backupKey = `${STORAGE_KEY}-before-calendar-import`;
          if (!localStorage.getItem(backupKey))
            localStorage.setItem(backupKey, stored);
        } catch {
          return {
            state: mergeCalendarLessons(result.data),
            message:
              "Calendar lessons are loaded, but the earlier sample schedule could not be backed up because browser storage is unavailable.",
          };
        }
      }
      return { state: mergeCalendarLessons(result.data), message: null };
    }
    return {
      state: initialState,
      message:
        "Saved practice data could not be read. Calendar lessons and sample practice content are shown; the saved copy has not been overwritten.",
    };
  } catch {
    return {
      state: initialState,
      message:
        "Browser storage is unavailable. You can explore, but changes may not survive a reload.",
    };
  }
}

export function writeState(state: AppState): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function createWord(fields: {
  romanian: string;
  meaning: string;
  example: string;
  connection: string;
}): Word {
  return wordSchema.parse({
    ...fields,
    id: crypto.randomUUID(),
    source: "self",
    reviewedByTeacher: false,
    stage: "new",
    due: DEMO_TODAY,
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
