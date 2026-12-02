import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import v1Fixture from "../server/lesson-homework.fixture.json" with { type: "json" };
import v1Keys from "./lesson-homework-keys.example.json" with { type: "json" };
import fixture from "../server/lesson-homework-v2.fixture.json" with { type: "json" };

// Answering a plan's exercises, on a disposable preview per width with the
// invented bakery plan 09 (server/lesson-homework-v2.fixture.json) beside the
// invented v1 plan 07. At 390px (on video) and again at 1280px, on a fresh
// database each time: every group kind and item type renders in its own
// shape and language, one answers request loads the plan, and no catalog
// response holds a book answer. Snir gets correct, almost, not correct with
// the answer shown, marked correct and undone, self-check, and saved cards;
// places words and dialogue lines and fills blanks with the keyboard alone;
// keeps typed text through a check and a failed save; saves a group and the
// plan in batches of only the changed answers; and finds every answer and
// verdict again after a reload and inside the matched lesson. The teacher
// reads the same cards with no way to change them. Each screen is scanned by
// axe, checked for sideways scroll and 44px targets at 390px, and
// photographed. Needs a build (`npm run verify:homework-v2` builds).
// Screenshots go to HOMEWORK_V2_SHOTS, by default the shots folder next to
// the repository. The preview listens on HOMEWORK_V2_PORT, by default 3194.
const port = Number(process.env.HOMEWORK_V2_PORT ?? 3194);
const origin = `http://localhost:${port}`;
const output =
  process.env.HOMEWORK_V2_SHOTS ??
  fileURLToPath(new URL("../../shots/", import.meta.url));
await mkdir(output, { recursive: true });
const preview = fileURLToPath(new URL("preview-teacher.mjs", import.meta.url));
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
});
const axe = axeGate();
const captured = [];
const blocked = [];
const passed = [];
const pass = (what) => passed.push(what);

const plan09 = fixture.v2.plans[0];
const groups = plan09.exercises.groups;
const items = groups.flatMap((group) => group.items);
const itemById = new Map(items.map((item) => [item.id, item]));
const keyed = fixture.keys.keys.map((key) => key.itemId).sort();
const bookAnswers = [...fixture.keys.keys, ...v1Keys.keys].flatMap(
  (key) => key.answers,
);
// Book answers that the plan's own text shows anyway (a passage line, a
// choice, an option letter) say nothing when a response holds them.
const shown = JSON.stringify([fixture.v2, v1Fixture]);
const secret = bookAnswers.filter((answer) => !shown.includes(answer));
const v1Plan = v1Fixture.plans.find((plan) => plan.planKey === "07");
const matchedLesson = "Lesson 9 · bakery practice";
const itemTypes = [
  "fill_blank",
  "translate",
  "short_answer",
  "transform",
  "error_correct",
  "reorder_words",
  "reorder_dialogue",
  "read_answer",
  "match",
  "open",
  "free_write",
  "task",
];

const id = {
  choice: "hw:09:c5923716c6",
  blanks: "hw:09:1bad051cda",
  sentence: "hw:09:194538fedb",
  phrase: "hw:09:8cf081352b",
  word: "hw:09:64fa49b63e",
  short: "hw:09:d6263e3c69",
  unkeyed: "hw:09:31aec348a7",
  plural: "hw:09:3ab55439c4",
  negation: "hw:09:e04a737c71",
  definite: "hw:09:f7c7bdfce0",
  error: "hw:09:bf44e4befc",
  words: "hw:09:b765acc6ff",
  dialogue: "hw:09:cbf162d934",
  read: "hw:09:470789178e",
  when: "hw:09:dfb5c3f62b",
  bread: "hw:09:e91fa3f062",
  milk: "hw:09:4cb09b46c5",
  open: "hw:09:49e81863e6",
  free: "hw:09:c39d02b16b",
  task: "hw:09:4fd038065b",
};
const typed = {
  phrase: "pâine albă",
  sentence: "Pâinea este rece.",
  word: "מאפיה",
  short: "o pâine",
  unkeyed: "La brutărie.",
  plural: "pâini calde",
  negation: "Zuzu nu are un corn.",
  definite: "brutarul",
  error: "Zuzu mănâncă o pâine.",
  read: "Dan",
  when: "dimineața",
  open: "Îmi place pâinea caldă.",
  free: "Zuzu merge la brutărie. Brutarul se numește Dan.",
  note: "Am desenat pâine, lapte și un corn.",
};
// What every card says once the student flow is done.
const finalStatus = {
  [id.choice]: "correct",
  [id.blanks]: "correct",
  [id.sentence]: "wrong",
  [id.phrase]: "correct",
  [id.word]: "almost",
  [id.short]: "marked",
  [id.unkeyed]: "marked",
  [id.plural]: "correct",
  [id.negation]: "correct",
  [id.definite]: "correct",
  [id.error]: "correct",
  [id.words]: "correct",
  [id.dialogue]: "correct",
  [id.read]: "correct",
  [id.when]: "correct",
  [id.bread]: "correct",
  [id.milk]: "correct",
  [id.open]: "saved",
  [id.free]: "saved",
  [id.task]: "saved",
};

