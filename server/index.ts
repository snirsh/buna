import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { stateSchema, durationSchema } from "../src/model.ts";
import { Store, ApiError, digest, type Actor } from "./store.ts";
import { Calendar, type CalendarConfig } from "./calendar.ts";
import { authorizeSave } from "./policy.ts";
export type Config = CalendarConfig & {
  teacherEmail: string | null;
  databasePath: string;
  port: number;
  production: boolean;
};
export function configuration(env = process.env): Config {
  const origin = z
    .url()
    .parse(env.APP_ORIGIN ?? "http://127.0.0.1:3000")
    .replace(/\/$/, "");
  const url = new URL(origin),
    production = env.NODE_ENV === "production";
  if (
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error("APP_ORIGIN must be a bare origin.");
  if (production && url.protocol !== "https:")
    throw new Error("Production APP_ORIGIN must use HTTPS.");
  return {
    origin,
    ownerEmail: z
      .email()
      .parse(env.OWNER_EMAIL ?? "owner@example.com")
      .toLowerCase(),
    teacherEmail: env.TEACHER_EMAIL
      ? z.email().parse(env.TEACHER_EMAIL).toLowerCase()
      : null,
    googleClientId: env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
    encryptionKey: env.TOKEN_ENCRYPTION_KEY ?? "",
    databasePath: env.DATABASE_PATH ?? "./data/buna.sqlite",
    port: z.coerce
      .number()
      .int()
      .min(0)
      .max(65535)
      .parse(env.PORT ?? 3000),
    production,
  };
}
const emailSchema = z.email().transform((x) => x.toLowerCase());
const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(256);
const saveSchema = z.object({
  state: stateSchema,
  revision: z.number().int().nonnegative(),
});
const bookingSchema = z.object({
  date: z.iso.date(),
  start: z.number().int().min(480).max(825),
  duration: durationSchema,
  requestId: z.uuid(),
});
async function body(request: IncomingMessage): Promise<unknown> {
  if (!request.headers["content-type"]?.startsWith("application/json"))
    throw new ApiError(415, "Send JSON.");
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > 1024 * 1024)
      throw new ApiError(413, "This request is too large.");
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiError(400, "Invalid JSON.");
  }
}
function cookieToken(request: IncomingMessage) {
  const value = request.headers.cookie
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("buna_session="))
    ?.slice(13);
  return value ?? "";
}
function owner(actor: Actor) {
  if (actor.role !== "student")
    throw new ApiError(403, "Only Snir can manage this connection.");
}
function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(value));
}
export function createApplication(config: Config) {
  const store = new Store(config.databasePath),
    calendar = new Calendar(store, config);
  const attempts = new Map<string, { count: number; until: number }>();
  function authRateLimit(request: IncomingMessage) {
    const address = request.socket.remoteAddress ?? "unknown";
    const old = attempts.get(address),
      now = Date.now();
    const entry =
      old && old.until > now ? old : { count: 0, until: now + 15 * 60000 };
    entry.count++;
    attempts.set(address, entry);
    if (attempts.size > 1000)
      for (const [key, value] of attempts)
        if (value.until < now) attempts.delete(key);
    if (entry.count > 20)
      throw new ApiError(429, "Too many attempts. Try again in 15 minutes.");
  }
  function setSession(response: ServerResponse, actor: Actor) {
    response.setHeader(
      "Set-Cookie",
      `buna_session=${store.session(actor)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${config.production ? "; Secure" : ""}`,
    );
  }
  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    if (config.production)
      response.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    try {
      const url = new URL(request.url ?? "/", config.origin),
        method = request.method ?? "GET";
      if (
        method !== "GET" &&
        method !== "HEAD" &&
        request.headers.origin !== config.origin
      )
        throw new ApiError(403, "This request did not originate from Bună.");
      if (url.pathname === "/api/health")
        return json(response, 200, { ok: true });
      if (url.pathname === "/api/login" && method === "POST") {
        authRateLimit(request);
        const input = z
          .object({ email: emailSchema, password: z.string().max(256) })
          .parse(await body(request));
        const actor = store.login(input.email, input.password);
        setSession(response, actor);
        return json(response, 200, actor);
      }
      if (url.pathname === "/api/claim" && method === "POST") {
        authRateLimit(request);
        const input = z
          .object({
            token: z.string().min(32).max(128),
            password: passwordSchema,
          })
          .parse(await body(request));
        const actor = store.claim(input.token, input.password);
        setSession(response, actor);
        return json(response, 200, actor);
      }
      if (url.pathname.startsWith("/api/")) {
        const token = cookieToken(request),
          actor = store.actor(token);
        if (url.pathname === "/api/session" && method === "GET")
          return json(response, 200, actor);
        if (url.pathname === "/api/logout" && method === "POST") {
          store.db
            .prepare("DELETE FROM sessions WHERE hash=?")
            .run(digest(token));
          response.setHeader(
            "Set-Cookie",
            `buna_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${config.production ? "; Secure" : ""}`,
          );
          return json(response, 200, { ok: true });
        }
        if (url.pathname === "/api/state" && method === "GET")
          return json(response, 200, store.workspace());
        if (url.pathname === "/api/state" && method === "PUT") {
          const input = saveSchema.parse(await body(request)),
            current = store.workspace();
          if (input.revision !== current.revision)
            throw new ApiError(
              409,
              "The workspace changed. Your draft has not overwritten the newer version.",
            );
          authorizeSave(actor, current.state, input.state);
          return json(response, 200, store.save(input.state, input.revision));
        }
        if (url.pathname === "/api/import" && method === "POST") {
          owner(actor);
          const input = saveSchema.parse(await body(request)),
            current = store.workspace();
          if (input.revision !== current.revision)
            throw new ApiError(409, "Reload the workspace before importing.");
          const words = new Map(current.state.words.map((x) => [x.id, x])),
            homework = new Map(current.state.homework.map((x) => [x.id, x]));
          for (const word of input.state.words)
            if (!words.has(word.id))
              words.set(word.id, { ...word, reviewedByTeacher: false });
          for (const task of input.state.homework)
            if (!homework.has(task.id))
              homework.set(task.id, {
                ...task,
                work:
                  task.work.kind === "reviewed"
                    ? task.work.text.length
                      ? { kind: "submitted", text: task.work.text }
                      : { kind: "todo", draft: "" }
                    : task.work,
              });
          return json(
            response,
            200,
            store.save(
              {
                ...current.state,
                words: [...words.values()],
                homework: [...homework.values()],
                reviewCount: Math.max(
                  current.state.reviewCount,
                  input.state.reviewCount,
                ),
              },
              current.revision,
            ),
          );
        }
        if (url.pathname === "/api/invite" && method === "POST") {
          owner(actor);
          const input = z
            .object({ email: emailSchema })
            .parse(await body(request));
          if (!config.teacherEmail)
            throw new ApiError(
              503,
              "Configure Teacher’s email on the server before creating an invitation.",
            );
          if (input.email !== config.teacherEmail)
            throw new ApiError(
              403,
              "Invitations are restricted to Teacher’s configured email.",
            );
          if (input.email === config.ownerEmail)
            throw new ApiError(400, "Use Teacher’s email, not your own.");
          const teacher = z
            .object({ email: z.string() })
            .safeParse(
              store.db
                .prepare("SELECT email FROM users WHERE role='teacher'")
                .get(),
            );
          if (teacher.success && teacher.data.email !== input.email)
            throw new ApiError(
              409,
              "A teacher account already exists. Remove it through the server before changing the teacher.",
            );
          return json(response, 200, {
            url:
              config.origin +
              "/#/claim?token=" +
              store.invite(input.email, "teacher"),
          });
        }
        if (url.pathname === "/api/calendar/status" && method === "GET")
          return json(response, 200, calendar.status());
        if (url.pathname === "/api/calendar/connect" && method === "GET") {
          owner(actor);
          response.writeHead(302, { Location: calendar.begin(token) });
          return response.end();
        }
        if (url.pathname === "/api/calendar/callback" && method === "GET") {
          owner(actor);
          await calendar.callback(
            token,
            url.searchParams.get("state") ?? "",
            url.searchParams.get("code") ?? "",
          );
          response.writeHead(302, { Location: config.origin + "/#/settings" });
          return response.end();
        }
        if (url.pathname === "/api/calendar/sync" && method === "POST") {
          owner(actor);
          return json(response, 200, await calendar.sync());
        }
        if (url.pathname === "/api/availability" && method === "GET") {
          const input = z
            .object({
              date: z.iso.date(),
              duration: z.coerce.number().pipe(durationSchema),
            })
            .parse({
              date: url.searchParams.get("date"),
              duration: url.searchParams.get("duration"),
            });
          return json(response, 200, {
            slots: await calendar.slots(input.date, input.duration),
          });
        }
        if (url.pathname === "/api/bookings" && method === "POST")
          return json(
            response,
            201,
            await calendar.book(bookingSchema.parse(await body(request))),
          );
        throw new ApiError(404, "Unknown API endpoint.");
      }
      if (method !== "GET" && method !== "HEAD")
        throw new ApiError(405, "Method not allowed.");
      if (url.pathname !== "/" && url.pathname !== "/index.html")
        throw new ApiError(404, "Not found.");
      const html = await readFile(
        new URL("../dist/index.html", import.meta.url),
      );
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(method === "HEAD" ? undefined : html);
    } catch (error) {
      const status =
        error instanceof ApiError
          ? error.status
          : error instanceof z.ZodError
            ? 400
            : 500;
      json(response, status, {
        error:
          error instanceof ApiError
            ? error.message
            : error instanceof z.ZodError
              ? "Invalid request. Check the fields and try again."
              : "The server could not complete this request.",
      });
    }
  });
  return { server, store, calendar };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = configuration(),
    app = createApplication(config);
  app.server.listen(
    config.port,
    config.production ? "0.0.0.0" : "127.0.0.1",
    () =>
      process.stdout.write(`Bună server listening on port ${config.port}\n`),
  );
  process.on("SIGTERM", () =>
    app.server.close(() => {
      app.store.close();
      process.exit(0);
    }),
  );
}
