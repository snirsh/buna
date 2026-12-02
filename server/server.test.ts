import { availabilitySchema } from "../src/availability.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { createApplication, type Config } from "./index.ts";
import { Store, ApiError, digest } from "./store.ts";
import {
  Calendar,
  jerusalemTime,
  legacyWarningPrefixDigests,
} from "./calendar.ts";
import { stateSchema, createWord } from "../src/model.ts";
import { cancellationSchema } from "../src/cancellations.ts";
import { proposalSchema } from "../src/proposals.ts";
import { signOut } from "../src/api.ts";
import { practiceResultSchema } from "../src/practice.ts";
import {
  buildSentenceIndex,
  sentenceFileSchema,
  sentenceFor,
  sentencesFor,
} from "../src/sentences.ts";
import fixtureSentences from "./practice-sentences.fixture.json" with { type: "json" };
const sentences = sentenceFileSchema.parse(fixtureSentences);
const sentenceIndex = buildSentenceIndex(sentences);
const workspaceSchema = z.object({ state: stateSchema, revision: z.number() });
function settings(path: string): Config & { ownerEmail: string } {
  return {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: "owner@example.com",
    teacherEmail: "teacher@example.com",
    teacherName: "Teacher",
    vacationsCalendarTitle: null,
    googleClientId: "",
    googleClientSecret: "",
    encryptionKey: randomBytes(32).toString("base64"),
    databasePath: path,
    databaseUrl: null,
    vercel: false,
    port: 0,
    production: false,
  };
}
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "buna-test-"));
  const config = settings(join(dir, "buna.sqlite")),
    app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  async function call(
    path: string,
    method = "GET",
    data?: unknown,
    cookie = "",
    origin = config.origin,
  ) {
    return fetch(config.origin + path, {
      method,
      redirect: "manual",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  }
  async function claim(email: string, role: "student" | "teacher") {
    const response = await call("/api/claim", "POST", {
      token: await app.store.invite(email, role),
      password: "long-enough-password",
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  }
  return {
    config,
    app,
    call,
    claim,
    async close() {
      await new Promise<void>((resolve, reject) =>
        app.server.close((error) => (error ? reject(error) : resolve())),
      );
      await app.store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
async function approvedBooking(
  calendar: Calendar,
  input: Parameters<Calendar["requestBooking"]>[1],
) {
  const proposer = {
    email: "owner@example.com",
    name: "Snir",
    role: "student" as const,
  };
  const recipient = {
    email: "teacher@example.com",
    name: "Teacher",
    role: "teacher" as const,
  };
  const proposal = await calendar.requestBooking(proposer, input);
  await calendar.decide(recipient, proposal.id, "accept");
}
test("the frontend sign-out action revokes the real session and clears its cookie", async (t) => {
  const f = await fixture();
  try {
    const cookie = await f.claim("owner@example.com", "student");
    const realFetch = globalThis.fetch;
    let clearedCookie = "";
    t.mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        headers.set("Origin", f.config.origin);
        headers.set("Cookie", cookie);
        const response = await realFetch(
          new URL(String(input), f.config.origin),
          { ...init, headers },
        );
        clearedCookie = response.headers.get("set-cookie") ?? "";
        return response;
      },
    );
    await signOut();
    assert.match(clearedCookie, /buna_session=;.*Max-Age=0/);
    const response = await realFetch(f.config.origin + "/api/session", {
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 401);
  } finally {
    t.mock.restoreAll();
    await f.close();
  }
});

test("without OWNER_EMAIL no account can act as the owner, and the teacher still can", async () => {
  const f = await fixture();
  try {
    const config: Config = f.config;
    config.ownerEmail = null;
    const password = "long-enough-password";
    const claimed = await f.call("/api/claim", "POST", {
      token: await f.app.store.invite("owner@example.com", "student"),
      password,
    });
    assert.equal(claimed.status, 403);
    assert.equal(claimed.headers.get("set-cookie"), null);
    const login = await f.call("/api/login", "POST", {
      email: "owner@example.com",
      password,
    });
    assert.equal(login.status, 403);
    assert.equal(login.headers.get("set-cookie"), null);
    const session = `buna_session=${await f.app.store.session({
      email: "owner@example.com",
      name: "Snir",
      role: "student",
    })}`;
    for (const path of [
      "/api/session",
      "/api/state",
      "/api/export/words",
      "/api/calendar/status",
    ])
      assert.equal(
        (await f.call(path, "GET", undefined, session)).status,
        403,
        path,
      );
    const teacher = await f.claim("teacher@example.com", "teacher");
    assert.equal(
      (await f.call("/api/state", "GET", undefined, teacher)).status,
      200,
    );
    const status = await f.call(
      "/api/calendar/status",
      "GET",
      undefined,
      teacher,
    );
    assert.equal(status.status, 200);
    assert.equal((await status.json()).ownerConnected, false);
  } finally {
    await f.close();
  }
});
test("mutations accept only the canonical origin and configured aliases", async () => {
  const f = await fixture();
  try {
    f.config.allowedOrigins.push("https://buna-chi.vercel.app");
    const login = (origin?: string) =>
      fetch(f.config.origin + "/api/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(origin ? { Origin: origin } : {}),
        },
        body: JSON.stringify({
          email: "owner@example.com",
          password: "not-the-password",
        }),
      });
    for (const origin of [f.config.origin, "https://buna-chi.vercel.app"])
      assert.equal((await login(origin)).status, 401, origin);
    for (const origin of [
      "https://attacker.invalid",
      "https://buna-git-x-snirsh.vercel.app",
      undefined,
    ]) {
      const response = await login(origin);
      assert.equal(response.status, 403, String(origin));
      assert.deepEqual(await response.json(), {
        error: "This request did not originate from Bună.",
      });
    }
  } finally {
    await f.close();
  }
});
test("public privacy information is readable without exposing the workspace", async () => {
  const f = await fixture();
  try {
    const privacy = await f.call("/privacy.html");
    assert.equal(privacy.status, 200);
    assert.match(privacy.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await privacy.text(), /Revoke access, export, or delete data/);
    assert.match(
      await (await f.call("/about.html")).text(),
      /Romanian, together/,
    );
    assert.equal((await f.call("/information.css")).status, 200);
    assert.equal((await f.call("/figtree-400.woff2")).status, 200);
    assert.equal((await f.call("/api/state")).status, 401);
    assert.equal((await f.call("/private-file.txt")).status, 404);
  } finally {
    await f.close();
  }
});
test("public pages carry the maker credit", async () => {
  const f = await fixture();
  try {
    for (const path of ["/about.html", "/privacy.html"]) {
      const page = await (await f.call(path)).text();
      const credits = [
        ...page.matchAll(
          /<span class="credit"\s*>made by\s+<a ([^>]*)\s*>Snir Sharristh<\/a\s*><\/span\s*>/g,
        ),
      ];
      assert.equal(credits.length, 1, path);
      assert.equal(page.match(/https:\/\/snirsh\.codes/g)?.length, 1, path);
      assert.match(credits[0][1], /href="https:\/\/snirsh\.codes"/);
      assert.match(credits[0][1], /target="_blank"/);
      assert.match(credits[0][1], /rel="noopener noreferrer"/);
    }
  } finally {
    await f.close();
  }
});

test("real HTTP sessions, single-use invites, shared state, roles, conflicts and persistence", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.call("/api/state")).status, 401);
    const token = await f.app.store.invite("owner@example.com", "student");
    assert.equal(
      (
        await f.call(
          "/api/claim",
          "POST",
          { token, password: "long-enough-password" },
          "",
          "https://attacker.invalid",
        )
      ).status,
      403,
    );
    const claim = await f.call("/api/claim", "POST", {
      token,
      password: "long-enough-password",
    });
    assert.equal(claim.status, 200);
    const student = claim.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.match(
      claim.headers.get("set-cookie") ?? "",
      /HttpOnly; SameSite=Lax/,
    );
    assert.equal(
      (
        await f.call("/api/claim", "POST", {
          token,
          password: "long-enough-password",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await f.call(
          "/api/invite",
          "POST",
          { email: "other@example.com" },
          student,
        )
      ).status,
      403,
    );
    const invite = await f.call(
      "/api/invite",
      "POST",
      { email: "teacher@example.com" },
      student,
    );
    assert.equal(invite.status, 200);
    const link = z.object({ url: z.string() }).parse(await invite.json()).url;
    assert.match(link, /#\/claim\?token=/);
    const teacherToken = new URLSearchParams(link.split("?")[1]).get("token");
    const teacherClaim = await f.call("/api/claim", "POST", {
      token: teacherToken,
      password: "teacher-password-long",
    });
    assert.equal(teacherClaim.status, 200);
    const teacher = teacherClaim.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.equal(
      (
        await f.call(
          "/api/invite",
          "POST",
          { email: "intruder@example.com" },
          teacher,
        )
      ).status,
      403,
    );
    assert.equal(
      (await f.call("/api/calendar/connect", "GET", undefined, teacher)).status,
      503,
    );
    const fresh = await f.app.store.workspace();
    assert.deepEqual(
      fresh.state.lessons,
      [],
      "a fresh workspace has no lessons",
    );
    const calendarLesson = stateSchema.shape.lessons.element.parse({
      id: `google:${f.config.ownerEmail}:fixture-event`,
      title: "Romanian studies",
      date: "2026-11-05",
      start: 870,
      duration: 60,
      status: "completed",
      notes: "",
      origin: {
        kind: "google",
        eventId: "fixture-event",
        url: "https://calendar.google.com/calendar/event?eid=fixture-event",
      },
    });
    await f.app.store.save(
      { ...fresh.state, lessons: [calendarLesson] },
      fresh.revision,
    );
    const initial = workspaceSchema.parse(
      await (await f.call("/api/state", "GET", undefined, student)).json(),
    );
    assert.equal(initial.state.words.length, 0);
    assert.equal(initial.state.homework.length, 0);
    assert.equal(initial.state.lessons.length, 1);
    const word = createWord({
      romanian: "acasă",
      meaning: "home",
      english: "home",
      example: "",
      connection: "my family",
    });
    const edited = { ...initial.state, words: [word] };
    const save = await f.call(
      "/api/state",
      "PUT",
      { state: edited, revision: initial.revision },
      student,
    );
    assert.equal(save.status, 200);
    const saved = workspaceSchema.parse(await save.json());
    const shared = workspaceSchema.parse(
      await (await f.call("/api/state", "GET", undefined, teacher)).json(),
    );
    assert.equal(shared.state.words[0]?.connection, "my family");
    assert.equal(
      (
        await f.call(
          "/api/state",
          "PUT",
          { state: edited, revision: initial.revision },
          teacher,
        )
      ).status,
      409,
    );
    const checked = {
      ...saved.state,
      words: [{ ...word, reviewedByTeacher: true }],
    };
    assert.equal(
      (
        await f.call(
          "/api/state",
          "PUT",
          { state: checked, revision: saved.revision },
          student,
        )
      ).status,
      403,
    );
    const reviewed = workspaceSchema.parse(
      await (
        await f.call(
          "/api/state",
          "PUT",
          { state: checked, revision: saved.revision },
          teacher,
        )
      ).json(),
    );
    assert.equal(reviewed.state.words[0]?.reviewedByTeacher, true);
    assert.equal(
      (
        await f.call(
          "/api/state",
          "PUT",
          {
            state: { ...reviewed.state, reviewCount: 20 },
            revision: reviewed.revision,
          },
          teacher,
        )
      ).status,
      403,
    );
    const retimed = {
      ...reviewed.state,
      lessons: reviewed.state.lessons.map((l) => ({ ...l, start: 600 })),
    };
    assert.equal(
      (
        await f.call(
          "/api/state",
          "PUT",
          { state: retimed, revision: reviewed.revision },
          student,
        )
      ).status,
      403,
    );
    const duplicate = { ...reviewed.state, words: [word, word] };
    assert.equal(
      (
        await f.call(
          "/api/state",
          "PUT",
          { state: duplicate, revision: reviewed.revision },
          student,
        )
      ).status,
      403,
    );
    const reader = await Store.open(f.config.databasePath);
    assert.equal(
      (await reader.workspace()).state.words[0]?.connection,
      "my family",
    );
    await reader.close();
    assert.equal(
      (
        await f.call(
          "/api/availability?date=2030-01-06&duration=45",
          "GET",
          undefined,
          teacher,
        )
      ).status,
      503,
    );
    assert.equal(
      (
        await f.call(
          "/api/bookings",
          "POST",
          {
            date: "2030-01-06",
            start: 480,
            duration: 45,
            requestId: randomUUID(),
          },
          teacher,
        )
      ).status,
      409,
    );
    assert.deepEqual(
      await (
        await f.call("/api/calendar/status", "GET", undefined, teacher)
      ).json(),
      {
        configured: false,
        ownerConnected: false,
        emailConnected: false,
        teacherConfigured: true,
        teacherConnected: false,
        vacationsConnected: false,
      },
    );
    assert.equal(
      (await f.call("/api/logout", "POST", {}, student)).status,
      200,
    );
    assert.equal(
      (await f.call("/api/state", "GET", undefined, student)).status,
      401,
    );
    const login = await f.call("/api/login", "POST", {
      email: "OWNER@EXAMPLE.COM",
      password: "long-enough-password",
    });
    assert.equal(login.status, 200);
    assert.equal(
      (
        await f.call("/api/login", "POST", {
          email: "owner@example.com",
          password: "wrong",
        })
      ).status,
      401,
    );
  } finally {
    await f.close();
  }
});
test("Israel conversion follows summer and winter offsets", () => {
  assert.equal(
    jerusalemTime("2030-01-06", 480).toISOString(),
    "2030-01-06T06:00:00.000Z",
  );
  assert.equal(
    jerusalemTime("2030-07-07", 480).toISOString(),
    "2030-07-07T05:00:00.000Z",
  );
});
test("calendar adapter fixtures filter OOO and private details and reconcile an uncertain booking", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "test-client";
    f.config.googleClientSecret = "test-secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("refresh-only-server"),
    );
    await seedTeacher(f);
    let remote: unknown = null,
      posts = 0;
    f.app.calendar.fetch = async (url, init = {}) => {
      if (url.endsWith("/freeBusy"))
        return freeBusyResponse(f.config.teacherEmail ?? "", init);
      if (url.includes("/token"))
        return Response.json({ access_token: "private-access" });
      if (url.includes("/events?") && init.method !== "POST")
        return Response.json({
          items: [
            {
              id: "ooo",
              summary: "private OOO",
              eventType: "outOfOffice",
              start: { date: "2030-01-06" },
              end: { date: "2030-01-07" },
            },
            {
              id: "meeting",
              summary: "confidential corporate subject",
              start: { dateTime: "2030-01-06T10:00:00+02:00" },
              end: { dateTime: "2030-01-06T11:00:00+02:00" },
            },
          ],
        });
      if (init.method === "POST") {
        posts++;
        const inserted = z
          .object({
            id: z.string(),
            description: z.string(),
            conferenceData: z.object({
              createRequest: z.object({
                requestId: z.string().min(1),
                conferenceSolutionKey: z.object({
                  type: z.literal("hangoutsMeet"),
                }),
              }),
            }),
          })
          .parse(JSON.parse(String(init.body)));
        assert.equal(
          new URL(url).searchParams.get("conferenceDataVersion"),
          "1",
        );
        assert.ok(
          inserted.description.includes(
            `${f.config.origin}/#/lessons?event=${inserted.id}`,
          ),
        );
        remote = {
          ...JSON.parse(String(init.body)),
          htmlLink: "https://calendar.google.com/event?eid=lesson",
        };
        throw new Error("Simulated connection loss after insert");
      }
      return remote ? Response.json(remote) : new Response("", { status: 404 });
    };
    const teacher = await f.claim("teacher@example.com", "teacher");
    const availability = await f.call(
      "/api/availability?date=2030-01-06&duration=45",
      "GET",
      undefined,
      teacher,
    );
    const text = await availability.text();
    assert.equal(availability.status, 200);
    assert.equal(text.includes("confidential"), false);
    assert.equal(text.includes("private-access"), false);
    const slots = z
      .object({ slots: z.array(z.number()) })
      .parse(JSON.parse(text)).slots;
    assert.equal(slots.includes(480), true);
    assert.equal(slots.includes(600), false);
    assert.equal(slots.includes(660), true);
    const dayResponse = await f.call(
      "/api/availability-day?date=2030-01-06&duration=45",
      "GET",
      undefined,
      teacher,
    );
    const dayText = await dayResponse.text();
    assert.equal(dayResponse.status, 200);
    const calendarDay = availabilitySchema.parse(JSON.parse(dayText));
    assert.deepEqual(calendarDay.calendars, {
      student: { status: "known", busy: [{ start: 600, end: 660 }] },
      teacher: { status: "known", busy: [] },
    });
    assert.deepEqual(calendarDay.slots, slots);
    for (const secret of [
      "confidential",
      "private-access",
      "meeting",
      "ooo",
      "summary",
      "organizer",
    ])
      assert.equal(dayText.includes(secret), false);
    assert.equal(
      (await f.call("/api/availability-day?date=2030-01-06&duration=45"))
        .status,
      401,
    );
    const request = {
      date: "2030-01-06",
      start: 480,
      duration: 45,
      requestId: randomUUID(),
    };
    const owner = await f.claim("owner@example.com", "student");
    const pending = proposalSchema.parse(
      await (await f.call("/api/bookings", "POST", request, teacher)).json(),
    );
    assert.equal(pending.status, "pending");
    assert.equal(posts, 0);
    assert.equal(
      (
        await f.call(
          `/api/proposals/${pending.id}/decision`,
          "POST",
          { action: "accept" },
          owner,
        )
      ).status,
      500,
    );
    assert.equal(
      proposalSchema.parse(
        await (
          await f.call(`/api/proposals/${pending.id}`, "GET", undefined, owner)
        ).json(),
      ).status,
      "applying",
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${pending.id}/decision`,
          "POST",
          { action: "decline" },
          owner,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${pending.id}/decision`,
          "POST",
          { action: "withdraw" },
          teacher,
        )
      ).status,
      409,
    );
    const retry = await f.call(
      `/api/proposals/${pending.id}/decision`,
      "POST",
      { action: "accept" },
      owner,
    );
    assert.equal(retry.status, 200);
    assert.equal(proposalSchema.parse(await retry.json()).status, "accepted");
    const result = await f.app.store.workspace();
    assert.equal(
      result.state.lessons.filter(
        (l) => l.date === "2030-01-06" && l.start === 480,
      ).length,
      1,
    );
    assert.equal(
      (await f.call("/api/bookings", "POST", request, teacher)).status,
      201,
    );
    assert.equal(posts, 1);
    assert.equal(
      (
        await f.call(
          "/api/bookings",
          "POST",
          { ...request, start: 660 },
          teacher,
        )
      ).status,
      409,
    );
  } finally {
    await f.close();
  }
});
test("calendar fixture pagination, multi-day conflicts, and partial failures never return invented slots", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("server-refresh"),
    );
    await seedTeacher(f);
    let failSecondPage = false;
    f.app.calendar.fetch = async (url, init = {}) => {
      if (url.endsWith("/freeBusy"))
        return freeBusyResponse(f.config.teacherEmail ?? "", init);
      if (url.includes("/token"))
        return Response.json({ access_token: "access" });
      if (url.includes("pageToken=second")) {
        if (failSecondPage) return new Response("", { status: 503 });
        return Response.json({
          items: [
            {
              id: "overnight",
              start: { dateTime: "2030-01-05T22:00:00+02:00" },
              end: { dateTime: "2030-01-06T09:00:00+02:00" },
            },
          ],
        });
      }
      return Response.json({
        nextPageToken: "second",
        items: [
          {
            id: "owner-ooo",
            summary: "OOO",
            organizer: { self: true },
            start: { date: "2030-01-06" },
            end: { date: "2030-01-07" },
          },
        ],
      });
    };
    const slots = await f.app.calendar.slots("2030-01-06", 45);
    assert.equal(slots.includes(480), false);
    assert.equal(slots[0], 540);
    const actor = {
      email: f.config.ownerEmail,
      name: "Snir",
      role: "student",
    } satisfies Parameters<Calendar["availabilityDay"]>[0];
    const completeDay = await f.app.calendar.availabilityDay(actor, {
      date: "2030-01-06",
      duration: 45,
    });
    assert.deepEqual(completeDay.calendars.student, {
      status: "known",
      busy: [{ start: 0, end: 540 }],
    });
    failSecondPage = true;
    const partialDay = await f.app.calendar.availabilityDay(actor, {
      date: "2030-01-06",
      duration: 45,
    });
    assert.deepEqual(partialDay.calendars, {
      student: { status: "unknown" },
      teacher: { status: "known", busy: [] },
    });
    assert.deepEqual(partialDay.slots, []);
    await assert.rejects(
      f.app.calendar.slots("2030-01-06", 45),
      /Could not verify the work calendar/,
    );
  } finally {
    await f.close();
  }
});
test("calendar fixture synchronization retains notes and removes missing lessons without changing learning", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("refresh"),
    );
    const before = await f.app.store.workspace();
    const origin = {
      kind: "google" as const,
      eventId: "fixture-event",
      url: "https://calendar.google.com/calendar/event?eid=fixture-event",
    };
    const preserved = stateSchema.shape.lessons.element.parse({
      id: `google:${f.config.ownerEmail}:${origin.eventId}`,
      title: "Romanian studies",
      date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      start: 870,
      duration: 60,
      status: "booked",
      notes: "Keep my association practice",
      origin,
    });
    await f.app.store.save(
      { ...before.state, lessons: [...before.state.lessons, preserved] },
      before.revision,
    );
    let events: unknown[] = [
      {
        id: origin.eventId,
        summary: "Romanian studies",
        start: {
          dateTime: jerusalemTime(
            preserved.date,
            preserved.start,
          ).toISOString(),
        },
        end: {
          dateTime: jerusalemTime(
            preserved.date,
            preserved.start + preserved.duration,
          ).toISOString(),
        },
        htmlLink: origin.url,
      },
    ];
    f.app.calendar.fetch = async (url) =>
      url.includes("/token")
        ? Response.json({ access_token: "access" })
        : Response.json({ items: events });
    const synced = await f.app.calendar.sync();
    assert.equal(
      synced.state.lessons.find((l) => l.id === preserved.id)?.notes,
      "Keep my association practice",
    );
    assert.deepEqual(synced.state.words, []);
    events = [
      {
        id: "bad-duration",
        summary: "Romanian Lesson",
        start: { dateTime: jerusalemTime(preserved.date, 600).toISOString() },
        end: { dateTime: jerusalemTime(preserved.date, 630).toISOString() },
      },
    ];
    await assert.rejects(f.app.calendar.sync(), /unsupported duration/);
    assert.equal((await f.app.store.workspace()).revision, synced.revision);
    events = [];
    const cancelled = await f.app.calendar.sync();
    assert.equal(
      cancelled.state.lessons.some((l) => l.id === preserved.id),
      false,
    );
  } finally {
    await f.close();
  }
});

