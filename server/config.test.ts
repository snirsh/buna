import { test } from "node:test";
import assert from "node:assert/strict";
import { configuration } from "./index.ts";

const production = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://placeholder.invalid/buna",
  APP_ORIGIN: "https://buna.snirsh.codes",
};

test("OWNER_EMAIL has no fallback: unset or empty means no owner", () => {
  for (const OWNER_EMAIL of [undefined, ""])
    assert.equal(
      configuration({ ...production, OWNER_EMAIL }).ownerEmail,
      null,
    );
  assert.equal(
    configuration({ ...production, OWNER_EMAIL: "Owner@Example.com" })
      .ownerEmail,
    "owner@example.com",
  );
});

test("TEACHER_NAME is trimmed, capped at 40 characters and defaults to Teacher", () => {
  for (const TEACHER_NAME of [undefined, "", "   "])
    assert.equal(
      configuration({ ...production, TEACHER_NAME }).teacherName,
      "Teacher",
    );
  assert.equal(
    configuration({ ...production, TEACHER_NAME: "  Ana " }).teacherName,
    "Ana",
  );
  assert.throws(() =>
    configuration({ ...production, TEACHER_NAME: "x".repeat(41) }),
  );
});

test("VACATIONS_CALENDAR_TITLE is trimmed and has no default", () => {
  for (const VACATIONS_CALENDAR_TITLE of [undefined, "", "   "])
    assert.equal(
      configuration({ ...production, VACATIONS_CALENDAR_TITLE })
        .vacationsCalendarTitle,
      null,
    );
  assert.equal(
    configuration({
      ...production,
      VACATIONS_CALENDAR_TITLE: "  Team vacations ",
    }).vacationsCalendarTitle,
    "Team vacations",
  );
});

test("allowed origins default to only the canonical origin", () => {
  for (const APP_ALLOWED_ORIGINS of [undefined, "", " , ,"]) {
    const config = configuration({ ...production, APP_ALLOWED_ORIGINS });
    assert.equal(config.origin, "https://buna.snirsh.codes");
    assert.deepEqual(config.allowedOrigins, ["https://buna.snirsh.codes"]);
  }
});

test("APP_ALLOWED_ORIGINS is trimmed, normalized and de-duplicated without moving the canonical origin", () => {
  const config = configuration({
    ...production,
    APP_ALLOWED_ORIGINS:
      " https://buna-chi.vercel.app/ ,https://buna.snirsh.codes,, https://buna-chi.vercel.app",
  });
  assert.equal(config.origin, "https://buna.snirsh.codes");
  assert.deepEqual(config.allowedOrigins, [
    "https://buna.snirsh.codes",
    "https://buna-chi.vercel.app",
  ]);
});

test("APP_ALLOWED_ORIGINS rejects entries APP_ORIGIN would reject", () => {
  for (const entry of [
    "*",
    "not a url",
    "http://buna-chi.vercel.app",
    "https://buna-chi.vercel.app/api",
    "https://buna-chi.vercel.app?x=1",
    "https://buna-chi.vercel.app/#x",
    "https://user:pass@buna-chi.vercel.app",
  ])
    assert.throws(
      () => configuration({ ...production, APP_ALLOWED_ORIGINS: entry }),
      /APP_ALLOWED_ORIGINS/,
      entry,
    );
});

test("plain HTTP aliases are allowed outside production", () => {
  const config = configuration({
    APP_ORIGIN: "http://127.0.0.1:3000",
    APP_ALLOWED_ORIGINS: "http://localhost:3000",
  });
  assert.deepEqual(config.allowedOrigins, [
    "http://127.0.0.1:3000",
    "http://localhost:3000",
  ]);
});

test("APP_ORIGIN keeps its bare HTTPS origin rules", () => {
  for (const APP_ORIGIN of [
    "http://buna.snirsh.codes",
    "https://buna.snirsh.codes/app",
    "garbage",
  ])
    assert.throws(
      () => configuration({ ...production, APP_ORIGIN }),
      /APP_ORIGIN/,
      APP_ORIGIN,
    );
  assert.equal(
    configuration({ ...production, APP_ORIGIN: "https://buna.snirsh.codes/" })
      .origin,
    "https://buna.snirsh.codes",
  );
});
