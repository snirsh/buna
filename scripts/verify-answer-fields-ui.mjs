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

// The browser leaves a typed answer alone on every screen that takes one, each
// answer box has the direction and language of its expected answer, and Enter
// checks a one-answer box but starts a new line in a long one, which Cmd or
// Ctrl with Enter submits. Account fields stay open to password managers.
// Opens each screen on a disposable preview on a free port, reads the
// attributes from the DOM, presses the keys in Chromium, counts the requests
// they send, and scans each screen with axe at 1280px and 390px. Needs a build
// (`npm run verify:answer-fields` builds). ANSWER_FIELDS_SHOTS, if set,
// receives a 390px screenshot of each screen, in a fixed word order so
// that two builds compare; without it nothing is written.
const plan09 = exercisesFixture.v2.plans[0];
const v1Plan = rowsFixture.plans.find((plan) => plan.planKey === "07");
const v1Fields = rowsFixture.items
  .filter((item) => item.planKey === v1Plan.planKey)
  .map(() => ({ lang: null }));
/** Tapped items have no text field; a blank without choices is typed. */
const tapped = new Set(["reorder_words", "reorder_dialogue", "match"]);
const long = new Set(["open", "free_write", "task"]);
const v2Items = plan09.exercises.groups.flatMap((group) => group.items);
const v2Fields = v2Items
  .filter((item) => !tapped.has(item.type))
  .flatMap((item) => {
    const expected = { lang: item.answerLang, long: long.has(item.type) };
    if (item.type !== "fill_blank") return [expected];
    if (item.choices) return [];
    return item.parts.filter((part) => "blank" in part).map(() => expected);
  });
const shots = process.env.ANSWER_FIELDS_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const widths = [1280, 390];
const off = {
  autocorrect: "off",
  autocapitalize: "off",
  autocomplete: "off",
  spellcheck: "false",
};
/** The attributes of a box whose answer is in `lang`, or null for either. */
const answerBox = ({ lang, long = false }) => ({
  ...off,
  dir: { he: "rtl", ro: "ltr" }[lang] ?? "auto",
  lang,
  enterkeyhint: long ? "enter" : "done",
});
const names = Object.keys(answerBox({ lang: null }));
const port = await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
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
    env: {
      ...process.env,
      PREVIEW_PORT: String(port),
      PREVIEW_LESSON_HOMEWORK: "fixture-v2",
    },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
const axe = axeGate();
const seen = [];
const problems = [];
const pressed = [];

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
    window.enters = [];
    addEventListener(
      "keydown",
      ({ key, isComposing, keyCode }) => {
        if (key === "Enter") window.enters.push({ isComposing, keyCode });
      },
      true,
    );
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  if (signedIn) {
    await page.goto(origin + "/preview/student");
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  }
  return { context, page };
}

