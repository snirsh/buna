import { z } from "zod";
import { scheduleSchema } from "./proposals.ts";
export const cancelRequestSchema = z.object({
  requestId: z.uuid(),
  lessonId: z.string(),
  expected: scheduleSchema,
  note: z.string().trim().min(1).max(2000),
});
export type CancelRequest = z.infer<typeof cancelRequestSchema>;
export const cancellationSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  schedule: scheduleSchema,
  by: z.email(),
  byName: z.string(),
  note: z.string(),
  created: z.number(),
  status: z.enum(["applying", "cancelled", "stale"]),
  email: z.enum(["unsent", "attempted", "sent", "unknown"]),
  canRetry: z.boolean(),
});
export type Cancellation = z.infer<typeof cancellationSchema>;