test("importing empty reviewed homework preserves a readable workspace", async () => {
  const f = await fixture();
  try {
    const student = await f.claim("owner@example.com", "student");
    const current = workspaceSchema.parse(
      await (await f.call("/api/state", "GET", undefined, student)).json(),
    );
    const state = stateSchema.parse({
      ...current.state,
      homework: [
        {
          id: "empty-reviewed",
          title: "Earlier assignment",
          instructions: "",
          minutes: 10,
          due: "2026-11-02",
          lessonTitle: "Earlier lesson",
          work: { kind: "reviewed", text: "", feedback: "Earlier feedback" },
        },
      ],
    });
    const response = await f.call(
      "/api/import",
      "POST",
      { state, revision: current.revision },
      student,
    );
    assert.equal(response.status, 200);
    const imported = workspaceSchema.parse(await response.json());
    assert.deepEqual(imported.state.homework[0]?.work, {
      kind: "todo",
      draft: "",
    });
    const readable = await f.call("/api/state", "GET", undefined, student);
    assert.equal(readable.status, 200);
    assert.equal(
      workspaceSchema.parse(await readable.json()).state.homework.length,
      1,
    );
  } finally {
    await f.close();
  }
});

test("word sections survive saves from older clients, clear on explicit null, and either role can set them", async () => {
  const f = await fixture();
  try {
    const student = await f.claim("owner@example.com", "student");
    const teacher = await f.claim("teacher@example.com", "teacher");
    const read = async (cookie = student) =>
      workspaceSchema.parse(
        await (await f.call("/api/state", "GET", undefined, cookie)).json(),
      );
    const put = (state: unknown, revision: number, cookie = student) =>
      f.call("/api/state", "PUT", { state, revision }, cookie);
    // A legacy blob written before sections existed still loads.
    const initial = await read();
    const legacyWord = {
      id: "legacy",
      romanian: "mamă",
      meaning: "mother",
      example: "",
      connection: "",
      source: "lesson",
      reviewedByTeacher: true,
      stage: "learning",
      due: "2026-11-02",
      successes: 1,
    };
    await f.app.store.db
      .prepare("UPDATE workspace SET body=? WHERE id=1")
      .run(JSON.stringify({ ...initial.state, words: [legacyWord] }));
    const loaded = await read();
    assert.deepEqual(loaded.state.words, [
      {
        ...legacyWord,
        english: "",
        section: null,
        alsoAccepted: { he: [], en: [] },
      },
    ]);

    const family = { ...loaded.state.words[0]!, section: "Family" };
    const verb = {
      ...createWord({
        romanian: "a avea",
        meaning: "to have",
        english: "to have",
        example: "",
        connection: "",
      }),
      section: "Verbs",
    };
    const sectioned = await put(
      { ...loaded.state, words: [family, verb] },
      loaded.revision,
    );
    assert.equal(sectioned.status, 200);
    let saved = await read();
    assert.deepEqual(
      saved.state.words.map((word) => word.section),
      ["Family", "Verbs"],
    );

    // An old bundle rates a word and sends every word without `section`.
    const oldClientWords = saved.state.words.map(
      ({ section: _dropped, ...word }) =>
        word.id === family.id ? { ...word, successes: 2 } : word,
    );
    assert.equal(
      (await put({ ...saved.state, words: oldClientWords }, saved.revision))
        .status,
      200,
    );
    saved = await read();
    assert.deepEqual(
      saved.state.words.map((word) => [word.section, word.successes]),
      [
        ["Family", 2],
        ["Verbs", 0],
      ],
    );

    // An explicit null from a current client clears it.
    assert.equal(
      (
        await put(
          {
            ...saved.state,
            words: saved.state.words.map((word) =>
              word.id === verb.id ? { ...word, section: null } : word,
            ),
          },
          saved.revision,
        )
      ).status,
      200,
    );
    saved = await read();
    assert.deepEqual(
      saved.state.words.map((word) => word.section),
      ["Family", null],
    );

    // Teacher can file words too; nothing else about them changes.
    assert.equal(
      (
        await put(
          {
            ...saved.state,
            words: saved.state.words.map((word) => ({
              ...word,
              section: "Everyday",
            })),
          },
          saved.revision,
          teacher,
        )
      ).status,
      200,
    );
    const filed = await read(teacher);
    assert.deepEqual(
      filed.state.words.map(({ section, ...word }) => [section, word]),
      saved.state.words.map(({ section: _old, ...word }) => ["Everyday", word]),
    );

    // Import keeps existing words and carries sections on new ones.
    const imported = {
      ...createWord({
        romanian: "frate",
        meaning: "brother",
        english: "brother",
        example: "",
        connection: "",
      }),
      section: "Family",
    };
    const { section: _ignored, ...withoutSection } = filed.state.words[0]!;
    const importResponse = await f.call(
      "/api/import",
      "POST",
      {
        state: { ...filed.state, words: [withoutSection, imported] },
        revision: filed.revision,
      },
      student,
    );
    assert.equal(importResponse.status, 200);
    assert.deepEqual(
      (await read()).state.words.map((word) => [word.romanian, word.section]),
      [
        ["mamă", "Everyday"],
        ["a avea", "Everyday"],
        ["frate", "Family"],
      ],
    );
  } finally {
    await f.close();
  }
});