async function screen(page, name, fields, expected) {
  await fields.first().waitFor();
  const found = await fields.evaluateAll(
    (elements, names) =>
      elements.map((element) => ({
        tag: element.tagName.toLowerCase(),
        attributes: Object.fromEntries(
          names.map((name) => [name, element.getAttribute(name)]),
        ),
        align: getComputedStyle(element).textAlign,
        direction: getComputedStyle(element).direction,
      })),
    names,
  );
  assert.equal(
    found.length,
    expected.length,
    `${name}: text fields on the screen`,
  );
  found.forEach(({ tag, attributes, align, direction }, index) => {
    const want = expected[index];
    try {
      assert.deepEqual(attributes, want);
      assert.equal(align, "start");
      if (want.dir) assert.equal(direction, want.dir === "rtl" ? "rtl" : "ltr");
    } catch {
      problems.push(
        `${name}: ${tag} ${index + 1} has ${JSON.stringify({ ...attributes, align, direction })}`,
      );
    }
  });
  seen.push(
    `${name}: ${expected.length}` +
      (expected[0].enterkeyhint
        ? ` (${expected.map(({ dir, lang, enterkeyhint }) => `${dir} ${lang ?? "-"} ${enterkeyhint}`).join(", ")})`
        : ""),
  );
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
const answers = (page, name, fields, expected) =>
  screen(page, name, fields, expected.map(answerBox));
const typed = "input:not([type=radio], [type=checkbox]), textarea";
const account = (autocomplete) => ({
  autocorrect: null,
  autocapitalize: null,
  autocomplete,
  spellcheck: null,
  dir: null,
  lang: null,
  enterkeyhint: null,
});

/** Records each request a page sends that `matches`, with its body. */
function sends(page, matches) {
  const sent = [];
  const record = (request) => {
    if (request.method() === "GET") return;
    const body = request.postData() ?? "";
    const path = new URL(request.url()).pathname;
    if (matches(path, body)) sent.push({ path, body });
  };
  page.on("request", record);
  return { sent, stop: () => page.off("request", record) };
}
const posts = (path) => (requested) => requested === path;
const quiet = (page) => page.waitForTimeout(250);
async function until(page, sent, count, message) {
  for (let tries = 0; sent.length < count && tries < 40; tries += 1)
    await page.waitForTimeout(50);
  await quiet(page);
  assert.equal(sent.length, count, message);
}

/**
 * Presses Enter as an input method does, through Chromium's own input path:
 * inside a composition, then with Safari's key code 229 after one.
 */
async function composedEnter(page, modifiers) {
  const cdp = await page.context().newCDPSession(page);
  const enter = async (windowsVirtualKeyCode) => {
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode };
    await cdp.send("Input.dispatchKeyEvent", {
      ...key,
      type: "keyDown",
      text: "\r",
      modifiers,
    });
    await cdp.send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  };
  const before = await page.evaluate(() => window.enters.length);
  await cdp.send("Input.imeSetComposition", {
    text: "a",
    selectionStart: 1,
    selectionEnd: 1,
  });
  await enter(13);
  await cdp.send("Input.insertText", { text: "a" });
  await enter(229);
  await quiet(page);
  const enters = await page.evaluate(
    (from) => window.enters.slice(from),
    before,
  );
  assert.equal(enters[0]?.isComposing, true, "Enter inside a composition");
  assert.deepEqual(enters[1], { isComposing: false, keyCode: 229 });
  await cdp.detach();
}

/** Enter checks a one-answer box once, with no newline, and not while composing. */
async function entersOnce(page, name, field, path, answer = "proba") {
  const { sent, stop } = sends(page, posts(path));
  await field.fill(answer);
  await composedEnter(page, 0);
  assert.equal(sent.length, 0, `${name}: a composing Enter is ignored`);
  await field.fill(answer);
  await field.press("Enter");
  await until(page, sent, 1, `${name}: Enter checks once`);
  assert.ok(!sent[0].body.includes("\\n"), `${name}: Enter adds no newline`);
  stop();
  pressed.push(`${name}: Enter checks once; composing Enter ignored`);
}

/** Enter adds a newline to a long box; Cmd or Ctrl with it submits once. */
async function breaksLines(page, name, field, key, matches, text = "proba") {
  const { sent, stop } = sends(page, matches);
  await field.fill(text);
  await field.press("Enter");
  await page.keyboard.type("b");
  await quiet(page);
  assert.equal(
    await field.inputValue(),
    `${text}\nb`,
    `${name}: Enter starts a new line`,
  );
  for (const modifiers of [2, 4]) await composedEnter(page, modifiers);
  assert.equal(sent.length, 0, `${name}: only ${key}+Enter submits`);
  await field.fill(`${text}\nb`);
  await field.press(`${key}+Enter`);
  await until(page, sent, 1, `${name}: ${key}+Enter submits once`);
  assert.ok(sent[0].body.includes(`${text}\\nb`), `${name}: text as typed`);
  stop();
  pressed.push(
    `${name}: Enter adds a newline, ${key}+Enter submits once; composing ${key}+Enter ignored`,
  );
}

