import { z } from "zod";

const intervalSchema = z.object({
  start: z.number().min(0).max(1440),
  end: z.number().min(0).max(1440),
});
const calendarSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("known"), busy: z.array(intervalSchema) }),
  z.object({ status: z.literal("unknown") }),
]);
export const availabilitySchema = z.object({
  slots: z.array(z.number().int()),
  calendars: z.object({ student: calendarSchema, teacher: calendarSchema }),
});
export type DayAvailability = z.infer<typeof availabilitySchema>;
export function clockTime(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
