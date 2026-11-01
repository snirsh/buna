import { z } from "zod";
import { stateSchema } from "./model";

export const sessionSchema = z.object({
  role: z.enum(["student", "teacher"]),
  name: z.string(),
  email: z.email(),
});
export type Session = z.infer<typeof sessionSchema>;
export const workspaceSchema = z.object({
  state: stateSchema,
  revision: z.number().int().nonnegative(),
});
export type Workspace = z.infer<typeof workspaceSchema>;
export const calendarStatusSchema = z.object({
  configured: z.boolean(),
  connected: z.boolean(),
  vacationsConnected: z.boolean(),
});
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
): Promise<T> {
  const response = await fetch(path, {
    method,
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
    );
  }
  return schema.parse(data);
}
export const successSchema = z.unknown();