async function boot() {
  const server = spawn(process.execPath, [preview], {
    env: {
      ...process.env,
      PREVIEW_PORT: String(port),
      PREVIEW_LESSON_HOMEWORK: "fixture-v2",
    },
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
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGTERM");
  await exited;
}

/** Every homework request a page sends, and the text of each catalog and answers response. */
function watch(page) {
  const requests = [];
  const bodies = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/lesson-homework")) return;
    requests.push({
      method: request.method(),
      path: url.pathname,
      search: url.search,
      body: request.method() === "POST" ? request.postDataJSON() : null,
    });
  });
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (
      response.request().method() === "GET" &&
      ["/api/lesson-homework", "/api/lesson-homework/attempts"].includes(
        pathname,
      )
    )
      bodies.push(response.text().then((text) => ({ pathname, text })));
  });
  return { requests, bodies: () => Promise.all(bodies) };
}

/** No catalog response holds a book answer, and hasKey marks exactly the keyed items. */
async function assertCatalogQuiet(net) {
  const catalogs = (await net.bodies()).filter(
    (entry) => entry.pathname === "/api/lesson-homework",
  );
  assert.ok(catalogs.length > 0, "the catalog loaded");
  for (const { text } of catalogs) {
    assert.doesNotMatch(text, /"(?:answers|accepted)"/u);
    for (const answer of secret)
      assert.ok(!text.includes(answer), `the catalog holds ${answer}`);
    const plan = JSON.parse(text).plans.find((entry) => entry.planKey === "09");
    assert.equal(plan.format, "v2", "plan 09 is served as exercises");
    assert.deepEqual(plan.items, [], "v2 catalog excludes legacy row bodies");
    const flagged = plan.exercises.groups
      .flatMap((group) => group.items)
      .filter((item) => item.hasKey)
      .map((item) => item.id)
      .sort();
    assert.deepEqual(flagged, keyed, "hasKey marks exactly the keyed items");
  }
}

/** Before any answer, no answers response holds a book answer. */
async function assertAnswersQuiet(net) {
  const lists = (await net.bodies()).filter(
    (entry) => entry.pathname === "/api/lesson-homework/attempts",
  );
  assert.ok(lists.length > 0, "the answers loaded");
  for (const { text } of lists)
    for (const answer of secret)
      assert.ok(!text.includes(answer), `an answers response holds ${answer}`);
}

async function open(as, viewport, { video = false } = {}) {
  const recordingDir = video
    ? await mkdtemp(join(output, ".homework-video-"))
    : null;
  const context = await browser.newContext({
    viewport,
    ...(recordingDir
      ? { recordVideo: { dir: recordingDir, size: viewport } }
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
  const net = watch(page);
  await page.goto(
    origin + (as === "student" ? "/preview/student" : "/preview/start"),
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  const index = page.getByRole("region", {
    name: /^Lesson plans with homework/,
  });
  const entry = (title) =>
    index.locator(".lesson-plan-entry").filter({
      has: page.getByRole("button", { name: new RegExp(`^${title}`) }),
    });
  return {
    context,
    recordingDir,
    page,
    net,
    index,
    toggle: (title) =>
      index.getByRole("button", { name: new RegExp(`^${title}`) }),
    entry,
    lessons: page.getByRole("region", { name: "Your lessons", exact: true }),
    section: page.getByRole("region", {
      name: "Homework from the lesson plan",
      exact: true,
    }),
  };
}

/** A plan body's groups and cards. */
function exercises(root) {
  const plan = root.locator(".hw-plan");
  const card = (item) => plan.locator(`.hw-card[data-item="${item}"]`);
  return {
    plan,
    group: (group) => plan.locator(`section.hw-group[data-group="${group}"]`),
    card,
    /** Waits for a card to show `status`. */
    status: (item, status) =>
      plan
        .locator(`.hw-card[data-item="${item}"][data-status="${status}"]`)
        .waitFor(),
    field: (item) => card(item).locator("[data-typed]").first(),
    button: (item, name) =>
      card(item).getByRole("button", { name, exact: true }),
    chip: (item) => card(item).locator(".hw-status .status"),
    saveAll: plan.getByRole("button", { name: /^Save all/ }),
  };
}

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

/** Each card's status, by item id. */
const statuses = (x) =>
  x.plan.evaluate((plan) =>
    Object.fromEntries(
      [...plan.querySelectorAll(".hw-card")].map((card) => [
        card.dataset.item,
        card.dataset.status,
      ]),
    ),
  );

/** At 390px: no sideways scroll, and every enabled control in a plan is at least 44 by 44. */
async function assertPhone(page, screen) {
  const { width } = page.viewportSize();
  if (width > 390) return;
  const scrollWidth = await page.evaluate(
    () => document.scrollingElement.scrollWidth,
  );
  assert.ok(
    scrollWidth <= 390,
    `${screen} scrolls sideways (${scrollWidth}px)`,
  );
  const small = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        ".hw-plan :is(button:not(:disabled), input:not([type=radio], [type=checkbox]):not(:disabled), textarea:not(:disabled), summary, label.hw-chip, label.hw-done)",
      ),
    ]
      .filter((element) => {
        if (!element.checkVisibility()) return false;
        if (element.closest("fieldset:disabled")) return false;
        const box = element.getBoundingClientRect();
        return box.height < 44 || box.width < 44;
      })
      .map((element) => {
        const box = element.getBoundingClientRect();
        return `${element.outerHTML.slice(0, 70)} ${Math.round(box.width)}x${Math.round(box.height)}`;
      }),
  );
  assert.deepEqual(small, [], `${screen}: targets under 44px at 390`);
}

/** axe, and at 390px the overflow and target checks. */
async function scan(page, screen) {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await settle(page);
  await assertPhone(page, screen);
  await axe.scan(page, screen, page.viewportSize().width);
}

/**
 * A full-width picture from the top of the first of `locators` to the bottom
 * of the last, or `height` tall. The viewport grows to hold it and scrolls to
 * it, so the picture is taken of what was measured.
 */
async function shoot(page, name, locators, height) {
  const path = join(output, name);
  const viewport = page.viewportSize();
  await page.evaluate(() => document.fonts.ready);
  const before = await span(...locators);
  const tall = height ?? before.bottom - before.top + 24;
  await page.setViewportSize({
    width: viewport.width,
    height: Math.max(viewport.height, Math.ceil(tall)),
  });
  await page.evaluate((top) => scrollTo(0, top - 12), before.top);
  await settle(page);
  const { top } = await span(...locators);
  const y = Math.max(0, top - 12 - (await page.evaluate(() => scrollY)));
  await page.screenshot({
    path,
    animations: "disabled",
    clip: { x: 0, y, width: viewport.width, height: tall },
  });
  await page.setViewportSize(viewport);
  await settle(page);
  captured.push(path);
}

/** Page offsets of the top of the first and the bottom of the last of `locators`. */
async function span(...locators) {
  const boxes = await Promise.all(
    locators.map((locator) =>
      locator.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return { top: box.top + scrollY, bottom: box.bottom + scrollY };
      }),
    ),
  );
  return {
    top: Math.min(...boxes.map((box) => box.top)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
  };
}

