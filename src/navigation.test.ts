import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accountRoute,
  canOpenView,
  canonicalHash,
  packFromHash,
  resolveView,
  topicFromHash,
} from "./navigation.ts";

test("Teacher can open only Today, Lessons, and Homework", () => {
  for (const view of ["today", "lessons", "homework"] as const) {
    assert.equal(canOpenView("teacher", view), true);
    assert.equal(resolveView("teacher", `#/${view}`), view);
  }
  for (const hash of [
    "#/practice",
    "#/vocabulary",
    "#/writing",
    "#/drills",
    "#/topics",
    "#/topics?pack=family",
    "#/settings",
    "#/unknown",
  ]) {
    assert.equal(resolveView("teacher", hash), "today");
    assert.equal(canonicalHash("teacher", hash), "#/today");
  }
});

test("Snir retains vocabulary, topics, practice, and account settings", () => {
  assert.equal(resolveView("student", "#/vocabulary"), "vocabulary");
  assert.equal(resolveView("student", "#/topics"), "topics");
  assert.equal(resolveView("student", "#/practice"), "practice");
  assert.equal(resolveView("student", "#/writing"), "writing");
  assert.equal(resolveView("student", "#/drills"), "drills");
  assert.equal(resolveView("student", "#/settings"), "settings");
  assert.equal(resolveView("student", "#/unknown"), "today");
  assert.equal(topicFromHash("#/practice?topic=health"), "health");
  assert.equal(topicFromHash("#/practice?topic=nope"), null);
  assert.equal(topicFromHash("#/topics?pack=health"), null);
  assert.equal(packFromHash("#/topics?pack=food"), "food");
  assert.equal(packFromHash("#/topics?pack=nope"), null);
  assert.equal(
    canonicalHash("student", "#/practice?topic=city&x=1"),
    "#/practice?topic=city",
  );
  assert.equal(canonicalHash("student", "#/practice?topic=nope"), "#/practice");
  assert.equal(
    canonicalHash("student", "#/topics?pack=weather"),
    "#/topics?pack=weather",
  );
  assert.equal(
    canonicalHash("student", "#/lessons?event=source%2Blesson"),
    "#/lessons?event=source%2Blesson",
  );
});

test("the everyday topics open as packs and as practice rounds", () => {
  assert.equal(packFromHash("#/topics?pack=time"), "time");
  assert.equal(packFromHash("#/topics?pack=people"), "people");
  assert.equal(topicFromHash("#/practice?topic=countries"), "countries");
  assert.equal(topicFromHash("#/practice?topic=basics"), "basics");
  assert.equal(
    canonicalHash("student", "#/topics?pack=time"),
    "#/topics?pack=time",
  );
  assert.equal(
    canonicalHash("student", "#/practice?topic=countries&x=1"),
    "#/practice?topic=countries",
  );
  assert.equal(canonicalHash("teacher", "#/topics?pack=people"), "#/today");
});

test("Calendar management links open Lessons for either participant", async () => {
  const { lessonEventFromHash } = await import("./navigation.ts");
  const hash = "#/lessons?event=source%2Blesson";
  assert.equal(resolveView("teacher", hash), "lessons");
  assert.equal(resolveView("student", hash), "lessons");
  assert.equal(lessonEventFromHash(hash), "source+lesson");
  assert.equal(lessonEventFromHash("#/today?event=source"), null);
});

test("account routes come from the hash", () => {
  assert.deepEqual(accountRoute("#/forgot"), { kind: "forgot" });
  assert.deepEqual(accountRoute("#/reset"), { kind: "reset", token: null });
  assert.deepEqual(accountRoute("#/reset?token=abc"), {
    kind: "reset",
    token: "abc",
  });
  assert.deepEqual(accountRoute("#/reset?token="), {
    kind: "reset",
    token: null,
  });
  for (const hash of [
    "#/today",
    "#/reset-x",
    "#/claim?token=abc",
    "",
    "#/forgot?x",
  ])
    assert.equal(accountRoute(hash), null);
});

test("Tap practice opens at #/vocab for the student and sends the teacher to Today", () => {
  assert.equal(resolveView("student", "#/vocab"), "vocab");
  assert.equal(canonicalHash("student", "#/vocab"), "#/vocab");
  assert.equal(canonicalHash("student", "#/vocab?x=1"), "#/vocab");
  assert.equal(canOpenView("teacher", "vocab"), false);
  assert.equal(resolveView("teacher", "#/vocab"), "today");
  assert.equal(canonicalHash("teacher", "#/vocab"), "#/today");
  assert.equal(resolveView("student", "#/practice?topic=food"), "practice");
  assert.equal(
    canonicalHash("student", "#/practice?topic=food"),
    "#/practice?topic=food",
  );
});