test("a word needs an English meaning to be added or re-worded; untouched words without one never block a save", async () => {
  const f = await fixture();
  try {
    const student = await f.claim("owner@example.com", "student");
    const teacher = await f.claim("teacher@example.com", "teacher");
    const read = async () =>
      workspaceSchema.parse(
        await (await f.call("/api/state", "GET", undefined, student)).json(),
      );
    const put = (words: unknown[], cookie = student, extra = {}) =>
      read().then((saved) =>
        f.call(
          "/api/state",
          "PUT",
          {
            state: { ...saved.state, ...extra, words },
            revision: saved.revision,
          },
          cookie,
        ),
      );
    const message = async (response: Response) =>
      ((await response.json()) as { error: string }).error;
    const initial = await read();
    const legacy = {
      id: "legacy-read",
      romanian: "a citi",
      meaning: "לקרוא",
      example: "",
      connection: "",
      source: "lesson",
      reviewedByTeacher: false,
      stage: "learning",
      due: "2026-11-02",
      successes: 1,
      section: null,
    };
    const run = {
      ...createWord({
        romanian: "a alerga",
        meaning: "לרוץ",
        english: "to run",
        example: "",
        connection: "",
      }),
      source: "lesson",
    };
    await f.app.store.db
      .prepare("UPDATE workspace SET body=? WHERE id=1")
      .run(JSON.stringify({ ...initial.state, words: [legacy, run] }));
    const loaded = await read();
    assert.deepEqual(
      loaded.state.words.map((word) => word.english),
      ["", "to run"],
    );
    const withoutEnglish = (words: readonly object[]) =>
      words.map(({ english: _dropped, ...word }: { english?: string }) => word);

    // New words: refused without a usable gloss, for either role, and nothing is saved.
    const go = createWord({
      romanian: "a merge",
      meaning: "ללכת",
      english: "to go",
      example: "",
      connection: "",
    });
    for (const [english, cookie, pattern] of [
      [undefined, student, /“a merge” needs an English meaning\. Reload Bună/],
      ["", teacher, /“a merge” needs an English meaning/],
      ["ללכת", student, /“a merge” was not saved\. .*Hebrew letters/],
      ["24", teacher, /at least one English letter/],
    ] as const) {
      const { english: _english, ...rest } = go;
      const response = await put(
        [
          ...loaded.state.words,
          english === undefined ? rest : { ...rest, english },
        ],
        cookie,
      );
      assert.equal(response.status, 400, `english ${english} is refused`);
      assert.match(await message(response), pattern);
    }
    assert.deepEqual(await read(), loaded, "a refused save changes nothing");
    assert.equal((await put([...loaded.state.words, go])).status, 200);
    let saved = await read();
    assert.deepEqual(
      saved.state.words.map((word) => [word.romanian, word.english]),
      [
        ["a citi", ""],
        ["a alerga", "to run"],
        ["a merge", "to go"],
      ],
    );

    // An old bundle drops `english`: a rating and a teacher's check keep the stored glosses.
    assert.equal(
      (
        await put(
          withoutEnglish(
            saved.state.words.map((word) =>
              word.id === run.id ? { ...word, successes: 4 } : word,
            ),
          ),
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await put(
          withoutEnglish(
            (await read()).state.words.map((word) => ({
              ...word,
              reviewedByTeacher: true,
            })),
          ),
          teacher,
        )
      ).status,
      200,
    );
    saved = await read();
    assert.deepEqual(
      saved.state.words.map((word) => [
        word.english,
        word.successes,
        word.reviewedByTeacher,
      ]),
      [
        ["", 1, true],
        ["to run", 4, true],
        ["to go", 0, true],
      ],
    );

    // The word without a gloss does not block a rating, a lesson note or a new word.
    const rated = await put(
      saved.state.words.map((word) =>
        word.id === legacy.id ? { ...word, successes: 2 } : word,
      ),
      student,
      { reviewCount: saved.state.reviewCount + 1 },
    );
    assert.equal(rated.status, 200);
    const lessons = (await read()).state.lessons.map((lesson, index) =>
      index ? lesson : { ...lesson, notes: "Verbs of movement" },
    );
    assert.equal(
      (await put((await read()).state.words, teacher, { lessons })).status,
      200,
    );
    const walk = createWord({
      romanian: "a se plimba",
      meaning: "לטייל",
      english: "to take a walk",
      example: "",
      connection: "",
    });
    assert.equal(
      (await put([...(await read()).state.words, walk])).status,
      200,
    );
    assert.equal(
      (
        await put(
          (await read()).state.words.map((word) =>
            word.id === legacy.id
              ? { ...word, section: "Verbe", example: "Citesc o carte." }
              : word,
          ),
        )
      ).status,
      200,
      "a section or example edit on the word without a gloss is saved",
    );

    // A gloss never goes back to empty or Hebrew, and re-wording needs one.
    saved = await read();
    const edit = (id: string, change: object) =>
      put(
        saved.state.words.map((word) =>
          word.id === id ? { ...word, ...change } : word,
        ),
      );
    for (const [id, change, pattern] of [
      [
        run.id,
        { english: "", reviewedByTeacher: false },
        /“a alerga” needs an English meaning/,
      ],
      [run.id, { english: "לרוץ", reviewedByTeacher: false }, /Hebrew letters/],
      [
        legacy.id,
        { meaning: "לקרוא ספר", reviewedByTeacher: false },
        /“a citi” needs an English/,
      ],
      [
        legacy.id,
        { romanian: "a citi ceva", reviewedByTeacher: false },
        /“a citi ceva” needs/,
      ],
    ] as const) {
      const response = await edit(id, change);
      assert.equal(response.status, 400, JSON.stringify(change));
      assert.match(await message(response), pattern);
    }
    assert.deepEqual(await read(), saved);
    assert.equal(
      (
        await edit(legacy.id, {
          meaning: "לקרוא ספר",
          english: "to read",
          reviewedByTeacher: false,
        })
      ).status,
      200,
    );
    assert.deepEqual(
      (await read()).state.words.map((word) => [word.meaning, word.english]),
      [
        ["לקרוא ספר", "to read"],
        ["לרוץ", "to run"],
        ["ללכת", "to go"],
        ["לטייל", "to take a walk"],
      ],
    );

    // Teacher's check covers the English: a student's gloss edit clears it.
    saved = await read();
    assert.equal(
      (await edit(run.id, { english: "to jog" })).status,
      403,
      "a student cannot keep the check on an edited gloss",
    );
    assert.equal(
      (await edit(run.id, { english: "to jog", reviewedByTeacher: false }))
        .status,
      200,
    );

    // An old bundle re-words a glossed word: the stored gloss is not kept for new text.
    saved = await read();
    const reworded = await put(
      withoutEnglish(
        saved.state.words.map((word) =>
          word.id === run.id
            ? {
                ...word,
                romanian: "a fugi",
                meaning: "לברוח",
                reviewedByTeacher: false,
              }
            : word,
        ),
      ),
    );
    assert.equal(reworded.status, 400);
    assert.match(
      await message(reworded),
      /“a fugi” needs an English meaning\. Reload Bună/,
    );
    assert.deepEqual(await read(), saved, "a refused re-word changes nothing");
  } finally {
    await f.close();
  }
});

test("an import stops when a new word has no English meaning", async () => {
  const f = await fixture();
  try {
    const owner = await f.claim("owner@example.com", "student");
    const read = async () =>
      workspaceSchema.parse(
        await (await f.call("/api/state", "GET", undefined, owner)).json(),
      );
    const initial = await read();
    const legacy = {
      id: "legacy-read",
      romanian: "a citi",
      meaning: "לקרוא",
      example: "",
      connection: "",
      source: "lesson",
      reviewedByTeacher: false,
      stage: "learning",
      due: "2026-11-02",
      successes: 1,
    };
    await f.app.store.db
      .prepare("UPDATE workspace SET body=? WHERE id=1")
      .run(JSON.stringify({ ...initial.state, words: [legacy] }));
    const loaded = await read();
    const fresh = createWord({
      romanian: "a scrie",
      meaning: "לכתוב",
      english: "to write",
      example: "",
      connection: "",
    });
    const importing = (words: unknown[]) =>
      f.call(
        "/api/import",
        "POST",
        { state: { ...loaded.state, words }, revision: loaded.revision },
        owner,
      );
    const { english: _dropped, ...unglossed } = fresh;
    for (const [word, error] of [
      [
        unglossed,
        'Import stopped. “a scrie” has no English meaning. Add an "english" value to each new word in the file.',
      ],
      [
        { ...fresh, english: "לכתוב" },
        "Import stopped. “a scrie” was not imported. The English meaning has Hebrew letters. Write it in English.",
      ],
    ] as const) {
      const response = await importing([legacy, word]);
      assert.equal(response.status, 400);
      assert.equal(((await response.json()) as { error: string }).error, error);
    }
    assert.deepEqual(await read(), loaded, "nothing was imported");
    // The stored word without a gloss is known, so the import ignores it.
    assert.equal((await importing([legacy, fresh])).status, 200);
    assert.deepEqual(
      (await read()).state.words.map((word) => [word.romanian, word.english]),
      [
        ["a citi", ""],
        ["a scrie", "to write"],
      ],
    );
  } finally {
    await f.close();
  }
});

test("independent calendar instances share the booking lock and auth limits", async () => {
  const f = await fixture();
  const second = await Store.open(f.config.databasePath);
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("refresh"),
    );
    await seedTeacher(f);
    const calendar = new Calendar(second, f.config);
    const remote = new Map<string, unknown>();
    let posts = 0;
    const fetchFixture: Calendar["fetch"] = async (url, init = {}) => {
      if (url.endsWith("/freeBusy"))
        return freeBusyResponse(f.config.teacherEmail ?? "", init);
      if (url.includes("/token"))
        return Response.json({ access_token: "test-access" });
      if (init.method === "POST") {
        const value = z
          .object({ id: z.string() })
          .passthrough()
          .parse(JSON.parse(String(init.body)));
        posts++;
        remote.set(value.id, value);
        return Response.json(value);
      }
      if (url.includes("/events?"))
        return Response.json({ items: [...remote.values()] });
      const value = remote.get(url.split("/").at(-1) ?? "");
      return value ? Response.json(value) : new Response("", { status: 404 });
    };
    f.app.calendar.fetch = fetchFixture;
    calendar.fetch = fetchFixture;
    const firstRequest = {
      date: "2030-01-06",
      start: 480,
      duration: 45,
      requestId: randomUUID(),
    } satisfies Parameters<Calendar["requestBooking"]>[1];
    const results = await Promise.allSettled([
      approvedBooking(f.app.calendar, firstRequest),
      approvedBooking(calendar, firstRequest),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
    assert.equal(posts, 1);

    for (let i = 0; i < 20; i++)
      assert.equal(
        await (i % 2 ? second : f.app.store).consumeAuthAttempt(
          "shared-limit-test",
          20,
        ),
        true,
      );
    assert.equal(
      await second.consumeAuthAttempt("shared-limit-test", 20),
      false,
    );
  } finally {
    await second.close();
    await f.close();
  }
});

test("Vercel parsed JSON bodies use the same authenticated handler boundary", async () => {
  const f = await fixture();
  try {
    await f.claim("owner@example.com", "student");
    let parsed: unknown = {
      email: "owner@example.com",
      password: "long-enough-password",
    };
    f.app.server.removeAllListeners("request");
    f.app.server.on("request", (request, response) => {
      Object.defineProperty(request, "body", { value: parsed });
      void f.app.handler(request, response);
    });
    assert.equal((await f.call("/api/login", "POST", {})).status, 200);
    parsed = JSON.stringify({
      email: "owner@example.com",
      password: "long-enough-password",
    });
    assert.equal((await f.call("/api/login", "POST", {})).status, 200);
    parsed = { email: "x".repeat(1024 * 1024 + 1) };
    assert.equal((await f.call("/api/login", "POST", {})).status, 413);
  } finally {
    await f.close();
  }
});

test("a deferred calendar sync cannot erase a concurrently requested booking", async () => {
  const f = await fixture();
  const secondStore = await Store.open(f.config.databasePath);
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("refresh"),
    );
    await seedTeacher(f);
    const other = new Calendar(secondStore, f.config);
    let release: () => void = () => {};
    const paused = new Promise<void>((resolve) => {
      release = resolve;
    });
    let listingStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      listingStarted = resolve;
    });
    let firstListing = true,
      posts = 0;
    const remote = new Map<string, unknown>();
    const fetchFixture: Calendar["fetch"] = async (url, init = {}) => {
      if (url.endsWith("/freeBusy"))
        return freeBusyResponse(f.config.teacherEmail ?? "", init);
      if (url.includes("/token"))
        return Response.json({ access_token: "test" });
      if (init.method === "POST") {
        const event = z
          .object({ id: z.string() })
          .passthrough()
          .parse(JSON.parse(String(init.body)));
        remote.set(event.id, event);
        posts++;
        return Response.json(event);
      }
      if (url.includes("/events?")) {
        if (firstListing) {
          firstListing = false;
          listingStarted();
          await paused;
        }
        return Response.json({ items: [...remote.values()] });
      }
      const event = remote.get(url.split("/").at(-1) ?? "");
      return event ? Response.json(event) : new Response("", { status: 404 });
    };
    f.app.calendar.fetch = fetchFixture;
    other.fetch = fetchFixture;
    const sync = f.app.calendar.sync();
    await started;
    const booking = approvedBooking(other, {
      date: "2030-01-06",
      start: 480,
      duration: 45,
      requestId: randomUUID(),
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(posts, 0, "Booking must wait for the in-flight sync lock.");
    release();
    await sync;
    await booking;
    const final = await f.app.store.workspace();
    assert.equal(
      final.state.lessons.filter(
        (l) => l.date === "2030-01-06" && l.start === 480,
      ).length,
      1,
    );
    assert.equal(posts, 1);
  } finally {
    await secondStore.close();
    await f.close();
  }
});

test("a post-Google persistence conflict remains retryable without another event", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("refresh"),
    );
    await seedTeacher(f);
    let remote: unknown = null,
      posts = 0;
    f.app.calendar.fetch = async (url, init = {}) => {
      if (url.endsWith("/freeBusy"))
        return freeBusyResponse(f.config.teacherEmail ?? "", init);
      if (url.includes("/token"))
        return Response.json({ access_token: "test" });
      if (init.method === "POST") {
        posts++;
        remote = JSON.parse(String(init.body));
        return Response.json(remote);
      }
      if (url.includes("/events?"))
        return Response.json({ items: remote ? [remote] : [] });
      return remote ? Response.json(remote) : new Response("", { status: 404 });
    };
    const input = {
      date: "2030-01-06",
      start: 480,
      duration: 45,
      requestId: randomUUID(),
    } satisfies Parameters<Calendar["requestBooking"]>[1];
    const originalSave = f.app.store.save.bind(f.app.store);
    f.app.store.save = async () => {
      throw new ApiError(409, "Simulated competing learning save");
    };
    await assert.rejects(
      approvedBooking(f.app.calendar, input),
      (error: unknown) =>
        error instanceof ApiError &&
        error.status === 503 &&
        error.message.includes("Retry this same booking"),
    );
    f.app.store.save = originalSave;
    await approvedBooking(f.app.calendar, input);
    const recovered = await f.app.store.workspace();
    assert.equal(posts, 1);
    assert.equal(
      recovered.state.lessons.filter(
        (l) => l.date === input.date && l.start === input.start,
      ).length,
      1,
    );
  } finally {
    await f.close();
  }
});

async function seedTeacher(f: Awaited<ReturnType<typeof fixture>>) {
  await f.app.store.setSecret(
    `google-teacher-refresh:${f.config.teacherEmail}`,
    f.app.calendar.encrypt("teacher-refresh"),
  );
}
function freeBusyResponse(
  email: string,
  init: RequestInit,
  busy: { start: string; end: string }[] = [],
) {
  const range = z
    .object({ timeMin: z.string(), timeMax: z.string() })
    .parse(JSON.parse(String(init.body)));
  return Response.json({ ...range, calendars: { [email]: { busy } } });
}

test("both calendars must agree, and failed teacher availability never becomes a free slot", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("owner-refresh"),
    );
    await assert.rejects(
      f.app.calendar.slots("2030-01-06", 45),
      /Teacher needs to connect/,
    );
    await seedTeacher(f);
    let mode = "busy";
    let posts = 0;
    f.app.calendar.fetch = async (url, init = {}) => {
      if (url.includes("/token")) {
        const params = new URLSearchParams(String(init.body));
        return Response.json({
          access_token:
            params.get("refresh_token") === "teacher-refresh"
              ? "teacher-access"
              : "owner-access",
        });
      }
      if (url.endsWith("/freeBusy")) {
        assert.equal(
          new Headers(init.headers).get("Authorization"),
          "Bearer teacher-access",
        );
        assert.deepEqual(JSON.parse(String(init.body)).items, [
          { id: f.config.teacherEmail },
        ]);
        if (mode === "http") return new Response(null, { status: 503 });
        if (mode === "empty") return Response.json({});
        const range = JSON.parse(String(init.body));
        if (mode === "errors")
          return Response.json({
            ...range,
            calendars: {
              [f.config.teacherEmail ?? ""]: {
                errors: [{ reason: "notFound" }],
                busy: [],
              },
            },
          });
        if (mode === "missing")
          return Response.json({ ...range, calendars: {} });
        if (mode === "short")
          return Response.json({
            ...range,
            timeMax: range.timeMin,
            calendars: { [f.config.teacherEmail ?? ""]: { busy: [] } },
          });
        return freeBusyResponse(
          f.config.teacherEmail ?? "",
          init,
          mode === "free"
            ? []
            : [
                {
                  start: "2030-01-06T08:00:00+02:00",
                  end:
                    mode === "reversed"
                      ? "2030-01-06T07:00:00+02:00"
                      : "2030-01-06T09:00:00+02:00",
                },
              ],
        );
      }
      if (init.method === "POST") {
        posts++;
        assert.equal(new URL(url).searchParams.get("sendUpdates"), "all");
        assert.equal(
          new Headers(init.headers).get("Authorization"),
          "Bearer owner-access",
        );
        const event = JSON.parse(String(init.body));
        assert.deepEqual(event.attendees, [{ email: f.config.teacherEmail }]);
        return Response.json(event);
      }
      if (url.includes("/events?"))
        return Response.json({
          items: [
            {
              id: "ooo",
              eventType: "outOfOffice",
              start: { date: "2030-01-06" },
              end: { date: "2030-01-07" },
            },
            {
              id: "meeting",
              start: { dateTime: "2030-01-06T10:00:00+02:00" },
              end: { dateTime: "2030-01-06T11:00:00+02:00" },
            },
          ],
        });
      return new Response(null, { status: 404 });
    };
    const slots = await f.app.calendar.slots("2030-01-06", 45);
    assert.equal(slots.includes(480), false);
    assert.equal(slots.includes(540), true);
    assert.equal(slots.includes(600), false);
    assert.equal(slots.includes(660), true);
    for (mode of ["http", "empty", "errors", "missing", "short", "reversed"])
      await assert.rejects(
        f.app.calendar.slots("2030-01-06", 45),
        (error) => error instanceof ApiError && error.status === 503,
      );
    mode = "free";
    assert.equal(
      (await f.app.calendar.slots("2030-01-06", 45)).includes(480),
      true,
    );
    mode = "busy";
    await assert.rejects(
      approvedBooking(f.app.calendar, {
        date: "2030-01-06",
        start: 480,
        duration: 45,
        requestId: randomUUID(),
      }),
      (error) => error instanceof ApiError && error.status === 409,
    );
    assert.equal(posts, 0);
    await approvedBooking(f.app.calendar, {
      date: "2030-01-06",
      start: 540,
      duration: 45,
      requestId: randomUUID(),
    });
    assert.equal(posts, 1);
  } finally {
    await f.close();
  }
});