/** Presses `key` until focus matches `selector`; fails after `max` presses. */
async function pressUntil(page, key, selector, max = 20) {
  for (let at = 0; at < max; at++) {
    await page.keyboard.press(key);
    if (
      await page.evaluate((s) => document.activeElement?.matches(s), selector)
    )
      return;
  }
  const where = await page.evaluate(() =>
    document.activeElement?.outerHTML.slice(0, 120),
  );
  assert.fail(`${key} never reached ${selector}; focus is on ${where}`);
}

/** The focused element's name: its aria-label, else its text. */
const focused = (page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    return (
      element?.getAttribute("aria-label") ??
      element?.textContent?.trim() ??
      ""
    ).slice(0, 80);
  });

/** Waits for focus to land on the element named `label`. */
async function expectFocus(page, label) {
  try {
    await page.waitForFunction(
      (want) => {
        const element = document.activeElement;
        return (
          (element?.getAttribute("aria-label") ??
            element?.textContent?.trim()) === want
        );
      },
      label,
      { timeout: 2000 },
    );
  } catch {
    assert.fail(`focus is on "${await focused(page)}", not "${label}"`);
  }
}

async function placedTexts(x, item, list) {
  return x
    .card(item)
    .getByRole("list", { name: list })
    .locator(":scope > li")
    .evaluateAll((rows) =>
      rows.map(
        (row) =>
          row.querySelector(".hw-line-text, .hw-token")?.textContent.trim() ??
          "",
      ),
    );
}

