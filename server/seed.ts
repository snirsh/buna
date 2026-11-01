import { z } from "zod";
import { stateSchema, type Lesson, type AppState } from "../src/model.ts";
import importedCalendarData from "./calendar-lessons.json" with { type: "json" };
const lessonSchema = stateSchema.shape.lessons.element;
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
