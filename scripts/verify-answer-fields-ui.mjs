import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import rowsFixture from "../server/lesson-homework.fixture.json" with { type: "json" };
import exercisesFixture from "../server/lesson-homework-v2.fixture.json" with { type: "json" };

// The browser leaves a typed answer alone on every screen that takes one, and
// account fields stay open to password managers. Opens each screen on a
// disposable preview on a free port, reads the attributes from the DOM, and
// scans it with axe at 1280px and 390px. Needs a build
// (`npm run verify:answer-fields` builds). ANSWER_FIELDS_SHOTS, if set,
// receives a 390px screenshot of each screen, in a fixed word order so
// that two builds compare; without it nothing is written.
const plan09 = exercisesFixture.v2.plans[0];
const v1Plan = rowsFixture.plans.find((plan) => plan.planKey === "07");
const v1Fields = rowsFixture.items.filter(
  (item) => item.planKey === v1Plan.planKey,
).length;
/** Tapped items have no text field; a blank without choices is typed. */
const tapped = new Set(["reorder_words", "reorder_dialogue", "match"]);
const v2Fields = plan09.exercises.groups
  .flatMap((group) => group.items)
  .filter((item) => !tapped.has(item.type))
  .reduce((count, item) => {
    if (item.type !== "fill_blank") return count + 1;
    if (item.choices) return count;
    return count + item.parts.filter((part) => "blank" in part).length;
  }, 0);
const shots = process.env.ANSWER_FIELDS_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const widths = [1280, 390];
const off = {
  autocorrect: "off",
  autocapitalize: "off",
  autocomplete: "off",
  spellcheck: "false",
};
const port = await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const origin = `http://localhost:${port}`;
const server = spawn(
  process.execPath,
  [fileURLToPath(new URL("preview-teacher.mjs", import.meta.url))],
  {
    env: {
      ...process.env,
      PREVIEW_PORT: String(port),
      PREVIEW_LESSON_HOMEWORK: "fixture-v2",
    },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
});
const axe = axeGate();
const seen = [];
const problems = [];

/** The preview seeds no writing prompts. */
const writing = {
  prompts: [
    {
      id: "sample",
      task: "A",
      sphere: "Sample",
      register: "informal",
      prompt: "Sample prompt.",
      supportPoints: ["First point.", "Second point."],
      minWords: 70,
      maxWords: 80,
      source: "generated",
      teacherChecked: true,
    },
  ],
  phrases: [],
};