test("teacher OAuth binds consent to her session and verified email without changing owner credentials", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    const teacher = {
      name: "Teacher",
      role: "teacher",
      email: "teacher@example.com",
    } satisfies Parameters<Calendar["begin"]>[0]["actor"];
    const owner = {
      name: "Snir",
      role: "student",
      email: "owner@example.com",
    } satisfies Parameters<Calendar["begin"]>[0]["actor"];
    const original = f.app.calendar.encrypt("original-owner-refresh");
    await f.app.store.setSecret("google-refresh", original);
    const ownerUrl = new URL(
      await f.app.calendar.begin({ actor: owner, session: "owner-session" }),
    );
    assert.ok(ownerUrl.searchParams.get("scope")?.includes("calendar.events"));
    let identity = teacher.email;
    let calls = 0;
    f.app.calendar.fetch = async (url, init = {}) => {
      calls++;
      if (url.includes("/token"))
        return Response.json({
          access_token: "teacher-access",
          refresh_token: "new-teacher-refresh",
        });
      if (url.includes("/userinfo"))
        return Response.json({ email: identity, email_verified: true });
      if (url.endsWith("/freeBusy"))
        return freeBusyResponse(teacher.email, init);
      throw new Error(
        "Teacher consent must not discover calendars or read events",
      );
    };
    const begin = async () =>
      new URL(
        await f.app.calendar.begin({
          actor: teacher,
          session: "teacher-session",
        }),
      );
    const url = await begin();
    assert.equal(
      url.searchParams.get("scope"),
      "openid email https://www.googleapis.com/auth/calendar.freebusy",
    );
    assert.equal(url.searchParams.get("login_hint"), teacher.email);
    const state = url.searchParams.get("state") ?? "";
    const verifierRow = z
      .object({ verifier: z.string() })
      .parse(
        await f.app.store.db
          .prepare("SELECT verifier FROM oauth WHERE state=?")
          .get(digest(state)),
      );
    assert.equal(
      url.searchParams.get("code_challenge"),
      Buffer.from(digest(verifierRow.verifier), "hex").toString("base64url"),
    );
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    await assert.rejects(
      f.app.calendar.callback({
        actor: teacher,
        session: "wrong",
        state,
        code: "code",
      }),
      /expired/,
    );
    assert.equal(calls, 0);
    await assert.rejects(
      f.app.calendar.callback({
        actor: teacher,
        session: "teacher-session",
        state,
        code: "code",
      }),
      /expired/,
    );
    const wrongIdentity = await begin();
    identity = owner.email;
    await assert.rejects(
      f.app.calendar.callback({
        actor: teacher,
        session: "teacher-session",
        state: wrongIdentity.searchParams.get("state") ?? "",
        code: "code",
      }),
      /Connect teacher/,
    );
    assert.equal((await f.app.calendar.status()).teacherConnected, false);
    identity = teacher.email;
    const good = await begin();
    await f.app.calendar.callback({
      actor: teacher,
      session: "teacher-session",
      state: good.searchParams.get("state") ?? "",
      code: "code",
    });
    assert.equal(await f.app.store.getSecret("google-refresh"), original);
    assert.equal(
      f.app.calendar.decrypt(
        (await f.app.store.getSecret(
          `google-teacher-refresh:${teacher.email}`,
        )) ?? "",
      ),
      "new-teacher-refresh",
    );
    assert.equal((await f.app.calendar.status()).teacherConnected, true);
    await assert.rejects(
      f.app.calendar.callback({
        actor: teacher,
        session: "teacher-session",
        state: good.searchParams.get("state") ?? "",
        code: "code",
      }),
      /expired/,
    );
  } finally {
    await f.close();
  }
});

test("booking requests require approval and acknowledgment outside usual hours", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("owner-refresh"),
    );
    await seedTeacher(f);
    let posts = 0;
    f.app.calendar.fetch = async (url, init = {}) => {
      if (url.includes("/token"))
        return Response.json({ access_token: "test-access" });
      if (url.endsWith("/freeBusy"))
        return freeBusyResponse(f.config.teacherEmail ?? "", init);
      if (init.method === "POST") {
        posts++;
        return Response.json(JSON.parse(String(init.body)));
      }
      if (url.includes("/events?")) return Response.json({ items: [] });
      return new Response(null, { status: 404 });
    };
    const teacher = await f.claim("teacher@example.com", "teacher");
    const slots = await f.app.calendar.slots("2030-01-06", 90);
    assert.equal(slots.includes(840), true);
    assert.equal(slots.includes(855), false);
    const booking = await f.call(
      "/api/bookings",
      "POST",
      { date: "2030-01-06", start: 840, duration: 90, requestId: randomUUID() },
      teacher,
    );
    assert.equal(booking.status, 201);
    assert.equal(proposalSchema.parse(await booking.json()).status, "pending");
    assert.equal(
      (
        await f.call(
          "/api/bookings",
          "POST",
          {
            date: "2030-01-07",
            start: 885,
            duration: 45,
            requestId: randomUUID(),
          },
          teacher,
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await f.call(
          "/api/bookings",
          "POST",
          {
            date: "2030-01-08",
            start: 855,
            duration: 90,
            requestId: randomUUID(),
          },
          teacher,
        )
      ).status,
      409,
    );
    assert.equal(posts, 0);
  } finally {
    await f.close();
  }
});

async function rescheduleFixture({ start = 600, duration = 60 } = {}) {
  const f = await fixture();
  f.config.googleClientId = "client";
  f.config.googleClientSecret = "secret";
  await f.app.store.setSecret(
    "google-refresh",
    f.app.calendar.encrypt("owner-refresh"),
  );
  await seedTeacher(f);
  const original = {
    id: "source-lesson",
    etag: '"original"',
    summary: "Romanian Lesson",
    description: "Keep this description",
    organizer: { self: true, email: f.config.ownerEmail },
    start: { dateTime: jerusalemTime("2030-01-06", start).toISOString() },
    end: {
      dateTime: jerusalemTime("2030-01-06", start + duration).toISOString(),
    },
    attendees: [{ email: "other@example.com", responseStatus: "accepted" }],
    extendedProperties: { private: { keep: "preserved", bunaProposalId: "" } },
  };
  let remote = { ...original };
  let teacherIntervals: { start: string; end: string }[] = [];
  let deleted = false,
    deletes = 0,
    loseDelete = false,
    deleteStale = false,
    ownerBlocked = false;
  let patches = 0,
    sends = 0,
    losePatch = false,
    loseMail = false,
    refuseMail = false,
    refuseMailToken = false,
    mailId = "sent-id",
    teacherBlocked = false,
    stale = false,
    rawMail = "";
  const current = await f.app.store.workspace();
  const lesson = f.app.calendar.lesson(original, "Keep my lesson notes");
  await f.app.store.save(
    { ...current.state, lessons: [lesson] },
    current.revision,
  );
  f.app.calendar.fetch = async (url, init = {}) => {
    if (url.includes("/token"))
      return refuseMailToken && String(init.body).includes("mail-refresh")
        ? stalledRefusal(400)
        : Response.json({ access_token: "access" });
    if (url.includes("gmail/v1")) {
      sends++;
      rawMail = z
        .object({ raw: z.string() })
        .parse(JSON.parse(String(init.body))).raw;
      if (loseMail) throw new Error("Lost email response");
      if (refuseMail) return stalledRefusal(403);
      return Response.json({ id: mailId });
    }
    if (url.endsWith("/freeBusy"))
      return freeBusyResponse(
        f.config.teacherEmail ?? "",
        init,
        teacherBlocked
          ? [
              {
                start: "2030-01-07T08:00:00+02:00",
                end: "2030-01-07T09:00:00+02:00",
              },
            ]
          : teacherIntervals,
      );
    if (init.method === "DELETE") {
      deletes++;
      assert.equal(new URL(url).searchParams.get("sendUpdates"), "all");
      assert.equal(new Headers(init.headers).get("If-Match"), remote.etag);
      if (deleteStale) return new Response(null, { status: 412 });
      deleted = true;
      if (loseDelete)
        throw new ApiError(503, "Simulated lost cancellation response");
      return new Response(null, { status: 204 });
    }
    if (init.method === "PATCH") {
      patches++;
      assert.equal(new URL(url).searchParams.get("sendUpdates"), "all");
      assert.equal(new Headers(init.headers).get("If-Match"), original.etag);
      assert.ok(url.includes("/events/source-lesson"));
      if (stale) return new Response(null, { status: 412 });
      const change = z
        .object({
          start: z.object({ dateTime: z.string() }),
          end: z.object({ dateTime: z.string() }),
          attendees: z
            .array(
              z.object({
                email: z.string(),
                responseStatus: z.string().default("needsAction"),
              }),
            )
            .optional(),
          extendedProperties: z.object({
            private: z.object({ keep: z.string(), bunaProposalId: z.string() }),
          }),
        })
        .parse(JSON.parse(String(init.body)));
      remote = {
        ...remote,
        ...change,
        attendees: change.attendees ?? remote.attendees,
        etag: '"moved"',
      };
      if (losePatch) throw new Error("Lost PATCH response");
      return Response.json(remote);
    }
    if (url.includes("/events?"))
      return Response.json({
        items: [
          ...(deleted ? [] : [remote]),
          ...(ownerBlocked
            ? [
                {
                  id: "other-owner-meeting",
                  start: { dateTime: "2030-01-06T14:30:00+02:00" },
                  end: { dateTime: "2030-01-06T15:00:00+02:00" },
                },
              ]
            : []),
        ],
      });
    return deleted
      ? new Response(null, { status: 404 })
      : Response.json(remote);
  };
  const ownerCookie = await f.claim(f.config.ownerEmail, "student"),
    teacherCookie = await f.claim(f.config.teacherEmail ?? "", "teacher");
  const proposalInput = {
    requestId: randomUUID(),
    lessonId: lesson.id,
    date: "2030-01-07",
    start: 480,
    duration: 45,
  };
  return {
    ...f,
    lesson,
    ownerCookie,
    teacherCookie,
    proposalInput,
    original,
    get remote() {
      return remote;
    },
    get teacherIntervals() {
      return teacherIntervals;
    },
    set teacherIntervals(value: { start: string; end: string }[]) {
      teacherIntervals = value;
    },
    get deleted() {
      return deleted;
    },
    set deleted(value: boolean) {
      deleted = value;
    },
    get deletes() {
      return deletes;
    },
    get loseDelete() {
      return loseDelete;
    },
    set loseDelete(value: boolean) {
      loseDelete = value;
    },
    get deleteStale() {
      return deleteStale;
    },
    set deleteStale(value: boolean) {
      deleteStale = value;
    },
    get ownerBlocked() {
      return ownerBlocked;
    },
    set ownerBlocked(value: boolean) {
      ownerBlocked = value;
    },
    get patches() {
      return patches;
    },
    get sends() {
      return sends;
    },
    get rawMail() {
      return rawMail;
    },
    get losePatch() {
      return losePatch;
    },
    set losePatch(value: boolean) {
      losePatch = value;
    },
    get loseMail() {
      return loseMail;
    },
    set loseMail(value: boolean) {
      loseMail = value;
    },
    get refuseMail() {
      return refuseMail;
    },
    set refuseMail(value: boolean) {
      refuseMail = value;
    },
    get refuseMailToken() {
      return refuseMailToken;
    },
    set refuseMailToken(value: boolean) {
      refuseMailToken = value;
    },
    get mailId() {
      return mailId;
    },
    set mailId(value: string) {
      mailId = value;
    },
    get teacherBlocked() {
      return teacherBlocked;
    },
    set teacherBlocked(value: boolean) {
      teacherBlocked = value;
    },
    get stale() {
      return stale;
    },
    set stale(value: boolean) {
      stale = value;
    },
    get externalEtag() {
      return remote.etag;
    },
    set externalEtag(value: string) {
      remote = { ...remote, etag: value };
    },
  };
}
test("a review URL is read-only, survives replay, and only the recipient can approve a same-event change", async () => {
  const f = await rescheduleFixture();
  try {
    const create = await f.call(
      "/api/proposals",
      "POST",
      f.proposalInput,
      f.ownerCookie,
    );
    assert.equal(create.status, 201);
    const proposal = proposalSchema.parse(await create.json());
    assert.equal(proposal.recipient, f.config.teacherEmail);
    assert.ok(proposal.url.endsWith(`/#/review/${proposal.id}`));
    assert.equal((await f.call(`/api/proposals/${proposal.id}`)).status, 401);
    const read = await f.call(
      `/api/proposals/${proposal.id}`,
      "GET",
      undefined,
      f.teacherCookie,
    );
    assert.equal(read.status, 200);
    assert.equal(f.patches, 0);
    assert.equal(f.sends, 0);
    assert.equal(proposalSchema.parse(await read.json()).canDecide, true);
    assert.equal(
      (
        await f.call(
          `/api/proposals/${proposal.id}/decision`,
          "GET",
          undefined,
          f.teacherCookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${proposal.id}/decision`,
          "POST",
          { action: "accept" },
          f.ownerCookie,
        )
      ).status,
      403,
    );
    const replay = await f.call(
      "/api/proposals",
      "POST",
      f.proposalInput,
      f.ownerCookie,
    );
    assert.equal(proposalSchema.parse(await replay.json()).id, proposal.id);
    assert.equal(
      (
        await f.call(
          "/api/proposals",
          "POST",
          { ...f.proposalInput, start: 495 },
          f.ownerCookie,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await f.call(
          "/api/proposals",
          "POST",
          { ...f.proposalInput, requestId: randomUUID() },
          f.ownerCookie,
        )
      ).status,
      409,
    );
    const accept = await f.call(
      `/api/proposals/${proposal.id}/decision`,
      "POST",
      { action: "accept" },
      f.teacherCookie,
    );
    assert.equal(accept.status, 200);
    assert.equal(proposalSchema.parse(await accept.json()).status, "accepted");
    assert.equal(f.patches, 1);
    assert.equal(f.remote.description, "Keep this description");
    assert.equal(f.remote.extendedProperties.private.keep, "preserved");
    assert.deepEqual(f.remote.attendees, [
      { email: "other@example.com", responseStatus: "accepted" },
      { email: f.config.teacherEmail, responseStatus: "needsAction" },
    ]);
    const state = await f.app.store.workspace();
    assert.equal(state.state.lessons.length, 1);
    assert.equal(state.state.lessons[0]?.notes, "Keep my lesson notes");
    assert.equal(state.state.lessons[0]?.date, "2030-01-07");
    assert.equal(
      (
        await f.call(
          `/api/proposals/${proposal.id}/decision`,
          "POST",
          { action: "accept" },
          f.teacherCookie,
        )
      ).status,
      200,
    );
    assert.equal(f.patches, 1);
  } finally {
    await f.close();
  }
});
test("lost Google move responses are reconciled without another PATCH or invitation", async () => {
  const f = await rescheduleFixture();
  try {
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    f.losePatch = true;
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "accept" },
          f.teacherCookie,
        )
      ).status,
      503,
    );
    assert.equal(
      (
        await f.app.calendar.proposals({
          name: "Snir",
          role: "student",
          email: f.config.ownerEmail,
        })
      )[0]?.status,
      "applying",
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "withdraw" },
          f.ownerCookie,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "decline" },
          f.teacherCookie,
        )
      ).status,
      409,
    );
    f.teacherBlocked = true;
    const retry = await f.call(
      `/api/proposals/${p.id}/decision`,
      "POST",
      { action: "accept" },
      f.teacherCookie,
    );
    assert.equal(retry.status, 200);
    assert.equal(proposalSchema.parse(await retry.json()).status, "accepted");
    assert.equal(f.patches, 1);
  } finally {
    await f.close();
  }
});
test("proposal expiry, declined and withdrawn decisions keep the original event untouched", async () => {
  const f = await rescheduleFixture();
  try {
    let p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "decline" },
          f.teacherCookie,
        )
      ).status,
      200,
    );
    p = proposalSchema.parse(
      await (
        await f.call(
          "/api/proposals",
          "POST",
          { ...f.proposalInput, requestId: randomUUID() },
          f.ownerCookie,
        )
      ).json(),
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "withdraw" },
          f.ownerCookie,
        )
      ).status,
      200,
    );
    p = proposalSchema.parse(
      await (
        await f.call(
          "/api/proposals",
          "POST",
          { ...f.proposalInput, requestId: randomUUID() },
          f.teacherCookie,
        )
      ).json(),
    );
    assert.equal(p.recipient, f.config.ownerEmail);
    await f.app.store.db
      .prepare("UPDATE reschedule_proposals SET expires=? WHERE id=?")
      .run(Date.now() - 1, p.id);
    const result = await f.call(
      `/api/proposals/${p.id}/decision`,
      "POST",
      { action: "accept" },
      f.ownerCookie,
    );
    assert.equal(proposalSchema.parse(await result.json()).status, "expired");
    assert.equal(f.patches, 0);
  } finally {
    await f.close();
  }
});
test("approval rejects stale Google versions without overwriting the event", async () => {
  const f = await rescheduleFixture();
  try {
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    f.stale = true;
    const stale = await f.call(
      `/api/proposals/${p.id}/decision`,
      "POST",
      { action: "accept" },
      f.teacherCookie,
    );
    assert.equal(proposalSchema.parse(await stale.json()).status, "stale");
    assert.equal(f.remote.etag, f.original.etag);
  } finally {
    await f.close();
  }
});
test("proposal email uses a fixed recipient and a committed single send attempt", async () => {
  const f = await rescheduleFixture();
  try {
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    assert.equal(
      (await f.call(`/api/proposals/${p.id}/email`, "POST", {}, f.ownerCookie))
        .status,
      503,
    );
    await f.app.store.setSecret(
      `google-mail-refresh:${f.config.ownerEmail}`,
      f.app.calendar.encrypt("mail-refresh"),
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/email`,
          "POST",
          {},
          f.teacherCookie,
        )
      ).status,
      403,
    );
    const sent = await f.call(
      `/api/proposals/${p.id}/email`,
      "POST",
      {},
      f.ownerCookie,
    );
    assert.equal(proposalSchema.parse(await sent.json()).email, "sent");
    const mime = Buffer.from(f.rawMail, "base64url").toString();
    assert.ok(mime.includes(`To: ${f.config.teacherEmail}`));
    assert.ok(mime.includes(`From: Buna <${f.config.ownerEmail}>`));
    assert.ok(mime.includes(`Reply-To: ${f.config.ownerEmail}`));
    assert.equal(
      (await f.call(`/api/proposals/${p.id}/email`, "POST", {}, f.ownerCookie))
        .status,
      200,
    );
    assert.equal(f.sends, 1);
  } finally {
    await f.close();
  }
});
test("an uncertain proposal email is not automatically sent again", async () => {
  const f = await rescheduleFixture();
  try {
    await f.app.store.setSecret(
      `google-mail-refresh:${f.config.ownerEmail}`,
      f.app.calendar.encrypt("mail-refresh"),
    );
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    f.loseMail = true;
    const result = await f.call(
      `/api/proposals/${p.id}/email`,
      "POST",
      {},
      f.ownerCookie,
    );
    assert.equal(proposalSchema.parse(await result.json()).email, "unknown");
    await f.call(`/api/proposals/${p.id}/email`, "POST", {}, f.ownerCookie);
    assert.equal(f.sends, 1);
  } finally {
    await f.close();
  }
});

