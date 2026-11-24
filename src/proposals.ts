import { z } from "zod";
import { durationSchema } from "./model.ts";
export const scheduleSchema = z.object({
  date: z.iso.date(),
  start: z.number().int(),
  duration: durationSchema,
});
export type Schedule = z.infer<typeof scheduleSchema>;
export const proposalStatusSchema = z.enum([
  "pending",
  "applying",
  "accepted",
  "declined",
  "withdrawn",
  "expired",
  "stale",
]);
export const warningSchema = z.enum([
  "snir-busy",
  "teacher-busy",
  "outside-hours",
  "snir-unknown",
  "teacher-unknown",
]);
export type SchedulingWarning = z.infer<typeof warningSchema>;
export function warningLabels(
  teacherName: string,
): Record<SchedulingWarning, string> {
  return {
    "snir-busy": "Snir is not available at this time.",
    "teacher-busy": `${teacherName} is not available at this time.`,
    "outside-hours":
      "Outside schedule hours (Sunday–Thursday, 08:00–15:30 Israel time).",
    "snir-unknown": "Snir's availability could not be checked.",
    "teacher-unknown": `${teacherName}'s availability could not be checked.`,
  };
}
const proposalBase = z.object({
  id: z.uuid(),
  title: z.string(),
  proposer: z.email(),
  recipient: z.email(),
  suggested: scheduleSchema,
  expires: z.number(),
  status: proposalStatusSchema,
  email: z.enum(["unsent", "attempted", "sent", "unknown"]),
  url: z.url(),
  canDecide: z.boolean(),
  canWithdraw: z.boolean(),
  canEmail: z.boolean(),
  warnings: z.array(warningSchema).default([]),
});
export const proposalSchema = z.union([
  proposalBase.extend({ kind: z.literal("booking"), original: z.null() }),
  proposalBase.extend({
    kind: z.literal("reschedule").default("reschedule"),
    original: scheduleSchema,
  }),
]);
export type Proposal = z.infer<typeof proposalSchema>;
export function scheduleLabel(value: Schedule) {
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value.date + "T12:00:00Z"));
  const time = (n: number) =>
    `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  return `${date}, ${time(value.start)} · ${value.duration} minutes`;
}
