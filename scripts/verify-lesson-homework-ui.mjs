import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import fixture from "../server/lesson-homework.fixture.json" with { type: "json" };

// Lesson-plan homework on the Lessons screen, read-only, on two disposable
// previews: one with no catalog, one with the invented fixture plans and a
// lesson that plan 07 matches. Student and teacher open the matched and the
// unmatched lesson, browse to the index, and open a plan by keyboard; the
// catalog request also fails once, 401s once, and recovers. Needs a build
// (`npm run verify:lesson-homework` builds). Screenshots and one walkthrough
// video go to LESSON_HOMEWORK_OUTPUT, by default the artifacts folder next to
// the repository, never into it. It runs Playwright's Chromium, or the
// browser at CHROME_EXECUTABLE.
const origin = "http://localhost:3188";
const output =
  process.env.LESSON_HOMEWORK_OUTPUT ??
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
const axe = axeGate();
const blocked = [];
const captured = [];

const plans = fixture.plans.filter((plan) =>
  fixture.items.some((item) => item.planKey === plan.planKey),
);
const itemsOf = (planKey) =>
  fixture.items
    .filter((item) => item.planKey === planKey)
    .sort((a, b) => a.position - b.position);
const matchedPlan = fixture.plans.find((plan) => plan.planKey === "07");
const matchedLesson = "Lesson 7 · fixture practice";
const calendarLesson = "Romanian Lesson";
/** The spec, not the app's helper: Hebrew when the first letter is Hebrew. */
const langOf = (text) => (/^[^\p{L}]*[֐-׿]/u.test(text) ? "he" : "ro");

async function boot(catalog) {
  const { PREVIEW_LESSON_HOMEWORK: _unset, ...env } = process.env;
  const server = spawn(process.execPath, [preview], {
    env: catalog ? { ...env, PREVIEW_LESSON_HOMEWORK: catalog } : env,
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

async function open(as, { video = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...(video
      ? { recordVideo: { dir: output, size: { width: 1280, height: 900 } } }
      : {}),
  });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (new URL(url).origin === origin) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(
    origin + (as === "student" ? "/preview/student" : "/preview/start"),
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.lang),
    "en",
    "English chrome carries the page's language",
  );
  return { context, page, ...screen(page) };
}

function screen(page) {
  const lessons = page.getByRole("region", {
    name: "Your lessons",
    exact: true,
  });
  const index = page.getByRole("region", {
    name: /^Lesson plans with homework/,
  });
  const indexHeading = index.getByRole("heading", { level: 2 });
  const section = page.getByRole("region", {
    name: "Homework from the lesson plan",
    exact: true,
  });
  const lessonRow = (title) => lessons.getByRole("button", { name: title });
  const toggle = (plan) =>
    index.getByRole("button", { name: new RegExp(`^${literal(plan.title)}`) });
  return { lessons, index, indexHeading, section, lessonRow, toggle };
}

const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

async function capture(page, run, name) {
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
      `${run} ${name} overflows at ${width}px`,
    );
    const touch = width < 541;
    const small = await page.evaluate(
      (touch) =>
        [
          ...document.querySelectorAll(
            ".lesson-plans button, .lesson-plan-homework button, .lesson-details .lesson-detail-actions .text-link",
          ),
        ]
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return (
              element.checkVisibility() &&
              (box.height < 44 || (touch && box.width < 44))
            );
          })
          .map((element) => element.textContent?.trim()),
      touch,
    );
    assert.deepEqual(small, [], `${run} ${name} ${device}: targets under 44px`);
    const path = join(output, `lesson-homework-${run}-${name}-${device}.png`);
    await page.screenshot({ path, fullPage: true, animations: "disabled" });
    captured.push(path);
    await axe.scan(page, `${run}-${name}`, device);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await settle(page);
}

/** The state line a catalog area shows instead of plans. */
async function stateLine(scope, text) {
  const line = scope.getByRole("status");
  await line.filter({ hasText: text }).waitFor();
  assert.equal((await line.textContent())?.trim(), text);
}