test("Gmail consent is owner-only, send-only, and preserves both Calendar tokens", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    const owner = await f.claim(f.config.ownerEmail, "student"),
      teacher = await f.claim(f.config.teacherEmail ?? "", "teacher");
    const existing = f.app.calendar.encrypt("calendar-token");
    await f.app.store.setSecret("google-refresh", existing);
    await seedTeacher(f);
    assert.equal(
      (await f.call("/api/email/connect", "GET", undefined, teacher)).status,
      403,
    );
    const redirect = await f.call(
      "/api/email/connect",
      "GET",
      undefined,
      owner,
    );
    assert.equal(redirect.status, 302);
    const url = new URL(redirect.headers.get("location") ?? "");
    assert.equal(
      url.searchParams.get("scope"),
      "openid email https://www.googleapis.com/auth/gmail.send",
    );
    f.app.calendar.fetch = async (url) => {
      if (url.includes("/token"))
        return Response.json({
          access_token: "mail-access",
          refresh_token: "mail-refresh",
          scope: "openid email https://www.googleapis.com/auth/gmail.send",
        });
      if (url.includes("/userinfo"))
        return Response.json({
          email: f.config.ownerEmail,
          email_verified: true,
        });
      throw new Error("Mail consent must never read or send messages");
    };
    const result = await f.call(
      `/api/calendar/callback?${new URLSearchParams({ state: url.searchParams.get("state") ?? "", code: "code" })}`,
      "GET",
      undefined,
      owner,
    );
    assert.equal(result.status, 302);
    assert.equal(
      result.headers.get("location"),
      f.config.origin + "/#/settings",
    );
    assert.equal(await f.app.store.getSecret("google-refresh"), existing);
    assert.equal((await f.app.calendar.status()).teacherConnected, true);
    assert.equal((await f.app.calendar.status()).emailConnected, true);
  } finally {
    await f.close();
  }
});
test("concurrent approvals update once and a local persistence failure can recover from the Google marker", async () => {
  const f = await rescheduleFixture();
  const second = await Store.open(f.config.databasePath);
  try {
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    const other = new Calendar(second, f.config);
    other.fetch = f.app.calendar.fetch;
    const actor = {
      name: "Teacher",
      role: "teacher",
      email: f.config.teacherEmail ?? "",
    } satisfies Parameters<Calendar["decide"]>[0];
    const save = f.app.store.save.bind(f.app.store);
    f.app.store.save = async () => {
      throw new Error("Local save failed");
    };
    await assert.rejects(
      f.app.calendar.decide(actor, p.id, "accept"),
      /could not be confirmed/,
    );
    assert.equal(f.patches, 1);
    assert.equal(
      proposalSchema.parse(
        await (
          await f.call(
            `/api/proposals/${p.id}`,
            "GET",
            undefined,
            f.teacherCookie,
          )
        ).json(),
      ).status,
      "applying",
    );
    f.app.store.save = save;
    const results = await Promise.all([
      f.app.calendar.decide(actor, p.id, "accept"),
      other.decide(actor, p.id, "accept"),
    ]);
    assert.equal(
      results.every((p) => p.status === "accepted"),
      true,
    );
    assert.equal(f.patches, 1);
  } finally {
    await second.close();
    await f.close();
  }
});

test("a fresh claimant cannot release another caller's uncertain in-flight Calendar change", async () => {
  const f = await rescheduleFixture();
  const second = await Store.open(f.config.databasePath);
  let release: () => void = () => {};
  try {
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    const actor = {
      name: "Teacher",
      role: "teacher",
      email: f.config.teacherEmail ?? "",
    } satisfies Parameters<Calendar["decide"]>[0];
    let committed: () => void = () => {};
    const claimed = new Promise<void>((resolve) => {
      committed = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    const lock = f.app.store.db.bookingLock.bind(f.app.store.db);
    f.app.store.db.bookingLock = async (run) => {
      const result = await lock(run);
      if (first) {
        first = false;
        committed();
        await gate;
      }
      return result;
    };
    const fetchFixture = f.app.calendar.fetch;
    const delayed: { url: string; init: RequestInit }[] = [];
    f.app.calendar.fetch = async (url, init = {}) => {
      if (init.method === "PATCH") {
        delayed.push({ url, init });
        throw new Error("Timeout while Google may still apply the request");
      }
      return fetchFixture(url, init);
    };
    const other = new Calendar(second, f.config);
    other.fetch = f.app.calendar.fetch;
    const callerA = f.app.calendar.decide(actor, p.id, "accept").then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    await claimed;
    await assert.rejects(
      other.decide(actor, p.id, "accept"),
      /could not be confirmed/,
    );
    f.teacherBlocked = true;
    release();
    const result = await callerA;
    assert.ok("error" in result);
    assert.equal((await other.proposal(actor, p.id)).status, "applying");
    await assert.rejects(
      other.decide(
        { name: "Snir", role: "student", email: f.config.ownerEmail },
        p.id,
        "withdraw",
      ),
      /being confirmed/,
    );
    const held = delayed[0];
    assert.ok(held);
    await fetchFixture(held.url, held.init);
    f.teacherBlocked = false;
    assert.equal(
      (await other.decide(actor, p.id, "accept")).status,
      "accepted",
    );
    assert.equal(f.patches, 1);
  } finally {
    release();
    await second.close();
    await f.close();
  }
});

test("an agreed 14:00–15:00 lesson can extend to 15:30 without its own teacher busy time blocking it", async () => {
  const f = await rescheduleFixture({ start: 840, duration: 60 });
  try {
    f.teacherIntervals = [
      { start: "2030-01-06T14:00:00+02:00", end: "2030-01-06T15:00:00+02:00" },
    ];
    const actor = {
      name: "Snir",
      role: "student",
      email: f.config.ownerEmail,
    } satisfies Parameters<Calendar["rescheduleSlots"]>[0];
    assert.equal(
      (await f.app.calendar.slots("2030-01-06", 90)).includes(840),
      false,
      "Normal new booking must still see the lesson as busy",
    );
    assert.equal(
      (
        await f.app.calendar.rescheduleSlots(
          actor,
          f.lesson.id,
          "2030-01-06",
          90,
        )
      ).includes(840),
      true,
    );
    f.teacherIntervals = [
      { start: "2030-01-06T13:30:00+02:00", end: "2030-01-06T15:15:00+02:00" },
    ];
    assert.equal(
      (
        await f.app.calendar.rescheduleSlots(
          actor,
          f.lesson.id,
          "2030-01-06",
          90,
        )
      ).includes(840),
      false,
      "Merged busy time beyond the original end must still block the extension",
    );
    f.teacherIntervals = [
      { start: "2030-01-06T14:00:00+02:00", end: "2030-01-06T15:00:00+02:00" },
    ];
    const input = {
      ...f.proposalInput,
      date: "2030-01-06",
      start: 840,
      duration: 90,
    };
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", input, f.ownerCookie)
      ).json(),
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "accept" },
          f.teacherCookie,
        )
      ).status,
      200,
    );
    assert.equal(f.patches, 1);
    assert.equal(f.remote.start.dateTime, "2030-01-06T12:00:00.000Z");
    assert.equal(f.remote.end.dateTime, "2030-01-06T13:30:00.000Z");
  } finally {
    await f.close();
  }
});

const cancellationResultSchema = z.object({
  workspace: workspaceSchema,
  cancellation: cancellationSchema,
});
function cancellationInput(f: Awaited<ReturnType<typeof rescheduleFixture>>) {
  return {
    requestId: randomUUID(),
    lessonId: f.lesson.id,
    expected: {
      date: f.lesson.date,
      start: f.lesson.start,
      duration: f.lesson.duration,
    },
    note: "I need to move a work commitment. Let's find another time.",
  };
}
test("cancelling requires a note and a current schedule, removes only the source, and retains the note after sync", async () => {
  const f = await rescheduleFixture();
  try {
    const input = cancellationInput(f);
    assert.equal(
      (await f.call("/api/cancellations", "POST", input)).status,
      401,
    );
    assert.equal(
      (
        await f.call(
          "/api/cancellations",
          "POST",
          { ...input, note: "   " },
          f.ownerCookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await f.call(
          "/api/cancellations",
          "POST",
          { ...input, expected: { ...input.expected, start: 480 } },
          f.ownerCookie,
        )
      ).status,
      409,
    );
    assert.equal(f.deletes, 0);
    await f.app.store.setSecret(
      `google-mail-refresh:${f.config.ownerEmail}`,
      f.app.calendar.encrypt("mail-refresh"),
    );
    const proposal = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    const result = await f.call(
      "/api/cancellations",
      "POST",
      input,
      f.ownerCookie,
    );
    assert.equal(result.status, 200);
    const saved = cancellationResultSchema.parse(await result.json());
    assert.equal(saved.cancellation.status, "cancelled");
    assert.equal(saved.cancellation.note, input.note);
    assert.equal(saved.cancellation.email, "sent");
    assert.equal(saved.workspace.state.lessons.length, 0);
    assert.equal(f.deletes, 1);
    assert.equal(f.sends, 1);
    assert.equal(
      proposalSchema.parse(
        await (
          await f.call(
            `/api/proposals/${proposal.id}`,
            "GET",
            undefined,
            f.teacherCookie,
          )
        ).json(),
      ).status,
      "stale",
    );
    const mime = Buffer.from(f.rawMail, "base64url").toString();
    assert.ok(mime.includes(`To: ${f.config.teacherEmail}`));
    const htmlPart =
      mime
        .split("Content-Type: text/html; charset=UTF-8")[1]
        ?.split("\r\n\r\n")[1]
        ?.split("\r\n--")[0] ?? "";
    const html = Buffer.from(
      htmlPart.replaceAll("\r\n", ""),
      "base64",
    ).toString();
    assert.ok(html.includes("work commitment"));
    await f.app.calendar.sync();
    const history = z
      .object({ cancellations: z.array(cancellationSchema) })
      .parse(
        await (
          await f.call("/api/cancellations", "GET", undefined, f.teacherCookie)
        ).json(),
      );
    assert.equal(history.cancellations[0]?.note, input.note);
    assert.equal(
      (await f.call("/api/cancellations", "POST", input, f.ownerCookie)).status,
      200,
    );
    assert.equal(f.deletes, 1);
    assert.equal(f.sends, 1);
    assert.equal(
      (
        await f.call(
          "/api/cancellations",
          "POST",
          { ...input, note: "Different reason" },
          f.ownerCookie,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await f.call(
          `/api/cancellations/${input.requestId}/retry`,
          "POST",
          {},
          f.teacherCookie,
        )
      ).status,
      403,
    );
    const row = z
      .object({ body: z.string() })
      .parse(
        await f.app.store.db
          .prepare("SELECT body FROM lesson_cancellations WHERE id=?")
          .get(input.requestId),
      );
    assert.ok(row.body.includes("Keep my lesson notes"));
  } finally {
    await f.close();
  }
});
test("a lost cancellation response recovers after sync without deleting or emailing twice", async () => {
  const f = await rescheduleFixture();
  try {
    const input = cancellationInput(f);
    f.loseDelete = true;
    await f.app.store.setSecret(
      `google-mail-refresh:${f.config.ownerEmail}`,
      f.app.calendar.encrypt("mail-refresh"),
    );
    assert.equal(
      (await f.call("/api/cancellations", "POST", input, f.teacherCookie))
        .status,
      503,
    );
    assert.equal(f.deletes, 1);
    assert.equal(f.sends, 0);
    const pending = z
      .object({ cancellations: z.array(cancellationSchema) })
      .parse(
        await (
          await f.call("/api/cancellations", "GET", undefined, f.teacherCookie)
        ).json(),
      );
    assert.equal(pending.cancellations[0]?.status, "applying");
    assert.equal(
      (await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie))
        .status,
      409,
    );
    await f.app.calendar.sync();
    const result = await f.call(
      `/api/cancellations/${input.requestId}/retry`,
      "POST",
      {},
      f.teacherCookie,
    );
    assert.equal(result.status, 200);
    assert.equal(
      cancellationResultSchema.parse(await result.json()).cancellation.status,
      "cancelled",
    );
    assert.equal(f.deletes, 1);
    assert.equal(f.sends, 1);
    assert.ok(
      Buffer.from(f.rawMail, "base64url")
        .toString()
        .includes(`To: ${f.config.ownerEmail}`),
    );
  } finally {
    await f.close();
  }
});
test("a pending cancellation prevents approval and a pending Google move prevents cancellation", async () => {
  const f = await rescheduleFixture();
  try {
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    f.loseDelete = true;
    const input = cancellationInput(f);
    assert.equal(
      (await f.call("/api/cancellations", "POST", input, f.ownerCookie)).status,
      503,
    );
    assert.equal(
      (
        await f.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "accept" },
          f.teacherCookie,
        )
      ).status,
      409,
    );
    assert.equal(f.patches, 0);
  } finally {
    await f.close();
  }
  const g = await rescheduleFixture();
  try {
    const p = proposalSchema.parse(
      await (
        await g.call("/api/proposals", "POST", g.proposalInput, g.ownerCookie)
      ).json(),
    );
    g.losePatch = true;
    assert.equal(
      (
        await g.call(
          `/api/proposals/${p.id}/decision`,
          "POST",
          { action: "accept" },
          g.teacherCookie,
        )
      ).status,
      503,
    );
    assert.equal(
      (
        await g.call(
          "/api/cancellations",
          "POST",
          cancellationInput(g),
          g.ownerCookie,
        )
      ).status,
      409,
    );
    assert.equal(g.deletes, 0);
  } finally {
    await g.close();
  }
});
/** A Google refusal whose error body takes 3 s to finish arriving. */
function stalledRefusal(status: number) {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"error":{}'));
        setTimeout(() => {
          controller.enqueue(new TextEncoder().encode("}"));
          controller.close();
        }, 3000).unref();
      },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}
