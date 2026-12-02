import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import fixture from "../server/lesson-homework.fixture.json" with { type: "json" };
import example from "./lesson-homework-keys.example.json" with { type: "json" };

// Answering lesson-plan homework, on a disposable preview with the invented
// fixture plans and the invented example keys. As the student, on a phone and
// on video: a wrong answer to a keyed card is not correct and shows the book
// answers, the same answer with other case, accents and end punctuation is
// correct (sent from the keyboard), and an answer to a card with no key is
// saved unchecked. A fresh load and a reload show the latest answers again,
// in their fields and with their results, under the index and inside the
// matched lesson. The teacher sees no fields and reads Snir's answers. No catalog response ever holds a book answer, and no
// answers response holds a key for an item Snir has not answered. Needs a
// build (`npm run verify:homework-check` builds). Screenshots and the video go
// to HOMEWORK_CHECK_OUTPUT, by default the artifacts folder next to the
// repository, never into it. It runs Playwright's Chromium, or the browser at
// CHROME_EXECUTABLE.
const origin = "http://localhost:3188";
const output =
  process.env.HOMEWORK_CHECK_OUTPUT ??
  fileURLToPath(new URL("../../artifacts/", import.meta.url));
await mkdir(output, { recursive: true });
for (const file of await readdir(output))
  if (/^page@.+\.webm$/u.test(file)) await rm(join(output, file));
const preview = fileURLToPath(new URL("preview-teacher.mjs", import.meta.url));
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
});
const devices = [
  ["desktop", 1280, 900],
  ["mobile", 390, 844],
];
const phone = { width: 390, height: 844 };
const axe = axeGate();
const captured = [];
const blocked = [];

const plan = fixture.plans.find((entry) => entry.planKey === "07");
const body = (id) => fixture.items.find((item) => item.id === id).body;
const accepted = (id) => example.keys.find((key) => key.itemId === id).answers;
const keyed = "hw:07:98b7f0a0a1";
const untried = "hw:07:e2f66451cb";
const unkeyed = "hw:07:b0ffc025f5";
const matchedLesson = "Lesson 7 · fixture practice";
const wrong = "Zuzu are o pălărie verde.";
const right = "zuzu are o palarie ALBASTRA!";
const free = "Desenez o pălărie mov cu flori.";
const allAccepted = example.keys.flatMap((key) => key.answers);

async function boot() {
  const server = spawn(process.execPath, [preview], {
    env: { ...process.env, PREVIEW_LESSON_HOMEWORK: "fixture" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    let seen = "";
    server.stdout.on("data", (chunk) => {
      seen += chunk;
      if (seen.includes("Teacher preview:")) resolve();
    });
    server.once("exit", (code) =>
      reject(new Error(`The preview server exited with ${code}.`)),
    );
  });
  return server;
}

async function stop(server) {
  if (!server || server.exitCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGTERM");
  await exited;
}

/** Every catalog and answers response a page receives, with its text. */
function watch(page) {
  const seen = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (
      response.request().method() === "GET" &&
      ["/api/lesson-homework", "/api/lesson-homework/attempts"].includes(
        pathname,
      )
    )
      seen.push(response.text().then((text) => ({ pathname, text })));
  });
  return async () => Promise.all(seen);
}

/** No catalog response names a book answer or an answers field. */
async function assertCatalogQuiet(responses) {
  const catalogs = (await responses()).filter(
    (entry) => entry.pathname === "/api/lesson-homework",
  );
  assert.ok(catalogs.length > 0, "the catalog loaded");
  for (const { text } of catalogs) {
    assert.doesNotMatch(text, /"(?:answers|accepted)"/u);
    for (const answer of allAccepted)
      assert.ok(!text.includes(answer), `the catalog holds ${answer}`);
    const flagged = JSON.parse(text)
      .plans.flatMap((entry) => entry.items)
      .filter((item) => item.hasKey)
      .map((item) => item.id)
      .sort();
    assert.deepEqual(
      flagged,
      example.keys.map((key) => key.itemId).sort(),
      "hasKey marks exactly the keyed items",
    );
  }
}

/** Answers responses never hold the key of an item nobody answered. */
async function assertAnswersQuiet(responses, answered) {
  const hidden = example.keys
    .filter((key) => !answered.includes(key.itemId))
    .flatMap((key) => key.answers);
  const lists = (await responses()).filter(
    (entry) => entry.pathname === "/api/lesson-homework/attempts",
  );
  assert.ok(lists.length > 0, "the answers loaded");
  for (const { text } of lists)
    for (const answer of hidden)
      assert.ok(!text.includes(answer), `an answers response holds ${answer}`);
}