async function keys() {
  const { context, page } = await open(true);
  const go = (hash) => page.goto(origin + hash);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const answer = page.locator("#practice-answer");
  const check = "/api/practice/check";
  const attempts = "/api/lesson-homework/attempts";

  await go("/#/practice");
  await button("Type").click();
  await entersOnce(page, "practice-romanian-to-meaning", answer, check);
  await go("/#/lessons");
  await go("/#/practice");
  await button("Romanian → meaning").click();
  await entersOnce(page, "practice-meaning-to-romanian", answer, check);
  await go("/#/lessons");
  await go("/#/practice");
  await button("Sentence").click();
  await page.locator(".sentence-recall").waitFor();
  await entersOnce(page, "practice-sentence", answer, check);

  await go("/#/drills");
  await page.locator(".drill-prompt").first().waitFor();
  const drill = await openTypedDrill(page);
  await entersOnce(page, "exam-drills", drill, "/api/exam/attempts");

  await go("/#/homework");
  const submitted = (path, body) =>
    path === "/api/state" && /"kind":"submitted"[^}]*proba/u.test(body);
  await breaksLines(
    page,
    "homework-draft",
    page.locator(".assignment-open textarea"),
    "Meta",
    submitted,
  );

  const plans = page.getByRole("region", {
    name: /^Lesson plans with homework/u,
  });
  const openPlan = async (plan) => {
    const toggle = page.getByRole("button", {
      name: new RegExp(`^${plan.title}`, "u"),
    });
    await toggle.click();
    return plans.locator(".lesson-plan-entry").filter({ has: toggle });
  };
  await entersOnce(
    page,
    "homework-plan-rows",
    (await openPlan(v1Plan)).locator(typed).first(),
    attempts,
  );
  const exercises = await openPlan(plan09);
  const box = (item) =>
    exercises.locator(`[data-item="${item.id}"]`).locator(typed).first();
  for (const item of v2Items.filter((item) => !tapped.has(item.type))) {
    const name = `homework-plan-exercises ${item.type}${item.granularity ? ` ${item.granularity}` : ""} ${item.answerLang}`;
    if (long.has(item.type)) {
      const key = item.type === "free_write" ? "Meta" : "Control";
      await breaksLines(page, name, box(item), key, posts(attempts));
    } else if (item.type !== "fill_blank")
      await entersOnce(page, name, box(item), attempts);
    else if (!item.choices) {
      const blanks = exercises
        .locator(`[data-item="${item.id}"]`)
        .locator(typed);
      for (const blank of (await blanks.all()).slice(1))
        await blank.fill("proba");
      await entersOnce(page, name, blanks.first(), attempts);
    }
  }

  await go("/#/writing");
  await page.getByRole("button", { name: /Sample prompt/u }).click();
  for (const point of await page.locator(".writing-points input").all())
    await point.check();
  await breaksLines(
    page,
    "writing",
    page.locator("#writing-answer"),
    "Control",
    submitted,
    Array(74).fill("proba").join(" "),
  );
  await context.close();
}

async function openTypedDrill(page) {
  const drill = page.locator("#drill-answer");
  for (let tries = 0; !(await drill.count()) && tries < 20; tries += 1) {
    await page.locator(".drill-choice").first().click();
    for (const name of ["Check", "Next"])
      await page.getByRole("button", { name, exact: true }).click();
  }
  return drill;
}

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
  await answers(page, "practice-romanian-to-meaning", answer, [{ lang: null }]);
  await button("Romanian → meaning").click();
  await answers(page, "practice-meaning-to-romanian", answer, [{ lang: "ro" }]);
  await button("Sentence").click();
  await page.locator(".sentence-recall").waitFor();
  await answers(page, "practice-sentence", answer, [{ lang: "ro" }]);

  await go("/#/drills");
  await page.locator(".drill-prompt").first().waitFor();
  const drill = await openTypedDrill(page);
  await answers(page, "exam-drills", drill, [{ lang: "ro" }]);

  await go("/#/writing");
  await page.getByRole("button", { name: /Sample prompt/u }).click();
  await answers(page, "writing", page.locator("#writing-answer"), [
    { lang: "ro", long: true },
  ]);

  await go("/#/homework");
  await answers(
    page,
    "homework-draft",
    page.locator(".assignment-open textarea"),
    [{ lang: null, long: true }],
  );
  const plans = page.getByRole("region", {
    name: /^Lesson plans with homework/u,
  });
  for (const [name, plan, expected] of [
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
      expected,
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
  await screen(page, "settings", page.locator(".invite-form").locator(typed), [
    account(null),
  ]);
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
    await screen(guest.page, name, form, expected);
  }
  await guest.context.close();
  await keys();

  axe.print();
  console.log(seen.join("\n"));
  console.log(pressed.join("\n"));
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
