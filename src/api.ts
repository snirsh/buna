import { z } from "zod";
import { stateSchema } from "./model.ts";

export const sessionSchema = z.object({
  role: z.enum(["student", "teacher"]),
  name: z.string(),
  email: z.email(),
  teacherName: z.string().min(1),
});
export type Session = z.infer<typeof sessionSchema>;
export const workspaceSchema = z.object({
  state: stateSchema,
  revision: z.number().int().nonnegative(),
});
export type Workspace = z.infer<typeof workspaceSchema>;
export const calendarStatusSchema = z.object({
  configured: z.boolean(),
  ownerConnected: z.boolean(),
  emailConnected: z.boolean(),
  teacherConfigured: z.boolean(),
  teacherConnected: z.boolean(),
  vacationsConnected: z.boolean(),
});
export class ApiError extends Error {
  readonly status: number;
  /** The parsed JSON error response. */
  readonly body: unknown;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}
export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    method,
    signal,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: unknown = await response.json();
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(data);
    throw new ApiError(
      error.success
        ? error.data.error
        : "The server could not complete this request.",
      response.status,
      data,
    );
  }
  return schema.parse(data);
}
export const successSchema = z.unknown();

export function signOut() {
  return request("/api/logout", successSchema, {});
}