async function open(as, { video = false, viewport = phone } = {}) {
  const context = await browser.newContext({
    viewport,
    ...(video ? { recordVideo: { dir: output, size: viewport } } : {}),
  });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (new URL(url).origin === origin) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const responses = watch(page);
  await page.goto(
    origin + (as === "student" ? "/preview/student" : "/preview/start"),
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return { context, page, responses, ...screen(page) };
}

const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

function screen(page) {
  const lessons = page.getByRole("region", {
    name: "Your lessons",
    exact: true,
  });
  const index = page.getByRole("region", {
    name: /^Lesson plans with homework/,
  });
  const section = page.getByRole("region", {
    name: "Homework from the lesson plan",
    exact: true,
  });
  const name = new RegExp(`^${literal(plan.title)}`);
  const toggle = index.getByRole("button", { name });
  const entry = index
    .locator(".lesson-plan-entry")
    .filter({ has: page.getByRole("button", { name }) });
  return { lessons, index, section, toggle, entry };
}

/** One card's text, answer field, button and saved answer, inside `scope`. */
function item(scope, id) {
  const root = scope
    .locator(".lesson-plan-item")
    .filter({ has: scope.page().getByText(body(id), { exact: true }) });
  return {
    root,
    field: root.getByRole("textbox", { name: "Your answer", exact: true }),
    check: root.getByRole("button", { name: "Check", exact: true }),
    save: root.getByRole("button", { name: "Save", exact: true }),
    status: (label) =>
      root.locator(".status").filter({ hasText: new RegExp(`^${label}$`) }),
    live: root.locator("[aria-live=polite]"),
  };
}

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

/** Each width: no sideways scroll, 44px answer targets, a screenshot, an axe scan. */
async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready);
  for (const [device, width, height] of devices) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await settle(page);
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      true,
      `${name} overflows at ${width}px`,
    );
    const small = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".lesson-plan-item :is(input, textarea, button), .lesson-plan-save > button",
        ),
      ]
        .filter(
          (element) =>
            element.checkVisibility() &&
            element.getBoundingClientRect().height < 44,
        )
        .map((element) => element.outerHTML.slice(0, 80)),
    );
    assert.deepEqual(small, [], `${name} ${device}: answer targets under 44px`);
    const path = join(output, `homework-check-${name}-${device}.png`);
    await page.screenshot({ path, fullPage: true, animations: "disabled" });
    captured.push(path);
    await axe.scan(page, name, device);
  }
  await page.setViewportSize(phone);
  await settle(page);
}

/** Wrong, right by Enter, and a free answer: on a phone, on video. */
async function answer() {
  const { context, page, responses, ...s } = await open("student", {
    video: true,
  });
  const pause = () => page.waitForTimeout(700);
  await s.toggle.scrollIntoViewIfNeeded();
  await pause();
  await s.toggle.click();
  const first = item(s.entry, keyed);
  await first.field.waitFor();
  assert.equal(await first.field.getAttribute("dir"), "auto");
  assert.equal(await first.field.getAttribute("lang"), "ro");
  assert.equal(await first.save.count(), 0, "a keyed item checks");
  assert.equal(await item(s.entry, unkeyed).check.count(), 0);
  await first.field.scrollIntoViewIfNeeded();
  await pause();

  await first.field.pressSequentially(wrong, { delay: 25 });
  await pause();
  await first.check.click();
  await first.status("Not correct").waitFor();
  const book = await first.root.textContent();
  for (const answer of accepted(keyed))
    assert.ok(book.includes(answer), `the reveal shows ${answer}`);
  assert.match(await first.root.textContent(), /Book answers:/u);
  assert.equal(
    await first.live.textContent(),
    `Not correct. The book has: ${accepted(keyed).join("; ")}`,
  );
  assert.equal(
    await first.field.inputValue(),
    wrong,
    "the field keeps the saved answer",
  );
  await pause();
  await pause();

  await first.field.fill("");
  await first.field.pressSequentially(right, { delay: 25 });
  await pause();
  await page.keyboard.press("Tab");
  assert.equal(
    await first.check.evaluate((button) => button === document.activeElement),
    true,
    "Tab moves from the field to its card's Check",
  );
  await page.keyboard.press("Enter");
  await first.status("Correct").waitFor();
  assert.equal(await first.status("Not correct").count(), 0);
  assert.ok((await first.root.textContent()).includes(right));
  assert.equal(await first.live.textContent(), "Correct.");
  await pause();

  const second = item(s.entry, unkeyed);
  await second.field.scrollIntoViewIfNeeded();
  await second.field.pressSequentially(free, { delay: 25 });
  await pause();
  await second.save.click();
  await second.status("Unchecked").waitFor();
  assert.match(await second.root.textContent(), /No book answer/u);
  assert.doesNotMatch(await second.root.textContent(), /Book answer:/u);
  assert.equal(await second.live.textContent(), "Saved, no book answer.");
  await pause();

  // A blank or punctuation-only answer is refused before it is sent.
  const third = item(s.entry, untried);
  await third.field.fill(" ... ");
  await third.check.click();
  await third.root
    .locator(".lesson-plan-note", { hasText: "Type an answer first." })
    .waitFor();
  assert.equal(await third.live.textContent(), "Type an answer first.");
  await third.field.fill("");
  assert.equal(await third.status("Correct").count(), 0);

  await first.root.scrollIntoViewIfNeeded();
  await pause();
  const path = join(output, "homework-check-student-plan07-opened-390.png");
  await s.entry.screenshot({ path, animations: "disabled" });
  captured.push(path);
  await pause();

  await assertCatalogQuiet(responses);
  await assertAnswersQuiet(responses, []);
  const video = page.video();
  await context.close();
  const target = join(output, "homework-check-walkthrough.webm");
  await rename(await video.path(), target);
  captured.push(target);
}

