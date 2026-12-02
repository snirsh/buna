import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { stateSchema, durationSchema, type AppState } from "../src/model.ts";
import { Store, ApiError, studyAttemptSchema, type Actor } from "./store.ts";
import {
  Calendar,
  incomingWarningSchema,
  mayHaveSent,
  type CalendarConfig,
  type MailOutcome,
} from "./calendar.ts";
import { cancelRequestSchema } from "../src/cancellations.ts";
import { renderProposalEmail } from "./mail.ts";
import {
  authorizeSave,
  preserveStoredLearningFields,
  requireEnglishGlosses,
  requireEnglishOnImport,
} from "./policy.ts";
import { blankScores, submissionMatchesPrompt } from "../src/writing.ts";
import { bearerMatches, exportWords } from "./export.ts";
import {
  buildAnswerIndex,
  checkPracticeAnswer,
  meaningAnswers,
  practiceAliasesSchema,
  type AnswerIndex,
  type PracticeAliases,
} from "../src/practice.ts";
import { examCheckSchema, examDrillSchema } from "../src/exam.ts";
import { vocabRoundSchema } from "../src/vocab-drills.ts";
import { buildVocabRound } from "./vocab-round.ts";
import { checkSentenceAnswer, sentencesFor } from "../src/sentences.ts";
import { sentenceLoader } from "./sentences.ts";
import { enrichmentLoader, type EnrichmentQuery } from "./enrichment.ts";
import { isWordEntryId } from "../src/enrichment.ts";
import { topicIdSchema, topicResponseSchema } from "../src/topics.ts";
import {
  homeworkAttemptBatchInputSchema,
  homeworkAttemptBatchWriteSchema,
  homeworkAttemptInputSchema,
  homeworkAttemptsSchema,
  homeworkAttemptWriteSchema,
  homeworkCatalogSchema,
  type HomeworkCatalog,
  homeworkMarkInputSchema,
  planKeySchema,
} from "../src/lesson-homework.ts";
export type Config = CalendarConfig & {
  allowedOrigins: string[];
  databasePath: string;
  databaseUrl: string | null;
  vercel: boolean;
  port: number;
  production: boolean;
  exportToken?: string | null;
  /** Tests only. 0 turns off the forgot floor and its mail deadline. */
  passwordResetFloorMs?: number;
};
function bareOrigin(value: string, name: string, production: boolean) {
  if (!z.url().safeParse(value).success)
    throw new Error(`${name} must be a valid URL.`);
  const url = new URL(value);
  if (
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error(`${name} must be a bare origin.`);
  if (production && url.protocol !== "https:")
    throw new Error(`Production ${name} must use HTTPS.`);
  return url.origin;
}
export function configuration(env = process.env): Config {
  const production = env.NODE_ENV === "production",
    origin = bareOrigin(
      env.APP_ORIGIN ??
        (env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`
          : "http://127.0.0.1:3000"),
      "APP_ORIGIN",
      production,
    ),
    allowedOrigins = [
      ...new Set([
        origin,
        ...(env.APP_ALLOWED_ORIGINS ?? "")
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean)
          .map((entry) => bareOrigin(entry, "APP_ALLOWED_ORIGINS", production)),
      ]),
    ];
  const databaseUrl = env.DATABASE_URL ?? null;
  if ((production || env.VERCEL) && !databaseUrl)
    throw new Error(
      "DATABASE_URL is required in production. Local files are not durable on Vercel.",
    );
  return {
    origin,
    allowedOrigins,
    ownerEmail: env.OWNER_EMAIL
      ? z.email().parse(env.OWNER_EMAIL).toLowerCase()
      : null,
    teacherEmail: env.TEACHER_EMAIL
      ? z.email().parse(env.TEACHER_EMAIL).toLowerCase()
      : null,
    teacherName:
      z
        .string()
        .trim()
        .max(40)
        .parse(env.TEACHER_NAME ?? "") || "Teacher",
    vacationsCalendarTitle: env.VACATIONS_CALENDAR_TITLE?.trim() || null,
    googleClientId: env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
    encryptionKey: env.TOKEN_ENCRYPTION_KEY ?? "",
    databasePath: env.DATABASE_PATH ?? "./data/postgres",
    databaseUrl,
    vercel: env.VERCEL === "1",
    port: z.coerce
      .number()
      .int()
      .min(0)
      .max(65535)
      .parse(env.PORT ?? 3000),
    production,
    exportToken: env.BUNA_EXPORT_TOKEN || null,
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
  start: z.number().int().min(0).max(1439),
  duration: durationSchema,
  requestId: z.uuid(),
  acknowledgedWarnings: z.array(incomingWarningSchema).default([]),
});
const studyEventSchema = z.discriminatedUnion("kind", [
  studyAttemptSchema.extend({ kind: z.literal("attempt") }),
  z.object({ kind: z.literal("reset"), id: z.uuid() }),
]);
async function body(request: IncomingMessage): Promise<unknown> {
  if (!request.headers["content-type"]?.startsWith("application/json"))
    throw new ApiError(415, "Send JSON.");
  if ("body" in request && request.body !== undefined) {
    try {
      const encoded =
        typeof request.body === "string"
          ? request.body
          : JSON.stringify(request.body);
      if (typeof encoded !== "string") throw new ApiError(400, "Invalid JSON.");
      if (Buffer.byteLength(encoded) > 1024 * 1024)
        throw new ApiError(413, "This request is too large.");
      return JSON.parse(encoded);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(400, "Invalid JSON.");
    }
  }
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
/** Error names safe to log. pg names its query errors "error". */
const errorNames = [
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "AbortError",
  "TimeoutError",
  "ZodError",
  "ApiError",
  "GoogleError",
  "DatabaseError",
  "error",
] as const;
type Failed = {
  outcome: "error";
  reason: (typeof errorNames)[number] | "unknown";
};
/** What happened to the reset token after a mail that did not go out. */
type Cleanup = "kept" | "deleted";
type ResetRequestLog =
  | { outcome: "rate_limited"; scope: "ip" | "email" }
  | { outcome: "forbidden_origin" | "invalid_input" | "no_match" | "sent" }
  | (Extract<MailOutcome, { outcome: "send_failed" }> & { cleanup: Cleanup })
  | (Failed & { cleanup?: Cleanup });
function failed(error: unknown): Failed {
  const name = error instanceof Error ? error.name : undefined;
  return {
    outcome: "error",
    reason: errorNames.find((known) => known === name) ?? "unknown",
  };
}
/** One line per forgot request, for searching Vercel logs. Never names the account. */
function logResetRequest(entry: ResetRequestLog, sender: string | null) {
  const field = (key: string, value: string | number | undefined) =>
    value === undefined
      ? []
      : [
          `${key}=${String(value)
            .replace(/[^A-Za-z0-9_.:-]/g, "_")
            .slice(0, 64)}`,
        ];
  const mailed = entry.outcome === "sent" || entry.outcome === "send_failed";
  const line = [
    "password_reset_request",
    ...field("outcome", entry.outcome),
    ...field("scope", "scope" in entry ? entry.scope : undefined),
    ...field("reason", "reason" in entry ? entry.reason : undefined),
    ...field("stage", "stage" in entry ? entry.stage : undefined),
    ...field("status", "status" in entry ? entry.status : undefined),
    ...field("code", "code" in entry ? entry.code : undefined),
    ...field(
      "gmail_reason",
      "gmailReason" in entry ? entry.gmailReason : undefined,
    ),
    ...field("cleanup", "cleanup" in entry ? entry.cleanup : undefined),
    ...(mailed && sender
      ? [`sender=${sender[0]}***${sender.slice(sender.indexOf("@"))}`]
      : []),
  ].join(" ");
  if (entry.outcome === "send_failed" || entry.outcome === "error")
    console.error(line);
  else console.log(line);
}
function cookieToken(request: IncomingMessage) {
  const value = request.headers.cookie
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("buna_session="))
    ?.slice(13);
  return value ?? "";
}
/** Accept-Encoding lists gzip with a quality above zero: "gzip;q=0" refuses it. */
function acceptsGzip(request: IncomingMessage) {
  return (request.headers["accept-encoding"] ?? "").split(",").some((entry) => {
    const [coding, ...params] = entry
      .split(";")
      .map((part) => part.trim().toLowerCase());
    const quality = params.find((param) => param.startsWith("q="));
    return coding === "gzip" && (!quality || Number(quality.slice(2)) > 0);
  });
}
function owner(actor: Actor) {
  if (actor.role !== "student")
    throw new ApiError(403, "Only Snir can manage this connection.");
}
/**
 * `?topic=<sphere>`, `?plan=<plan key>` or `?keys=<k1>,<k2>`, read from the raw
 * query string: the client percent-encodes each key and joins them with literal
 * commas, since a phrase can hold a comma. A topic the app does not have asks
 * for nothing.
 */
function enrichmentQuery(search: string): EnrichmentQuery {
  const asked = [
    ...search.slice(1).matchAll(/(?:^|&)(topic|plan|keys)(?:=([^&]*))?(?=&|$)/gu),
  ];
  const [only] = asked;
  if (asked.length !== 1 || !only)
    throw new ApiError(400, "Ask for one topic, one plan or a list of keys.");
  const [, name, value = ""] = only;
  if (name === "topic") {
    const topic = topicIdSchema.safeParse(decodeQueryPart(value));
    return topic.success ? { topic: topic.data } : { keys: [] };
  }
  if (name === "plan") {
    const plan = planKeySchema.safeParse(decodeQueryPart(value));
    if (!plan.success)
      throw new ApiError(400, "A plan is a lesson plan's key, such as 07.");
    return { plan: plan.data };
  }
  const keys = value.split(",").map(decodeQueryPart);
  if (keys.length > 100)
    throw new ApiError(400, "Ask for at most 100 keys at a time.");
  if (!keys.every(isWordEntryId))
    throw new ApiError(400, "Each key is w: and a word key.");
  return { keys: [...new Set(keys)] };
}
function decodeQueryPart(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new ApiError(400, "The query is not percent-encoded correctly.");
  }
}
/** The saved practice-accepted-answers value, parsed. */
function practiceAliases(saved: string | null): PracticeAliases {
  return saved ? practiceAliasesSchema.parse(JSON.parse(saved)) : {};
}
function catalogFor(actor: Actor, catalog: HomeworkCatalog): HomeworkCatalog {
  if (actor.role === "teacher") return catalog;
  return {
    plans: catalog.plans.map((plan) => {
      if (plan.format !== "v2") return plan;
      const { hiddenLegacyRows: _hidden, ...rest } = plan;
      return rest;
    }),
  };
}

function json(
  response: ServerResponse,
  status: number,
  value: unknown,
  headers: Record<string, string> = {},
) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...headers,
  });
  response.end(JSON.stringify(value));
}
async function requireWritingPrompts(
  store: Store,
  previous: AppState,
  next: AppState,
) {
  const added = next.homework.filter(
    (task) =>
      task.writing && !previous.homework.some((old) => old.id === task.id),
  );
  if (!added.length) return;
  const prompts = new Map(
    (await store.writingPrompts()).map((prompt) => [prompt.id, prompt]),
  );
  for (const task of added) {
    const prompt = task.writing
      ? prompts.get(task.writing.promptId)
      : undefined;
    if (!task.writing || !prompt || !submissionMatchesPrompt(task, prompt))
      throw new ApiError(
        400,
        prompt
          ? "This submission does not match the saved prompt. Reload Writing and submit it again."
          : "That writing prompt is not in the app. Reload Writing and choose it again.",
      );
  }
}
export async function createApplication(config: Config) {
  const store = await Store.open(config.databasePath, config.databaseUrl);
  const sentences = sentenceLoader(store);
  const enrichment = enrichmentLoader(store);
  // Every word's answers in one direction, rebuilt when the workspace or the
  // private aliases change, so a check compares against them cheaply.
  const answerIndexes = new Map<string, { key: string; index: AnswerIndex }>();
  function answerIndex(
    direction: "meaning" | "romanian",
    key: string,
    build: () => { wordId: string; answers: string[] }[],
  ) {
    const cached = answerIndexes.get(direction);
    if (cached?.key === key) return cached.index;
    const index = buildAnswerIndex(build());
    answerIndexes.set(direction, { key, index });
    return index;
  }
  let calendar: Calendar;
  try {
    calendar = new Calendar(store, config);
  } catch (error) {
    await store.close().catch(() => undefined);
    throw error;
  }
  async function authRateLimit(request: IncomingMessage) {
    const forwarded = config.vercel ? request.headers["x-real-ip"] : undefined;
    const address =
      typeof forwarded === "string"
        ? forwarded
        : (request.socket.remoteAddress ?? "unknown");
    if (!(await store.consumeAuthAttempt(address, 20)))
      throw new ApiError(429, "Too many attempts. Try again in 15 minutes.");
  }
  function sessionCookie(response: ServerResponse, session: string) {
    response.setHeader(
      "Set-Cookie",
      `buna_session=${session}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${config.production ? "; Secure" : ""}`,
    );
  }
  async function setSession(response: ServerResponse, actor: Actor) {
    sessionCookie(response, await store.session(actor));
  }
  /** Without OWNER_EMAIL there is no owner, so no student account gets in. */
  function admit(actor: Actor) {
    if (actor.role === "student" && !config.ownerEmail)
      throw new ApiError(
        403,
        "Owner sign-in is disabled until OWNER_EMAIL is configured.",
      );
    return actor;
  }
  const handler = async (
    request: IncomingMessage,
    response: ServerResponse,
  ) => {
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
        !config.allowedOrigins.includes(request.headers.origin ?? "")
      ) {
        if (url.pathname === "/api/password/forgot" && method === "POST")
          logResetRequest({ outcome: "forbidden_origin" }, config.ownerEmail);
        throw new ApiError(403, "This request did not originate from Bună.");
      }
      if (url.pathname === "/api/health")
        return json(response, 200, { ok: true });
      if (url.pathname === "/api/login" && method === "POST") {
        await authRateLimit(request);
        const input = z
          .object({ email: emailSchema, password: z.string().max(256) })
          .parse(await body(request));
        const { actor, session } = await store.login(
          input.email,
          input.password,
        );
        admit(actor);
        sessionCookie(response, session);
        return json(response, 200, actor);
      }
      if (url.pathname === "/api/claim" && method === "POST") {
        await authRateLimit(request);
        const input = z
          .object({
            token: z.string().min(32).max(128),
            password: passwordSchema,
          })
          .parse(await body(request));
        const actor = admit(
          await store.claim(input.token, input.password, config.teacherName),
        );
        await setSession(response, actor);
        return json(response, 200, actor);
      }
      if (url.pathname === "/api/password/forgot" && method === "POST") {
        let email: string;
        try {
          await authRateLimit(request);
          ({ email } = z
            .object({ email: emailSchema })
            .parse(await body(request)));
        } catch (error) {
          logResetRequest(
            error instanceof ApiError && error.status === 429
              ? { outcome: "rate_limited", scope: "ip" }
              : error instanceof ApiError || error instanceof z.ZodError
                ? { outcome: "invalid_input" }
                : failed(error),
            config.ownerEmail,
          );
          throw error;
        }
        let result: ResetRequestLog,
          token: string | null = null;
        try {
          if (!(await store.consumeAuthAttempt(`reset:${email}`, 3)))
            result = { outcome: "rate_limited", scope: "email" };
          else {
            token = await store.createPasswordReset(email);
            result = { outcome: "no_match" };
          }
        } catch (error) {
          result = failed(error);
        }
        // The floor and the mail deadline start together once the DB work is
        // done. A slow DB cannot eat the mail budget, and mail stops at 80% of
        // the floor, so a real account cannot answer later than an unknown one.
        const floorMs = config.passwordResetFloorMs ?? 3000,
          floor = delay(floorMs),
          deadline =
            floorMs > 0 ? AbortSignal.timeout(floorMs * 0.8) : undefined;
        if (token)
          try {
            const origin =
              config.allowedOrigins.find(
                (allowed) => allowed === request.headers.origin,
              ) ?? config.origin;
            const mail = await calendar
              .sendPasswordReset(
                email,
                `${origin}/#/reset?token=${token}`,
                deadline,
              )
              .catch(failed);
            if (mail.outcome === "sent") result = mail;
            else {
              // Keep a link Gmail may deliver. The delete matches this
              // request's own hash, so it never removes a newer request's link.
              const kept = mail.outcome === "send_failed" && mayHaveSent(mail);
              if (!kept) await store.deletePasswordReset(token);
              result = { ...mail, cleanup: kept ? "kept" : "deleted" };
            }
          } catch (error) {
            result = failed(error);
          }
        logResetRequest(result, config.ownerEmail);
        await floor;
        return json(response, 200, { ok: true });
      }
      if (url.pathname === "/api/password/reset" && method === "POST") {
        await authRateLimit(request);
        const input = z
          .object({ token: z.string(), password: passwordSchema })
          .parse(await body(request));
        await setSession(
          response,
          admit(await store.resetPassword(input.token, input.password)),
        );
        return json(response, 200, { ok: true });
      }
      if (url.pathname === "/api/export/words" && method === "GET") {
        // Read-only: owner session or the configured bearer token. Never writes.
        const authorization = request.headers.authorization;
        if (authorization !== undefined) {
          if (!bearerMatches(authorization, config.exportToken)) {
            await authRateLimit(request);
            throw new ApiError(401, "Export access denied.");
          }
        } else {
          const actor = admit(await store.actor(cookieToken(request)));
          if (actor.role !== "student")
            throw new ApiError(403, "Only Snir can export words.");
        }
        const { state, revision } = await store.workspace();
        return json(
          response,
          200,
          exportWords(
            state,
            revision,
            await store.getSecret("practice-accepted-answers"),
          ),
        );
      }
      if (url.pathname === "/api/session" && method === "GET") {
        // The name is not secret, and the sign-in screen names the teacher too.
        const { teacherName } = config;
        try {
          const actor = admit(await store.actor(cookieToken(request)));
          return json(response, 200, { ...actor, teacherName });
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error;
          return json(response, 401, { error: error.message, teacherName });
        }
      }
      if (url.pathname.startsWith("/api/")) {
        const token = cookieToken(request),
          actor = admit(await store.actor(token));
        if (url.pathname === "/api/practice/check" && method === "POST") {
          owner(actor);
          const input = z
            .object({
              wordId: z.string().min(1),
              direction: z.enum(["meaning", "romanian", "sentence"]),
              prompt: z.string(),
              answer: z.string().trim().min(1).max(500),
            })
            .parse(await body(request));
          const { state, revision } = await store.workspace();
          const word = state.words.find((word) => word.id === input.wordId);
          if (!word)
            throw new ApiError(
              404,
              "This word was removed. Reload your vocabulary.",
            );
          const romanianIndex = () => ({
            index: answerIndex("romanian", String(revision), () =>
              state.words.map(({ id, romanian }) => ({
                wordId: id,
                answers: [romanian],
              })),
            ),
            wordId: word.id,
          });
          if (input.direction === "sentence") {
            // Practice rotates a word's sentences, so any current one is a valid prompt.
            const { index } = await sentences();
            const sentence = sentencesFor(index, word).find(
              ({ ro }) => ro === input.prompt,
            );
            if (!sentence)
              throw new ApiError(
                409,
                "This sentence changed. Reload practice before checking it.",
              );
            return json(
              response,
              200,
              checkSentenceAnswer(
                input.answer,
                sentence,
                word.romanian,
                romanianIndex(),
              ),
            );
          }
          const reverse = input.direction === "romanian";
          if (input.prompt !== (reverse ? word.meaning : word.romanian))
            throw new ApiError(
              409,
              "This word changed. Reload practice before checking it.",
            );
          if (reverse)
            return json(
              response,
              200,
              checkPracticeAnswer({
                answer: input.answer,
                expected: word.romanian,
                others: romanianIndex(),
              }),
            );
          const saved = await store.getSecret("practice-accepted-answers");
          const aliases = practiceAliases(saved);
          const [, ...accepted] = meaningAnswers(word, aliases);
          return json(
            response,
            200,
            checkPracticeAnswer({
              answer: input.answer,
              expected: word.meaning,
              accepted,
              others: {
                index: answerIndex(
                  "meaning",
                  `${revision}|${saved ?? ""}`,
                  () =>
                    state.words.map((other) => ({
                      wordId: other.id,
                      answers: meaningAnswers(other, aliases),
                    })),
                ),
                wordId: word.id,
              },
            }),
          );
        }
        if (url.pathname === "/api/writing" && method === "GET")
          return json(
            response,
            200,
            {
              prompts: await store.writingPrompts(),
              phrases: await store.phraseBank(),
            },
            { "Cache-Control": "no-store" },
          );
        if (url.pathname === "/api/lesson-homework" && method === "GET")
          return json(
            response,
            200,
            homeworkCatalogSchema.parse(
              catalogFor(actor, await store.lessonHomeworkCatalog()),
            ),
            { "Cache-Control": "no-store" },
          );
        if (
          url.pathname === "/api/lesson-homework/attempts" &&
          method === "POST"
        ) {
          const input = homeworkAttemptInputSchema.parse(await body(request));
          return json(
            response,
            200,
            homeworkAttemptWriteSchema.parse(
              await store.recordHomeworkAttempt(actor, input),
            ),
          );
        }
        if (
          url.pathname === "/api/lesson-homework/attempts/batch" &&
          method === "POST"
        ) {
          const input = homeworkAttemptBatchInputSchema.parse(
            await body(request),
          );
          return json(
            response,
            200,
            homeworkAttemptBatchWriteSchema.parse(
              await store.recordHomeworkAttempts(actor, input.attempts),
            ),
          );
        }
        if (
          url.pathname === "/api/lesson-homework/attempts/mark-correct" &&
          method === "POST"
        ) {
          const input = homeworkMarkInputSchema.parse(await body(request));
          return json(
            response,
            200,
            homeworkAttemptWriteSchema.parse(
              await store.markHomeworkCorrect(actor, input.itemId),
            ),
          );
        }
        if (
          url.pathname === "/api/lesson-homework/attempts" &&
          method === "GET"
        ) {
          const email =
            actor.role === "student" ? actor.email : config.ownerEmail;
          const plan = url.searchParams.get("plan");
          const planKey = plan === null ? null : planKeySchema.parse(plan);
          return json(
            response,
            200,
            homeworkAttemptsSchema.parse({
              attempts: email
                ? await store.latestHomeworkAttempts(email, planKey)
                : [],
            }),
            { "Cache-Control": "no-store" },
          );
        }
        if (url.pathname === "/api/exam/drills" && method === "GET") {
          owner(actor);
          return json(
            response,
            200,
            examDrillSchema.parse(await store.examDrills(actor.email)),
          );
        }
        if (url.pathname === "/api/vocab/round" && method === "GET") {
          owner(actor);
          const { state } = await store.workspace();
          const aliases = practiceAliases(
            await store.getSecret("practice-accepted-answers"),
          );
          return json(
            response,
            200,
            vocabRoundSchema.parse(buildVocabRound(state.words, aliases)),
            { "Cache-Control": "no-store" },
          );
        }
        if (url.pathname === "/api/exam/attempts" && method === "POST") {
          owner(actor);
          const input = z
            .object({
              itemId: z.string().trim().min(1).max(80),
              answer: z.string().trim().min(1).max(200),
              seconds: z.number().int().min(0).max(7200),
              strict: z.boolean().optional(),
            })
            .parse(await body(request));
          return json(
            response,
            200,
            examCheckSchema.parse(
              await store.recordExamAttempt({
                email: actor.email,
                itemId: input.itemId,
                answer: input.answer,
                seconds: input.seconds,
                strict: input.strict ?? false,
              }),
            ),
          );
        }
        if (url.pathname === "/api/topics" && method === "GET") {
          if (actor.role !== "student")
            throw new ApiError(
              403,
              "Topic packs are in Snir's learning space.",
            );
          return json(
            response,
            200,
            topicResponseSchema.parse({
              assignments: await store.wordTopics(),
            }),
          );
        }
        if (url.pathname === "/api/practice/sentences" && method === "GET") {
          owner(actor);
          const gzip = acceptsGzip(request);
          const loaded = await sentences();
          response.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            Vary: "Accept-Encoding",
            ...(gzip ? { "Content-Encoding": "gzip" } : {}),
          });
          return response.end(gzip ? loaded.gzip : loaded.body);
        }
        if (url.pathname === "/api/enrichment" && method === "GET") {
          const gzip = acceptsGzip(request);
          const loaded = await enrichment(enrichmentQuery(url.search));
          const sent = gzip ? await loaded.gzip() : loaded.body;
          response.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            Vary: "Accept-Encoding",
            ...(gzip ? { "Content-Encoding": "gzip" } : {}),
          });
          return response.end(sent);
        }
        if (url.pathname === "/api/study/events" && method === "POST") {
          const input = studyEventSchema.parse(await body(request));
          return json(
            response,
            200,
            input.kind === "reset"
              ? await store.resetStudyProgress(actor, input.id)
              : await store.recordStudyAttempt(actor, input),
          );
        }
        if (url.pathname === "/api/logout" && method === "POST") {
          await store.logout(token);
          response.setHeader(
            "Set-Cookie",
            `buna_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${config.production ? "; Secure" : ""}`,
          );
          return json(response, 200, { ok: true });
        }
        if (url.pathname === "/api/state" && method === "GET")
          return json(response, 200, await store.workspace());
        if (url.pathname === "/api/state" && method === "PUT") {
          const raw = await body(request),
            current = await store.workspace(),
            input = saveSchema.parse(
              preserveStoredLearningFields(raw, current.state),
            );
          if (input.revision !== current.revision)
            throw new ApiError(
              409,
              "The workspace changed. Your draft has not overwritten the newer version.",
            );
          authorizeSave(actor, current.state, input.state);
          requireEnglishGlosses(current.state.words, input.state.words);
          await requireWritingPrompts(store, current.state, input.state);
          return json(
            response,
            200,
            await store.save(input.state, input.revision),
          );
        }
        if (url.pathname === "/api/import" && method === "POST") {
          owner(actor);
          const raw = await body(request),
            current = await store.workspace(),
            input = saveSchema.parse(
              preserveStoredLearningFields(raw, current.state),
            );
          if (input.revision !== current.revision)
            throw new ApiError(409, "Reload the workspace before importing.");
          requireEnglishOnImport(current.state.words, input.state.words);
          const words = new Map(current.state.words.map((x) => [x.id, x])),
            homework = new Map(current.state.homework.map((x) => [x.id, x]));
          for (const word of input.state.words)
            if (!words.has(word.id))
              words.set(word.id, { ...word, reviewedByTeacher: false });
          for (const task of input.state.homework)
            if (!homework.has(task.id))
              homework.set(task.id, {
                ...task,
                ...(task.writing
                  ? { writing: { ...task.writing, scores: blankScores() } }
                  : {}),
                work:
                  task.work.kind === "reviewed"
                    ? task.work.text.length
                      ? { kind: "submitted", text: task.work.text }
                      : { kind: "todo", draft: "" }
                    : task.work,
              });
          const imported = {
            ...current.state,
            words: [...words.values()],
            homework: [...homework.values()],
            reviewCount: Math.max(
              current.state.reviewCount,
              input.state.reviewCount,
            ),
          };
          await requireWritingPrompts(store, current.state, imported);
          return json(
            response,
            200,
            await store.save(imported, current.revision),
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
              `Configure ${config.teacherName}’s email on the server before creating an invitation.`,
            );
          if (input.email !== config.teacherEmail)
            throw new ApiError(
              403,
              `Invitations are restricted to ${config.teacherName}’s configured email.`,
            );
          if (input.email === config.ownerEmail)
            throw new ApiError(
              400,
              `Use ${config.teacherName}’s email, not your own.`,
            );
          const teacher = await store.teacherEmail();
          if (teacher && teacher !== input.email)
            throw new ApiError(
              409,
              "A teacher account already exists. Remove it through the server before changing the teacher.",
            );
          return json(response, 200, {
            url:
              config.origin +
              "/#/claim?token=" +
              (await store.invite(input.email, "teacher")),
          });
        }
        if (url.pathname === "/api/calendar/status" && method === "GET")
          return json(response, 200, await calendar.status());
        if (url.pathname === "/api/email/connect" && method === "GET") {
          response.writeHead(302, {
            Location: await calendar.begin({
              actor,
              session: token,
              purpose: "email",
            }),
          });
          return response.end();
        }
        if (url.pathname === "/api/calendar/connect" && method === "GET") {
          response.writeHead(302, {
            Location: await calendar.begin({ actor, session: token }),
          });
          return response.end();
        }
        if (url.pathname === "/api/calendar/callback" && method === "GET") {
          const connectionKind = await calendar.callback({
            actor,
            session: token,
            state: url.searchParams.get("state") ?? "",
            code: url.searchParams.get("code") ?? "",
          });
          response.writeHead(302, {
            Location:
              config.origin +
              (connectionKind === "email"
                ? "/#/settings"
                : actor.role === "teacher"
                  ? "/#/lessons"
                  : "/#/settings"),
          });
          return response.end();
        }
        if (url.pathname === "/api/calendar/sync" && method === "POST") {
          owner(actor);
          return json(response, 200, await calendar.sync());
        }
        if (url.pathname === "/api/scheduling-warnings" && method === "GET") {
          const input = z
            .object({
              date: z.iso.date(),
              start: z.coerce.number().int().min(0).max(1439),
              duration: z.coerce.number().pipe(durationSchema),
              lessonId: z.string().optional(),
            })
            .parse(Object.fromEntries(url.searchParams));
          return json(response, 200, {
            warnings: await calendar.schedulingWarnings(actor, input),
          });
        }
        if (url.pathname === "/api/availability-day" && method === "GET") {
          const input = z
            .object({
              date: z.iso.date(),
              duration: z.coerce.number().pipe(durationSchema),
              lessonId: z.string().optional(),
            })
            .parse(Object.fromEntries(url.searchParams));
          return json(
            response,
            200,
            await calendar.availabilityDay(actor, input),
          );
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
        if (url.pathname === "/api/cancellations" && method === "GET")
          return json(response, 200, {
            cancellations: await calendar.cancellations(actor),
          });
        if (url.pathname === "/api/cancellations" && method === "POST")
          return json(
            response,
            200,
            await calendar.cancelLesson(
              actor,
              cancelRequestSchema.parse(await body(request)),
            ),
          );
        const cancellationRoute = /^\/api\/cancellations\/([^/]+)\/retry$/.exec(
          url.pathname,
        );
        if (cancellationRoute && method === "POST")
          return json(
            response,
            200,
            await calendar.retryCancellation(
              actor,
              z.uuid().parse(cancellationRoute[1]),
            ),
          );
        if (url.pathname === "/api/proposals" && method === "GET")
          return json(response, 200, {
            proposals: await calendar.proposals(actor),
          });
        if (url.pathname === "/api/proposals" && method === "POST") {
          const input = bookingSchema
            .extend({ lessonId: z.string() })
            .parse(await body(request));
          return json(response, 201, await calendar.propose(actor, input));
        }
        if (
          url.pathname === "/api/reschedule-availability" &&
          method === "GET"
        ) {
          const input = z
            .object({
              lessonId: z.string(),
              date: z.iso.date(),
              duration: z.coerce.number().pipe(durationSchema),
            })
            .parse(Object.fromEntries(url.searchParams));
          return json(response, 200, {
            slots: await calendar.rescheduleSlots(
              actor,
              input.lessonId,
              input.date,
              input.duration,
            ),
          });
        }
        const proposalRoute =
          /^\/api\/proposals\/([^/]+)(?:\/(decision|email|email-preview))?$/.exec(
            url.pathname,
          );
        if (proposalRoute) {
          const id = z.uuid().parse(proposalRoute[1]);
          if (!proposalRoute[2] && method === "GET")
            return json(response, 200, await calendar.proposal(actor, id));
          if (proposalRoute[2] === "decision" && method === "POST") {
            const { action } = z
              .object({ action: z.enum(["accept", "decline", "withdraw"]) })
              .parse(await body(request));
            return json(
              response,
              200,
              await calendar.decide(actor, id, action),
            );
          }
          if (proposalRoute[2] === "email-preview" && method === "GET") {
            const proposal = await calendar.proposal(actor, id);
            const mail = renderProposalEmail(proposal);
            response.writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            });
            return response.end(mail.html);
          }
          if (proposalRoute[2] === "email" && method === "POST")
            return json(response, 200, await calendar.emailProposal(actor, id));
        }
        if (url.pathname === "/api/bookings" && method === "POST")
          return json(
            response,
            201,
            await calendar.requestBooking(
              actor,
              bookingSchema.parse(await body(request)),
            ),
          );
        throw new ApiError(404, "Unknown API endpoint.");
      }
      if (method !== "GET" && method !== "HEAD")
        throw new ApiError(405, "Method not allowed.");
      const publicFile = new Map([
        ["/about.html", ["about.html", "text/html; charset=utf-8"]],
        ["/privacy.html", ["privacy.html", "text/html; charset=utf-8"]],
        ["/information.css", ["information.css", "text/css; charset=utf-8"]],
        ["/brand/buna-logo.svg", ["brand/buna-logo.svg", "image/svg+xml"]],
        ["/brand/buna-icon.svg", ["brand/buna-icon.svg", "image/svg+xml"]],
        ["/brand/buna-logo.png", ["brand/buna-logo.png", "image/png"]],
        ["/brand/favicon-32.png", ["brand/favicon-32.png", "image/png"]],
        [
          "/brand/apple-touch-icon.png",
          ["brand/apple-touch-icon.png", "image/png"],
        ],
        ["/figtree-400.woff2", ["figtree-400.woff2", "font/woff2"]],
        ["/figtree-600.woff2", ["figtree-600.woff2", "font/woff2"]],
        [
          "/figtree-license.txt",
          ["figtree-license.txt", "text/plain; charset=utf-8"],
        ],
      ]).get(url.pathname);
      if (publicFile) {
        const [file, contentType] = publicFile;
        const content = await readFile(
          new URL(`../public/${file}`, import.meta.url),
        );
        response.writeHead(200, { "Content-Type": contentType });
        return response.end(method === "HEAD" ? undefined : content);
      }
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
  };
  const server = createServer(handler);
  return { server, store, calendar, handler };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = configuration(),
    app = await createApplication(config);
  app.server.listen(
    config.port,
    config.production ? "0.0.0.0" : "127.0.0.1",
    () =>
      process.stdout.write(`Bună server listening on port ${config.port}\n`),
  );
  process.on("SIGTERM", () =>
    app.server.close(async () => {
      await app.store.close();
      process.exit(0);
    }),
  );
}