async function assertMatched(s) {
  await s.lessonRow(matchedLesson).click();
  await s.section.waitFor();
  await s.section
    .getByRole("heading", { level: 4, name: "Homework from the lesson plan" })
    .waitFor();
  assert.equal(
    (
      await s.section.locator("p", { hasText: "Read-only" }).textContent()
    )?.trim(),
    `${matchedPlan.title} · Read-only`,
  );
  await assertItems(s.section, matchedPlan.planKey, 5);
  assert.equal(await s.section.getByRole("status").count(), 0);
  await s.lessons
    .getByRole("button", { name: "Lesson homework", exact: true })
    .waitFor();
}

/** Every fixture item of a plan, once, in order, tagged with lang and dir. */
async function assertItems(scope, planKey, labelLevel) {
  const items = itemsOf(planKey);
  const tops = [];
  for (const item of items) {
    const text = scope.getByText(item.body, { exact: true });
    assert.equal(await text.count(), 1, `${item.id} shows once`);
    assert.equal(await text.getAttribute("dir"), "auto", `${item.id} dir`);
    assert.equal(
      await text.getAttribute("lang"),
      langOf(item.body),
      `${item.id} lang`,
    );
    tops.push((await text.boundingBox()).y);
  }
  assert.deepEqual(
    tops,
    [...tops].sort((a, b) => a - b),
    `${planKey} items keep notebook order`,
  );
  const lists = items.filter((item) => item.style !== "plain").length;
  assert.equal(await scope.getByRole("listitem").count(), lists);
  const labels = items
    .map((item) => item.groupLabel)
    .filter((label, at, all) => label !== null && all[at - 1] !== label);
  const headings = scope.getByRole("heading", { level: labelLevel });
  assert.deepEqual(
    (await headings.allTextContents()).map((text) => text.trim()),
    labels,
  );
  for (const [at, label] of labels.entries()) {
    assert.equal(await headings.nth(at).getAttribute("lang"), langOf(label));
    assert.equal(await headings.nth(at).getAttribute("dir"), "auto");
  }
}

async function assertBrowse(page, s) {
  await s.lessonRow(calendarLesson).click();
  await stateLine(s.section, "No lesson plan matches this lesson.");
  await s.section
    .getByRole("button", { name: "Browse lesson plans", exact: true })
    .click();
  assert.equal(
    await page.evaluate(() => document.activeElement?.tagName),
    "H2",
  );
  assert.match(
    await page.evaluate(() => document.activeElement?.textContent ?? ""),
    /^Lesson plans with homework/,
    "focus lands on the index heading",
  );
}

/** From the focused index heading: Tab to plan 07, open it, then switch. */
async function assertIndexKeyboard(page, s) {
  const position = plans.indexOf(matchedPlan);
  for (let step = 0; step <= position; step += 1)
    await page.keyboard.press("Tab");
  const target = s.toggle(matchedPlan);
  assert.equal(
    await target.evaluate((element) => element === document.activeElement),
    true,
    "Tab reaches the plan's row",
  );
  assert.equal(await target.getAttribute("aria-expanded"), "false");
  await page.keyboard.press("Enter");
  assert.equal(await target.getAttribute("aria-expanded"), "true");
  const entry = s.index.locator(".lesson-plan-entry").nth(position);
  await assertItems(entry, matchedPlan.planKey, 4);
  const count = itemsOf(matchedPlan.planKey).length;
  assert.equal(
    (await target.textContent())?.trim(),
    `${matchedPlan.title}${count} items`,
  );
  // One plan open at a time.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  assert.equal(
    await s.toggle(plans[position - 1]).getAttribute("aria-expanded"),
    "true",
  );
  assert.equal(await target.getAttribute("aria-expanded"), "false");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.equal(await target.getAttribute("aria-expanded"), "true");
}

async function assertIndexRows(s) {
  assert.equal(
    (await s.indexHeading.textContent())?.trim(),
    `Lesson plans with homework${plans.length}`,
  );
  const rows = s.index.getByRole("button");
  assert.equal(await rows.count(), plans.length);
  for (const plan of plans) {
    const count = itemsOf(plan.planKey).length;
    assert.equal(
      (await s.toggle(plan).textContent())?.trim(),
      `${plan.title}${count === 1 ? "1 item" : `${count} items`}`,
    );
  }
}