for (const [step, refuse, sends] of [
  ["Gmail", "refuseMail", 2],
  ["mail token", "refuseMailToken", 0],
] as const)
  test(`a ${step} refusal leaves proposal and cancellation email unknown without waiting on its body`, async () => {
    const f = await rescheduleFixture();
    try {
      await f.app.store.setSecret(
        `google-mail-refresh:${f.config.ownerEmail}`,
        f.app.calendar.encrypt("mail-refresh"),
      );
      f[refuse] = true;
      const quick = async (call: Promise<Response>) => {
        const start = performance.now();
        const response = await call;
        assert.ok(performance.now() - start < 1500, "waited on the body");
        return response;
      };
      const p = proposalSchema.parse(
        await (
          await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
        ).json(),
      );
      const mailed = await quick(
        f.call(`/api/proposals/${p.id}/email`, "POST", {}, f.ownerCookie),
      );
      assert.equal(mailed.status, 200);
      assert.equal(proposalSchema.parse(await mailed.json()).email, "unknown");
      const cancelled = await quick(
        f.call(
          "/api/cancellations",
          "POST",
          cancellationInput(f),
          f.ownerCookie,
        ),
      );
      const result = cancellationResultSchema.parse(await cancelled.json());
      assert.equal(result.cancellation.status, "cancelled");
      assert.equal(result.cancellation.email, "unknown");
      assert.equal(f.sends, sends);
    } finally {
      await f.close();
    }
  });
test("an empty Gmail message id still counts as sent for proposal and cancellation email", async () => {
  const f = await rescheduleFixture();
  try {
    await f.app.store.setSecret(
      `google-mail-refresh:${f.config.ownerEmail}`,
      f.app.calendar.encrypt("mail-refresh"),
    );
    f.mailId = "";
    const p = proposalSchema.parse(
      await (
        await f.call("/api/proposals", "POST", f.proposalInput, f.ownerCookie)
      ).json(),
    );
    const mailed = await f.call(
      `/api/proposals/${p.id}/email`,
      "POST",
      {},
      f.ownerCookie,
    );
    assert.equal(proposalSchema.parse(await mailed.json()).email, "sent");
    const cancelled = await f.call(
      "/api/cancellations",
      "POST",
      cancellationInput(f),
      f.ownerCookie,
    );
    const result = cancellationResultSchema.parse(await cancelled.json());
    assert.equal(result.cancellation.email, "sent");
    assert.equal(f.sends, 2);
  } finally {
    await f.close();
  }
});
test("stale cancellation versions keep the event, and email failure does not undo a confirmed cancellation", async () => {
  const f = await rescheduleFixture();
  try {
    const input = cancellationInput(f);
    f.deleteStale = true;
    const stale = await f.call(
      "/api/cancellations",
      "POST",
      input,
      f.ownerCookie,
    );
    assert.equal(
      cancellationResultSchema.parse(await stale.json()).cancellation.status,
      "stale",
    );
    assert.equal((await f.app.store.workspace()).state.lessons.length, 1);
    f.deleteStale = false;
    f.loseMail = true;
    await f.app.store.setSecret(
      `google-mail-refresh:${f.config.ownerEmail}`,
      f.app.calendar.encrypt("mail-refresh"),
    );
    const second = { ...input, requestId: randomUUID() };
    const cancelled = await f.call(
      "/api/cancellations",
      "POST",
      second,
      f.ownerCookie,
    );
    const result = cancellationResultSchema.parse(await cancelled.json());
    assert.equal(result.cancellation.status, "cancelled");
    assert.equal(result.cancellation.email, "unknown");
    assert.equal(result.workspace.state.lessons.length, 0);
    await f.call("/api/cancellations", "POST", second, f.ownerCookie);
    assert.equal(f.sends, 1);
  } finally {
    await f.close();
  }
});
test("independent cancellation callers converge on one Google delete and one note email", async () => {
  const f = await rescheduleFixture(),
    second = await Store.open(f.config.databasePath);
  try {
    await f.app.store.setSecret(
      `google-mail-refresh:${f.config.ownerEmail}`,
      f.app.calendar.encrypt("mail-refresh"),
    );
    const other = new Calendar(second, f.config);
    other.fetch = f.app.calendar.fetch;
    const actor = {
      name: "Snir",
      role: "student",
      email: f.config.ownerEmail,
    } satisfies Parameters<Calendar["cancelLesson"]>[0];
    const input = cancellationInput(f);
    const results = await Promise.all([
      f.app.calendar.cancelLesson(actor, input),
      other.cancelLesson(actor, input),
    ]);
    assert.equal(
      results.every((result) => result.cancellation.status === "cancelled"),
      true,
    );
    assert.equal(f.deletes, 1);
    assert.equal(f.sends, 1);
  } finally {
    await second.close();
    await f.close();
  }
});

test("invalid original timestamps from the list response cannot erase teacher conflicts", async () => {
  const f = await rescheduleFixture({ start: 840, duration: 60 });
  try {
    const actor = {
      name: "Snir",
      role: "student",
      email: f.config.ownerEmail,
    } satisfies Parameters<Calendar["rescheduleSlots"]>[0];
    const realFetch = f.app.calendar.fetch;
    f.teacherIntervals = [
      { start: "2030-01-06T15:00:00+02:00", end: "2030-01-06T15:30:00+02:00" },
    ];
    for (const [start, end] of [
      ["invalid", "2030-01-06T15:00:00+02:00"],
      ["2030-01-06T14:00:00+02:00", "2030-01-06T13:00:00+02:00"],
    ]) {
      f.app.calendar.fetch = async (url, init = {}) =>
        url.includes("/events?")
          ? Response.json({
              items: [
                {
                  ...f.original,
                  start: { dateTime: start },
                  end: { dateTime: end },
                },
              ],
            })
          : realFetch(url, init);
      assert.deepEqual(
        await f.app.calendar.schedulingWarnings(actor, {
          lessonId: f.lesson.id,
          date: "2030-01-06",
          start: 840,
          duration: 90,
        }),
        ["teacher-busy"],
      );
      await assert.rejects(
        f.app.calendar.rescheduleSlots(actor, f.lesson.id, "2030-01-06", 90),
        (error) => error instanceof ApiError && error.status === 503,
      );
    }
  } finally {
    await f.close();
  }
});
test("a local save failure after Google cancellation recovers without repeating deletion", async () => {
  const f = await rescheduleFixture();
  try {
    const input = cancellationInput(f),
      save = f.app.store.save.bind(f.app.store);
    f.app.store.save = async () => {
      throw new Error("Local persistence failed");
    };
    assert.equal(
      (await f.call("/api/cancellations", "POST", input, f.ownerCookie)).status,
      500,
    );
    assert.equal(f.deletes, 1);
    assert.equal(f.sends, 0);
    f.app.store.save = save;
    const result = await f.call(
      `/api/cancellations/${input.requestId}/retry`,
      "POST",
      {},
      f.ownerCookie,
    );
    assert.equal(result.status, 200);
    const saved = cancellationResultSchema.parse(await result.json());
    assert.equal(saved.cancellation.status, "cancelled");
    assert.equal(saved.cancellation.note, input.note);
    assert.equal(saved.workspace.state.lessons.length, 0);
    assert.equal(f.deletes, 1);
  } finally {
    await f.close();
  }
});
test("a restored Google event remains active after replaying its old cancellation, and a fresh request may cancel it", async () => {
  const f = await rescheduleFixture();
  try {
    const input = cancellationInput(f);
    assert.equal(
      (await f.call("/api/cancellations", "POST", input, f.ownerCookie)).status,
      200,
    );
    f.deleted = false;
    f.externalEtag = '"restored"';
    await f.app.calendar.sync();
    const replay = await f.call(
      "/api/cancellations",
      "POST",
      input,
      f.ownerCookie,
    );
    assert.equal(
      cancellationResultSchema.parse(await replay.json()).workspace.state
        .lessons.length,
      1,
    );
    assert.equal(f.deletes, 1);
    assert.equal(
      (
        await f.call(
          "/api/cancellations",
          "POST",
          { ...input, requestId: randomUUID() },
          f.ownerCookie,
        )
      ).status,
      200,
    );
    assert.equal(f.deletes, 2);
    assert.equal(
      (
        await f.app.calendar.cancellations({
          name: "Snir",
          role: "student",
          email: f.config.ownerEmail,
        })
      ).length,
      2,
    );
  } finally {
    await f.close();
  }
});

test("scheduled lesson links preserve event content, recover lost responses and create separate Meet conferences", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "client";
    f.config.googleClientSecret = "secret";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("refresh"),
    );
    const remoteSchema = z.object({
      id: z.string(),
      etag: z.string(),
      summary: z.string(),
      description: z.string(),
      organizer: z.object({ self: z.boolean() }),
      start: z.object({ dateTime: z.string() }),
      end: z.object({ dateTime: z.string() }),
      attendees: z.array(z.object({ email: z.string() })),
      hangoutLink: z.string().optional(),
      conferenceData: z
        .object({
          createRequest: z.object({
            requestId: z.string(),
            status: z.object({ statusCode: z.string() }).optional(),
            conferenceSolutionKey: z
              .object({ type: z.literal("hangoutsMeet") })
              .optional(),
          }),
        })
        .optional(),
    });
    const events = ["first", "second", "existing"].map((id) =>
      remoteSchema.parse({
        id,
        etag: '"original"',
        summary: "Romanian Lesson",
        description: "<b>Keep these notes</b>",
        organizer: { self: true },
        start: { dateTime: "2030-01-06T14:00:00+02:00" },
        end: { dateTime: "2030-01-06T15:00:00+02:00" },
        attendees: [{ email: "teacher@example.com" }],
        ...(id === "existing"
          ? { hangoutLink: "https://meet.google.com/existing" }
          : {}),
      }),
    );
    let patches = 0,
      loseResponse = true,
      stale = false;
    const conferenceRequests = new Set<string>();
    f.app.calendar.fetch = async (url, init = {}) => {
      if (url.includes("/token"))
        return Response.json({ access_token: "access" });
      if (url.includes("/events?")) return Response.json({ items: events });
      const endpoint = new URL(url);
      const event = events.find((event) =>
        endpoint.pathname.endsWith("/" + event.id),
      );
      assert.ok(event);
      if (init.method === "PATCH") {
        assert.equal(endpoint.searchParams.get("sendUpdates"), "all");
        assert.equal(endpoint.searchParams.get("conferenceDataVersion"), "1");
        assert.equal(new Headers(init.headers).get("If-Match"), event.etag);
        const change = remoteSchema
          .pick({ description: true, conferenceData: true })
          .strict()
          .parse(JSON.parse(String(init.body)));
        if (stale) return new Response(null, { status: 412 });
        patches++;
        event.description = change.description;
        event.etag = '"updated"';
        if (change.conferenceData) {
          assert.ok(
            !conferenceRequests.has(
              change.conferenceData.createRequest.requestId,
            ),
          );
          conferenceRequests.add(change.conferenceData.createRequest.requestId);
          event.conferenceData = change.conferenceData;
          event.hangoutLink = `https://meet.google.com/${event.id}`;
        }
        if (loseResponse) {
          loseResponse = false;
          throw new Error("Lost update response");
        }
      }
      return Response.json(event);
    };
    await assert.rejects(
      f.app.calendar.prepareScheduledLessons(),
      /Lost update response/,
    );
    const results = await f.app.calendar.prepareScheduledLessons();
    assert.equal(results.length, 3);
    assert.equal(new Set(results.map((result) => result.meet)).size, 3);
    assert.equal(patches, 3);
    assert.equal(conferenceRequests.size, 2);
    for (const event of events) {
      assert.equal(event.start.dateTime, "2030-01-06T14:00:00+02:00");
      assert.equal(event.end.dateTime, "2030-01-06T15:00:00+02:00");
      assert.deepEqual(event.attendees, [{ email: "teacher@example.com" }]);
      assert.ok(event.description.startsWith("<b>Keep these notes</b>"));
      assert.ok(
        event.description.includes(
          `${f.config.origin}/#/lessons?event=${event.id}`,
        ),
      );
    }
    await f.app.calendar.prepareScheduledLessons();
    assert.equal(patches, 3, "replays must not patch or notify again");
    events[0].description = "Edited externally";
    stale = true;
    await assert.rejects(
      f.app.calendar.prepareScheduledLessons(),
      /Google did not confirm/,
    );
    assert.equal(events[0].description, "Edited externally");
  } finally {
    await f.close();
  }
});

test("written practice is private, checks Hebrew aliases without changing progress, and rejects stale translations", async () => {
  const f = await fixture();
  try {
    const owner = await f.claim(f.config.ownerEmail, "student");
    const teacher = await f.claim(f.config.teacherEmail ?? "", "teacher");
    const word = createWord({
      romanian: "mamă",
      meaning: "mother",
      english: "mother",
      example: "Mama mea.",
      connection: "A memory",
    });
    const current = await f.app.store.workspace();
    await f.app.store.save(
      { ...current.state, words: [word] },
      current.revision,
    );
    await f.app.store.setSecret(
      "practice-accepted-answers",
      JSON.stringify({
        [word.id]: {
          romanian: "mamă",
          meaning: "mother",
          answers: ["אמא", "mom"],
        },
      }),
    );
    const input = {
      wordId: word.id,
      direction: "meaning",
      prompt: "mamă",
      answer: "אמא",
    };
    assert.equal(
      (await f.call("/api/practice/check", "POST", input)).status,
      401,
    );
    assert.equal(
      (await f.call("/api/practice/check", "POST", input, teacher)).status,
      403,
    );
    const before = await f.app.store.workspace();
    const response = await f.call("/api/practice/check", "POST", input, owner);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      verdict: "correct",
      slip: null,
      expected: "mother",
      match: null,
    });
    assert.deepEqual(await f.app.store.workspace(), before);
    assert.equal(
      (
        await f.call(
          "/api/practice/check",
          "POST",
          { ...input, prompt: "tată" },
          owner,
        )
      ).status,
      409,
    );
    await f.app.store.save(
      { ...before.state, words: [{ ...word, meaning: "parent" }] },
      before.revision,
    );
    const stale = await f.call("/api/practice/check", "POST", input, owner);
    assert.deepEqual(await stale.json(), {
      verdict: "incorrect",
      slip: null,
      expected: "parent",
      match: null,
    });
  } finally {
    await f.close();
  }
});

