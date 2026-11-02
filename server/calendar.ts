import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  addDays,
  durationSchema,
  stateSchema,
  type Duration,
  type Lesson,
} from "../src/model.ts";
import { ApiError, Store, digest, secret, type Workspace } from "./store.ts";
export type CalendarConfig = {
  origin: string;
  ownerEmail: string;
  googleClientId: string;
  googleClientSecret: string;
  encryptionKey: string;
};
const tokensSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
});
const timeSchema = z.object({
  dateTime: z.string().optional(),
  date: z.string().optional(),
});
const eventSchema = z.object({
  id: z.string(),
  summary: z.string().optional(),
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
      z.object({
        self: z.boolean().optional(),
        responseStatus: z.string().optional(),
      }),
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
  async status() {
    return {
      configured: this.configured(),
      connected: !!(await this.store.getSecret("google-refresh")),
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
      return await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    } catch {
      throw new ApiError(
        503,
        "Google Calendar is unavailable. If you were booking, retry the same request to confirm its outcome.",
      );
    }
  }
  async tokenRequest(parameters: Record<string, string>) {
    const response = await this.fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        ...parameters,
        client_id: this.config.googleClientId,
        client_secret: this.config.googleClientSecret,
      }),
    });
    if (!response.ok)
      throw new ApiError(
        503,
        "Google authorization needs attention. Ask Snir to reconnect Calendar.",
      );
    return tokensSchema.parse(await response.json());
  }
  async token() {
    const encrypted = await this.store.getSecret("google-refresh");
    if (!encrypted || !this.configured())
      throw new ApiError(
        503,
        "Snir needs to connect Google Calendar before lessons can be booked.",
      );
    return (
      await this.tokenRequest({
        grant_type: "refresh_token",
        refresh_token: this.decrypt(encrypted),
      })
    ).access_token;
  }
  async begin(session: string) {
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
      .prepare("INSERT INTO oauth VALUES(?,?,?,?)")
      .run(digest(state), digest(session), verifier, Date.now() + 600000);
    return (
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: this.config.googleClientId,
        redirect_uri: this.config.origin + "/api/calendar/callback",
        response_type: "code",
        scope:
          "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly",
        access_type: "offline",
        prompt: "consent",
        state,
        code_challenge: Buffer.from(digest(verifier), "hex").toString(
          "base64url",
        ),
        code_challenge_method: "S256",
        login_hint: this.config.ownerEmail,
      })
    );
  }
  async callback(session: string, state: string, code: string) {
    const row = z
      .object({
        session_hash: z.string(),
        verifier: z.string(),
        expires: z.coerce.number(),
      })
      .safeParse(
        await this.store.db
          .prepare(
            "DELETE FROM oauth WHERE state=? RETURNING session_hash,verifier,expires",
          )
          .get(digest(state)),
      );
    if (
      !row.success ||
      row.data.session_hash !== digest(session) ||
      row.data.expires < Date.now()
    )
      throw new ApiError(
        400,
        "Google connection expired. Start again from Settings.",
      );
    const tokens = await this.tokenRequest({
      grant_type: "authorization_code",
      code,
      code_verifier: row.data.verifier,
      redirect_uri: this.config.origin + "/api/calendar/callback",
    });
    const identityResponse = await this.fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      { headers: { Authorization: `Bearer ${tokens.access_token}` } },
    );
    const identity = z
      .object({ email: z.email(), email_verified: z.boolean() })
      .parse(await identityResponse.json());
    if (
      !identityResponse.ok ||
      !identity.email_verified ||
      identity.email.toLowerCase() !== this.config.ownerEmail
    )
      throw new ApiError(403, "Connect the Google account belonging to Snir.");
    if (!tokens.refresh_token)
      throw new ApiError(
        400,
        "Google did not grant offline access. Reconnect and allow the requested access.",
      );
    await this.store.setSecret(
      "google-refresh",
      this.encrypt(tokens.refresh_token),
    );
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
        (x) => x.summary?.toLowerCase() === "VACATIONS_CALENDAR_TITLE",
      );
      if (vacations)
        await this.store.setSecret("vacations-calendar", vacations.id);
      page = data.nextPageToken ?? "";
    } while (page);
  }
  async events(start: string, end: string) {
    const token = await this.token();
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
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(this.config.ownerEmail)}/events?${query}`,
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
  async slots(date: string, duration: Duration) {
    const start = jerusalemTime(date, 0).toISOString(),
      end = jerusalemTime(addDays(date, 1), 0).toISOString();
    const events = await this.events(start, end);
    const day = new Date(date + "T12:00:00Z").getUTCDay();
    if (day === 5 || day === 6) return [];
    const blockers = events.filter(
      (e) =>
        e.status !== "cancelled" &&
        e.transparency !== "transparent" &&
        e.eventType !== "outOfOffice" &&
        e.eventType !== "workingLocation" &&
        !(
          (e.organizer?.self ||
            e.organizer?.email?.toLowerCase() === this.config.ownerEmail) &&
          /^(ooo|out of office)$/i.test(e.summary?.trim() ?? "")
        ) &&
        !e.attendees?.some((a) => a.self && a.responseStatus === "declined"),
    );
    const slots: number[] = [];
    for (let minute = 480; minute + duration <= 870; minute += 15) {
      const from = jerusalemTime(date, minute).getTime(),
        to = from + duration * 60000;
      if (from <= Date.now()) continue;
      if (
        !blockers.some(
          (e) => eventTime(e.start) < to && from < eventTime(e.end),
        )
      )
        slots.push(minute);
    }
    return slots;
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
      id: `google:${this.config.ownerEmail}:${event.id}`,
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
  async book(input: {
    date: string;
    start: number;
    duration: Duration;
    requestId: string;
  }) {
    await this.store.db
      .prepare("INSERT INTO bookings VALUES(?,?,NULL) ON CONFLICT DO NOTHING")
      .run(
        input.requestId,
        JSON.stringify({
          date: input.date,
          start: input.start,
          duration: input.duration,
        }),
      );
    return this.store.db.bookingLock(() => this.bookLocked(input));
  }
  async bookLocked(input: {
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
    const token = await this.token();
    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(this.config.ownerEmail)}/events`;
    if (row.success) {
      const check = await this.fetch(`${endpoint}/${eventId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (check.ok)
        return this.finishBooking(
          input.requestId,
          eventSchema.parse(await check.json()),
        );
      if (check.status !== 404)
        throw new ApiError(
          503,
          "Could not reconcile an earlier booking. Retry the same request.",
        );
    }
    if (!(await this.slots(input.date, input.duration)).includes(input.start))
      throw new ApiError(
        409,
        "That time is no longer available. Choose another slot.",
      );
    await this.store.db
      .prepare("INSERT INTO bookings VALUES(?,?,NULL) ON CONFLICT DO NOTHING")
      .run(input.requestId, body);
    const event = {
      id: eventId,
      summary: "Romanian Lesson",
      start: {
        dateTime: jerusalemTime(input.date, input.start).toISOString(),
        timeZone: "Asia/Jerusalem",
      },
      end: {
        dateTime: jerusalemTime(
          input.date,
          input.start + input.duration,
        ).toISOString(),
        timeZone: "Asia/Jerusalem",
      },
    };
    const response = await this.fetch(endpoint + "?sendUpdates=none", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(event),
    });
    if (!response.ok)
      throw new ApiError(
        503,
        "Google did not confirm the booking. Retry this request before choosing another time.",
      );
    return this.finishBooking(
      input.requestId,
      eventSchema.parse(await response.json()),
    );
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
}