async function open(signedIn) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await context.route("**/api/writing", (route) =>
    route.fulfill({ json: writing }),
  );
  await context.addInitScript(() => {
    Math.random = () => 0.5;
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  if (signedIn) {
    await page.goto(origin + "/preview/student");
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  }
  return { context, page };
}

async function screen(page, name, fields, count, expected) {
  await fields.first().waitFor();
  const found = await fields.evaluateAll(
    (elements, names) =>
      elements.map((element) => ({
        tag: element.tagName.toLowerCase(),
        attributes: Object.fromEntries(
          names.map((name) => [name, element.getAttribute(name)]),
        ),
      })),
    Object.keys(off),
  );
  assert.equal(found.length, count, `${name}: text fields on the screen`);
  found.forEach(({ tag, attributes }, index) => {
    try {
      assert.deepEqual(attributes, expected[index] ?? expected.all);
    } catch {
      problems.push(
        `${name}: ${tag} ${index + 1} has ${JSON.stringify(attributes)}`,
      );
    }
  });
  seen.push(`${name}: ${count}`);
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await page.waitForFunction(
      () =>
        !document
          .getAnimations()
          .some((animation) => animation.playState === "running"),
    );
    await axe.scan(page, name, String(width));
    if (shots && width === 390)
      await page.screenshot({
        path: join(shots, `${name}-390.png`),
        fullPage: true,
        animations: "disabled",
        caret: "hide",
      });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}
const answers = (page, name, fields, count) =>
  screen(page, name, fields, count, { all: off });
const typed = "input:not([type=radio], [type=checkbox]), textarea";
const account = (autocomplete) => ({
  autocorrect: null,
  autocapitalize: null,
  autocomplete,
  spellcheck: null,
});

try {
  await new Promise((resolve, reject) => {
    let output = "";
    server.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("Teacher preview:")) resolve();
    });
    server.once("exit", (code) =>
      reject(new Error(`The preview server exited with ${code}.`)),
    );
  });
  const { context, page } = await open(true);
  const go = (hash) => page.goto(origin + hash);
  const button = (name) => page.getByRole("button", { name, exact: true });

  await go("/#/practice");
  const answer = page.locator("#practice-answer");
  await button("Type").click();
  await answers(page, "practice-romanian-to-meaning", answer, 1);
  await button("Romanian → meaning").click();
  await answers(page, "practice-meaning-to-romanian", answer, 1);
  await button("Sentence").click();
  await page.locator(".sentence-recall").waitFor();
  await answers(page, "practice-sentence", answer, 1);

  await go("/#/drills");
  await page.locator(".drill-prompt").first().waitFor();
  const drill = page.locator("#drill-answer");
  for (let tries = 0; !(await drill.count()) && tries < 20; tries += 1) {
    await page.locator(".drill-choice").first().click();
    await button("Check").click();
    await button("Next").click();
  }
  await answers(page, "exam-drills", drill, 1);

  await go("/#/writing");
  await page.getByRole("button", { name: /Sample prompt/u }).click();
  await answers(page, "writing", page.locator("#writing-answer"), 1);

  await go("/#/homework");
  await answers(
    page,
    "homework-draft",
    page.locator(".assignment-open textarea"),
    1,
  );
  const plans = page.getByRole("region", {
    name: /^Lesson plans with homework/u,
  });
  for (const [name, plan, count] of [
    ["homework-plan-rows", v1Plan, v1Fields],
    ["homework-plan-exercises", plan09, v2Fields],
  ]) {
    const toggle = page.getByRole("button", {
      name: new RegExp(`^${plan.title}`, "u"),
    });
    await toggle.click();
    await answers(
      page,
      name,
      plans
        .locator(".lesson-plan-entry")
        .filter({ has: toggle })
        .locator(typed),
      count,
    );
    await toggle.click();
  }
  await go("/#/lessons");
  await page
    .getByRole("region", { name: "Your lessons", exact: true })
    .getByRole("button", { name: /Lesson 7 · fixture practice/u })
    .click();
  await answers(
    page,
    "lesson-homework",
    page
      .getByRole("region", {
        name: "Homework from the lesson plan",
        exact: true,
      })
      .locator(typed),
    v1Fields,
  );

  await go("/#/settings");
  await screen(
    page,
    "settings",
    page.locator(".invite-form").locator(typed),
    1,
    [account(null)],
  );
  await context.close();

  const guest = await open(false);
  const form = guest.page.locator(".auth-form").locator(typed);
  for (const [name, hash, expected] of [
    ["sign-in", "/", [account("username"), account("current-password")]],
    ["claim", "/#/claim?token=sample", [account("new-password")]],
    ["forgot-password", "/#/forgot", [account("email")]],
    ["reset-password", "/#/reset?token=sample", [account("new-password")]],
  ]) {
    await guest.page.goto("about:blank");
    await guest.page.goto(origin + hash);
    await screen(guest.page, name, form, expected.length, expected);
  }
  await guest.context.close();

  axe.print();
  console.log(seen.join("\n"));
  assert.deepEqual(problems, [], "every field carries its attributes");
  axe.report();
} finally {
  axe.print();
  await browser.close();
  if (server.exitCode === null) {
    const exited = new Promise((resolve) => server.once("exit", resolve));
    server.kill("SIGTERM");
    await exited;
  }
}
