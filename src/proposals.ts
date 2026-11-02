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
export const proposalSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  proposer: z.email(),
  recipient: z.email(),
  original: scheduleSchema,
  suggested: scheduleSchema,
  expires: z.number(),
  status: proposalStatusSchema,
  email: z.enum(["unsent", "attempted", "sent", "unknown"]),
  url: z.url(),
  canDecide: z.boolean(),
  canWithdraw: z.boolean(),
  canEmail: z.boolean(),
});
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
  return `${date}, ${time(value.start)}–${time(value.start + value.duration)}`;
}