/** The v1 plan keeps its old rows; plan 09 renders every group kind and item type in its shape. */
async function structure(s) {
  const { page } = s;
  await s.toggle(v1Plan.title).click();
  const v1 = s.entry(v1Plan.title);
  await v1.locator(".lesson-plan-item").first().waitFor();
  assert.equal(await v1.locator(".hw-plan").count(), 0, "plan 07 stays v1");
  pass("v1 plan 07 renders the old .lesson-plan-item rows, no .hw-plan");

  const attemptGets = () =>
    s.net.requests.filter(
      (request) =>
        request.method === "GET" &&
        request.path === "/api/lesson-homework/attempts" &&
        request.search === "?plan=09",
    ).length;
  await s.toggle(plan09.title).click();
  const x = exercises(s.entry(plan09.title));
  await x.plan.waitFor();
  assert.equal(
    await s.entry(plan09.title).locator(".lesson-plan-meta").innerText(),
    `${items.length} items`,
    "the v2 index count comes from exercise items",
  );
  await shoot(
    page,
    `buna-v2-s4-${page.viewportSize().width}.png`,
    [x.plan],
    page.viewportSize().height,
  );
  await x.plan
    .locator(".hw-plan-bar > p[role=status]")
    .filter({ hasText: /^$/ })
    .waitFor({ state: "attached" });
  await page.waitForTimeout(300);
  assert.equal(attemptGets(), 1, "opening plan 09 asks for its answers once");
  pass("opening plan 09 sends exactly one GET /attempts?plan=09");
  await assertCatalogQuiet(s.net);
  await assertAnswersQuiet(s.net);
  pass("no catalog or first answers response holds a hidden book answer");

  const rendered = await x.plan.evaluate((plan) => ({
    groups: [...plan.querySelectorAll("section.hw-group")].map(
      (group) => group.dataset.group,
    ),
    cards: [...plan.querySelectorAll(".hw-card")].map((card) => [
      card.dataset.item,
      card.dataset.type,
      card.dataset.status,
    ]),
    readOnlyInputs: plan.querySelectorAll(
      ":is(.hw-instruction, .hw-notes, .hw-details, .hw-options, .hw-table) :is(input, textarea, select, [contenteditable])",
    ).length,
  }));
  assert.deepEqual(
    rendered.groups,
    groups.map((group) => group.id),
  );
  assert.deepEqual(
    rendered.cards,
    items.map((item) => [item.id, item.type, "empty"]),
  );
  assert.deepEqual(
    [...new Set(rendered.cards.map(([, type]) => type))].sort(),
    [...itemTypes].sort(),
  );
  assert.equal(rendered.readOnlyInputs, 0, "read-only text holds no field");
  pass(
    `plan 09 renders all ${groups.length} groups in order and ${items.length} cards covering all 12 item types, every card empty`,
  );

  // The read-only kinds.
  const reference = x.group("cuvinte");
  await reference.locator("summary", { hasText: "Table, 4 rows" }).click();
  const table = reference.getByRole("region", { name: "Cuvinte noi, table" });
  await table.waitFor();
  assert.equal(await table.locator("tbody tr").count(), 4);
  assert.equal(await table.locator("td[lang=he][dir=rtl]").count(), 4);
  await reference.locator("summary", { hasText: "Table, 4 rows" }).click();
  assert.equal(
    await x.group("de-retinut").locator("ul.hw-notes > li").count(),
    2,
  );
  const examples = x.group("completeaza").locator("details", {
    has: page.locator("summary", { hasText: "Examples" }),
  });
  assert.equal(await examples.count(), 1);
  assert.equal(
    await x
      .group("citeste")
      .locator("details.hw-passage[open] summary")
      .innerText(),
    "Text",
  );
  assert.equal(
    await x
      .group("potriveste")
      .getByRole("list", { name: "Options" })
      .locator("li")
      .count(),
    3,
  );
  pass(
    "reference table (4 rows, Hebrew cells rtl), notes, examples, passage and match options render read-only",
  );

  // Languages: Hebrew prompts, Romanian fields, the Hebrew answer field.
  for (const item of items.filter((item) => item.promptLang === "he")) {
    const prompt = x.card(item.id).locator(".hw-prompt");
    assert.equal(await prompt.getAttribute("lang"), "he", item.id);
    assert.equal(await prompt.getAttribute("dir"), "rtl", item.id);
  }
  const fields = await x.plan
    .locator("[data-typed]")
    .evaluateAll((all) =>
      all.map((field) => [
        field.closest(".hw-card").dataset.item,
        field.lang,
        field.dir,
      ]),
    );
  assert.ok(fields.length >= 15, "every typed card has a field");
  for (const [item, lang, dir] of fields) {
    const expected = itemById.get(item).answerLang;
    assert.equal(lang, expected, `${item} field language`);
    assert.equal(dir, expected === "he" ? "rtl" : "ltr", `${item} direction`);
  }
  assert.deepEqual(
    fields.find(([item]) => item === id.word),
    [id.word, "he", "rtl"],
  );
  pass(
    "Hebrew prompts are lang=he dir=rtl; Romanian fields lang=ro dir=ltr; the ro→he field lang=he dir=rtl",
  );
  return x;
}