test("typed checks accept Hebrew or English, typos and missing accents, and refuse another word's answer", async () => {
  const f = await fixture();
  try {
    const owner = await f.claim(f.config.ownerEmail, "student");
    const word = (romanian: string, meaning: string, english: string) =>
      createWord({ romanian, meaning, english, example: "", connection: "" });
    const mother = {
        ...word("mamă", "אמא", "mother"),
        alsoAccepted: { he: ["אימא"], en: ["mom"] },
      },
      house = word("casă", "בית", "house"),
      horse = word("cal", "סוס", "horse"),
      daughter = word("fată", "בת", "daughter"),
      face = word("față", "פנים", "face");
    const current = await f.app.store.workspace();
    await f.app.store.save(
      { ...current.state, words: [mother, house, horse, daughter, face] },
      current.revision,
    );
    const verdict = async (
      target: typeof house,
      answer: string,
      direction: "meaning" | "romanian" = "meaning",
    ) => {
      const response = await f.call(
        "/api/practice/check",
        "POST",
        {
          wordId: target.id,
          direction,
          prompt: direction === "meaning" ? target.romanian : target.meaning,
          answer,
        },
        owner,
      );
      assert.equal(response.status, 200, answer);
      return practiceResultSchema.parse(await response.json());
    };
    for (const answer of [
      "אמא",
      "אִמָּא",
      "mother",
      "the Mothre",
      "mom",
      "אימא",
    ])
      assert.equal((await verdict(mother, answer)).verdict, "correct", answer);
    assert.equal((await verdict(house, "hous")).slip, "spelling");
    assert.equal(
      (await verdict(house, "horse")).verdict,
      "incorrect",
      "another word's answer is not a typo",
    );
    assert.deepEqual(await verdict(daughter, "fata", "romanian"), {
      verdict: "correct",
      slip: "accents",
      expected: "fată",
      match: "fată",
    });
    assert.equal(
      (await verdict(daughter, "față", "romanian")).verdict,
      "incorrect",
      "another word's spelling is not a missing accent",
    );
    assert.deepEqual(await verdict(house, "csaă", "romanian"), {
      verdict: "correct",
      slip: "spelling",
      expected: "casă",
      match: "casă",
    });
    const saved = await f.app.store.workspace();
    await f.app.store.save(
      {
        ...saved.state,
        words: saved.state.words.filter((other) => other.id !== horse.id),
      },
      saved.revision,
    );
    assert.equal(
      (await verdict(house, "horse")).verdict,
      "correct",
      "the other words are read again after a save",
    );
  } finally {
    await f.close();
  }
});

test("sentence checks grade the blank with the Romanian matcher, and refuse stale prompts", async () => {
  const f = await fixture();
  try {
    const owner = await f.claim(f.config.ownerEmail, "student");
    const teacher = await f.claim(f.config.teacherEmail ?? "", "teacher");
    const word = (romanian: string, meaning: string) =>
      createWord({
        romanian,
        meaning,
        english: "gloss",
        example: "",
        connection: "",
      });
    const mother = word("mamă", "mother"),
      white = word("alb / albă", "white"),
      eat = word("a mânca – mănânc", "to eat – I eat"),
      more = word("mai", "more; still"),
      may = word("mai", "מאי"),
      none = word("masă", "table"),
      she = word("el / ea", "he / she"),
      small = word("mare / mic", "big / small"),
      today = word("azi / astăzi", "today");
    const current = await f.app.store.workspace();
    await f.app.store.save(
      {
        ...current.state,
        words: [mother, white, eat, more, may, none, she, small, today],
      },
      current.revision,
    );
    await f.app.store.upsertPracticeSentences(sentences);
    const prompt = (target: typeof mother) => {
      const sentence = sentenceFor(sentenceIndex, target);
      assert.ok(sentence, `${target.romanian} has a fixture sentence`);
      return sentence;
    };
    const check = async (
      target: typeof mother,
      answer: string,
      ro = prompt(target).ro,
      cookie = owner,
    ) =>
      f.call(
        "/api/practice/check",
        "POST",
        { wordId: target.id, direction: "sentence", prompt: ro, answer },
        cookie,
      );
    const result = async (target: typeof mother, answer: string) => {
      const response = await check(target, answer);
      assert.equal(response.status, 200, answer);
      return practiceResultSchema.parse(await response.json());
    };
    const blank = prompt(mother).blank;
    assert.equal((await check(mother, blank, undefined, "")).status, 401);
    assert.equal((await check(mother, blank, undefined, teacher)).status, 403);
    assert.deepEqual(await result(mother, blank), {
      verdict: "correct",
      slip: null,
      expected: blank,
      match: null,
    });
    assert.deepEqual(await result(mother, "mama"), {
      verdict: "correct",
      slip: "accents",
      expected: blank,
      match: "mamă",
    });
    assert.equal((await result(mother, "tată")).verdict, "incorrect");
    const eaten = prompt(eat).blank;
    assert.equal(eaten, "mănânc");
    assert.deepEqual(await result(eat, "mănânk"), {
      verdict: "correct",
      slip: "spelling",
      expected: "mănânc",
      match: "mănânc",
    });
    assert.equal(
      (await result(eat, "a mânca – mănânc")).verdict,
      "correct",
      "the full entry is accepted",
    );
    const otherForm = async (
      target: typeof mother,
      answer: string,
      fitted: string,
    ) => {
      assert.equal(prompt(target).blank.toLocaleLowerCase("ro"), fitted);
      assert.deepEqual(
        await result(target, answer),
        {
          verdict: "close",
          slip: "form",
          expected: prompt(target).blank,
          match: fitted,
        },
        `${answer} is another form of ${target.romanian}, not the one that fits`,
      );
    };
    await otherForm(white, "alb", "albă");
    const masculine = sentencesFor(sentenceIndex, white).find(
      ({ blank }) => blank === "alb",
    );
    assert.ok(masculine, "alb / albă has a sentence that blanks alb");
    assert.deepEqual(
      practiceResultSchema.parse(
        await (await check(white, "albă", masculine.ro)).json(),
      ),
      { verdict: "close", slip: "form", expected: "alb", match: "alb" },
      "the grade uses the prompted sentence, not the word's first one",
    );
    await otherForm(she, "el", "ea");
    await otherForm(small, "mare", "mic");
    assert.equal(prompt(today).blank, "Astăzi");
    assert.equal(
      (await result(today, "azi")).verdict,
      "correct",
      "a form the sentence lists as also fitting is correct",
    );
    assert.equal(
      (await result(small, "mare / mic")).verdict,
      "correct",
      "the full slash entry is accepted",
    );
    assert.ok(sentencesFor(sentenceIndex, mother).length >= 3);
    for (const { ro, blank } of sentencesFor(sentenceIndex, mother)) {
      const response = await check(mother, blank, ro);
      assert.equal(response.status, 200, ro);
      assert.equal(
        practiceResultSchema.parse(await response.json()).verdict,
        "correct",
        `any of the word's sentences is a valid prompt: ${ro}`,
      );
    }
    assert.equal((await check(mother, blank, "Ea este {mamă}.")).status, 409);
    assert.equal(
      (await check(mother, blank, prompt(white).ro)).status,
      409,
      "another word's sentence is stale",
    );
    const moved = prompt(mother)
      .ro.replace(/[{}]/gu, "")
      .replace(/^(\S+)/u, "{$1}");
    assert.notEqual(moved, prompt(mother).ro);
    assert.equal(
      (await check(mother, blank, moved)).status,
      409,
      "the right words with the blank elsewhere are stale",
    );
    const missing = await check(none, "masă", "Este o {masă} mare.");
    assert.equal(missing.status, 409);
    assert.match((await missing.json()).error, /sentence changed/);
    assert.equal(
      (
        await f.call(
          "/api/practice/check",
          "POST",
          {
            wordId: "no-such-word",
            direction: "sentence",
            prompt: prompt(mother).ro,
            answer: blank,
          },
          owner,
        )
      ).status,
      404,
    );
    assert.notEqual(prompt(more).ro, prompt(may).ro);
    assert.equal((await result(more, prompt(more).blank)).verdict, "correct");
    assert.equal((await result(may, prompt(may).blank)).verdict, "correct");
    assert.equal((await check(more, "mai", prompt(may).ro)).status, 409);
    assert.equal((await check(may, "mai", prompt(more).ro)).status, 409);
  } finally {
    await f.close();
  }
});

test("only the owner can load the practice sentences", async () => {
  const f = await fixture();
  try {
    const owner = await f.claim(f.config.ownerEmail, "student");
    const teacher = await f.claim(f.config.teacherEmail ?? "", "teacher");
    assert.equal((await f.call("/api/practice/sentences")).status, 401);
    assert.equal(
      (await f.call("/api/practice/sentences", "GET", undefined, teacher))
        .status,
      403,
    );
    const empty = await f.call(
      "/api/practice/sentences",
      "GET",
      undefined,
      owner,
    );
    assert.equal(empty.status, 503, "an unseeded table fails closed");
    assert.match((await empty.json()).error, /not available yet/);
    await f.app.store.upsertPracticeSentences(sentences);
    const response = await f.call(
      "/api/practice/sentences",
      "GET",
      undefined,
      owner,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("content-encoding"), "gzip");
    assert.equal(response.headers.get("vary"), "Accept-Encoding");
    const entries = sentenceFileSchema.parse(await response.json());
    assert.deepEqual(entries, sentences, "the seeded rows, in seed order");
    const plain = await fetch(`${f.config.origin}/api/practice/sentences`, {
      headers: { "Accept-Encoding": "identity", Cookie: owner },
    });
    assert.equal(plain.headers.get("content-encoding"), null);
    assert.deepEqual(sentenceFileSchema.parse(await plain.json()), entries);
    const refused = await fetch(`${f.config.origin}/api/practice/sentences`, {
      headers: { "Accept-Encoding": "gzip;q=0", Cookie: owner },
    });
    assert.equal(refused.headers.get("content-encoding"), null);
    assert.deepEqual(sentenceFileSchema.parse(await refused.json()), entries);
  } finally {
    await f.close();
  }
});

test("either participant can request any future minute, with warnings and counterpart approval", async () => {
  const f = await fixture();
  try {
    f.config.googleClientId = "test";
    f.config.googleClientSecret = "test";
    await f.app.store.setSecret(
      "google-refresh",
      f.app.calendar.encrypt("refresh"),
    );
    await seedTeacher(f);
    const remote = new Map<string, unknown>();
    let busy = false,
      unavailable = false,
      posts = 0;
    f.app.calendar.fetch = async (url, init = {}) => {
      if (url.includes("/token"))
        return Response.json({ access_token: "test" });
      if (url.endsWith("/freeBusy")) {
        if (unavailable) return new Response(null, { status: 503 });
        return freeBusyResponse(
          f.config.teacherEmail ?? "",
          init,
          busy
            ? [
                {
                  start: "2030-01-05T23:55:00+02:00",
                  end: "2030-01-06T00:30:00+02:00",
                },
              ]
            : [],
        );
      }
      if (init.method === "POST") {
        const event = z
          .object({
            id: z.string(),
            start: z.object({ dateTime: z.string() }),
            end: z.object({ dateTime: z.string() }),
          })
          .passthrough()
          .parse(JSON.parse(String(init.body)));
        posts++;
        assert.equal(
          Date.parse(event.end.dateTime) - Date.parse(event.start.dateTime),
          90 * 60000,
        );
        remote.set(event.id, event);
        return Response.json(event);
      }
      if (url.includes("/events?"))
        return Response.json({ items: [...remote.values()] });
      const found = remote.get(url.split("/").at(-1) ?? "");
      return found ? Response.json(found) : new Response(null, { status: 404 });
    };
    const owner = await f.claim(f.config.ownerEmail, "student"),
      teacher = await f.claim(f.config.teacherEmail ?? "", "teacher");
    for (const [sender, recipient] of [
      [owner, teacher],
      [teacher, owner],
    ]) {
      const input = {
        requestId: randomUUID(),
        date: "2030-01-05",
        start: 1433,
        duration: 90,
      };
      assert.equal(
        (await f.call("/api/bookings", "POST", input, sender)).status,
        409,
      );
      busy = true;
      assert.equal(
        (
          await f.call(
            "/api/bookings",
            "POST",
            { ...input, acknowledgedWarnings: ["outside-hours"] },
            sender,
          )
        ).status,
        409,
      );
      const advice = await f.call(
        "/api/scheduling-warnings?date=2030-01-05&start=1433&duration=90",
        "GET",
        undefined,
        sender,
      );
      const warnings = z
        .object({ warnings: z.array(z.string()) })
        .parse(await advice.json()).warnings;
      assert.ok(warnings.includes("teacher-busy"));
      assert.ok(warnings.includes("outside-hours"));
      const before = posts;
      const response = await f.call(
        "/api/bookings",
        "POST",
        { ...input, acknowledgedWarnings: warnings },
        sender,
      );
      assert.equal(response.status, 201);
      const pending = proposalSchema.parse(await response.json());
      assert.equal(pending.kind, "booking");
      assert.equal(pending.status, "pending");
      assert.equal(pending.canDecide, false);
      assert.equal(posts, before);
      assert.equal(
        (
          await f.call(
            `/api/proposals/${pending.id}/decision`,
            "POST",
            { action: "accept" },
            sender,
          )
        ).status,
        403,
      );
      const accepted = await f.call(
        `/api/proposals/${pending.id}/decision`,
        "POST",
        { action: "accept" },
        recipient,
      );
      assert.equal(accepted.status, 200);
      assert.equal(
        proposalSchema.parse(await accepted.json()).status,
        "accepted",
      );
      assert.equal(posts, before + 1);
      await f.call(
        `/api/proposals/${pending.id}/decision`,
        "POST",
        { action: "accept" },
        recipient,
      );
      assert.equal(posts, before + 1);
      const replay = await f.call("/api/bookings", "POST", input, sender);
      assert.equal(
        proposalSchema.parse(await replay.json()).id,
        pending.id,
        "acknowledgment changes do not change request identity",
      );
    }
    unavailable = true;
    const input = {
      requestId: randomUUID(),
      date: "2030-01-07",
      start: 601,
      duration: 90,
    };
    const unknown = await f.call(
      "/api/scheduling-warnings?date=2030-01-07&start=601&duration=90",
      "GET",
      undefined,
      owner,
    );
    assert.deepEqual(await unknown.json(), { warnings: ["teacher-unknown"] });
    const pending = proposalSchema.parse(
      await (
        await f.call(
          "/api/bookings",
          "POST",
          { ...input, acknowledgedWarnings: ["teacher-unknown"] },
          owner,
        )
      ).json(),
    );
    const declined = await f.call(
      `/api/proposals/${pending.id}/decision`,
      "POST",
      { action: "decline" },
      teacher,
    );
    assert.equal(
      proposalSchema.parse(await declined.json()).status,
      "declined",
    );
    assert.equal(posts, 2);
    assert.equal(
      (
        await f.call(
          "/api/bookings",
          "POST",
          { ...input, requestId: randomUUID(), date: "2020-01-01" },
          owner,
        )
      ).status,
      400,
    );
    const lessons = (await f.app.store.workspace()).state.lessons.filter(
      (l) => l.date === "2030-01-05",
    );
    assert.equal(lessons.length, 2);
    assert.equal(lessons[0]?.start, 1433);
    assert.equal(lessons[0]?.duration, 90);
    unavailable = false;
    const legacyId = randomUUID();
    const legacyTime = { date: "2030-01-08", start: 600, duration: 90 };
    await f.app.store.db
      .prepare("INSERT INTO bookings VALUES(?,?,NULL)")
      .run(legacyId, JSON.stringify(legacyTime));
    remote.set(digest(legacyId), {
      id: digest(legacyId),
      summary: "Romanian Lesson",
      start: { dateTime: "2030-01-08T10:00:00+02:00" },
      end: { dateTime: "2030-01-08T11:30:00+02:00" },
    });
    assert.equal(
      (
        await f.call(
          "/api/bookings",
          "POST",
          { ...legacyTime, start: 601, requestId: legacyId },
          owner,
        )
      ).status,
      409,
    );
    const recoveredRequest = await f.call(
      "/api/bookings",
      "POST",
      {
        ...legacyTime,
        requestId: legacyId,
        acknowledgedWarnings: ["snir-busy"],
      },
      owner,
    );
    assert.equal(recoveredRequest.status, 201);
    assert.equal(
      proposalSchema.parse(await recoveredRequest.json()).status,
      "pending",
    );
    assert.equal(posts, 2);
    const recovered = await f.call(
      `/api/proposals/${legacyId}/decision`,
      "POST",
      { action: "accept" },
      teacher,
    );
    assert.equal(recovered.status, 200);
    assert.equal(
      proposalSchema.parse(await recovered.json()).status,
      "accepted",
    );
    assert.equal(
      posts,
      2,
      "legacy uncertain events recover without another insert",
    );
  } finally {
    await f.close();
  }
});