/** A failed request, a signed-out one, and a recovery by Try again. */
async function assertFailures(page, s) {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/lesson-homework", async (route) => {
    await held;
    await route.fulfill({ status: 503, json: { error: "Busy." } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  await stateLine(s.index, "Loading lesson plans…");
  const reserved = await s.index
    .locator(".lesson-plan-state")
    .evaluate((element) => element.getBoundingClientRect().height);
  assert.ok(reserved >= 44, "the loading line reserves the action's height");
  await s.lessonRow(matchedLesson).click();
  await stateLine(s.section, "Loading the lesson plan…");
  release();
  await stateLine(s.index, "The lesson plans could not load.");
  await stateLine(s.section, "The lesson plan could not load.");
  await capture(page, "imported", "student-error");
  await page.unroute("**/api/lesson-homework");

  await page.route("**/api/lesson-homework", (route) =>
    route.fulfill({ status: 401, json: { error: "Sign in to continue." } }),
  );
  await s.index.getByRole("button", { name: "Try again", exact: true }).click();
  await stateLine(s.index, "Sign in again to see the lesson plans.");
  await stateLine(s.section, "Sign in again to see the lesson plan.");
  assert.equal(await s.index.getByRole("button").count(), 0);
  await page.unroute("**/api/lesson-homework");

  await page.reload();
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  await s.toggle(matchedPlan).waitFor();
}

async function walkthrough() {
  const { context, page, ...s } = await open("student", { video: true });
  const pause = () => page.waitForTimeout(900);
  await s.indexHeading.waitFor();
  await pause();
  await s.lessonRow(matchedLesson).click();
  await s.section.waitFor();
  await pause();
  await s.section.getByRole("listitem").last().scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 240);
  await pause();
  await s.indexHeading.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 200);
  await pause();
  await s.toggle(plans[0]).click();
  await s.index.getByRole("listitem").first().waitFor();
  await pause();
  const video = page.video();
  await context.close();
  const target = join(output, "lesson-homework-walkthrough.webm");
  await rename(await video.path(), target);
  captured.push(target);
}

let server = null;
try {
  // No catalog: the screen works and says so quietly.
  server = await boot(null);
  for (const as of ["student", "teacher"]) {
    const { context, page, ...s } = await open(as);
    await stateLine(s.index, "No lesson plans list homework yet.");
    assert.equal(
      (await s.indexHeading.textContent())?.trim(),
      "Lesson plans with homework",
    );
    assert.equal(await s.index.getByRole("button").count(), 0);
    if (as === "student") await capture(page, "empty", "student-lessons");
    await s.lessonRow(calendarLesson).click();
    await stateLine(s.section, "No lesson plan homework has been added yet.");
    assert.equal(
      await s.section
        .getByRole("button", { name: "Browse lesson plans" })
        .count(),
      0,
    );
    await capture(page, "empty", `${as}-lesson`);
    await s.lessons
      .getByRole("button", { name: "Lesson homework", exact: true })
      .click();
    await page
      .getByRole("heading", { level: 1, name: "Keep the lesson going." })
      .waitFor();
    await context.close();
  }
  await stop(server);

  // The fixture plans and a lesson that plan 07 matches.
  server = await boot("fixture");
  for (const as of ["student", "teacher"]) {
    const { context, page, ...s } = await open(as);
    await s.toggle(matchedPlan).waitFor();
    await assertIndexRows(s);
    await assertMatched(s);
    await capture(page, "imported", `${as}-matched`);
    await assertBrowse(page, s);
    if (as === "student") await capture(page, "imported", "student-unmatched");
    await assertIndexKeyboard(page, s);
    await capture(page, "imported", `${as}-index`);
    if (as === "student") await assertFailures(page, s);
    await context.close();
  }
  await walkthrough();
  await stop(server);
  server = null;

  axe.report();
  console.log(
    `Lesson homework UI verified. ${blocked.length} request(s) leaving the origin were aborted. Captures:\n${captured.join("\n")}`,
  );
} finally {
  axe.print();
  await browser.close();
  await stop(server);
}