/** The answers, at one width, mostly by mouse; the keyboard parts by keyboard alone. */
async function answer(s, x, width) {
  const { page } = s;
  const posts = () =>
    s.net.requests.filter((request) => request.method === "POST");

  // Fill with choices, by radio.
  await x.card(id.choice).getByRole("radio", { name: "vinde" }).waitFor();
  await x
    .card(id.choice)
    .getByRole("radiogroup", {
      name: "Blank 1 of 1 in Zuzu ___ pâine la brutărie.",
    })
    .getByRole("radio", { name: "cumpără" })
    .check();
  await x.status(id.choice, "unsaved");
  await x.button(id.choice, "Check").click();
  await x.status(id.choice, "correct");
  assert.equal(await x.chip(id.choice).innerText(), "Correct");
  pass("fill with choices: a radio then Check is Correct");

  // Fill with two blanks, by keyboard: Tab in, type, an accent key, Tab to Check.
  const blank1 = x.card(id.blanks).getByRole("textbox", {
    name: "Blank 1 of 2 in Pisica ___ un corn și ___ lapte.",
  });
  const blank2 = x.card(id.blanks).getByRole("textbox", {
    name: "Blank 2 of 2 in Pisica ___ un corn și ___ lapte.",
  });
  await x.card(id.choice).getByRole("radio", { name: "cumpără" }).focus();
  await pressUntil(
    page,
    "Tab",
    `[data-item="${id.blanks}"] [data-blank="0"]`,
    3,
  );
  await page.keyboard.type("m");
  assert.equal(await x.button(id.blanks, "Check").isDisabled(), true);
  await pressUntil(
    page,
    "Tab",
    `[data-item="${id.blanks}"] [aria-label="Insert ă"]`,
    4,
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (item) =>
      document.activeElement?.matches(`[data-item="${item}"] [data-blank="0"]`),
    id.blanks,
  );
  await page.keyboard.type("nâncă");
  assert.equal(await blank1.inputValue(), "mănâncă", "the accent key typed ă");
  assert.equal(
    await x.button(id.blanks, "Check").isDisabled(),
    true,
    "Check waits for every blank",
  );
  await page.keyboard.press("Tab");
  await page.keyboard.type("doarme");
  assert.equal(await x.button(id.blanks, "Check").isDisabled(), false);
  await page.keyboard.press("Tab");
  await expectFocus(page, "Check");
  await page.keyboard.press("Enter");
  await x.status(id.blanks, "wrong");
  assert.equal(await blank1.getAttribute("data-mark"), "correct");
  assert.equal(await blank2.getAttribute("data-mark"), "wrong");
  assert.equal(
    await blank1.inputValue(),
    "mănâncă",
    "the blanks keep their text",
  );
  // Check went away with the save; focus comes back to the card's next step.
  await expectFocus(page, "Show answer");
  await blank2.focus();
  await blank2.fill("bea");
  await page.keyboard.press("Enter");
  await x.status(id.blanks, "correct");
  assert.equal(await blank2.getAttribute("data-mark"), null);
  pass(
    "keyboard fill: Tab into blank 1, type, Insert ă by keyboard, Check disabled until both blanks, Tab+Enter Check, focus then on Show answer; wrong marks blank 1 correct and blank 2 wrong; Enter fixes it to Correct",
  );

  // Translate: correct by Enter and kept, not correct with the answer shown, almost.
  const phrase = x.field(id.phrase);
  await phrase.fill(typed.phrase);
  await phrase.press("Enter");
  await x.status(id.phrase, "correct");
  assert.equal(
    await phrase.inputValue(),
    typed.phrase,
    "the text stays after Check",
  );
  pass(
    "translate: Enter checks a correct answer, and the text stays in the box",
  );

  await x.field(id.sentence).fill(typed.sentence);
  await x.button(id.sentence, "Check").click();
  await x.status(id.sentence, "wrong");
  assert.equal(await x.chip(id.sentence).innerText(), "Not correct");
  assert.equal(await x.card(id.sentence).locator("p.hw-book").count(), 0);
  const show = x.button(id.sentence, "Show answer");
  assert.equal(await show.getAttribute("aria-expanded"), "false");
  await show.click();
  const book = x.card(id.sentence).locator("p.hw-book");
  assert.match(await book.innerText(), /Book answers:.*Pâinea este caldă\./u);
  assert.equal(
    await x.button(id.sentence, "Hide answer").getAttribute("aria-expanded"),
    "true",
  );
  pass(
    "translate: a wrong sentence is Not correct; Show answer reveals both book answers",
  );

  await x.field(id.word).fill(typed.word);
  await x.button(id.word, "Check").click();
  await x.status(id.word, "almost");
  assert.equal(await x.chip(id.word).innerText(), "Almost");
  assert.match(
    await x.card(id.word).locator("p.hw-book").innerText(),
    /Book answer:\s*מאפייה/u,
  );
  pass(
    "translate ro→he: a one-letter typo is Almost and shows the book answer",
  );

  // Short answers: mark correct and undo; an unkeyed one is self-check.
  await x.field(id.short).fill(typed.short);
  await x.button(id.short, "Check").click();
  await x.status(id.short, "wrong");
  await x.button(id.short, "Mark correct").click();
  await x.status(id.short, "marked");
  assert.equal(await x.chip(id.short).innerText(), "Marked correct");
  await expectFocus(page, "Undo");
  await x.button(id.short, "Undo").click();
  await x.status(id.short, "wrong");
  await expectFocus(page, "Show answer");
  await x.button(id.short, "Mark correct").click();
  await x.status(id.short, "marked");
  pass(
    "short answer: Mark correct is Marked correct (focus moves to Undo), Undo is Not correct again (focus moves to Show answer)",
  );

  await x.field(id.unkeyed).fill(typed.unkeyed);
  assert.equal(await x.button(id.unkeyed, "Check").count(), 0);
  await x.button(id.unkeyed, "Save").click();
  await x.status(id.unkeyed, "self-check");
  assert.equal(await x.chip(id.unkeyed).innerText(), "Self-check");
  pass("unkeyed short answer: Save gives Self-check");

  // The states, together.
  await scan(page, "states");
  // Focus would show the last card's accent keys; the picture is of the verdicts.
  await page.evaluate(() => document.activeElement?.blur());
  await shoot(page, `buna-v2-${width}-states.png`, [
    x.group("tradu"),
    x.group("raspunde"),
  ]);

  await x.button(id.unkeyed, "Mark correct").click();
  await x.status(id.unkeyed, "marked");
  pass("self-check: Mark correct is Marked correct");

  // Transform: one Check, then a group save of exactly the two changed cards.
  await x
    .card(id.plural)
    .getByRole("textbox", { name: "Plural: o pâine caldă" })
    .fill(typed.plural);
  await x.button(id.plural, "Check").click();
  await x.status(id.plural, "correct");
  await x.field(id.negation).fill(typed.negation);
  await x.field(id.definite).fill(typed.definite);
  const transforma = x.group("transforma");
  const footer = transforma.locator(".hw-group-footer");
  assert.equal(
    await footer.locator(".hw-unsaved").innerText(),
    "2 unsaved answers",
  );
  assert.equal(await x.saveAll.getAttribute("aria-label"), null);
  assert.match(await x.saveAll.textContent(), /^Save all, unsaved changes$/u);
  assert.equal(await x.saveAll.locator(".hw-dot").count(), 1);
  const before = posts().length;
  await footer.getByRole("button", { name: "Save group" }).click();
  await x.status(id.negation, "correct");
  await x.status(id.definite, "correct");
  const groupPosts = posts().slice(before);
  assert.equal(groupPosts.length, 1, "Save group sends one request");
  assert.equal(groupPosts[0].path, "/api/lesson-homework/attempts/batch");
  assert.deepEqual(
    groupPosts[0].body.attempts.map((entry) => entry.itemId).sort(),
    [id.negation, id.definite].sort(),
  );
  assert.equal(await footer.count(), 0, "the footer goes once saved");
  await expectFocus(page, "Transformă");
  assert.equal(await x.saveAll.textContent(), "Save all");
  assert.equal(await x.saveAll.getAttribute("aria-disabled"), "true");
  pass(
    'Save group: "2 unsaved answers", one POST /attempts/batch with only the 2 changed items, both graded; focus moves to the group title; Save all\'s dot and name toggle',
  );

  // Error correct: the given sentence stays.
  const given = x.card(id.error).locator("blockquote.hw-given");
  assert.equal(await given.innerText(), "Zuzu mănânc o pâine.");
  await x
    .card(id.error)
    .getByRole("textbox", { name: "Write it correctly: Zuzu mănânc o pâine." })
    .fill(typed.error);
  await x.button(id.error, "Check").click();
  await x.status(id.error, "correct");
  assert.ok(await given.isVisible(), "the given sentence stays");
  pass("error correct: the given quote stays visible; the fix is Correct");

  // Reorder words, by keyboard alone.
  const words = x.card(id.words);
  await x.field(id.error).focus();
  await pressUntil(page, "Tab", `[data-item="${id.words}"] [data-token]`, 12);
  await expectFocus(page, "caldă");
  await page.keyboard.press("Enter");
  await expectFocus(page, "este");
  await page.keyboard.press("Space");
  assert.deepEqual(await placedTexts(x, id.words, "Your sentence"), [
    "caldă",
    "este",
  ]);
  await page.keyboard.press("Shift+Tab");
  await expectFocus(page, "Remove este");
  await page.keyboard.press("Enter");
  assert.deepEqual(await placedTexts(x, id.words, "Your sentence"), ["caldă"]);
  await expectFocus(page, "Remove caldă");
  await pressUntil(page, "Tab", `[data-item="${id.words}"] .hw-reset`, 4);
  await page.keyboard.press("Enter");
  assert.deepEqual(await placedTexts(x, id.words, "Your sentence"), []);
  await expectFocus(page, "caldă");
  await pressUntil(
    page,
    "Tab",
    `[data-item="${id.words}"] [data-token="2"]`,
    3,
  );
  await page.keyboard.press("Enter");
  assert.deepEqual(await placedTexts(x, id.words, "Your sentence"), ["pâinea"]);

  // Mid-placement: the dialogue gets one line too, then the picture.
  await pressUntil(
    page,
    "Tab",
    `[data-item="${id.dialogue}"] [data-line-bank]`,
    8,
  );
  await expectFocus(page, "— Un corn, vă rog.");
  await page.keyboard.press("Enter");
  assert.deepEqual(await placedTexts(x, id.dialogue, "Your dialogue"), [
    "— Un corn, vă rog.",
  ]);
  if (width === 390) {
    await shoot(page, "buna-v2-390-reorder.png", [
      x.group("ordoneaza"),
      x.group("dialog"),
    ]);
  }
  // Dialogue: place the other line, then move by keyboard.
  await expectFocus(page, "— Bună ziua! Ce doriți?");
  await page.keyboard.press("Enter");
  await expectFocus(page, "Move line 2 up");
  await page.keyboard.press("Enter");
  assert.deepEqual(await placedTexts(x, id.dialogue, "Your dialogue"), [
    "— Bună ziua! Ce doriți?",
    "— Un corn, vă rog.",
  ]);
  await expectFocus(page, "Move line 1 down");
  await page.keyboard.press("Enter");
  await expectFocus(page, "Move line 2 up");
  await page.keyboard.press("Enter");
  await pressUntil(
    page,
    "Tab",
    `[data-item="${id.dialogue}"] button[type=submit]`,
    6,
  );
  await page.keyboard.press("Enter");
  await x.status(id.dialogue, "correct");
  pass(
    "keyboard dialogue: place both lines, Move line 2 up, Move line 1 down, up again, Check is Correct",
  );

  // Back to the words, by keyboard: place the rest and check.
  await pressUntil(
    page,
    "Shift+Tab",
    `[data-item="${id.words}"] [data-token="1"]`,
    12,
  );
  await page.keyboard.press("Enter");
  await expectFocus(page, "caldă");
  await page.keyboard.press("Enter");
  assert.deepEqual(await placedTexts(x, id.words, "Your sentence"), [
    "pâinea",
    "este",
    "caldă",
  ]);
  await pressUntil(
    page,
    "Tab",
    `[data-item="${id.words}"] button[type=submit]`,
    4,
  );
  await page.keyboard.press("Enter");
  await x.status(id.words, "correct");
  assert.equal(
    await words
      .getByRole("group", { name: "Words to place" })
      .getByRole("button")
      .count(),
    0,
  );
  pass(
    "keyboard words: Tab to the bank, Enter and Space place, Shift+Tab+Enter removes one, Reset clears, the right order then Check is Correct",
  );

  // Read and answer: the passage folds, and stays folded on reload.
  const passage = x.group("citeste").locator("details.hw-passage");
  await passage.locator("summary").click();
  assert.equal(await passage.getAttribute("open"), null);
  await page.waitForFunction(
    () =>
      localStorage.getItem("buna.homework.passages.09") ===
      '{"brutaria":false}',
  );
  await x.field(id.read).fill(typed.read);
  await x.button(id.read, "Check").click();
  await x.status(id.read, "correct");

  // Match, by radio.
  await x
    .card(id.bread)
    .getByRole("radiogroup", { name: "Your answer to לחם" })
    .getByRole("radio", { name: "a", exact: true })
    .check();
  await x.button(id.bread, "Check").click();
  await x.status(id.bread, "correct");
  pass(
    "read and answer: Check is Correct; match: radio a then Check is Correct",
  );

  // A failed save keeps the text and says so; the retry saves.
  let failures = 0;
  await page.route("**/api/lesson-homework/attempts", (route) => {
    if (route.request().method() === "POST" && failures === 0) {
      failures += 1;
      return route.fulfill({ status: 500, json: { error: "Down." } });
    }
    return route.fallback();
  });
  await x.field(id.open).fill(typed.open);
  await x.button(id.open, "Save").click();
  await x.status(id.open, "failed");
  assert.equal(
    await x.card(id.open).locator(".hw-error").innerText(),
    "Your answer was not saved. Try again.",
  );
  assert.equal(
    await x.field(id.open).inputValue(),
    typed.open,
    "a failed save keeps the text",
  );
  await x.button(id.open, "Save").click();
  await x.status(id.open, "saved");
  assert.equal(await x.field(id.open).inputValue(), typed.open);
  assert.equal(await x.chip(id.open).count(), 0);
  await page.unroute("**/api/lesson-homework/attempts");
  pass(
    "open: a POST failing with 500 shows failed and keeps the text; the retry is Saved",
  );

  // Save all: the rest, across groups, in batches of only the changed ones.
  await x.field(id.when).fill(typed.when);
  await x
    .card(id.milk)
    .getByRole("radiogroup", { name: "Your answer to חלב" })
    .getByRole("radio", { name: "b", exact: true })
    .check();
  await x.field(id.free).fill(typed.free);
  await x
    .card(id.task)
    .getByRole("checkbox", { name: `Done: ${itemById.get(id.task).prompt}` })
    .check();
  await x
    .card(id.task)
    .getByRole("textbox", {
      name: `Note (optional): ${itemById.get(id.task).prompt}`,
    })
    .fill(typed.note);
  const dirty = [id.when, id.milk, id.free, id.task];
  for (const item of dirty) await x.status(item, "unsaved");
  assert.match(await x.saveAll.textContent(), /^Save all, unsaved changes$/u);
  const beforeAll = posts().length;
  await x.saveAll.click();
  for (const item of dirty) await x.status(item, finalStatus[item]);
  const allPosts = posts().slice(beforeAll);
  assert.ok(allPosts.length >= 1);
  assert.ok(
    allPosts.every(
      (post) => post.path === "/api/lesson-homework/attempts/batch",
    ),
  );
  assert.deepEqual(
    allPosts
      .flatMap((post) => post.body.attempts.map((entry) => entry.itemId))
      .sort(),
    [...dirty].sort(),
  );
  assert.equal(await x.saveAll.textContent(), "Save all");
  assert.equal(await x.saveAll.locator(".hw-dot").count(), 0);
  await expectFocus(page, "Save all");
  for (const item of [id.free, id.task]) {
    assert.equal(
      await x.chip(item).count(),
      0,
      `${item} shows no verdict chip`,
    );
    assert.equal(await x.card(item).locator(".hw-saved").innerText(), "Saved");
  }
  pass(
    "Save all: one POST /attempts/batch with only the 4 changed items across 4 groups; free write and task are Saved with no verdict chip; the dot goes and focus stays on Save all",
  );

  assert.deepEqual(
    await statuses(x),
    finalStatus,
    "every card ends as planned",
  );
}

