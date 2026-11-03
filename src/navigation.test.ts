import { test } from "node:test";
import assert from "node:assert/strict";
import { canOpenView, resolveView } from "./navigation.ts";

test("Teacher can open only Today, Lessons, and Homework", () => {
  for (const view of ["today", "lessons", "homework"] as const) {
    assert.equal(canOpenView("teacher", view), true);
    assert.equal(resolveView("teacher", `#/${view}`), view);
  }
  for (const hash of [
    "#/practice",
    "#/vocabulary",
    "#/settings",
    "#/unknown",
  ]) {
    assert.equal(resolveView("teacher", hash), "today");
  }
});

test("Snir retains vocabulary, practice, and account settings", () => {
  assert.equal(resolveView("student", "#/vocabulary"), "vocabulary");
  assert.equal(resolveView("student", "#/practice"), "practice");
  assert.equal(resolveView("student", "#/settings"), "settings");
  assert.equal(resolveView("student", "#/unknown"), "today");
});

test("Calendar management links open Lessons for either participant", async () => {
  const { lessonEventFromHash } = await import("./navigation.ts");
  const hash = "#/lessons?event=source%2Blesson";
  assert.equal(resolveView("teacher", hash), "lessons");
  assert.equal(resolveView("student", hash), "lessons");
  assert.equal(lessonEventFromHash(hash), "source+lesson");
  assert.equal(lessonEventFromHash("#/today?event=source"), null);
});
