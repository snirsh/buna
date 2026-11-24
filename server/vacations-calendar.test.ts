import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Store } from "./store.ts";
import { Calendar } from "./calendar.ts";

const owner = {
  name: "Snir",
  role: "student",
  email: "owner@example.com",
} satisfies Parameters<Calendar["begin"]>[0]["actor"];

async function connectOwner(
  vacationsCalendarTitle: string | null,
  calendars: { id: string; summary?: string }[],
  storedVacations?: string,
) {
  const dir = await mkdtemp(join(tmpdir(), "buna-vacations-test-"));
  const store = await Store.open(join(dir, "buna.sqlite"));
  try {
    if (storedVacations)
      await store.setSecret("vacations-calendar", storedVacations);
    const calendar = new Calendar(store, {
      origin: "http://127.0.0.1",
      ownerEmail: owner.email,
      teacherEmail: null,
      teacherName: "Teacher",
      vacationsCalendarTitle,
      googleClientId: "client",
      googleClientSecret: "secret",
      encryptionKey: randomBytes(32).toString("base64"),
    });
    const listed: string[] = [];
    calendar.fetch = async (url) => {
      if (url.includes("/token"))
        return Response.json({
          access_token: "owner-access",
          refresh_token: "owner-refresh",
        });
      if (url.includes("/userinfo"))
        return Response.json({ email: owner.email, email_verified: true });
      if (url.includes("/calendarList")) {
        listed.push(url);
        return Response.json({ items: calendars });
      }
      throw new Error(`Unexpected request ${url}`);
    };
    const begun = new URL(
      await calendar.begin({ actor: owner, session: "owner-session" }),
    );
    await calendar.callback({
      actor: owner,
      session: "owner-session",
      state: begun.searchParams.get("state") ?? "",
      code: "code",
    });
    return {
      status: await calendar.status(),
      vacations: await store.getSecret("vacations-calendar"),
      listed,
    };
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const calendars = [
  { id: "primary-id" },
  { id: "other-id", summary: "Team vacations archive" },
  { id: "vacations-id", summary: "TEAM Vacations" },
];

test("the configured vacations title matches a listed calendar case-insensitively", async () => {
  const connected = await connectOwner("Team vacations", calendars);
  assert.equal(connected.vacations, "vacations-id");
  assert.equal(connected.status.ownerConnected, true);
  assert.equal(connected.status.vacationsConnected, true);
});

test("a title no listed calendar carries leaves vacations unconnected", async () => {
  const connected = await connectOwner("Team holidays", calendars);
  assert.equal(connected.vacations, null);
  assert.equal(connected.status.ownerConnected, true);
  assert.equal(connected.status.vacationsConnected, false);
});

test("an unset vacations title matches nothing, connects the owner and logs once per process", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  for (let attempt = 0; attempt < 2; attempt++) {
    const connected = await connectOwner(null, calendars);
    assert.equal(connected.vacations, null);
    assert.equal(connected.status.ownerConnected, true);
    assert.equal(connected.status.vacationsConnected, false);
    assert.deepEqual(connected.listed, []);
  }
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments),
    [["vacations_calendar title_unset"]],
  );
});

test("reconnecting with an unset vacations title clears a previously stored calendar", async (t) => {
  t.mock.method(console, "warn", () => {});
  const connected = await connectOwner(null, calendars, "stale-vacations-id");
  assert.equal(connected.vacations, null);
  assert.equal(connected.status.ownerConnected, true);
  assert.equal(connected.status.vacationsConnected, false);
});