/** What each card shows: field values, chosen radios, placed tokens and lines, the task. */
async function prefills(x) {
  const values = {};
  for (const [name, item] of Object.entries({
    phrase: id.phrase,
    sentence: id.sentence,
    word: id.word,
    short: id.short,
    unkeyed: id.unkeyed,
    plural: id.plural,
    negation: id.negation,
    definite: id.definite,
    error: id.error,
    read: id.read,
    when: id.when,
    open: id.open,
    free: id.free,
  }))
    values[name] = await x.field(item).inputValue();
  return {
    values,
    blanks: await x
      .card(id.blanks)
      .locator("[data-blank]")
      .evaluateAll((all) => all.map((blank) => blank.value)),
    choice: await x.card(id.choice).locator("input:checked + span").innerText(),
    bread: await x.card(id.bread).locator("input:checked + span").innerText(),
    milk: await x.card(id.milk).locator("input:checked + span").innerText(),
    words: await placedTexts(x, id.words, "Your sentence"),
    dialogue: await placedTexts(x, id.dialogue, "Your dialogue"),
    done: await x.card(id.task).getByRole("checkbox").isChecked(),
    note: await x.card(id.task).locator("textarea").inputValue(),
  };
}

const expectedPrefill = {
  values: Object.fromEntries(
    Object.entries(typed).filter(([name]) => name !== "note"),
  ),
  blanks: ["mănâncă", "bea"],
  choice: "cumpără",
  bread: "a",
  milk: "b",
  words: ["pâinea", "este", "caldă"],
  dialogue: ["— Bună ziua! Ce doriți?", "— Un corn, vă rog."],
  done: true,
  note: typed.note,
};