/** The saved answers come back on a fresh load and on a reload, everywhere. */
async function persists() {
  const { context, page, responses, ...s } = await open("student", {
    viewport: { width: 1280, height: 900 },
  });
  for (const run of ["load", "reload"]) {
    if (run === "reload") await page.reload();
    await s.toggle.click();
    const first = item(s.entry, keyed);
    await first.status("Correct").waitFor();
    assert.ok((await first.root.textContent()).includes(right));
    for (const answer of accepted(keyed))
      assert.ok((await first.root.textContent()).includes(answer));
    assert.equal(await first.field.inputValue(), right);
    const second = item(s.entry, unkeyed);
    await second.status("Unchecked").waitFor();
    assert.ok((await second.root.textContent()).includes(free));
    assert.equal(await second.field.inputValue(), free);
    const third = item(s.entry, untried);
    assert.equal(await third.root.locator(".status").count(), 0);
    assert.equal(await third.field.inputValue(), "");
  }
  await capture(page, "student-index");

  await s.lessons.getByRole("button", { name: matchedLesson }).click();
  const inLesson = item(s.section, keyed);
  await inLesson.status("Correct").waitFor();
  await item(s.section, unkeyed).status("Unchecked").waitFor();
  await inLesson.root.scrollIntoViewIfNeeded();
  await capture(page, "student-lesson");

  // Another try appends: the latest answer replaces the shown one.
  await inLesson.field.fill("Pălăria lui Zuzu este roșie");
  await inLesson.check.click();
  await inLesson.status("Not correct").waitFor();
  await page.reload();
  await s.lessons.getByRole("button", { name: matchedLesson }).click();
  await item(s.section, keyed).status("Not correct").waitFor();
  await item(s.section, keyed).field.fill(right);
  await item(s.section, keyed).check.click();
  await item(s.section, keyed).status("Correct").waitFor();

  // Text typed while a save is pending stays; a failed save keeps the draft.
  const pending = item(s.section, keyed);
  const attempts = "**/api/lesson-homework/attempts/batch";
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(attempts, async (route) => {
    await held;
    await route.fallback();
  });
  await pending.field.fill("Zuzu are o pălărie albastră.");
  await pending.check.click();
  await pending.field.fill("Zuzu are o pălărie");
  assert.equal(await pending.check.getAttribute("aria-disabled"), "true");
  release();
  await page.waitForFunction(
    (button) => button.getAttribute("aria-disabled") !== "true",
    await pending.check.elementHandle(),
  );
  await pending.status("Correct").waitFor();
  assert.equal(await pending.field.inputValue(), "Zuzu are o pălărie");
  await pending.root.getByText("Not saved yet", { exact: true }).waitFor();
  await page.unroute(attempts);
  await page.route(attempts, (route) =>
    route.fulfill({ status: 500, json: { error: "Down." } }),
  );
  await pending.check.click();
  await pending.root
    .locator(".lesson-plan-note")
    .getByText("Your answer was not saved, but your text is kept. Try again.")
    .waitFor();
  assert.equal(await pending.field.inputValue(), "Zuzu are o pălărie");
  await page.unroute(attempts);

  await assertCatalogQuiet(responses);
  await assertAnswersQuiet(responses, [keyed, unkeyed]);
  await context.close();
}

/** The teacher reads Snir's answers and has no fields. */
async function teacher() {
  const { context, page, responses, ...s } = await open("teacher", {
    viewport: { width: 1280, height: 900 },
  });
  await s.toggle.click();
  const first = item(s.entry, keyed);
  await first.status("Correct").waitFor();
  assert.match(await first.root.textContent(), /Snir’s answer:/u);
  for (const answer of accepted(keyed))
    assert.ok((await first.root.textContent()).includes(answer));
  await item(s.entry, unkeyed).status("Unchecked").waitFor();
  assert.equal(await item(s.entry, untried).root.locator(".status").count(), 0);
  assert.equal(await s.index.getByRole("textbox").count(), 0);
  assert.equal(
    await s.index
      .getByRole("button", { name: /^(?:Check|Save|Save homework)$/u })
      .count(),
    0,
  );
  await capture(page, "teacher-index");
  await s.lessons.getByRole("button", { name: matchedLesson }).click();
  await item(s.section, keyed).status("Correct").waitFor();
  assert.equal(await s.section.getByRole("textbox").count(), 0);
  await capture(page, "teacher-lesson");
  await assertCatalogQuiet(responses);
  await assertAnswersQuiet(responses, [keyed, unkeyed]);
  await context.close();
}

let server = null;
try {
  server = await boot();
  await answer();
  await persists();
  await teacher();
  await stop(server);
  server = null;
  axe.report();
  console.log(
    `Homework answer check verified. ${blocked.length} request(s) leaving the origin were aborted. Captures:\n${captured.join("\n")}`,
  );
} finally {
  axe.print();
  await browser.close();
  await stop(server);
}
