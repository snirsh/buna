import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";

// The built-in grammar sets show up in the drill player's grammar-point filter
// with nothing imported beyond the preview's fake fixture. Each checked set
// shows its English hint, and an answer is graded and saved by the server. A
// B1 set also shows its rule card: closed at first, opened and closed again
// from the keyboard, with its Romanian marked lang="ro".
// Runs on a disposable preview (local PGlite in a temp folder) on a free port
// and scans each screen with axe at 1280px and 390px. Needs a build
// (`npm run verify:grammar` builds). GRAMMAR_SETS_SHOTS=<label> writes
// screenshots to .impeccable/review/grammar-sets-<label>-<screen>-<width>.png.
const label = process.env.GRAMMAR_SETS_SHOTS;
const shots = resolve(fileURLToPath(new URL("../.impeccable/review", import.meta.url)));
if (label) await mkdir(shots, { recursive: true });
const widths = [1280, 390];
const sets = [
  { name: "Question words", slug: "question-words" },
  { name: "a fi — present (sunt)", slug: "a-fi-present" },
];
// Connectors if it has items, else the first B1 set that does.
const b1Preferred = "B1 · Connectors (deși, prin urmare)";
const port = await new Promise((done, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});
const origin = `http://localhost:${port}`;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
});
const server = spawn(
  process.execPath,
  [fileURLToPath(new URL("preview-teacher.mjs", import.meta.url))],
  {
    env: { ...process.env, PREVIEW_PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
const axe = axeGate();
const problems = [];
const written = [];

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  await page.waitForFunction(
    () =>
      !document
        .getAnimations()
        .some((animation) => animation.playState === "running"),
  );
}

async function capture(page, screen) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await settle(page);
    await axe.scan(page, screen, String(width));
    if (!label) continue;
    const path = join(shots, `grammar-sets-${label}-${screen}-${width}.png`);
    await page.screenshot({
      path,
      fullPage: true,
      animations: "disabled",
      caret: "hide",
    });
    written.push(path);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** Answers the step on screen and checks that the server graded it. */
async function answerAndCheck(page, card, name) {
  const bank = card.getByRole("group", { name: "Word bank" });
  const choices = card.getByRole("group", { name: "Choices" });
  if (await bank.count()) await bank.getByRole("button").first().click();
  else if (await choices.count())
    await choices.getByRole("button").first().click();
  else await page.locator("#drill-answer").fill("sunt");
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/exam/attempts") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const response = await saved;
  if (response.status() !== 200)
    problems.push(`"${name}": the attempt returned ${response.status()}.`);
  await card.locator(".submitted-answer").waitFor();
}

const isOpen = (details) => details.evaluate((element) => element.open);

try {
  await new Promise((done, reject) => {
    let output = "";
    server.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("Teacher preview:")) done();
    });
    server.once("exit", (code) =>
      reject(new Error(`The preview server exited with ${code}.`)),
    );
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  await page.goto(origin + "/#/drills");
  await page.locator(".drill-card").waitFor();
  if (await page.locator(".rule-card").count())
    problems.push("A rule card shows with no grammar point chosen.");
  await capture(page, "drills");

  const filter = page.getByRole("combobox", { name: "Grammar point" });
  const offered = (await filter.count())
    ? await filter.locator("option").allTextContents()
    : [];
  for (const set of sets) {
    if (!offered.includes(set.name)) {
      problems.push(`The grammar-point filter has no "${set.name}".`);
      continue;
    }
    await filter.selectOption({ label: set.name });
    const card = page.locator(".drill-card");
    await card.waitFor();
    const meta = await card.textContent();
    if (!meta?.includes(set.name))
      problems.push(`"${set.name}": the card is not from this set.`);
    const english = card.locator(".drill-english");
    if (!(await english.count()))
      problems.push(`"${set.name}": the card shows no English hint.`);
    if (await page.locator(".rule-card").count())
      problems.push(`"${set.name}": a rule card shows for a set without one.`);
    await capture(page, set.slug);
    await answerAndCheck(page, card, set.name);
    await capture(page, `${set.slug}-checked`);
  }

  const b1Name = offered.includes(b1Preferred)
    ? b1Preferred
    : offered.find((name) => name.startsWith("B1 · "));
  if (!b1Name) problems.push("The grammar-point filter has no B1 set.");
  else {
    await filter.selectOption({ label: b1Name });
    const card = page.locator(".drill-card");
    await card.filter({ hasText: b1Name }).waitFor();
    const rule = page.locator("details.rule-card");
    const summary = rule.locator("summary");
    const body = rule.locator("dl");
    await summary.waitFor();
    if (await isOpen(rule))
      problems.push(`"${b1Name}": the rule card starts open.`);
    if (await body.isVisible())
      problems.push(`"${b1Name}": closed rule card content is visible.`);
    if ((await summary.boundingBox()).height < 44)
      problems.push(`"${b1Name}": the rule card toggle is under 44px.`);
    await capture(page, "b1-rule-closed");

    await summary.focus();
    await page.keyboard.press("Enter");
    if (!(await isOpen(rule)))
      problems.push(`"${b1Name}": Enter does not open the rule card.`);
    await body.waitFor();
    const romanian = rule.locator('[lang="ro"]');
    const visibleRomanian = await romanian.evaluateAll(
      (nodes) =>
        nodes.filter(
          (node) => node.checkVisibility() && node.textContent.trim(),
        ).length,
    );
    if (visibleRomanian < 3)
      problems.push(
        `"${b1Name}": the open rule card shows ${visibleRomanian} Romanian lines.`,
      );
    for (const part of ["Form", "Use", "Examples", "Traps", "Wrong", "Right"])
      if (!(await rule.getByText(part, { exact: true }).first().isVisible()))
        problems.push(`"${b1Name}": the open rule card has no "${part}".`);
    const struck = rule.locator('s[lang="ro"]').first();
    if (
      !(await struck.isVisible()) ||
      !(await struck.evaluate((node) =>
        getComputedStyle(node).textDecorationLine.includes("line-through"),
      ))
    )
      problems.push(`"${b1Name}": the wrong form is not struck through.`);
    if ((await rule.textContent()).match(/[{}]/u))
      problems.push(`"${b1Name}": a {Romanian} marker shows in the rule card.`);
    if (!(await rule.locator('.rule-card-en [lang="ro"], dd:not([lang]) > [lang="ro"]').count()))
      problems.push(`"${b1Name}": Romanian inside the English text has no lang="ro".`);
    const inline = await rule
      .locator('dd:not([lang]) > [lang="ro"]')
      .evaluateAll((nodes) =>
        nodes.every((node) => getComputedStyle(node).display === "inline"),
      );
    if (!inline)
      problems.push(`"${b1Name}": Romanian inside the Use line breaks onto its own line.`);
    await capture(page, "b1-rule-open");

    await summary.focus();
    await page.keyboard.press("Enter");
    if ((await isOpen(rule)) || (await body.isVisible()))
      problems.push(`"${b1Name}": Enter does not close the rule card.`);

    await answerAndCheck(page, card, b1Name);
    await capture(page, "b1-checked");
  }

  await context.close();
  axe.print();
  console.log(written.join("\n"));
  assert.deepEqual(
    problems,
    [],
    "every grammar set is offered, hinted and graded; B1 shows its rule card",
  );
  axe.report();
} finally {
  axe.print();
  await browser.close();
  if (server.exitCode === null) {
    const exited = new Promise((done) => server.once("exit", done));
    server.kill("SIGTERM");
    await exited;
  }
}