/** After a reload the plan shows every answer and verdict again, here and in the matched lesson. */
async function reload(s, width) {
  const { page } = s;
  await page.reload();
  await s.toggle(plan09.title).click();
  const x = exercises(s.entry(plan09.title));
  for (const [item, status] of Object.entries(finalStatus))
    await x.status(item, status);
  assert.deepEqual(await statuses(x), finalStatus);
  assert.deepEqual(await prefills(x), expectedPrefill);
  assert.equal(
    await x.group("citeste").locator("details.hw-passage").getAttribute("open"),
    null,
    "the folded passage stays folded",
  );
  assert.equal(
    await x.saveAll.getAttribute("aria-disabled"),
    "true",
    "nothing is unsaved after a reload",
  );
  pass(
    "reload: every card is prefilled (fields, blanks, radios, placed words and lines, task and note) with the same verdicts; the folded passage stays folded",
  );
  if (width === 390) {
    await shoot(page, "buna-v2-390-reload.png", [
      x.group("completeaza"),
      x.group("raspunde"),
    ]);
  }

  await s.lessons.getByRole("button", { name: matchedLesson }).click();
  const inLesson = exercises(s.section);
  await inLesson.plan.waitFor();
  for (const [item, status] of Object.entries(finalStatus))
    await inLesson.status(item, status);
  assert.deepEqual(await statuses(inLesson), finalStatus);
  pass(
    `the matched lesson "${matchedLesson}" renders plan 09 as exercises with the same verdicts`,
  );
}