test("rescheduling conflicts warn but do not veto mutual approval, including old proposal rows", async () => {
  const f = await rescheduleFixture();
  try {
    f.teacherBlocked = true;
    const input = { ...f.proposalInput, start: 480 };
    assert.equal(
      (await f.call("/api/proposals", "POST", input, f.ownerCookie)).status,
      409,
    );
    const response = await f.call(
      "/api/proposals",
      "POST",
      { ...input, acknowledgedWarnings: ["teacher-busy"] },
      f.ownerCookie,
    );
    const pending = proposalSchema.parse(await response.json());
    assert.deepEqual(pending.warnings, ["teacher-busy"]);
    const stored = z
      .object({ body: z.string() })
      .parse(
        await f.app.store.db
          .prepare("SELECT body FROM reschedule_proposals WHERE id=?")
          .get(pending.id),
      );
    const body = JSON.parse(stored.body);
    delete body.warnings;
    await f.app.store.db
      .prepare("UPDATE reschedule_proposals SET body=? WHERE id=?")
      .run(JSON.stringify(body), pending.id);
    const accepted = await f.call(
      `/api/proposals/${pending.id}/decision`,
      "POST",
      { action: "accept" },
      f.teacherCookie,
    );
    assert.equal(
      proposalSchema.parse(await accepted.json()).status,
      "accepted",
    );
    assert.equal(f.patches, 1);
    assert.equal(f.remote.start.dateTime, "2030-01-07T06:00:00.000Z");
  } finally {
    await f.close();
  }
});

test("pre-rename warning keys from stored rows and older clients still read and approve", async () => {
  const legacyBusy = "legacy-busy";
  const f = await rescheduleFixture();
  try {
    f.teacherBlocked = true;
    const unknownPrefix = await f.call(
      "/api/proposals",
      "POST",
      {
        ...f.proposalInput,
        start: 480,
        acknowledgedWarnings: [legacyBusy],
      },
      f.ownerCookie,
    );
    assert.equal(unknownPrefix.status, 400, "a prefix with no stored digest");
    legacyWarningPrefixDigests.add(digest("legacy"));
    const response = await f.call(
      "/api/proposals",
      "POST",
      {
        ...f.proposalInput,
        start: 480,
        acknowledgedWarnings: [legacyBusy],
      },
      f.ownerCookie,
    );
    assert.equal(response.status, 201, "an older client's acknowledgement");
    const pending = proposalSchema.parse(await response.json());
    assert.deepEqual(pending.warnings, ["teacher-busy"]);
    const stored = z
      .object({ body: z.string() })
      .parse(
        await f.app.store.db
          .prepare("SELECT body FROM reschedule_proposals WHERE id=?")
          .get(pending.id),
      );
    assert.ok(stored.body.includes('"teacher-busy"'));
    await f.app.store.db
      .prepare("UPDATE reschedule_proposals SET body=? WHERE id=?")
      .run(
        stored.body.replace('"teacher-busy"', JSON.stringify(legacyBusy)),
        pending.id,
      );
    const listed = z
      .object({ proposals: z.array(proposalSchema) })
      .parse(
        await (
          await f.call("/api/proposals", "GET", undefined, f.teacherCookie)
        ).json(),
      );
    assert.deepEqual(
      listed.proposals.find((p) => p.id === pending.id)?.warnings,
      ["teacher-busy"],
    );
    const accepted = await f.call(
      `/api/proposals/${pending.id}/decision`,
      "POST",
      { action: "accept" },
      f.teacherCookie,
    );
    assert.equal(
      proposalSchema.parse(await accepted.json()).status,
      "accepted",
    );
  } finally {
    legacyWarningPrefixDigests.delete(digest("legacy"));
    await f.close();
  }
});

test("the session response carries TEACHER_NAME, signed in or not", async () => {
  const f = await fixture();
  try {
    f.config.teacherName = "Ana";
    const anonymous = await f.call("/api/session");
    assert.equal(anonymous.status, 401);
    assert.deepEqual(await anonymous.json(), {
      error: "Sign in to your learning space.",
      teacherName: "Ana",
    });
    const owner = await f.claim("owner@example.com", "student");
    assert.deepEqual(
      await (await f.call("/api/session", "GET", undefined, owner)).json(),
      {
        email: "owner@example.com",
        role: "student",
        name: "Snir",
        teacherName: "Ana",
      },
    );
    const teacher = await f.claim("teacher@example.com", "teacher");
    assert.equal(
      (await (await f.call("/api/session", "GET", undefined, teacher)).json())
        .name,
      "Ana",
      "a new teacher account is named from TEACHER_NAME",
    );
  } finally {
    await f.close();
  }
});

for (const signed of [true, false])
  test(`shared lesson room ${signed ? "with" : "without"} a signature migrates links once and persists for new approved bookings`, async () => {
    const f = await fixture();
    try {
      f.config.googleClientId = "client";
      f.config.googleClientSecret = "secret";
      await f.app.store.setSecret(
        "google-refresh",
        f.app.calendar.encrypt("refresh"),
      );
      await seedTeacher(f);
      const conference = {
        conferenceId: "abc-defg-hij",
        conferenceSolution: {
          key: { type: "hangoutsMeet" },
          name: "Google Meet",
        },
        ...(signed ? { signature: "google-signed-conference" } : {}),
        entryPoints: [
          {
            entryPointType: "video",
            uri: "https://meet.google.com/abc-defg-hij",
            label: "meet.google.com/abc-defg-hij",
          },
          { entryPointType: "phone", uri: "tel:+12345678", pin: "123" },
        ],
      };
      const remoteSchema = z.object({
        id: z.string(),
        etag: z.string(),
        summary: z.string(),
        description: z.string(),
        organizer: z.object({ self: z.boolean() }),
        attendees: z.array(z.object({ email: z.string() })),
        start: z.object({ dateTime: z.string() }),
        end: z.object({ dateTime: z.string() }),
        conferenceData: z.record(z.string(), z.unknown()).optional(),
        hangoutLink: z.string().optional(),
      });
      const base = {
        etag: '"v1"',
        summary: "Romanian Lesson",
        description: "Keep notes",
        organizer: { self: true },
        attendees: [{ email: "teacher@example.com" }],
        start: { dateTime: "2030-01-07T14:00:00+02:00" },
        end: { dateTime: "2030-01-07T15:00:00+02:00" },
      };
      const source = remoteSchema.parse({
        ...base,
        id: "room",
        conferenceData: {
          ...conference,
          createRequest: {
            requestId: "old-request",
            status: { statusCode: "success" },
          },
        },
        hangoutLink: "https://meet.google.com/abc-defg-hij",
      });
      const other = remoteSchema.parse({
        ...base,
        id: "other",
        conferenceData: {
          conferenceId: "old-room-xxx",
        },
        hangoutLink: "https://meet.google.com/old-room-xxx",
      });
      const work = remoteSchema.parse({
        ...base,
        id: "work",
        summary: "Work meeting",
      });
      let patches = 0,
        posts = 0,
        loseResponse = true,
        sourceExists = true;
      f.app.calendar.fetch = async (url, init = {}) => {
        if (url.includes("/token"))
          return Response.json({ access_token: "access" });
        if (url.endsWith("/freeBusy"))
          return freeBusyResponse(f.config.teacherEmail ?? "", init);
        if (init.method === "POST") {
          const inserted = z
            .object({ conferenceData: z.unknown() })
            .passthrough()
            .parse(JSON.parse(String(init.body)));
          assert.deepEqual(inserted.conferenceData, conference);
          posts++;
          return Response.json({
            ...inserted,
            hangoutLink: "https://meet.google.com/abc-defg-hij",
          });
        }
        if (url.includes("/events?"))
          return Response.json({
            items: sourceExists ? [source, other, work] : [],
          });
        const target = [source, other, work].find((event) =>
          new URL(url).pathname.endsWith("/" + event.id),
        );
        if (!target) return new Response(null, { status: 404 });
        if (!sourceExists && target === source)
          throw new Error("Source event must not be read for future bookings");
        if (init.method === "PATCH") {
          assert.notEqual(target.id, "work");
          assert.equal(new Headers(init.headers).get("If-Match"), target.etag);
          const change = z
            .object({
              description: z.string().optional(),
              conferenceData: z.unknown().optional(),
            })
            .strict()
            .parse(JSON.parse(String(init.body)));
          if (change.description) target.description = change.description;
          if (change.conferenceData) {
            assert.deepEqual(change.conferenceData, conference);
            target.conferenceData = conference;
            target.hangoutLink = "https://meet.google.com/abc-defg-hij";
          }
          target.etag = '"v2"';
          patches++;
          if (loseResponse) {
            loseResponse = false;
            throw new Error("Lost response");
          }
        }
        return Response.json(target);
      };
      const originalFetch = f.app.calendar.fetch;
      const originalGuests = source.attendees;
      source.attendees = [];
      await assert.rejects(
        f.app.calendar.useSharedLessonConference("room"),
        /Teacher invited/,
      );
      source.attendees = originalGuests;
      assert.equal(
        await f.app.calendar.useSharedLessonConference("room"),
        "https://meet.google.com/abc-defg-hij",
      );
      await assert.rejects(
        f.app.calendar.prepareScheduledLessons(),
        /Lost response/,
      );
      const results = await f.app.calendar.prepareScheduledLessons();
      assert.deepEqual(
        results.map((result) => result.meet),
        [
          "https://meet.google.com/abc-defg-hij",
          "https://meet.google.com/abc-defg-hij",
        ],
      );
      assert.equal(patches, 2);
      await f.app.calendar.prepareScheduledLessons();
      assert.equal(patches, 2);
      assert.equal(other.description.startsWith("Keep notes"), true);
      assert.deepEqual(other.attendees, originalGuests);
      assert.equal(other.start.dateTime, base.start.dateTime);
      assert.equal(work.conferenceData, undefined);
      // A new adapter reads the persisted room after its original calendar event disappears.
      f.app.calendar = new Calendar(f.app.store, f.config);
      f.app.calendar.fetch = originalFetch;
      sourceExists = false;
      const owner = {
        email: f.config.ownerEmail,
        role: "student",
        name: "Snir",
      } satisfies Parameters<Calendar["requestBooking"]>[0];
      const teacher = {
        email: "teacher@example.com",
        role: "teacher",
        name: "Teacher",
      } satisfies Parameters<Calendar["requestBooking"]>[0];
      const pending = await f.app.calendar.requestBooking(owner, {
        date: "2030-01-06",
        start: 480,
        duration: 45,
        requestId: randomUUID(),
        acknowledgedWarnings: [],
      });
      const proposal = proposalSchema.parse(pending);
      const accepted = await f.app.calendar.decide(
        teacher,
        proposal.id,
        "accept",
      );
      assert.equal(proposalSchema.parse(accepted).status, "accepted");
      assert.equal(posts, 1);
      await f.app.calendar.decide(teacher, proposal.id, "accept");
      assert.equal(posts, 1);
    } finally {
      await f.close();
    }
  });

test("words export is read-only, owner-or-token only, and allow-lists word fields", async () => {
  const f = await fixture();
  const TOKEN = "export-token-for-tests-only";
  const get = (headers: Record<string, string> = {}) =>
    fetch(f.config.origin + "/api/export/words", { headers });
  try {
    const owner = await f.claim("owner@example.com", "student");
    const teacher = await f.claim("teacher@example.com", "teacher");
    const word = createWord({
      romanian: "mulțumesc",
      meaning: "thank you",
      english: "thank you",
      example: "Mulțumesc mult!",
      connection: "my grandmother",
    });
    const current = await f.app.store.workspace();
    const { english: _none, ...legacy } = createWord({
      romanian: "a citi",
      meaning: "לקרוא",
      english: "to read",
      example: "",
      connection: "",
    });
    await f.app.store.save(
      stateSchema.parse({
        ...current.state,
        words: [word, legacy],
        reviewCount: 3,
      }),
      current.revision,
    );
    await f.app.store.setSecret(
      "practice-accepted-answers",
      JSON.stringify({
        [word.id]: {
          romanian: word.romanian,
          meaning: word.meaning,
          answers: ["thanks"],
        },
      }),
    );
    await f.app.store.setSecret("google-refresh-token", "SECRET-REFRESH-TOKEN");
    const before = (await f.app.store.workspace()).revision;

    // Token access is disabled while the env var is unset.
    f.config.exportToken = null;
    assert.equal((await get({ Authorization: `Bearer ${TOKEN}` })).status, 401);
    assert.equal((await get({ Authorization: "Bearer " })).status, 401);

    f.config.exportToken = TOKEN;
    const viaOwner = await get({ Cookie: owner });
    assert.equal(viaOwner.status, 200);
    assert.equal(viaOwner.headers.get("cache-control"), "no-store");
    const text = await viaOwner.text();
    const body = JSON.parse(text);
    assert.deepEqual(Object.keys(body).sort(), ["count", "revision", "words"]);
    assert.equal(body.count, 2);
    assert.equal(body.revision, before);
    assert.deepEqual(body.words, [
      {
        id: word.id,
        romanian: "mulțumesc",
        meaning: "thank you",
        english: "thank you",
        example: "Mulțumesc mult!",
        connection: "my grandmother",
        source: "self",
        reviewedByTeacher: false,
        stage: "new",
        due: word.due,
        successes: 0,
        alsoAccepted: { he: [], en: [] },
        acceptedAnswers: ["thanks"],
      },
      {
        id: legacy.id,
        romanian: "a citi",
        meaning: "לקרוא",
        english: "",
        example: "",
        connection: "",
        source: "self",
        reviewedByTeacher: false,
        stage: "new",
        due: legacy.due,
        successes: 0,
        alsoAccepted: { he: [], en: [] },
        acceptedAnswers: [],
      },
    ]);
    for (const leaked of [
      "owner@example.com",
      "teacher@example.com",
      "SECRET-REFRESH-TOKEN",
      TOKEN,
      "homework",
      "lessons",
      "session",
      "password",
    ])
      assert.ok(!text.includes(leaked), `export leaked ${leaked}`);

    const viaToken = await get({ Authorization: `Bearer ${TOKEN}` });
    assert.equal(viaToken.status, 200);
    assert.equal(viaToken.headers.get("cache-control"), "no-store");
    assert.deepEqual(await viaToken.json(), body);

    assert.equal((await get({ Cookie: teacher })).status, 403);
    assert.equal(
      (await get({ Cookie: teacher, Authorization: "Bearer wrong" })).status,
      401,
    );
    assert.equal((await get()).status, 401);
    assert.equal((await get({ Authorization: "Bearer wrong" })).status, 401);
    assert.equal(
      (await get({ Authorization: `Bearer ${TOKEN}x` })).status,
      401,
    );
    assert.equal((await get({ Authorization: `Basic ${TOKEN}` })).status, 401);
    // A valid owner session does not rescue a wrong bearer token.
    assert.equal(
      (await get({ Cookie: owner, Authorization: "Bearer wrong" })).status,
      401,
    );
    assert.equal(
      (
        await fetch(f.config.origin + "/api/export/words", {
          method: "POST",
          headers: { Cookie: owner, Origin: f.config.origin },
        })
      ).status,
      404,
    );

    assert.equal((await f.app.store.workspace()).revision, before);
  } finally {
    await f.close();
  }
});
