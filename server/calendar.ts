import type { DayAvailability } from "../src/availability.ts";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { z } from "zod";
import {
  warningSchema,
  type SchedulingWarning,
  proposalStatusSchema,
  scheduleSchema,
  type Proposal,
} from "../src/proposals.ts";
import {
  cancelRequestSchema,
  cancellationSchema,
  type CancelRequest,
  type Cancellation,
} from "../src/cancellations.ts";
import { gmailCancellationRaw, gmailRaw, passwordResetRaw } from "./mail.ts";
/** Rows and clients from before the rename prefix these keys with the teacher's name, kept here only as its SHA-256; read them as teacher-*. */
export const legacyWarningPrefixDigests = new Set([
  "e5d503d4582229c4c9abe250e49654765c885eb49bb49df7f1861bb79fc7346e",
]);
const prefixedWarning = /^([a-z]+)-(busy|unknown)$/;
export const incomingWarningSchema = z.preprocess((value) => {
  const match = typeof value === "string" ? prefixedWarning.exec(value) : null;
  return match &&
    legacyWarningPrefixDigests.has(
      createHash("sha256").update(match[1]).digest("hex"),
    )
    ? `teacher-${match[2]}`
    : value;
}, warningSchema);
const proposalBodySchema = z.object({
  kind: z.literal("reschedule").default("reschedule"),
  warnings: z.array(incomingWarningSchema).default([]),
  request: z.string(),
  title: z.string(),
  original: scheduleSchema,
  suggested: scheduleSchema,
  etag: z.string(),
  start: z.string(),
  end: z.string(),
});
const proposalRowSchema = z.object({
  id: z.uuid(),
  event_id: z.string(),
  proposer: z.email(),
  recipient: z.email(),
  body: z.string(),
  status: proposalStatusSchema,
  created: z.coerce.number(),
  expires: z.coerce.number(),
  email_state: z.enum(["unsent", "attempted", "sent", "unknown"]),
});
type ProposalRow = z.infer<typeof proposalRowSchema>;
const bookingRequestBodySchema = z.object({
  kind: z.literal("booking"),
  request: z.string(),
  suggested: scheduleSchema,
  warnings: z.array(incomingWarningSchema),
});
const cancellationBodySchema = z.object({
  request: cancelRequestSchema,
  lesson: stateSchema.shape.lessons.element,
  etag: z.string(),
});
const cancellationRowSchema = z.object({
  id: z.uuid(),
  event_id: z.string(),
  actor: z.email(),
  actor_name: z.string(),
  recipient: z.email(),
  body: z.string(),
  status: cancellationSchema.shape.status,
  created: z.coerce.number(),
  email_state: cancellationSchema.shape.email,
});
type CancellationRow = z.infer<typeof cancellationRowSchema>;

import {
  addDays,
  bookingStarts,
  bookingWindow,
  durationSchema,
  stateSchema,
  type Duration,
  type Lesson,
} from "../src/model.ts";
import {
  ApiError,
  Store,
  digest,
  secret,
  type Workspace,
  type Actor,
} from "./store.ts";
export type CalendarConfig = {
  origin: string;
  ownerEmail: string | null;
  teacherEmail: string | null;
  /** TEACHER_NAME, shown wherever the UI or a message names the teacher. */
  teacherName: string;
  /** VACATIONS_CALENDAR_TITLE. Null: no vacations calendar is discovered. */
  vacationsCalendarTitle: string | null;
  googleClientId: string;
  googleClientSecret: string;
  encryptionKey: string;
};
type CalendarAccount = "owner" | "teacher" | "mail";
/**
 * Google's error codes that the reset log may carry. Anything else Google
 * sends is dropped, so the log never repeats a string Google chose.
 */
const oauthErrors = z.enum([
  "invalid_request",
  "invalid_client",
  "invalid_grant",
  "unauthorized_client",
  "unsupported_grant_type",
  "invalid_scope",
  "access_denied",
  "admin_policy_enforced",
  "org_internal",
  "deleted_client",
  "disabled_client",
  "server_error",
  "temporarily_unavailable",
]);
const gmailStatuses = z.enum([
  "CANCELLED",
  "UNKNOWN",
  "INVALID_ARGUMENT",
  "DEADLINE_EXCEEDED",
  "NOT_FOUND",
  "ALREADY_EXISTS",
  "PERMISSION_DENIED",
  "UNAUTHENTICATED",
  "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION",
  "ABORTED",
  "OUT_OF_RANGE",
  "UNIMPLEMENTED",
  "INTERNAL",
  "UNAVAILABLE",
  "DATA_LOSS",
]);
const gmailReasons = z.enum([
  "badRequest",
  "invalid",
  "invalidArgument",
  "invalidParameter",
  "required",
  "parseError",
  "authError",
  "unauthorized",
  "forbidden",
  "insufficientPermissions",
  "accessNotConfigured",
  "domainPolicy",
  "notFound",
  "conflict",
  "failedPrecondition",
  "limitExceeded",
  "quotaExceeded",
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "dailyLimitExceeded",
  "backendError",
  "internalError",
]);
/** Google answered and refused, so it did not take the mail. */
type Refusal =
  | {
      reason: "token_refresh_failed";
      status: number;
      code?: z.infer<typeof oauthErrors>;
    }
  | {
      reason: "gmail_error";
      status: number;
      code?: z.infer<typeof gmailStatuses> | number;
      gmailReason?: z.infer<typeof gmailReasons>;
    };
/** What a failed Google call can tell. */
type GoogleFailure = { reason: "network" | "unconfirmed" } | Refusal;
/**
 * Why a mail did not go out. `stage` is `send` once the Gmail send request
 * was made, from which point Gmail may have the mail.
 */
export type MailFailure =
  | { reason: "not_configured" | "no_mail_token" | "unconfirmed" }
  | { reason: "timed_out" | "network"; stage: "token" | "send" }
  | Refusal;
/** Whether Gmail may have accepted the mail, so its link has to keep working. */
export function mayHaveSent(failure: MailFailure) {
  return (
    failure.reason === "unconfirmed" ||
    ("stage" in failure && failure.stage === "send")
  );
}
export type MailOutcome =
  { outcome: "sent" } | ({ outcome: "send_failed" } & MailFailure);
/**
 * An ApiError that also says which Google step failed. `failure` may read the
 * error body, so only a caller that asks for it waits on that read, and never
 * past `deadline`.
 */
export class GoogleError extends ApiError {
  failure: (deadline?: AbortSignal) => Promise<GoogleFailure>;
  constructor(
    status: number,
    message: string,
    failure: (deadline?: AbortSignal) => Promise<GoogleFailure>,
  ) {
    super(status, message);
    this.failure = failure;
  }
}
/** Resolves once `deadline` has fired, and never when there is none. */
function expiry(deadline: AbortSignal | undefined) {
  return new Promise<undefined>((resolve) => {
    if (deadline?.aborted) resolve(undefined);
    deadline?.addEventListener("abort", () => resolve(undefined), {
      once: true,
    });
  });
}
const oauthErrorSchema = z.object({
  error: oauthErrors.optional().catch(undefined),
});
const gmailErrorSchema = z.object({
  error: z.object({
    code: z.number().optional(),
    status: gmailStatuses.optional().catch(undefined),
    errors: z
      .array(z.object({ reason: gmailReasons.optional().catch(undefined) }))
      .optional(),
  }),
});
const busyIntervalSchema = z
  .object({
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
  })
  .refine((interval) => Date.parse(interval.end) > Date.parse(interval.start));
const freeBusySchema = z.object({
  timeMin: z.iso.datetime({ offset: true }),
  timeMax: z.iso.datetime({ offset: true }),
  calendars: z.record(
    z.string(),
    z.object({
      errors: z.array(z.unknown()).optional(),
      busy: z.array(busyIntervalSchema),
    }),
  ),
});
const tokensSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
  expires_in: z.number().optional(),
});
const timeSchema = z.object({
  dateTime: z.string().optional(),
  date: z.string().optional(),
});
const conferenceDataSchema = z
  .object({
    entryPoints: z
      .array(
        z.object({ entryPointType: z.string(), uri: z.string() }).passthrough(),
      )
      .optional(),
    conferenceId: z.string().optional(),
    createRequest: z
      .object({
        requestId: z.string().optional(),
        status: z.object({ statusCode: z.string() }).optional(),
      })
      .optional(),
  })
  .passthrough();