/** The teacher reads the same cards, disabled, with Show answer as the one action. */
async function teacher(width, viewport) {
  const s = await open("teacher", viewport);
  const { page } = s;
  await s.toggle(plan09.title).click();
  const x = exercises(s.entry(plan09.title));
  await x.plan
    .locator(".hw-plan-bar > p[role=status]", {
      hasText: "Snir’s answers, read-only.",
    })
    .waitFor();
  for (const [item, status] of Object.entries(finalStatus))
    await x.status(item, status);
  assert.deepEqual(await statuses(x), finalStatus);
  assert.equal(
    await x.plan.locator("fieldset.hw-fields:disabled").count(),
    items.length,
    "every card's fields are disabled",
  );
  assert.equal(
    await x.plan
      .getByRole("button", {
        name: /^(?:Check|Save|Mark correct|Undo|Save group|Save all)\b/u,
      })
      .count(),
    0,
    "no action that changes an answer",
  );
  assert.equal(
    await x.plan.getByRole("group", { name: "Romanian letters" }).count(),
    0,
  );
  assert.deepEqual(await prefills(x), expectedPrefill);
  const show = x.button(id.sentence, "Show answer");
  await show.click();
  assert.match(
    await x.card(id.sentence).locator("p.hw-book").innerText(),
    /Pâinea este caldă\./u,
  );
  pass(
    'teacher: "Snir’s answers, read-only.", every fieldset disabled, no Check/Save/Mark/Undo/Save group/Save all, Snir\'s answers and verdicts shown, Show answer works',
  );
  await scan(page, "teacher");
  await s.lessons.getByRole("button", { name: matchedLesson }).click();
  const inLesson = exercises(s.section);
  for (const [item, status] of Object.entries(finalStatus))
    await inLesson.status(item, status);
  await s.context.close();
}

async function run(width, height) {
  const viewport = { width, height };
  const server = await boot();
  try {
    const video = width === 390;
    const s = await open("student", viewport, { video });
    const x = await structure(s);
    await scan(s.page, "plan-empty");
    await shoot(
      s.page,
      `buna-v2-${width}-plan.png`,
      [s.toggle(plan09.title)],
      height,
    );
    await answer(s, x, width);
    await reload(s, width);
    const recording = s.page.video();
    await s.context.close();
    if (recording) {
      const target = join(output, "buna-v2-390-flow.webm");
      await rename(await recording.path(), target);
      if (s.recordingDir)
        await rm(s.recordingDir, { recursive: true, force: true });
      captured.push(target);
    }
    await teacher(width, viewport);
    passed.push(`— all of the above at ${width}px`);
  } finally {
    await stop(server);
  }
}

try {
  await run(390, 844);
  await run(1280, 900);
  axe.report();
  console.log(
    `Assertions passed:\n${passed.map((line) => `  ${line}`).join("\n")}`,
  );
  console.log(
    `Homework exercises verified. ${blocked.length} request(s) leaving the origin were aborted. Captures:\n${captured.join("\n")}`,
  );
} finally {
  axe.print();
  await browser.close();
}
