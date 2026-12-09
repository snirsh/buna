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
// shows its English hint, and an answer is graded and saved by the server.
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
    await capture(page, set.slug);
    const bank = card.getByRole("group", { name: "Word bank" });
    if (await bank.count()) await bank.getByRole("button").first().click();
    else await page.locator("#drill-answer").fill("sunt");
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/exam/attempts") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const response = await saved;
    if (response.status() !== 200)
      problems.push(`"${set.name}": the attempt returned ${response.status()}.`);
    await card.locator(".submitted-answer").waitFor();
    await capture(page, `${set.slug}-checked`);
  }

  await context.close();
  axe.print();
  console.log(written.join("\n"));
  assert.deepEqual(problems, [], "every grammar set is offered, hinted, and graded");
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