const sharedConferenceSchema = conferenceDataSchema.extend({
  conferenceId: z.string().regex(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/),
  conferenceSolution: z
    .object({ key: z.object({ type: z.literal("hangoutsMeet") }) })
    .passthrough(),
  signature: z.string().min(1).optional(),
  entryPoints: z
    .array(
      z.object({ entryPointType: z.string(), uri: z.string() }).passthrough(),
    )
    .refine((entries) =>
      entries.some(
        (entry) =>
          entry.entryPointType === "video" &&
          /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(
            entry.uri,
          ),
      ),
    ),
  createRequest: z.never().optional(),
});
const lessonRoomSchema = z.object({
  ownerEmail: z.email(),
  teacherEmail: z.email(),
  conferenceData: sharedConferenceSchema,
});
const eventSchema = z.object({
  id: z.string(),
  etag: z.string().optional(),
  recurrence: z.array(z.string()).optional(),
  extendedProperties: z
    .object({ private: z.record(z.string(), z.string()).optional() })
    .optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  hangoutLink: z.string().optional(),
  conferenceData: conferenceDataSchema.optional(),
  status: z.string().optional(),
  eventType: z.string().optional(),
  transparency: z.string().optional(),
  start: timeSchema.optional(),
  end: timeSchema.optional(),
  htmlLink: z.string().optional(),
  organizer: z
    .object({ self: z.boolean().optional(), email: z.string().optional() })
    .optional(),
  attendees: z
    .array(
      z
        .object({
          email: z.string().optional(),
          self: z.boolean().optional(),
          responseStatus: z.string().optional(),
        })
        .passthrough(),
    )
    .optional(),
});
type GoogleEvent = z.infer<typeof eventSchema>;
function zonedParts(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const part = (name: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === name)?.value);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}
export function jerusalemTime(date: string, minutes: number): Date {
  const [year = 0, month = 0, day = 0] = date.split("-").map(Number);
  const target = Date.UTC(
    year,
    month - 1,
    day,
    Math.floor(minutes / 60),
    minutes % 60,
  );
  let instant = target;
  for (let i = 0; i < 4; i++) {
    const p = zonedParts(new Date(instant));
    const seen = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
    );
    const delta = target - seen;
    if (!delta) return new Date(instant);
    instant += delta;
  }
  throw new ApiError(400, "That local time does not exist in Israel.");
}
export function jerusalemDate(instant = new Date()) {
  const p = zonedParts(instant);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
function eventTime(value: z.infer<typeof timeSchema> | undefined) {
  if (value?.dateTime) return new Date(value.dateTime).getTime();
  if (value?.date) return jerusalemTime(value.date, 0).getTime();
  throw new ApiError(502, "Google returned an event without a valid time.");
}
function isLesson(event: GoogleEvent) {
  return /^(romanian lesson|romanian studies)$/i.test(
    event.summary?.trim() ?? "",
  );
}
let vacationsTitleUnsetLogged = false;
export class Calendar {
  store: Store;
  config: CalendarConfig;
  key: Buffer;
  constructor(store: Store, config: CalendarConfig) {
    this.store = store;
    this.config = config;
    this.key = Buffer.from(config.encryptionKey, "base64");
    if (this.key.length !== 32)
      throw new Error(
        "TOKEN_ENCRYPTION_KEY must be 32 random bytes encoded as base64.",
      );
  }
  configured() {
    return !!(this.config.googleClientId && this.config.googleClientSecret);
  }
  /** OWNER_EMAIL. Without it every owner path fails closed. */
  private get ownerEmail() {
    if (!this.config.ownerEmail)
      throw new ApiError(503, "OWNER_EMAIL is not configured on the server.");
    return this.config.ownerEmail;
  }
  private accountFor(actor: Actor, purpose: "calendar" | "email" = "calendar") {
    if (purpose === "email") {
      if (actor.role !== "student" || actor.email !== this.ownerEmail)
        throw new ApiError(403, "Only Snir can connect the email sender.");
      return {
        target: "mail" satisfies CalendarAccount,
        email: this.ownerEmail,
      };
    }
    const target: CalendarAccount =
      actor.role === "student" ? "owner" : "teacher";
    const email =
      target === "owner" ? this.ownerEmail : this.config.teacherEmail;
    if (!email)
      throw new ApiError(
        503,
        `${this.config.teacherName}’s calendar account is not configured.`,
      );
    if (actor.email.toLowerCase() !== email)
      throw new ApiError(
        403,
        "Connect the Google account belonging to your Bună account.",
      );
    return { target, email };
  }
  private tokenKey(target: CalendarAccount) {
    if (target === "owner") return "google-refresh";
    if (target === "mail") return `google-mail-refresh:${this.ownerEmail}`;
    if (!this.config.teacherEmail)
      throw new ApiError(
        503,
        `${this.config.teacherName}’s calendar account is not configured.`,
      );
    return `google-teacher-refresh:${this.config.teacherEmail}`;
  }
  private async storedRefresh(target: CalendarAccount) {
    const encrypted = await this.store.getSecret(this.tokenKey(target));
    if (!encrypted) return null;
    try {
      return this.decrypt(encrypted);
    } catch {
      return null;
    }
  }
  async status() {
    return {
      configured: this.configured(),
      ownerConnected: this.config.ownerEmail
        ? !!(await this.storedRefresh("owner"))
        : false,
      emailConnected: this.config.ownerEmail
        ? !!(await this.storedRefresh("mail"))
        : false,
      teacherConfigured: !!this.config.teacherEmail,
      teacherConnected: this.config.teacherEmail
        ? !!(await this.storedRefresh("teacher"))
        : false,
      vacationsConnected: !!(await this.store.getSecret("vacations-calendar")),
    };
  }
  encrypt(value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  }
  decrypt(value: string) {
    const body = Buffer.from(value, "base64");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.key,
      body.subarray(0, 12),
    );
    decipher.setAuthTag(body.subarray(12, 28));
    return Buffer.concat([
      decipher.update(body.subarray(28)),
      decipher.final(),
    ]).toString("utf8");
  }
  async fetch(url: string, init: RequestInit = {}) {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.any([
          AbortSignal.timeout(15000),
          ...(init.signal ? [init.signal] : []),
        ]),
      });
    } catch {
      throw new GoogleError(
        503,
        "Google Calendar is unavailable. If you were booking, retry the same request to confirm its outcome.",
        async () => ({ reason: "network" }),
      );
    }
  }
  async tokenRequest(
    parameters: Record<string, string>,
    target: CalendarAccount,
    signal?: AbortSignal,
  ) {
    const response = await this.fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      signal,
      body: new URLSearchParams({
        ...parameters,
        client_id: this.config.googleClientId,
        client_secret: this.config.googleClientSecret,
      }),
    });
    if (!response.ok)
      throw new GoogleError(
        503,
        `${target === "teacher" ? this.config.teacherName : "Snir"} needs to reconnect Google Calendar.`,
        async (deadline) => ({
          reason: "token_refresh_failed",
          status: response.status,
          code: oauthErrorSchema.safeParse(
            await Promise.race([
              response.json().catch(() => null),
              expiry(deadline),
            ]),
          ).data?.error,
        }),
      );
    return tokensSchema.parse(await response.json());
  }
  private async token(target: CalendarAccount, signal?: AbortSignal) {
    const refreshToken = await this.storedRefresh(target);
    if (!refreshToken || !this.configured())
      throw new ApiError(
        503,
        `${target === "teacher" ? this.config.teacherName : "Snir"} needs to connect Google Calendar before lessons can be booked.`,
      );
    return (
      await this.tokenRequest(
        { grant_type: "refresh_token", refresh_token: refreshToken },
        target,
        signal,
      )
    ).access_token;
  }
  async begin({
    actor,
    session,
    purpose = "calendar",
  }: {
    actor: Actor;
    session: string;
    purpose?: "calendar" | "email";
  }) {
    const account = this.accountFor(actor, purpose);
    if (!this.configured())
      throw new ApiError(
        503,
        "Configure a Google OAuth client before connecting Calendar.",
      );
    const state = secret(),
      verifier = secret();
    await this.store.db
      .prepare("DELETE FROM oauth WHERE expires<?")
      .run(Date.now());
    await this.store.db
      .prepare(
        "INSERT INTO oauth(state,session_hash,verifier,expires,target,expected_email) VALUES(?,?,?,?,?,?)",
      )
      .run(
        digest(state),
        digest(session),
        verifier,
        Date.now() + 600000,
        account.target,
        account.email,
      );
    return (
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: this.config.googleClientId,
        redirect_uri: this.config.origin + "/api/calendar/callback",
        response_type: "code",
        scope:
          account.target === "mail"
            ? "openid email https://www.googleapis.com/auth/gmail.send"
            : account.target === "owner"
              ? "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly"
              : "openid email https://www.googleapis.com/auth/calendar.freebusy",
        access_type: "offline",
        prompt: "consent",
        state,
        code_challenge: Buffer.from(digest(verifier), "hex").toString(
          "base64url",
        ),
        code_challenge_method: "S256",
        login_hint: account.email,
      })
    );
  }
  async callback({
    actor,
    session,
    state,
    code,
  }: {
    actor: Actor;
    session: string;
    state: string;
    code: string;
  }) {
    const row = z
      .object({
        session_hash: z.string(),
        target: z.enum(["owner", "teacher", "mail"]),
        expected_email: z.email(),
        verifier: z.string(),
        expires: z.coerce.number(),
      })
      .safeParse(
        await this.store.db
          .prepare(
            "DELETE FROM oauth WHERE state=? RETURNING session_hash,verifier,expires,target,expected_email",
          )
          .get(digest(state)),
      );
    const account = this.accountFor(
      actor,
      row.success && row.data.target === "mail" ? "email" : "calendar",
    );
    if (
      !row.success ||
      row.data.session_hash !== digest(session) ||
      row.data.target !== account.target ||
      row.data.expected_email !== account.email ||
      row.data.expires < Date.now()
    )
      throw new ApiError(
        400,
        "Google connection expired. Start again from your calendar connection controls.",
      );
    if (!code)
      throw new ApiError(
        400,
        "Google connection was not completed. Start again and allow the requested permission.",
      );
    const tokens = await this.tokenRequest(
      {
        grant_type: "authorization_code",
        code,
        code_verifier: row.data.verifier,
        redirect_uri: this.config.origin + "/api/calendar/callback",
      },
      account.target,
    );
    const identityResponse = await this.fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      { headers: { Authorization: `Bearer ${tokens.access_token}` } },
    );
    if (!identityResponse.ok)
      throw new ApiError(
        403,
        "Google could not verify your account. Reconnect your calendar.",
      );
    const identity = z
      .object({ email: z.email(), email_verified: z.boolean() })
      .safeParse(await identityResponse.json().catch(() => null));
    if (
      !identity.success ||
      !identity.data.email_verified ||
      identity.data.email.toLowerCase() !== account.email
    )
      throw new ApiError(
        403,
        `Connect ${account.email}, the Google account belonging to your Bună account.`,
      );
    if (!tokens.refresh_token)
      throw new ApiError(
        400,
        "Google did not grant offline access. Reconnect and allow the requested access.",
      );
    if (account.target === "mail") {
      if (
        !tokens.scope
          ?.split(" ")
          .includes("https://www.googleapis.com/auth/gmail.send")
      )
        throw new ApiError(
          403,
          "Google did not grant email sending. Reconnect and allow sending permission.",
        );
      await this.store.setSecret(
        this.tokenKey("mail"),
        this.encrypt(tokens.refresh_token),
      );
      return "email";
    }
    if (account.target === "teacher") {
      const now = Date.now();
      await this.queryTeacherBusy(
        tokens.access_token,
        new Date(now).toISOString(),
        new Date(now + 60000).toISOString(),
      );
      await this.store.setSecret(
        this.tokenKey("teacher"),
        this.encrypt(tokens.refresh_token),
      );
      return;
    }
    await this.store.setSecret(
      this.tokenKey("owner"),
      this.encrypt(tokens.refresh_token),
    );
    const title = this.config.vacationsCalendarTitle?.toLowerCase();
    if (!title) {
      await this.store.deleteSecret("vacations-calendar");
      if (!vacationsTitleUnsetLogged) {
        vacationsTitleUnsetLogged = true;
        console.warn("vacations_calendar title_unset");
      }
      return;
    }
    let page = "";
    do {
      const response = await this.fetch(
        "https://www.googleapis.com/calendar/v3/users/me/calendarList?" +
          new URLSearchParams({
            maxResults: "250",
            ...(page ? { pageToken: page } : {}),
          }),
        { headers: { Authorization: `Bearer ${tokens.access_token}` } },
      );
      if (!response.ok)
        throw new ApiError(
          503,
          "Calendar connected, but calendar discovery failed. Reconnect to retry.",
        );
      const data = z
        .object({
          items: z
            .array(z.object({ id: z.string(), summary: z.string().optional() }))
            .default([]),
          nextPageToken: z.string().optional(),
        })
        .parse(await response.json());
      const vacations = data.items.find(
        (x) => x.summary?.toLowerCase() === title,
      );
      if (vacations)
        await this.store.setSecret("vacations-calendar", vacations.id);
      page = data.nextPageToken ?? "";
    } while (page);
  }
  async events(start: string, end: string) {
    const token = await this.token("owner");
    const events: GoogleEvent[] = [];
    let page = "";
    do {
      const query = new URLSearchParams({
        timeMin: start,
        timeMax: end,
        singleEvents: "true",
        showDeleted: "false",
        maxResults: "2500",
        ...(page ? { pageToken: page } : {}),
      });
      const response = await this.fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(this.ownerEmail)}/events?${query}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.ok)
        throw new ApiError(
          503,
          "Could not verify the work calendar. Booking is paused until it is available.",
        );
      const data = z
        .object({
          items: z.array(eventSchema).default([]),
          nextPageToken: z.string().optional(),
        })
        .parse(await response.json());
      events.push(...data.items);
      page = data.nextPageToken ?? "";
    } while (page);
    return events;
  }
  private async queryTeacherBusy(
    accessToken: string,
    start: string,
    end: string,
  ) {
    if (!this.config.teacherEmail)
      throw new ApiError(
        503,
        `${this.config.teacherName}’s calendar account is not configured.`,
      );
    const response = await this.fetch(
      "https://www.googleapis.com/calendar/v3/freeBusy",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          timeMin: start,
          timeMax: end,
          timeZone: "Asia/Jerusalem",
          items: [{ id: this.config.teacherEmail }],
        }),
      },
    );
    const parsed = freeBusySchema.safeParse(
      response.ok ? await response.json().catch(() => null) : null,
    );
    if (!parsed.success)
      throw new ApiError(
        503,
        `${this.config.teacherName}’s availability could not be checked. Reconnect her calendar or try again.`,
      );
    const calendar = parsed.data.calendars[this.config.teacherEmail];
    if (
      !calendar ||
      calendar.errors?.length ||
      Date.parse(parsed.data.timeMin) > Date.parse(start) ||
      Date.parse(parsed.data.timeMax) < Date.parse(end)
    )
      throw new ApiError(
        503,
        `${this.config.teacherName}’s calendar did not return complete availability. Try again or reconnect her calendar.`,
      );
    return calendar.busy.map((interval) => ({
      start: Date.parse(interval.start),
      end: Date.parse(interval.end),
    }));
  }
  private async teacherBusy(start: string, end: string) {
    return this.queryTeacherBusy(await this.token("teacher"), start, end);
  }
  private async dayAvailability(
    date: string,
    duration: Duration,
    excludeEventId?: string,
    requireComplete = false,
  ): Promise<DayAvailability> {
    const start = jerusalemTime(date, 0).toISOString(),
      end = jerusalemTime(addDays(date, 1), 0).toISOString();
    const ownerQuery = this.events(start, end);
    const teacherQuery = this.teacherBusy(start, end);
    if (requireComplete) await Promise.all([ownerQuery, teacherQuery]);
    const [ownerResult, teacherResult] = await Promise.allSettled([
      ownerQuery,
      teacherQuery,
    ]);
    const events = ownerResult.status === "fulfilled" ? ownerResult.value : [];
    const reportedTeacherBusy =
      teacherResult.status === "fulfilled" ? teacherResult.value : [];
    const original = excludeEventId
      ? events.find(
          (event) =>
            event.id === excludeEventId &&
            event.status !== "cancelled" &&
            isLesson(event),
        )
      : undefined;
    const originalLessonInterval = original
      ? { start: eventTime(original.start), end: eventTime(original.end) }
      : null;
    if (
      originalLessonInterval &&
      (!Number.isFinite(originalLessonInterval.start) ||
        !Number.isFinite(originalLessonInterval.end) ||
        originalLessonInterval.end <= originalLessonInterval.start)
    )
      throw new ApiError(
        503,
        "Google returned an invalid lesson interval. Availability cannot be verified; try syncing the schedule.",
      );
    const teacherBusy = originalLessonInterval
      ? reportedTeacherBusy.flatMap((interval) => {
          if (
            interval.end <= originalLessonInterval.start ||
            interval.start >= originalLessonInterval.end
          )
            return [interval];
          return [
            ...(interval.start < originalLessonInterval.start
              ? [{ start: interval.start, end: originalLessonInterval.start }]
              : []),
            ...(interval.end > originalLessonInterval.end
              ? [{ start: originalLessonInterval.end, end: interval.end }]
              : []),
          ];
        })
      : reportedTeacherBusy;
    const day = new Date(date + "T12:00:00Z").getUTCDay();
    const blockers = events.filter(
      (e) =>
        e.id !== excludeEventId &&
        e.status !== "cancelled" &&
        e.transparency !== "transparent" &&
        e.eventType !== "outOfOffice" &&
        e.eventType !== "workingLocation" &&
        !(
          (e.organizer?.self ||
            e.organizer?.email?.toLowerCase() === this.ownerEmail) &&
          /^(ooo|out of office)$/i.test(e.summary?.trim() ?? "")
        ) &&
        !e.attendees?.some((a) => a.self && a.responseStatus === "declined"),
    );
    const localMinute = (time: number) => {
      if (time <= Date.parse(start)) return 0;
      if (time >= Date.parse(end)) return 1440;
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Jerusalem",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(time);
      return (
        Number(parts.find((part) => part.type === "hour")?.value) * 60 +
        Number(parts.find((part) => part.type === "minute")?.value)
      );
    };
    const intervals = (values: { start: number; end: number }[]) =>
      values
        .filter(
          (interval) =>
            interval.start < Date.parse(end) &&
            interval.end > Date.parse(start),
        )
        .map((interval) => ({
          start: localMinute(interval.start),
          end: localMinute(interval.end),
        }))
        .filter((interval) => interval.end > interval.start);
    const calendars: DayAvailability["calendars"] = {
      student:
        ownerResult.status === "fulfilled"
          ? {
              status: "known",
              busy: intervals(
                blockers.map((event) => ({
                  start: eventTime(event.start),
                  end: eventTime(event.end),
                })),
              ),
            }
          : { status: "unknown" },
      teacher:
        teacherResult.status === "fulfilled"
          ? { status: "known", busy: intervals(teacherBusy) }
          : { status: "unknown" },
    };
    const slots: number[] = [];
    if (
      day === 5 ||
      day === 6 ||
      ownerResult.status === "rejected" ||
      teacherResult.status === "rejected"
    )
      return { slots, calendars };
    for (const minute of bookingStarts(duration)) {
      const from = jerusalemTime(date, minute).getTime(),
        to = from + duration * 60000;
      if (from <= Date.now()) continue;
      if (
        !blockers.some(
          (e) => eventTime(e.start) < to && from < eventTime(e.end),
        ) &&
        !teacherBusy.some(
          (interval) => interval.start < to && from < interval.end,
        )
      )
        slots.push(minute);
    }
    return { slots, calendars };
  }
  async slots(date: string, duration: Duration, excludeEventId?: string) {
    const result = await this.dayAvailability(
      date,
      duration,
      excludeEventId,
      true,
    );
    return result.slots;
  }
  async availabilityDay(
    actor: Actor,
    input: { date: string; duration: Duration; lessonId?: string },
  ) {
    this.accountFor(actor);
    let eventId: string | undefined;
    if (input.lessonId) {
      eventId = await this.lessonSource(input.lessonId);
      const { event } = await this.sourceEvent(eventId);
      this.validSource(event);
      if (eventTime(event.start) <= Date.now())
        throw new ApiError(409, "Only upcoming lessons can be rescheduled.");
    }
    return this.dayAvailability(input.date, input.duration, eventId);
  }
  async schedulingWarnings(
    actor: Actor,
    input: {
      date: string;
      start: number;
      duration: Duration;
      lessonId?: string;
    },
  ): Promise<SchedulingWarning[]> {
    this.accountFor(actor);
    const from = jerusalemTime(input.date, input.start).getTime();
    if (from <= Date.now())
      throw new ApiError(400, "Choose a future lesson time.");
    const to = from + input.duration * 60000;
    const eventId = input.lessonId
      ? await this.lessonSource(input.lessonId)
      : undefined;
    const warnings: SchedulingWarning[] = [];
    const weekday = new Date(input.date + "T12:00:00Z").getUTCDay();
    if (
      weekday === 5 ||
      weekday === 6 ||
      input.start < bookingWindow.start ||
      input.start + input.duration > bookingWindow.end
    )
      warnings.push("outside-hours");
    const [owner, teacher] = await Promise.allSettled([
      this.events(new Date(from).toISOString(), new Date(to).toISOString()),
      this.teacherBusy(
        new Date(from).toISOString(),
        new Date(to).toISOString(),
      ),
    ]);
    if (owner.status === "rejected") warnings.push("snir-unknown");
    else if (
      owner.value.some(
        (e) =>
          e.id !== eventId &&
          e.status !== "cancelled" &&
          e.transparency !== "transparent" &&
          e.eventType !== "outOfOffice" &&
          e.eventType !== "workingLocation" &&
          !(
            (e.organizer?.self ||
              e.organizer?.email?.toLowerCase() === this.ownerEmail) &&
            /^(ooo|out of office)$/i.test(e.summary?.trim() ?? "")
          ) &&
          !e.attendees?.some(
            (a) => a.self && a.responseStatus === "declined",
          ) &&
          eventTime(e.start) < to &&
          from < eventTime(e.end),
      )
    )
      warnings.push("snir-busy");
    if (teacher.status === "rejected") warnings.push("teacher-unknown");
    else {
      const original =
        owner.status === "fulfilled"
          ? owner.value.find(
              (e) =>
                e.id === eventId && isLesson(e) && e.status !== "cancelled",
            )
          : undefined;
      const interval = original
        ? { start: eventTime(original.start), end: eventTime(original.end) }
        : null;
      const credit =
        interval &&
        Number.isFinite(interval.start) &&
        Number.isFinite(interval.end) &&
        interval.end > interval.start
          ? interval
          : null;
      if (
        teacher.value.some((interval) => {
          const start = Math.max(from, interval.start),
            end = Math.min(to, interval.end);
          return (
            start < end && (!credit || start < credit.start || end > credit.end)
          );
        })
      )
        warnings.push("teacher-busy");
    }
    return warnings;
  }
  private requireAcknowledgement(
    warnings: SchedulingWarning[],
    acknowledged: SchedulingWarning[] = [],
  ) {
    if (warnings.some((warning) => !acknowledged.includes(warning)))
      throw new ApiError(
        409,
        "Availability has warnings. Review them and confirm before sending this request.",
      );
  }
  lesson(event: GoogleEvent, notes = ""): Lesson {
    const start = new Date(eventTime(event.start));
    const p = zonedParts(start);
    const duration = durationSchema.safeParse(
      (eventTime(event.end) - start.getTime()) / 60000,
    );
    if (!duration.success)
      throw new ApiError(
        422,
        "A Romanian calendar entry has an unsupported duration. Keep it in Google Calendar and adjust it to 45, 60, or 90 minutes before syncing.",
      );
    const link =
      event.htmlLink && event.htmlLink.startsWith("https://")
        ? event.htmlLink
        : "https://calendar.google.com/calendar/u/0/r";
    return stateSchema.shape.lessons.element.parse({
      id: `google:${this.ownerEmail}:${event.id}`,
      title: event.summary ?? "Romanian Lesson",
      date: jerusalemDate(start),
      start: p.hour * 60 + p.minute,
      duration: duration.data,
      status: eventTime(event.end) <= Date.now() ? "completed" : "booked",
      notes,
      origin: { kind: "google", eventId: event.id, url: link },
    });
  }
  sync(): Promise<Workspace> {
    return this.store.db.bookingLock(() => this.syncLocked());
  }
  private async syncLocked(): Promise<Workspace> {
    const today = jerusalemDate(),
      from = addDays(today, -90),
      to = addDays(today, 180);
    const events = (
      await this.events(
        jerusalemTime(from, 0).toISOString(),
        jerusalemTime(to, 0).toISOString(),
      )
    ).filter((e) => e.status !== "cancelled" && isLesson(e));
    const current = await this.store.workspace();
    const imported = events.map((e) =>
      this.lesson(
        e,
        current.state.lessons.find(
          (l) => l.origin.kind === "google" && l.origin.eventId === e.id,
        )?.notes,
      ),
    );
    const retained = current.state.lessons.filter(
      (l) => l.origin.kind !== "google" || l.date < from || l.date >= to,
    );
    return this.store.save(
      {
        ...current.state,
        lessons: [...retained, ...imported].sort(
          (a, b) => a.date.localeCompare(b.date) || a.start - b.start,
        ),
      },
      current.revision,
    );
  }
  private manageLessonUrl(eventId: string) {
    return `${this.config.origin}/#/lessons?event=${encodeURIComponent(eventId)}`;
  }
  private meetRequest(eventId: string) {
    return {
      createRequest: {
        requestId: digest(`buna-meet-v1:${this.ownerEmail}:${eventId}`),
        conferenceSolutionKey: { type: "hangoutsMeet" },
      },
    };
  }
  private lessonRoomKey() {
    return `google-lesson-room:${this.ownerEmail}:${this.config.teacherEmail}`;
  }
  private async sharedLessonConference() {
    const saved = await this.store.getSecret(this.lessonRoomKey());
    if (!saved) return null;
    const room = lessonRoomSchema.parse(JSON.parse(this.decrypt(saved)));
    if (
      room.ownerEmail !== this.ownerEmail ||
      room.teacherEmail !== this.config.teacherEmail
    )
      throw new ApiError(503, "Configure the Meet room for this lesson pair.");
    return room.conferenceData;
  }
  async useSharedLessonConference(eventId: string) {
    return this.store.db.bookingLock(async () => {
      const { event } = await this.sourceEvent(eventId);
      this.validSource(event);
      if (
        !this.config.teacherEmail ||
        !event.attendees?.some(
          (guest) => guest.email?.toLowerCase() === this.config.teacherEmail,
        )
      )
        throw new ApiError(
          409,
          `Choose a lesson with ${this.config.teacherName} invited as the shared Meet room.`,
        );
      const { createRequest: _request, ...conferenceData } =
        event.conferenceData ?? {};
      const room = lessonRoomSchema.parse({
        ownerEmail: this.ownerEmail,
        teacherEmail: this.config.teacherEmail,
        conferenceData,
      });
      await this.store.setSecret(
        this.lessonRoomKey(),
        this.encrypt(JSON.stringify(room)),
      );
      return `https://meet.google.com/${room.conferenceData.conferenceId}`;
    });
  }
  private async lessonConference(eventId: string) {
    return (await this.sharedLessonConference()) ?? this.meetRequest(eventId);
  }
  /** Explicit maintenance operation; ordinary calendar reads never mutate events. */
  async prepareScheduledLessons() {
    return this.store.db.bookingLock(async () => {
      const sharedConference = await this.sharedLessonConference();
      const events = await this.events(
        new Date().toISOString(),
        jerusalemTime(addDays(jerusalemDate(), 180), 0).toISOString(),
      );
      const results: {
        eventId: string;
        state: "updated" | "ready" | "pending" | "skipped";
        meet: string | null;
      }[] = [];
      for (const candidate of events.filter(isLesson)) {
        if (
          candidate.status === "cancelled" ||
          eventTime(candidate.start) <= Date.now()
        )
          continue;
        const { event, token, endpoint } = await this.sourceEvent(candidate.id);
        if (eventTime(event.start) <= Date.now()) continue;
        if (
          !(
            event.organizer?.self ||
            event.organizer?.email?.toLowerCase() === this.ownerEmail
          ) ||
          event.recurrence?.length
        ) {
          results.push({ eventId: event.id, state: "skipped", meet: null });
          continue;
        }
        this.validSource(event);
        // A remote change with an unknown outcome must settle before metadata edits.
        for (const table of [
          "reschedule_proposals",
          "booking_requests",
          "lesson_cancellations",
        ]) {
          const applying = await this.store.db
            .prepare(
              `SELECT id FROM ${table} WHERE event_id=? AND status='applying'`,
            )
            .get(event.id);
          if (applying)
            throw new ApiError(
              409,
              "Confirm the pending lesson change before adding its links.",
            );
        }
        const url = this.manageLessonUrl(event.id);
        const description = event.description ?? "";
        const meet =
          event.hangoutLink ??
          event.conferenceData?.entryPoints?.find(
            (entry) => entry.entryPointType === "video",
          )?.uri ??
          null;
        const status = event.conferenceData?.createRequest?.status?.statusCode;
        const pending = !sharedConference && status === "pending";
        const needsConference = sharedConference
          ? event.conferenceData?.conferenceId !== sharedConference.conferenceId
          : !meet && !pending;
        if (description.includes(url) && !needsConference) {
          results.push({
            eventId: event.id,
            state: pending ? "pending" : "ready",
            meet,
          });
          continue;
        }
        const request = this.meetRequest(event.id);
        if (status === "failure")
          request.createRequest.requestId = randomBytes(24).toString("hex");
        const conference = sharedConference ?? request;
        const response = await this.fetch(
          endpoint + "?sendUpdates=all&conferenceDataVersion=1",
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              "If-Match": event.etag ?? "",
            },
            body: JSON.stringify({
              ...(!description.includes(url)
                ? {
                    description: `${description}${description ? "<br><br>" : ""}<a href="${url}">Reschedule or cancel in Bună</a>`,
                  }
                : {}),
              ...(needsConference ? { conferenceData: conference } : {}),
            }),
          },
        );
        if (!response.ok)
          throw new ApiError(
            response.status === 412 ? 409 : 503,
            "Google did not confirm the lesson links. Retry to check the same event before changing anything else.",
          );
        const updated = eventSchema.parse(await response.json());
        if (
          updated.conferenceData?.createRequest?.status?.statusCode ===
          "failure"
        )
          throw new ApiError(
            503,
            "Google could not create this lesson's Meet conference. Retry the link setup.",
          );
        const updatedMeet =
          updated.hangoutLink ??
          updated.conferenceData?.entryPoints?.find(
            (entry) => entry.entryPointType === "video",
          )?.uri ??
          null;
        results.push({
          eventId: event.id,
          state: updatedMeet ? "updated" : "pending",
          meet: updatedMeet,
        });
      }
      return results;
    });
  }
  private async bookLocked(input: {
    date: string;
    start: number;
    duration: Duration;
    requestId: string;
  }): Promise<Workspace> {
    const body = JSON.stringify({
      date: input.date,
      start: input.start,
      duration: input.duration,
    });
    const row = z
      .object({ body: z.string(), result: z.string().nullable() })
      .safeParse(
        await this.store.db
          .prepare("SELECT body,result FROM bookings WHERE request_id=?")
          .get(input.requestId),
      );
    if (row.success && row.data.body !== body)
      throw new ApiError(
        409,
        "This booking request was already used for another time.",
      );
    if (row.success && row.data.result) return this.store.workspace();
    const eventId = digest(input.requestId);
    const token = await this.token("owner");
    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(this.ownerEmail)}/events`;
    if (row.success) {
      const check = await this.fetch(`${endpoint}/${eventId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (check.ok) {
        const recovered = eventSchema.parse(await check.json());
        if (
          recovered.id !== eventId ||
          recovered.status === "cancelled" ||
          eventTime(recovered.start) !==
            jerusalemTime(input.date, input.start).getTime() ||
          eventTime(recovered.end) !==
            jerusalemTime(input.date, input.start).getTime() +
              input.duration * 60000
        )
          throw new ApiError(
            409,
            "The calendar event differs from the approved request. Review it in Google Calendar.",
          );
        return this.finishBooking(input.requestId, recovered);
      }
      if (check.status !== 404)
        throw new ApiError(
          503,
          "Could not reconcile an earlier booking. Retry the same request.",
        );
    }
    if (jerusalemTime(input.date, input.start).getTime() <= Date.now())
      throw new ApiError(
        409,
        "This lesson time has passed. Review the booking outcome in Google Calendar.",
      );
    await this.store.db
      .prepare("INSERT INTO bookings VALUES(?,?,NULL) ON CONFLICT DO NOTHING")
      .run(input.requestId, body);
    const event = {
      id: eventId,
      summary: "Romanian Lesson",
      description: `<a href="${this.manageLessonUrl(eventId)}">Reschedule or cancel in Bună</a>`,
      conferenceData: await this.lessonConference(eventId),
      attendees: [{ email: this.config.teacherEmail }],
      start: {
        dateTime: jerusalemTime(input.date, input.start).toISOString(),
        timeZone: "Asia/Jerusalem",
      },
      end: {
        dateTime: new Date(
          jerusalemTime(input.date, input.start).getTime() +
            input.duration * 60000,
        ).toISOString(),
        timeZone: "Asia/Jerusalem",
      },
    };
    const response = await this.fetch(
      endpoint + "?sendUpdates=all&conferenceDataVersion=1",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(event),
      },
    );
    if (!response.ok)
      throw new ApiError(
        503,
        "Google did not confirm the booking. Retry this request before choosing another time.",
      );
    const created = eventSchema.parse(await response.json());
    if (
      created.id !== eventId ||
      created.status === "cancelled" ||
      eventTime(created.start) !==
        jerusalemTime(input.date, input.start).getTime() ||
      eventTime(created.end) !==
        jerusalemTime(input.date, input.start).getTime() +
          input.duration * 60000
    )
      throw new ApiError(
        503,
        "Google returned an incomplete booking confirmation. Retry this same request.",
      );
    return this.finishBooking(input.requestId, created);
  }
  async finishBooking(requestId: string, event: GoogleEvent) {
    const current = await this.store.workspace(),
      lesson = this.lesson(
        event,
        current.state.lessons.find(
          (l) => l.origin.kind === "google" && l.origin.eventId === event.id,
        )?.notes,
      );
    try {
      return await this.store.db.transaction(async () => {
        const result = await this.store.save(
          {
            ...current.state,
            lessons: [
              ...current.state.lessons.filter((l) => l.id !== lesson.id),
              lesson,
            ].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start),
          },
          current.revision,
        );
        await this.store.db
          .prepare("UPDATE bookings SET result=? WHERE request_id=?")
          .run(JSON.stringify(lesson), requestId);
        return result;
      });
    } catch {
      throw new ApiError(
        503,
        "Google may have created this lesson, but Bună could not save the confirmation. Retry this same booking request to recover its result.",
      );
    }
  }
  private async sourceEvent(eventId: string) {
    const token = await this.token("owner");
    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(this.ownerEmail)}/events/${encodeURIComponent(eventId)}`;
    const response = await this.fetch(endpoint, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 404 || response.status === 410)
      throw new ApiError(
        409,
        "This lesson was removed from Google Calendar. Sync the schedule before suggesting another time.",
      );
    if (!response.ok)
      throw new ApiError(
        503,
        "Could not check the original lesson. Try again.",
      );
    return { event: eventSchema.parse(await response.json()), token, endpoint };
  }
  private validSource(event: GoogleEvent) {
    if (
      !isLesson(event) ||
      event.status === "cancelled" ||
      event.recurrence?.length ||
      !(
        event.organizer?.self ||
        event.organizer?.email?.toLowerCase() === this.ownerEmail
      )
    )
      throw new ApiError(
        409,
        "Only upcoming Romanian lessons organized by Snir can be changed here. Change other events in Google Calendar.",
      );
    if (
      !event.etag ||
      !event.start?.dateTime ||
      !event.end?.dateTime ||
      !Number.isFinite(eventTime(event.start)) ||
      !Number.isFinite(eventTime(event.end))
    )
      throw new ApiError(
        502,
        "Google did not return a complete lesson. Try syncing the schedule.",
      );
    return this.lesson(event);
  }
  private async lessonSource(lessonId: string) {
    const lesson = (await this.store.workspace()).state.lessons.find(
      (l) => l.id === lessonId,
    );
    if (!lesson || lesson.origin.kind !== "google")
      throw new ApiError(404, "This calendar lesson could not be found.");
    return lesson.origin.eventId;
  }
  async rescheduleSlots(
    actor: Actor,
    lessonId: string,
    date: string,
    duration: Duration,
  ) {
    this.accountFor(actor);
    const eventId = await this.lessonSource(lessonId);
    const { event } = await this.sourceEvent(eventId);
    this.validSource(event);
    if (eventTime(event.start) <= Date.now())
      throw new ApiError(409, "Only upcoming lessons can be rescheduled.");
    return this.slots(date, duration, eventId);
  }
  private async proposalRow(actor: Actor, id: string) {
    this.accountFor(actor);
    const row = proposalRowSchema.safeParse(
      (await this.store.db
        .prepare("SELECT * FROM reschedule_proposals WHERE id=?")
        .get(id)) ??
        (await this.store.db
          .prepare("SELECT * FROM booking_requests WHERE id=?")
          .get(id)),
    );
    if (
      !row.success ||
      (row.data.proposer !== actor.email && row.data.recipient !== actor.email)
    )
      throw new ApiError(
        404,
        "This proposal could not be found in your shared space.",
      );
    return row.data;
  }
  private proposalView(actor: Actor, row: ProposalRow): Proposal {
    const body = z
      .union([bookingRequestBodySchema, proposalBodySchema])
      .parse(JSON.parse(row.body));
    const status =
      row.status === "pending" && row.expires <= Date.now()
        ? "expired"
        : row.status;
    return {
      ...(body.kind === "reschedule"
        ? { kind: body.kind, original: body.original, title: body.title }
        : { kind: body.kind, original: null, title: "Romanian Lesson" }),
      warnings: body.warnings,
      id: row.id,
      proposer: row.proposer,
      recipient: row.recipient,
      suggested: body.suggested,
      expires: row.expires,
      status,
      email: row.email_state,
      url: `${this.config.origin}/#/review/${row.id}`,
      canDecide:
        row.recipient === actor.email &&
        (status === "pending" || status === "applying"),
      canWithdraw: row.proposer === actor.email && status === "pending",
      canEmail:
        row.proposer === actor.email &&
        status === "pending" &&
        row.email_state === "unsent",
    };
  }
  async proposal(actor: Actor, id: string) {
    const row = await this.proposalRow(actor, id);
    const view = this.proposalView(actor, row);
    if (view.status === "pending") {
      const lesson =
        view.kind === "reschedule"
          ? (await this.store.workspace()).state.lessons.find(
              (l) =>
                l.origin.kind === "google" && l.origin.eventId === row.event_id,
            )
          : undefined;
      view.warnings = await this.schedulingWarnings(actor, {
        ...view.suggested,
        ...(lesson ? { lessonId: lesson.id } : {}),
      });
    }
    return view;
  }
  async proposals(actor: Actor) {
    this.accountFor(actor);
    const rows = await this.store.db
      .prepare(
        "SELECT * FROM reschedule_proposals WHERE proposer=? OR recipient=? ORDER BY created DESC LIMIT 100",
      )
      .all(actor.email, actor.email);
    const bookings = await this.store.db
      .prepare(
        "SELECT * FROM booking_requests WHERE proposer=? OR recipient=? ORDER BY created DESC LIMIT 100",
      )
      .all(actor.email, actor.email);
    return [...rows, ...bookings].map((row) =>
      this.proposalView(actor, proposalRowSchema.parse(row)),
    );
  }
  async requestBooking(
    actor: Actor,
    input: {
      requestId: string;
      date: string;
      start: number;
      duration: Duration;
      acknowledgedWarnings?: SchedulingWarning[];
    },
  ) {
    this.accountFor(actor);
    const recipient =
      actor.role === "student" ? this.config.teacherEmail : this.ownerEmail;
    if (!recipient)
      throw new ApiError(
        503,
        "Configure both participants before requesting a lesson.",
      );
    const { acknowledgedWarnings: _acknowledged, ...requestFields } = input;
    const request = JSON.stringify(requestFields);
    await this.store.db.bookingLock(async () => {
      const existing = await this.store.db
        .prepare("SELECT * FROM booking_requests WHERE id=?")
        .get(input.requestId);
      if (existing) {
        const row = proposalRowSchema.parse(existing);
        if (
          row.proposer !== actor.email ||
          bookingRequestBodySchema.parse(JSON.parse(row.body)).request !==
            request
        )
          throw new ApiError(
            409,
            "This request was already used for another lesson.",
          );
        return;
      }
      const legacy = await this.store.db
        .prepare("SELECT body,result FROM bookings WHERE request_id=?")
        .get(input.requestId);
      if (legacy) {
        const receipt = z
          .object({ body: z.string(), result: z.string().nullable() })
          .parse(legacy);
        const schedule = scheduleSchema.parse(JSON.parse(receipt.body));
        if (
          receipt.result !== null ||
          schedule.date !== input.date ||
          schedule.start !== input.start ||
          schedule.duration !== input.duration
        )
          throw new ApiError(
            409,
            "This request ID belongs to an earlier booking. Retry its original time or review the existing lesson.",
          );
      }
      if (
        await this.store.db
          .prepare("SELECT id FROM reschedule_proposals WHERE id=?")
          .get(input.requestId)
      )
        throw new ApiError(
          409,
          "This request ID already belongs to another proposal.",
        );
      const warnings = await this.schedulingWarnings(actor, input);
      this.requireAcknowledgement(warnings, input.acknowledgedWarnings);
      const suggested = scheduleSchema.parse(input);
      await this.store.db
        .prepare(
          "INSERT INTO booking_requests(id,event_id,proposer,recipient,body,status,created,expires,email_state) VALUES(?,?,?,?,?,'pending',?,?,'unsent')",
        )
        .run(
          input.requestId,
          digest(input.requestId),
          actor.email,
          recipient,
          JSON.stringify({ kind: "booking", request, suggested, warnings }),
          Date.now(),
          Math.min(
            Date.now() + 7 * 86400000,
            jerusalemTime(input.date, input.start).getTime(),
          ),
        );
    });
    return this.proposal(actor, input.requestId);
  }
  private async decideBooking(
    actor: Actor,
    id: string,
    action: "accept" | "decline" | "withdraw",
  ) {
    await this.store.db.bookingLock(async () => {
      const row = await this.proposalRow(actor, id);
      if (
        (action === "withdraw" ? row.proposer : row.recipient) !== actor.email
      )
        throw new ApiError(
          403,
          "Only the intended participant can make this decision.",
        );
      if (row.status === "applying" && action !== "accept")
        throw new ApiError(
          409,
          "The booking is being confirmed. Check its outcome before another decision.",
        );
      if (row.status !== "pending") return;
      const status =
        row.expires <= Date.now()
          ? "expired"
          : action === "accept"
            ? "applying"
            : action === "decline"
              ? "declined"
              : "withdrawn";
      await this.store.db
        .prepare("UPDATE booking_requests SET status=? WHERE id=?")
        .run(status, id);
    });
    await this.store.db.bookingLock(async () => {
      const row = await this.proposalRow(actor, id);
      if (row.status !== "applying" || action !== "accept") return;
      const body = bookingRequestBodySchema.parse(JSON.parse(row.body));
      await this.store.db
        .prepare("INSERT INTO bookings VALUES(?,?,NULL) ON CONFLICT DO NOTHING")
        .run(id, JSON.stringify(body.suggested));
      await this.bookLocked({ ...body.suggested, requestId: id });
      await this.store.db
        .prepare("UPDATE booking_requests SET status='accepted' WHERE id=?")
        .run(id);
    });
    return this.proposal(actor, id);
  }
  async propose(
    actor: Actor,
    input: {
      requestId: string;
      lessonId: string;
      date: string;
      start: number;
      duration: Duration;
      acknowledgedWarnings?: SchedulingWarning[];
    },
  ) {
    this.accountFor(actor);
    const recipient =
      actor.role === "student" ? this.config.teacherEmail : this.ownerEmail;
    if (!recipient)
      throw new ApiError(
        503,
        "Configure both participants before suggesting a time.",
      );
    const { acknowledgedWarnings: _acknowledged, ...requestFields } = input;
    const request = JSON.stringify(requestFields);
    return this.store.db.bookingLock(async () => {
      const existing = await this.store.db
        .prepare("SELECT * FROM reschedule_proposals WHERE id=?")
        .get(input.requestId);
      if (existing) {
        const row = proposalRowSchema.parse(existing),
          body = proposalBodySchema.parse(JSON.parse(row.body));
        if (row.proposer !== actor.email || body.request !== request)
          throw new ApiError(
            409,
            "This request was already used for another proposal.",
          );
        return this.proposalView(actor, row);
      }
      if (
        await this.store.db
          .prepare("SELECT id FROM booking_requests WHERE id=?")
          .get(input.requestId)
      )
        throw new ApiError(
          409,
          "This request ID already belongs to another proposal.",
        );
      const eventId = await this.lessonSource(input.lessonId);
      await this.requireNoCancellation(eventId);
      const { event } = await this.sourceEvent(eventId),
        original = this.validSource(event);
      const originalStart = eventTime(event.start),
        targetStart = jerusalemTime(input.date, input.start).getTime();
      if (originalStart <= Date.now())
        throw new ApiError(
          409,
          "This lesson has already started. Choose an upcoming lesson.",
        );
      if (
        original.date === input.date &&
        original.start === input.start &&
        original.duration === input.duration
      )
        throw new ApiError(
          400,
          "Choose a different time from the current lesson.",
        );
      await this.store.db
        .prepare(
          "UPDATE reschedule_proposals SET status='expired' WHERE event_id=? AND status='pending' AND expires<=?",
        )
        .run(eventId, Date.now());
      if (
        await this.store.db
          .prepare(
            "SELECT id FROM reschedule_proposals WHERE event_id=? AND status IN ('pending','applying')",
          )
          .get(eventId)
      )
        throw new ApiError(
          409,
          "This lesson already has an open proposal. Review or withdraw it first.",
        );
      const warnings = await this.schedulingWarnings(actor, input);
      this.requireAcknowledgement(warnings, input.acknowledgedWarnings);
      const body = proposalBodySchema.parse({
        warnings,
        request,
        title: original.title,
        original: {
          date: original.date,
          start: original.start,
          duration: original.duration,
        },
        suggested: {
          date: input.date,
          start: input.start,
          duration: input.duration,
        },
        etag: event.etag,
        start: event.start?.dateTime,
        end: event.end?.dateTime,
      });
      await this.store.db
        .prepare(
          "INSERT INTO reschedule_proposals(id,event_id,proposer,recipient,body,status,created,expires,email_state) VALUES(?,?,?,?,?,'pending',?,?,'unsent')",
        )
        .run(
          input.requestId,
          eventId,
          actor.email,
          recipient,
          JSON.stringify(body),
          Date.now(),
          Math.min(Date.now() + 7 * 86400000, originalStart, targetStart),
        );
      return this.proposal(actor, input.requestId);
    });
  }
  private async finishMove(row: ProposalRow, event: GoogleEvent) {
    const current = await this.store.workspace();
    const existing = current.state.lessons.find(
      (l) => l.origin.kind === "google" && l.origin.eventId === event.id,
    );
    const lesson = this.lesson(event, existing?.notes);
    const workspace = await this.store.save(
      {
        ...current.state,
        lessons: [
          ...current.state.lessons.filter((l) => l.id !== lesson.id),
          lesson,
        ].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start),
      },
      current.revision,
    );
    await this.store.db
      .prepare("UPDATE reschedule_proposals SET status='accepted' WHERE id=?")
      .run(row.id);
    return workspace;
  }
  async decide(
    actor: Actor,
    id: string,
    action: "accept" | "decline" | "withdraw",
  ) {
    const proposal = this.proposalView(
      actor,
      await this.proposalRow(actor, id),
    );
    if (proposal.kind === "booking")
      return this.decideBooking(actor, id, action);
    // Commit the applying claim before Google can receive a write, including process crashes.
    if (action === "accept")
      await this.store.db.bookingLock(async () => {
        const row = await this.proposalRow(actor, id);
        if (row.recipient !== actor.email)
          throw new ApiError(
            403,
            "Only the recipient can approve this proposal.",
          );
        if (row.status !== "pending" || row.expires <= Date.now()) return false;
        await this.requireNoCancellation(row.event_id);
        const body = proposalBodySchema.parse(JSON.parse(row.body));
        const { event } = await this.sourceEvent(row.event_id);
        if (
          event.extendedProperties?.private?.bunaProposalId === id ||
          event.etag !== body.etag ||
          event.start?.dateTime !== body.start ||
          event.end?.dateTime !== body.end
        )
          return false;
        this.validSource(event);
        await this.store.db
          .prepare(
            "UPDATE reschedule_proposals SET status='applying' WHERE id=?",
          )
          .run(id);
        return true;
      });
    const result = await this.store.db.bookingLock(async () => {
      const row = await this.proposalRow(actor, id),
        body = proposalBodySchema.parse(JSON.parse(row.body));
      if (
        (action === "withdraw" ? row.proposer : row.recipient) !== actor.email
      )
        throw new ApiError(
          403,
          "Only the intended participant can make this decision.",
        );
      if (row.status === "accepted")
        return { proposal: this.proposalView(actor, row) };
      if (!["pending", "applying"].includes(row.status))
        return { proposal: this.proposalView(actor, row) };
      if (row.status === "applying" && action !== "accept")
        throw new ApiError(
          409,
          "A calendar update is being confirmed. The recipient must check its outcome before another decision.",
        );
      await this.requireNoCancellation(row.event_id);
      const { event, token, endpoint } = await this.sourceEvent(row.event_id);
      const targetStart = jerusalemTime(
        body.suggested.date,
        body.suggested.start,
      ).getTime();
      const matches =
        event.extendedProperties?.private?.bunaProposalId === id &&
        eventTime(event.start) === targetStart &&
        eventTime(event.end) === targetStart + body.suggested.duration * 60000;
      if (matches) {
        await this.finishMove(row, event);
        return { proposal: await this.proposal(actor, id) };
      }
      if (
        event.status === "cancelled" ||
        event.etag !== body.etag ||
        event.start?.dateTime !== body.start ||
        event.end?.dateTime !== body.end
      ) {
        await this.store.db
          .prepare("UPDATE reschedule_proposals SET status='stale' WHERE id=?")
          .run(id);
        return { proposal: await this.proposal(actor, id) };
      }
      this.validSource(event);
      if (row.expires <= Date.now()) {
        if (row.status === "applying")
          return {
            failure:
              "A previous update is still unconfirmed. Check its outcome again or review the event in Google Calendar.",
            status: 503,
          };
        await this.store.db
          .prepare(
            "UPDATE reschedule_proposals SET status='expired' WHERE id=?",
          )
          .run(id);
        return { proposal: await this.proposal(actor, id) };
      }
      if (action !== "accept") {
        await this.store.db
          .prepare("UPDATE reschedule_proposals SET status=? WHERE id=?")
          .run(action === "decline" ? "declined" : "withdrawn", id);
        return { proposal: await this.proposal(actor, id) };
      }
      await this.store.db
        .prepare("UPDATE reschedule_proposals SET status='applying' WHERE id=?")
        .run(id);
      try {
        const attendees = event.attendees ?? [];
        const response = await this.fetch(
          endpoint + "?sendUpdates=all&conferenceDataVersion=1",
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              "If-Match": body.etag,
            },
            body: JSON.stringify({
              start: {
                dateTime: new Date(targetStart).toISOString(),
                timeZone: "Asia/Jerusalem",
              },
              end: {
                dateTime: new Date(
                  targetStart + body.suggested.duration * 60000,
                ).toISOString(),
                timeZone: "Asia/Jerusalem",
              },
              extendedProperties: {
                private: {
                  ...event.extendedProperties?.private,
                  bunaProposalId: id,
                },
              },
              ...(attendees.some(
                (a) => a.email?.toLowerCase() === this.config.teacherEmail,
              )
                ? {}
                : {
                    attendees: [
                      ...attendees,
                      { email: this.config.teacherEmail },
                    ],
                  }),
            }),
          },
        );
        if (response.status === 412) {
          await this.store.db
            .prepare(
              "UPDATE reschedule_proposals SET status='stale' WHERE id=?",
            )
            .run(id);
          return { proposal: await this.proposal(actor, id) };
        }
        if (!response.ok)
          throw new ApiError(503, "Google did not confirm the update.");
        const moved = eventSchema.parse(await response.json());
        if (
          moved.id !== row.event_id ||
          moved.extendedProperties?.private?.bunaProposalId !== id ||
          eventTime(moved.start) !== targetStart ||
          eventTime(moved.end) !== targetStart + body.suggested.duration * 60000
        )
          throw new ApiError(
            503,
            "Google returned an incomplete confirmation.",
          );
        await this.finishMove(row, moved);
        return { proposal: await this.proposal(actor, id) };
      } catch {
        return {
          status: 503,
          failure:
            "The calendar update could not be confirmed. Use Check update outcome on this proposal; do not create a replacement booking.",
        };
      }
    });
    if ("failure" in result && result.failure !== undefined)
      throw new ApiError(result.status ?? 503, result.failure);
    return result.proposal;
  }
  async emailProposal(actor: Actor, id: string) {
    const claim = await this.store.db.bookingLock(async () => {
      const row = await this.proposalRow(actor, id);
      if (row.proposer !== actor.email)
        throw new ApiError(
          403,
          "Only the proposer can send this review email.",
        );
      if (row.status !== "pending" || row.expires <= Date.now())
        throw new ApiError(409, "Only an active proposal can be emailed.");
      if (row.email_state !== "unsent") return null;
      if (!(await this.storedRefresh("mail")))
        throw new ApiError(
          503,
          "Snir needs to connect email sending in Settings. You can copy the review link now.",
        );
      const view = this.proposalView(actor, row);
      const table =
        view.kind === "booking" ? "booking_requests" : "reschedule_proposals";
      await this.store.db
        .prepare(`UPDATE ${table} SET email_state='attempted' WHERE id=?`)
        .run(id);
      return {
        table,
        proposer: row.proposer,
        recipient: row.recipient,
        original: view.original,
        suggested: view.suggested,
        url: this.proposalView(actor, row).url,
        expires: row.expires,
      };
    });
    if (claim) {
      try {
        await this.sendEmail(gmailRaw(claim, this.ownerEmail, id));
        await this.store.db
          .prepare(`UPDATE ${claim.table} SET email_state='sent' WHERE id=?`)
          .run(id);
      } catch {
        await this.store.db
          .prepare(`UPDATE ${claim.table} SET email_state='unknown' WHERE id=?`)
          .run(id);
      }
    }
    return this.proposal(actor, id);
  }
  private async requireNoCancellation(eventId: string) {
    if (
      await this.store.db
        .prepare(
          "SELECT id FROM booking_requests WHERE event_id=? AND status='applying'",
        )
        .get(eventId)
    )
      throw new ApiError(
        409,
        "This booking is still being confirmed. Check its request outcome first.",
      );
    if (
      await this.store.db
        .prepare(
          "SELECT id FROM lesson_cancellations WHERE event_id=? AND status='applying'",
        )
        .get(eventId)
    )
      throw new ApiError(
        409,
        "A cancellation is being confirmed for this lesson. Check its outcome before changing the time.",
      );
  }
  private async cancellationRow(actor: Actor, id: string) {
    this.accountFor(actor);
    const parsed = cancellationRowSchema.safeParse(
      await this.store.db
        .prepare("SELECT * FROM lesson_cancellations WHERE id=?")
        .get(id),
    );
    if (
      !parsed.success ||
      (parsed.data.actor !== actor.email &&
        parsed.data.recipient !== actor.email)
    )
      throw new ApiError(404, "This cancellation could not be found.");
    return parsed.data;
  }
  private cancellationView(actor: Actor, row: CancellationRow): Cancellation {
    const body = cancellationBodySchema.parse(JSON.parse(row.body));
    return {
      id: row.id,
      title: body.lesson.title,
      schedule: {
        date: body.lesson.date,
        start: body.lesson.start,
        duration: body.lesson.duration,
      },
      by: row.actor,
      byName: row.actor_name,
      note: body.request.note,
      created: row.created,
      status: row.status,
      email: row.email_state,
      canRetry: row.actor === actor.email && row.status === "applying",
    };
  }
  async cancellations(actor: Actor) {
    this.accountFor(actor);
    const rows = await this.store.db
      .prepare(
        "SELECT * FROM lesson_cancellations WHERE actor=? OR recipient=? ORDER BY created DESC LIMIT 100",
      )
      .all(actor.email, actor.email);
    return rows.map((row) =>
      this.cancellationView(actor, cancellationRowSchema.parse(row)),
    );
  }
  async cancelLesson(actor: Actor, input: CancelRequest) {
    this.accountFor(actor);
    const recipient =
      actor.role === "student" ? this.config.teacherEmail : this.ownerEmail;
    if (!recipient)
      throw new ApiError(
        503,
        "Configure both participants before cancelling a lesson.",
      );
    await this.store.db.bookingLock(async () => {
      const existing = await this.store.db
        .prepare("SELECT * FROM lesson_cancellations WHERE id=?")
        .get(input.requestId);
      if (existing) {
        const row = cancellationRowSchema.parse(existing),
          body = cancellationBodySchema.parse(JSON.parse(row.body));
        if (
          row.actor !== actor.email ||
          JSON.stringify(body.request) !== JSON.stringify(input)
        )
          throw new ApiError(
            409,
            "This cancellation request was already used. Retry the original note and lesson.",
          );
        return;
      }
      const eventId = await this.lessonSource(input.lessonId);
      await this.requireNoCancellation(eventId);
      if (
        await this.store.db
          .prepare(
            "SELECT id FROM reschedule_proposals WHERE event_id=? AND status='applying'",
          )
          .get(eventId)
      )
        throw new ApiError(
          409,
          "A lesson change is being confirmed. Check its outcome before cancelling.",
        );
      const { event } = await this.sourceEvent(eventId),
        actual = this.validSource(event);
      if (jerusalemTime(actual.date, actual.start).getTime() <= Date.now())
        throw new ApiError(409, "Only upcoming lessons can be cancelled here.");
      if (
        actual.date !== input.expected.date ||
        actual.start !== input.expected.start ||
        actual.duration !== input.expected.duration
      )
        throw new ApiError(
          409,
          "The lesson time changed. Sync the schedule and review its current time before cancelling.",
        );
      const saved = (await this.store.workspace()).state.lessons.find(
        (l) => l.id === input.lessonId,
      );
      const body = cancellationBodySchema.parse({
        request: input,
        lesson: { ...actual, notes: saved?.notes ?? "" },
        etag: event.etag,
      });
      await this.store.db
        .prepare(
          "INSERT INTO lesson_cancellations(id,event_id,actor,actor_name,recipient,body,status,created,email_state) VALUES(?,?,?,?,?,?,'applying',?,'unsent')",
        )
        .run(
          input.requestId,
          eventId,
          actor.email,
          actor.name,
          recipient,
          JSON.stringify(body),
          Date.now(),
        );
    });
    return this.retryCancellation(actor, input.requestId);
  }
  private async finishCancellation(row: CancellationRow) {
    const current = await this.store.workspace();
    const old = current.state.lessons.find(
      (l) => l.origin.kind === "google" && l.origin.eventId === row.event_id,
    );
    const body = cancellationBodySchema.parse(JSON.parse(row.body));
    if (old) {
      await this.store.save(
        {
          ...current.state,
          lessons: current.state.lessons.filter((l) => l.id !== old.id),
        },
        current.revision,
      );
      body.lesson.notes = old.notes;
    }
    await this.store.db
      .prepare(
        "UPDATE lesson_cancellations SET status='cancelled',body=? WHERE id=?",
      )
      .run(JSON.stringify(body), row.id);
    await this.store.db
      .prepare(
        "UPDATE reschedule_proposals SET status='stale' WHERE event_id=? AND status='pending'",
      )
      .run(row.event_id);
  }
  async retryCancellation(actor: Actor, id: string) {
    await this.store.db.bookingLock(async () => {
      const row = await this.cancellationRow(actor, id);
      if (row.actor !== actor.email)
        throw new ApiError(
          403,
          "Only the person who requested this cancellation can retry it.",
        );
      if (row.status !== "applying") return;
      if (
        await this.store.db
          .prepare(
            "SELECT id FROM reschedule_proposals WHERE event_id=? AND status='applying'",
          )
          .get(row.event_id)
      )
        throw new ApiError(
          409,
          "A lesson change is still being confirmed. Try again after it completes.",
        );
      const body = cancellationBodySchema.parse(JSON.parse(row.body)),
        token = await this.token("owner");
      const endpoint = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(this.ownerEmail)}/events/${encodeURIComponent(row.event_id)}`;
      const check = await this.fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (check.status === 404 || check.status === 410) {
        await this.finishCancellation(row);
        return;
      }
      if (!check.ok)
        throw new ApiError(
          503,
          "The cancellation could not be checked. Retry this same cancellation from its history.",
        );
      const event = eventSchema.parse(await check.json());
      if (event.status === "cancelled") {
        await this.finishCancellation(row);
        return;
      }
      if (event.etag !== body.etag) {
        await this.store.db
          .prepare("UPDATE lesson_cancellations SET status='stale' WHERE id=?")
          .run(id);
        return;
      }
      this.validSource(event);
      const response = await this.fetch(endpoint + "?sendUpdates=all", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}`, "If-Match": body.etag },
      });
      if (response.status === 412) {
        await this.store.db
          .prepare("UPDATE lesson_cancellations SET status='stale' WHERE id=?")
          .run(id);
        return;
      }
      if (!response.ok && response.status !== 404 && response.status !== 410)
        throw new ApiError(
          503,
          "Google did not confirm cancellation. Retry this same cancellation from its history.",
        );
      await this.finishCancellation(row);
    });
    await this.emailCancellation(actor, id);
    return {
      workspace: await this.store.workspace(),
      cancellation: this.cancellationView(
        actor,
        await this.cancellationRow(actor, id),
      ),
    };
  }
  private async sendEmail(raw: string, signal?: AbortSignal) {
    return this.gmailSend(await this.token("mail", signal), raw, signal);
  }
  /** Sends one message and returns its Gmail id. Once it has asked Gmail, it throws only GoogleError. */
  private async gmailSend(token: string, raw: string, signal?: AbortSignal) {
    const response = await this.fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        signal,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
      },
    );
    const unconfirmed = "Email submission could not be confirmed.";
    if (!response.ok)
      throw new GoogleError(503, unconfirmed, async (deadline) => {
        const error = gmailErrorSchema.safeParse(
          await Promise.race([
            response.json().catch(() => null),
            expiry(deadline),
          ]),
        ).data?.error;
        return {
          reason: "gmail_error",
          status: response.status,
          code: error?.status ?? error?.code,
          gmailReason: error?.errors?.[0]?.reason,
        };
      });
    const sent = z
      .object({ id: z.string() })
      .safeParse(await response.json().catch(() => null));
    if (!sent.success)
      throw new GoogleError(503, unconfirmed, async () => ({
        reason: "unconfirmed",
      }));
    return sent.data.id;
  }
  async sendPasswordReset(
    recipient: string,
    link: string,
    deadline: AbortSignal | undefined,
  ): Promise<MailOutcome> {
    if (!this.configured() || !this.config.ownerEmail)
      return { outcome: "send_failed", reason: "not_configured" };
    if (!(await this.storedRefresh("mail")))
      return { outcome: "send_failed", reason: "no_mail_token" };
    const raw = passwordResetRaw(
      recipient,
      link,
      this.ownerEmail,
      `reset-${randomUUID()}`,
    );
    let stage: "token" | "send" = "token";
    try {
      const token = await this.token("mail", deadline);
      stage = "send";
      const id = await this.gmailSend(token, raw, deadline);
      return id
        ? { outcome: "sent" }
        : { outcome: "send_failed", reason: "unconfirmed" };
    } catch (error) {
      const failure =
        error instanceof GoogleError
          ? await error.failure(deadline)
          : undefined;
      // A refusal is Google's answer, so it stands even after the deadline.
      if (failure && "status" in failure)
        return { outcome: "send_failed", ...failure };
      if (deadline?.aborted)
        return { outcome: "send_failed", reason: "timed_out", stage };
      if (failure?.reason === "network")
        return { outcome: "send_failed", reason: "network", stage };
      if (failure) return { outcome: "send_failed", reason: "unconfirmed" };
      throw error;
    }
  }
  private async emailCancellation(actor: Actor, id: string) {
    const claim = await this.store.db.bookingLock(async () => {
      const row = await this.cancellationRow(actor, id);
      if (
        row.status !== "cancelled" ||
        row.email_state !== "unsent" ||
        !(await this.storedRefresh("mail"))
      )
        return null;
      await this.store.db
        .prepare(
          "UPDATE lesson_cancellations SET email_state='attempted' WHERE id=?",
        )
        .run(id);
      const body = cancellationBodySchema.parse(JSON.parse(row.body));
      return {
        by: row.actor,
        byName: row.actor_name,
        recipient: row.recipient,
        schedule: {
          date: body.lesson.date,
          start: body.lesson.start,
          duration: body.lesson.duration,
        },
        note: body.request.note,
        url: this.config.origin + "/#/lessons",
      };
    });
    if (claim) {
      try {
        await this.sendEmail(gmailCancellationRaw(claim, this.ownerEmail, id));
        await this.store.db
          .prepare(
            "UPDATE lesson_cancellations SET email_state='sent' WHERE id=?",
          )
          .run(id);
      } catch {
        await this.store.db
          .prepare(
            "UPDATE lesson_cancellations SET email_state='unknown' WHERE id=?",
          )
          .run(id);
      }
    }
  }
}
