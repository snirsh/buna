import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import fixture from "../server/lesson-homework.fixture.json" with { type: "json" };
import example from "./lesson-homework-keys.example.json" with { type: "json" };

// The homework cards, on a disposable preview with the invented fixture plans
// and keys, on invented plan 05. As the student, on a phone and on video: fill
// a one-blank and a two-blank card, change a given sentence and write free
// text, then Save homework sends one request with only those four answers
// and shows each result. Saving again sends nothing, and a reload shows every
// answer in its card. A card's own Save sends that card alone, from the
// keyboard too. A failed save keeps the text and a retry saves it; text typed
// while a save is out stays unsaved. The same cards save inside the lesson
// that plan 05 matches. The teacher reads Snir's answers on cards with no
// fields, and her own save writes nothing. Then the three-way check: a
// correct answer in other case and accents stays in its field in green, a
// two-word blank typed key by key keeps its space and checks correct, an
// almost and a wrong answer show the book answer, Mark as correct turns the
// wrong one into Marked correct, and a reload shows all four, filled in; the
// teacher reads Marked correct with nothing to press. No field anywhere has a
// "Try again" placeholder. No text, field or live line ever shows a raw U+001E
// or U+001F: a free answer holding one is refused, fill answers with a value
// too many, saved through the API and one marked correct, read " / " in their
// text fields, and either one pasted into a field becomes a space. Every
// catalog and answers response is read: none holds a book answer for an item
// Snir has not answered. An edit made while Mark as correct is out stays in
// its field, and Check waits for the mark. A one-blank answer saved as the
// whole sentence shows it once, the word in its blank. Needs
// a build (`npm run verify:homework-cards` builds). Screenshots and the video
// go to HOMEWORK_CARDS_OUTPUT, by default artifacts/after next to the
// repository, never into it. It runs Playwright's Chromium, or the browser at
// CHROME_EXECUTABLE.
const origin = "http://localhost:3188";
const output =
  process.env.HOMEWORK_CARDS_OUTPUT ??
  fileURLToPath(new URL("../../artifacts/after/", import.meta.url));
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
const desk = { width: 1280, height: 900 };
const axe = axeGate();
const captured = [];
const blocked = [];

const plan = fixture.plans.find((entry) => entry.planKey === "05");
const idOf = (body) => fixture.items.find((item) => item.body === body).id;
const keyOf = (id) => example.keys.find((key) => key.itemId === id)?.answers;
/** The spec's separator between blank values, U+001F. */
const blanks = (...values) => values.join("\u001f");
const items = {
  oneBlank: idOf("Zuzu ___ din autobuz."),
  twoBlanks: idOf("Zuzu ___ un bilet și ___ la fereastră."),
  driver: idOf("Șoferul are o pălărie ___ și o geantă ___."),
  plural: idOf("Rewrite in the plural: Pisica urcă în autobuz."),
  negative: idOf("שנו לשלילה: Zuzu stă lângă ușă."),
  translate: idOf("Tradu în română: האוטובוס כחול."),
  story: idOf("Scrie două propoziții despre drumul lui Zuzu cu autobuzul."),
  market: idOf("Mâine Zuzu merge ___ cu Pisica."),
};
const body = (which) =>
  fixture.items.find((item) => item.id === items[which]).body;
/** Text only each card holds, in its body or its saved result. */
const cardText = {
  oneBlank: "din autobuz.",
  twoBlanks: "la fereastră.",
  driver: "Șoferul are",
  plural: "Rewrite in the plural",
  negative: "שנו לשלילה",
  translate: "Tradu în română",
  story: "Scrie două propoziții",
  market: "Mâine Zuzu merge",
};
const lessonTitle = "Lesson 5 · fixture practice";
const story = "Zuzu stă la geam. Autobuzul merge încet.";
const allAccepted = example.keys.flatMap((key) => key.answers);
/** Items Snir's saves have recorded so far; the teacher's writes add none. */
const attempted = new Set();
const responses = [];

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

const catalogPath = "/api/lesson-homework";
const answersPath = "/api/lesson-homework/attempts";
const batchPath = "/api/lesson-homework/attempts/batch";
const markPath = "/api/lesson-homework/attempts/mark-correct";

/**
 * Keeps every homework response with the items allowed to carry book answers
 * when it arrived, and every batch request, in order.
 */
function watch(page, as) {
  const batches = [];
  const gets = { catalog: 0, answers: 0 };
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === batchPath && request.method() === "POST")
      batches.push(request.postDataJSON());
    if (request.method() !== "GET") return;
    if (pathname === catalogPath) gets.catalog += 1;
    if (pathname === answersPath) gets.answers += 1;
  });
  page.on("response", (response) => {
    const request = response.request();
    const { pathname } = new URL(response.url());
    if (![catalogPath, answersPath, batchPath, markPath].includes(pathname))
      return;
    const sent =
      request.method() !== "POST"
        ? []
        : pathname === batchPath
          ? request.postDataJSON().attempts.map((entry) => entry.itemId)
          : pathname === answersPath
            ? [request.postDataJSON().itemId]
            : [];
    if (as === "student" && response.status() === 200)
      for (const id of sent) attempted.add(id);
    const allowed = new Set(attempted);
    const entry = { as, pathname, status: response.status(), allowed };
    responses.push(
      response.text().then(
        (text) => ({ ...entry, text }),
        (error) => ({ ...entry, unread: error.message }),
      ),
    );
  });
  return { batches, gets };
}

/**
 * No catalog response holds a book answer; an answers or batch response holds
 * book answers only for items Snir had answered, and exactly their keys.
 */
async function assertResponsesQuiet() {
  const seen = await Promise.all(responses);
  assert.deepEqual(
    seen.filter((entry) => entry.unread),
    [],
    "every homework response was read",
  );
  const catalogs = seen.filter((entry) => entry.pathname === catalogPath);
  assert.ok(catalogs.length > 0, "the catalog loaded");
  for (const { text } of catalogs) {
    assert.doesNotMatch(text, /"(?:answers|accepted)"/u);
    for (const answer of allAccepted)
      assert.ok(!text.includes(answer), `the catalog holds ${answer}`);
  }
  const answers = seen.filter(
    (entry) => entry.pathname !== catalogPath && entry.status === 200,
  );
  assert.ok(answers.length > 0, "answers responses arrived");
  for (const { pathname, text, allowed, as } of answers) {
    const body = JSON.parse(text);
    for (const attempt of body.attempts ?? [body.attempt].filter(Boolean)) {
      if (!("accepted" in attempt)) continue;
      assert.ok(
        allowed.has(attempt.itemId),
        `${as} ${pathname} holds the key of ${attempt.itemId}`,
      );
      assert.deepEqual(attempt.accepted, keyOf(attempt.itemId));
    }
    for (const key of example.keys.filter((key) => !allowed.has(key.itemId)))
      for (const answer of key.answers)
        assert.ok(!text.includes(answer), `${as} ${pathname} holds ${answer}`);
  }
  console.log(
    `Read ${catalogs.length} catalog and ${answers.length} answers responses; ${attempted.size} items answered.`,
  );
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
  const traffic = watch(page, as);
  await page.goto(
    origin + (as === "student" ? "/preview/student" : "/preview/start"),
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return { context, page, traffic, ...screen(page) };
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

/** One card's controls and saved result, inside `scope`. */
function card(scope, which) {
  const root = scope
    .locator(".lesson-plan-item")
    .filter({ hasText: cardText[which] });
  return {
    root,
    blank: (at, of) =>
      root.getByRole("textbox", { name: `Blank ${at} of ${of}`, exact: true }),
    answer: root.getByRole("textbox", { name: "Your answer", exact: true }),
    changed: root.getByRole("textbox", {
      name: "Your changed sentence",
      exact: true,
    }),
    check: root.getByRole("button", { name: "Check", exact: true }),
    mark: root.getByRole("button", { name: "Mark as correct", exact: true }),
    save: root.getByRole("button", { name: "Save", exact: true }),
    reset: root.getByRole("button", {
      name: "Reset to the original",
      exact: true,
    }),
    status: (label) =>
      root.locator(".status").filter({ hasText: new RegExp(`^${label}$`) }),
    note: root.locator(".lesson-plan-note"),
    live: root.locator("[aria-live=polite]"),
  };
}

/** A plan's Save homework button and its status line, inside `scope`. */
function planSave(scope) {
  const row = scope.locator(".lesson-plan-save");
  return {
    button: row.getByRole("button", { name: "Save homework", exact: true }),
    status: row.getByRole("status"),
  };
}

async function statusIs(locator, text) {
  await locator.filter({ hasText: text }).waitFor();
  assert.equal((await locator.textContent())?.trim(), text);
}

/** Whether leaving the page now would ask first. */
const guarded = (page) =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });

const focused = (locator) =>
  locator.evaluate((element) => element === document.activeElement);

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

/**
 * The page's text, every field's value and every live and status line hold no
 * U+001E (the marked-correct prefix) or U+001F (the blank separator).
 */
async function assertNoSeparators(page, where) {
  const leaks = await page.evaluate(() => {
    const card = (element) =>
      element.closest(".lesson-plan-item")?.querySelector(".lesson-plan-text")
        ?.textContent;
    return [
      ...document.body.innerText.split("\n").map((line) => ["text", line]),
      ...[...document.querySelectorAll("input, textarea")].map((field) => [
        `${field.getAttribute("aria-label") ?? field.closest("label")?.firstChild?.textContent} in ${card(field)}`,
        field.value,
      ]),
      ...[...document.querySelectorAll("[aria-live], [role=status]")].map(
        (line) => [
          `${line.getAttribute("role") ?? "aria-live"} in ${card(line)}`,
          line.textContent,
        ],
      ),
    ]
      .filter(([, text]) => text.includes("\u001e") || text.includes("\u001f"))
      .map(([place, text]) => `${place}: ${JSON.stringify(text)}`);
  });
  assert.deepEqual(leaks, [], `${where}: U+001E or U+001F shown raw`);
}

/** Each width: no raw separators, no sideways scroll, 44px card controls, a screenshot, an axe scan. */
async function capture(page, name, restore = desk) {
  await assertNoSeparators(page, name);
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
    assert.deepEqual(small, [], `${name} ${device}: card controls under 44px`);
    assert.deepEqual(
      await retryPlaceholders(page),
      [],
      `${name} ${device}: a field says Try again`,
    );
    const path = join(output, `homework-cards-${name}-${device}.png`);
    await page.screenshot({ path, fullPage: true, animations: "disabled" });
    captured.push(path);
    await axe.scan(page, name, device);
  }
  await page.setViewportSize(restore);
  await settle(page);
}

/** Fields whose placeholder reads as a wrong answer. */
const retryPlaceholders = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[placeholder]")]
      .filter((field) => /try again/iu.test(field.getAttribute("placeholder")))
      .map((field) => field.outerHTML.slice(0, 80)),
  );

/** Whether a field shows the green of a correct answer. */
const green = (field) =>
  field.evaluate((element) => {
    const style = getComputedStyle(element);
    return (
      style.borderTopColor === "rgb(40, 98, 76)" &&
      style.backgroundColor === "rgb(230, 240, 233)"
    );
  });

/** Every field is tagged with a direction and a language. */
async function assertTagged(scope) {
  const fields = scope.locator(".lesson-plan-item :is(input, textarea)");
  const count = await fields.count();
  assert.ok(count > 0);
  for (let at = 0; at < count; at += 1) {
    assert.equal(await fields.nth(at).getAttribute("dir"), "auto");
    assert.match(
      (await fields.nth(at).getAttribute("lang")) ?? "",
      /^(?:ro|he)$/u,
    );
  }
}

/**
 * Plan 05 on a phone, on video: four cards answered and saved in one request,
 * nothing sent the second time, everything back after a reload, then one
 * card at a time from the keyboard.
 */
async function walkthrough() {
  const { context, page, traffic, ...s } = await open("student", {
    video: true,
  });
  const pause = () => page.waitForTimeout(600);
  await s.toggle.scrollIntoViewIfNeeded();
  await pause();
  await s.toggle.click();
  const oneBlank = card(s.entry, "oneBlank");
  const twoBlanks = card(s.entry, "twoBlanks");
  const plural = card(s.entry, "plural");
  const negative = card(s.entry, "negative");
  const translate = card(s.entry, "translate");
  const storyCard = card(s.entry, "story");
  const save = planSave(s.entry);
  await oneBlank.blank(1, 1).waitFor();
  assert.equal(await s.entry.locator(".lesson-plan-item").count(), 8);
  assert.equal(
    await s.entry.getByRole("heading", { level: 4 }).count(),
    3,
    "group labels stay headings, not cards",
  );
  await assertTagged(s.entry);
  assert.equal(await negative.changed.inputValue(), "Zuzu stă lângă ușă.");
  assert.equal(await negative.changed.getAttribute("lang"), "ro");
  assert.equal(
    await negative.root
      .getByText(body("negative"), { exact: true })
      .getAttribute("lang"),
    "he",
  );
  const described = await oneBlank.blank(1, 1).getAttribute("aria-describedby");
  assert.match(
    await page.locator(`[id="${described}"]`).textContent(),
    /^Zuzu .*din autobuz\.$/u,
    "a blank is described by its sentence",
  );
  assert.equal(await save.status.textContent(), "");

  await oneBlank.blank(1, 1).scrollIntoViewIfNeeded();
  await oneBlank.blank(1, 1).pressSequentially("coboară", { delay: 40 });
  await twoBlanks.blank(1, 2).pressSequentially("ia", { delay: 40 });
  await twoBlanks.blank(2, 2).pressSequentially("doarme", { delay: 40 });
  await pause();
  await plural.changed.scrollIntoViewIfNeeded();
  await plural.changed.fill("");
  await plural.changed.pressSequentially("Pisicile urcă în autobuz.", {
    delay: 30,
  });
  await pause();
  await storyCard.answer.scrollIntoViewIfNeeded();
  await storyCard.answer.pressSequentially(story, { delay: 20 });
  await pause();
  for (const changed of [oneBlank, twoBlanks, plural, storyCard])
    assert.equal(await changed.note.textContent(), "Not saved yet");
  assert.equal(await translate.note.count(), 0);
  await statusIs(save.status, "4 answers not saved yet.");
  assert.equal(await guarded(page), true, "leaving asks while text is unsaved");
  assert.deepEqual(traffic.batches, [], "typing sends nothing");
  await axe.scan(page, "student-unsaved", "mobile");

  await save.button.scrollIntoViewIfNeeded();
  await save.button.click();
  await statusIs(
    save.status,
    "Saved 4 answers: 2 correct, 1 not correct, 1 unchecked.",
  );
  assert.equal(await focused(save.button), true, "focus stays on the button");
  assert.deepEqual(traffic.batches, [
    {
      attempts: [
        { itemId: items.oneBlank, answer: "coboară" },
        { itemId: items.twoBlanks, answer: blanks("ia", "doarme") },
        { itemId: items.plural, answer: "Pisicile urcă în autobuz." },
        { itemId: items.story, answer: story },
      ],
    },
  ]);
  await oneBlank.status("Correct").waitFor();
  await twoBlanks.status("Not correct").waitFor();
  for (const answer of keyOf(items.twoBlanks))
    assert.ok((await twoBlanks.root.textContent()).includes(answer));
  assert.match(
    await twoBlanks.root.textContent(),
    /Your answer:\s*Zuzu ia un bilet și doarme la fereastră\./u,
  );
  await plural.status("Correct").waitFor();
  await storyCard.status("Unchecked").waitFor();
  assert.match(await storyCard.root.textContent(), /No book answer/u);
  assert.equal(await s.entry.locator(".lesson-plan-note").count(), 0);
  assert.equal(await guarded(page), false, "a clean page leaves freely");
  await assertNoSeparators(page, "student-saved");
  await pause();

  await save.button.click();
  await statusIs(save.status, "Nothing new to save.");
  assert.equal(traffic.batches.length, 1, "nothing new sends nothing");
  await translate.check.click();
  await translate.note.filter({ hasText: "Type an answer first." }).waitFor();
  assert.equal(await translate.live.textContent(), "Type an answer first.");
  await plural.check.click();
  await plural.note
    .filter({ hasText: "This answer is already saved." })
    .waitFor();
  assert.equal(traffic.batches.length, 1, "a refused card sends nothing");
  await pause();

  traffic.gets.catalog = 0;
  traffic.gets.answers = 0;
  await page.reload();
  await s.toggle.click();
  await oneBlank.status("Correct").waitFor();
  assert.deepEqual(traffic.gets, { catalog: 1, answers: 1 });
  assert.equal(await oneBlank.blank(1, 1).inputValue(), "coboară");
  assert.equal(await twoBlanks.blank(1, 2).inputValue(), "ia");
  assert.equal(await twoBlanks.blank(2, 2).inputValue(), "doarme");
  await twoBlanks.status("Not correct").waitFor();
  assert.equal(await plural.changed.inputValue(), "Pisicile urcă în autobuz.");
  await plural.status("Correct").waitFor();
  assert.equal(await storyCard.answer.inputValue(), story);
  await storyCard.status("Unchecked").waitFor();
  assert.equal(await translate.answer.inputValue(), "");
  assert.equal(await negative.changed.inputValue(), "Zuzu stă lângă ușă.");
  assert.equal(await save.status.textContent(), "");
  await assertNoSeparators(page, "student-after-reload");
  await s.toggle.scrollIntoViewIfNeeded();
  await pause();
  const path = join(
    output,
    "homework-cards-student-plan05-after-reload-390.png",
  );
  await page.evaluate(() => document.fonts.ready);
  await s.entry.screenshot({ path, animations: "disabled" });
  captured.push(path);
  await axe.scan(page, "student-after-reload", "mobile");

  // Reset gives the original sentence back as an edit.
  await plural.reset.click();
  assert.equal(await plural.changed.inputValue(), "Pisica urcă în autobuz.");
  assert.equal(await plural.note.textContent(), "Not saved yet");
  await plural.changed.fill("Pisicile urcă în autobuz.");
  assert.equal(await plural.note.count(), 0);

  // From the keyboard: Tab between blanks, Enter saves that card alone.
  const driver = card(s.entry, "driver");
  await driver.blank(1, 2).scrollIntoViewIfNeeded();
  await driver.blank(1, 2).focus();
  await page.keyboard.type("galbenă", { delay: 40 });
  await page.keyboard.press("Tab");
  assert.equal(await focused(driver.blank(2, 2)), true, "Tab reaches blank 2");
  await page.keyboard.type("mare", { delay: 40 });
  await pause();
  await page.keyboard.press("Enter");
  await driver.status("Unchecked").waitFor();
  assert.deepEqual(traffic.batches.at(-1), {
    attempts: [{ itemId: items.driver, answer: blanks("galbenă", "mare") }],
  });
  await statusIs(driver.live, "Saved, no book answer.");
  assert.equal(await focused(driver.blank(2, 2)), true, "focus stays put");
  await page.keyboard.press("Tab");
  assert.equal(await focused(driver.save), true, "Tab reaches the card's Save");
  await pause();

  // Enter in a text field is a new line; the card's Save sends it.
  const sent = traffic.batches.length;
  await negative.changed.scrollIntoViewIfNeeded();
  await negative.changed.fill("Zuzu nu stă lângă ușă.");
  await negative.changed.press("End");
  await negative.changed.press("Enter");
  assert.equal(await negative.changed.inputValue(), "Zuzu nu stă lângă ușă.\n");
  assert.equal(
    traffic.batches.length,
    sent,
    "Enter in a text field sends nothing",
  );
  await negative.save.click();
  await negative.status("Unchecked").waitFor();
  assert.deepEqual(traffic.batches.at(-1), {
    attempts: [{ itemId: items.negative, answer: "Zuzu nu stă lângă ușă." }],
  });
  assert.equal(await negative.changed.inputValue(), "Zuzu nu stă lângă ușă.");
  await pause();
  await pause();
  assert.equal(await guarded(page), false);

  const video = page.video();
  await context.close();
  const target = join(output, "homework-cards-walkthrough.webm");
  await rename(await video.path(), target);
  captured.push(target);
}

/** Failures keep the text; a save in flight keeps what is typed meanwhile. */
async function edges() {
  const { context, page, traffic, ...s } = await open("student", {
    viewport: desk,
  });
  await s.toggle.click();
  const storyCard = card(s.entry, "story");
  const twoBlanks = card(s.entry, "twoBlanks");
  const save = planSave(s.entry);
  await storyCard.status("Unchecked").waitFor();

  const later = "Zuzu stă la geam. Autobuzul merge repede.";
  await page.route(`**${batchPath}`, (route) =>
    route.fulfill({ status: 500, json: { error: "Down." } }),
  );
  await storyCard.answer.fill(later);
  await save.button.click();
  const kept = "Your answer was not saved, but your text is kept. Try again.";
  await statusIs(save.status, kept);
  await storyCard.note.filter({ hasText: kept }).waitFor();
  assert.equal(await storyCard.answer.inputValue(), later);
  assert.equal(await guarded(page), true);
  await storyCard.root.scrollIntoViewIfNeeded();
  await capture(page, "student-failed");
  await page.unroute(`**${batchPath}`);
  await save.button.click();
  await statusIs(save.status, "Saved 1 answer: 1 unchecked.");
  assert.equal(await storyCard.note.count(), 0);
  assert.match(await storyCard.root.textContent(), /merge repede/u);

  await page.route(`**${batchPath}`, (route) =>
    route.fulfill({ status: 401, json: { error: "Sign in to continue." } }),
  );
  await storyCard.answer.fill(story);
  await save.button.click();
  await statusIs(save.status, "Sign in again to save your answers.");
  assert.equal(await storyCard.answer.inputValue(), story);
  await page.unroute(`**${batchPath}`);
  await save.button.click();
  await statusIs(save.status, "Saved 1 answer: 1 unchecked.");
  // Saved again on its own card, the answer is no longer the one counted.
  await storyCard.answer.fill(later);
  await storyCard.save.click();
  await storyCard.root
    .locator(".lesson-plan-answer")
    .getByText(later, { exact: true })
    .waitFor();
  assert.equal(await save.status.textContent(), "");

  // Typed while the save is out: kept, and still unsaved afterwards.
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(`**${batchPath}`, async (route) => {
    await held;
    await route.fallback();
  });
  await twoBlanks.blank(1, 2).fill("cumpără");
  await twoBlanks.blank(2, 2).fill("stă");
  await twoBlanks.check.click();
  await twoBlanks.note.filter({ hasText: "Saving…" }).waitFor();
  assert.equal(await twoBlanks.check.getAttribute("aria-disabled"), "true");
  await statusIs(save.status, "Saving 1 answer…");
  await twoBlanks.root.scrollIntoViewIfNeeded();
  await capture(page, "student-saving");
  await twoBlanks.blank(2, 2).fill("stă jos");
  await twoBlanks.check.click({ force: true });
  release();
  await twoBlanks.status("Correct").waitFor();
  await page.unroute(`**${batchPath}`);
  assert.deepEqual(traffic.batches.at(-1), {
    attempts: [{ itemId: items.twoBlanks, answer: blanks("cumpără", "stă") }],
  });
  assert.equal(
    traffic.batches.filter((batch) =>
      batch.attempts.some((entry) => entry.itemId === items.twoBlanks),
    ).length,
    1,
    "a second press while saving sends nothing",
  );
  assert.equal(await twoBlanks.blank(2, 2).inputValue(), "stă jos");
  assert.equal(await twoBlanks.note.textContent(), "Not saved yet");
  await statusIs(save.status, "1 answer not saved yet.");
  await save.button.click();
  await statusIs(save.status, "Saved 1 answer: 1 not correct.");
  await twoBlanks.status("Not correct").waitFor();
  assert.equal(await guarded(page), false);

  await s.toggle.scrollIntoViewIfNeeded();
  await capture(page, "student-index");

  // Inside the lesson that plan 05 matches: the same cards and Save homework.
  await s.lessons.getByRole("button", { name: lessonTitle }).click();
  await s.section.waitFor();
  const inLesson = card(s.section, "translate");
  assert.equal(
    await card(s.section, "oneBlank").blank(1, 1).inputValue(),
    "coboară",
  );
  await inLesson.answer.fill("autobuzul este ALBASTRU");
  const sent = traffic.batches.length;
  await planSave(s.section).button.click();
  await statusIs(planSave(s.section).status, "Saved 1 answer: 1 correct.");
  assert.equal(traffic.batches.length, sent + 1);
  assert.deepEqual(traffic.batches.at(-1), {
    attempts: [{ itemId: items.translate, answer: "autobuzul este ALBASTRU" }],
  });
  await inLesson.status("Correct").waitFor();
  for (const answer of keyOf(items.translate))
    assert.ok((await inLesson.root.textContent()).includes(answer));
  await inLesson.root.scrollIntoViewIfNeeded();
  await capture(page, "student-lesson");

  // An answer saved as plain text before the blanks existed still shows.
  const plain = "galbenă și mare";
  const recorded = page.waitForResponse(
    (response) => new URL(response.url()).pathname === batchPath,
  );
  const legacy = await page.evaluate(
    async ({ path, itemId, answer }) => {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attempts: [{ itemId, answer }] }),
      });
      return { status: response.status, body: await response.json() };
    },
    { path: batchPath, itemId: items.driver, answer: plain },
  );
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.status, "recorded");
  await recorded;
  await Promise.all(responses);
  await page.reload();
  await s.toggle.click();
  const driver = card(s.entry, "driver");
  await driver.status("Unchecked").waitFor();
  assert.equal(await driver.answer.inputValue(), plain);
  assert.equal(await driver.root.locator("input").count(), 0);
  assert.match(
    await driver.root.textContent(),
    /Your answer:\s*galbenă și mare/u,
  );
  await driver.root
    .getByRole("button", { name: "Fill in the blanks instead", exact: true })
    .click();
  assert.equal(await driver.blank(1, 2).inputValue(), "");
  assert.equal(await driver.blank(2, 2).inputValue(), "");
  assert.equal(await guarded(page), false, "empty blanks are not unsaved");
  await context.close();
}

/** The teacher reads Snir's answers on cards with no fields and writes nothing. */
async function teacher() {
  const { context, page, traffic, ...s } = await open("teacher", {
    viewport: desk,
  });
  await s.toggle.click();
  const oneBlank = card(s.entry, "oneBlank");
  await oneBlank.status("Correct").waitFor();
  assert.match(
    await oneBlank.root.textContent(),
    /Snir’s answer:\s*Zuzu coboară din autobuz\./u,
  );
  await card(s.entry, "twoBlanks").status("Not correct").waitFor();
  assert.match(
    await card(s.entry, "twoBlanks").root.textContent(),
    /Zuzu cumpără un bilet și stă jos la fereastră\./u,
  );
  await card(s.entry, "plural").status("Correct").waitFor();
  await card(s.entry, "story").status("Unchecked").waitFor();
  const writes =
    /^(?:Check|Save|Save homework|Reset to the original|Fill in the blanks instead|Mark as correct)$/u;
  assert.equal(
    await s.index
      .locator(".lesson-plan-item input, .lesson-plan-item textarea")
      .count(),
    0,
  );
  assert.equal(await s.index.getByRole("textbox").count(), 0);
  assert.equal(await s.index.getByRole("button", { name: writes }).count(), 0);
  assert.equal(await s.index.locator("form").count(), 0);
  await capture(page, "teacher-index");

  const before = await page.evaluate(
    async (path) => (await fetch(path)).json(),
    answersPath,
  );
  const write = await page.evaluate(
    async ({ path, itemId }) => {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attempts: [{ itemId, answer: "Zuzu zboară." }],
        }),
      });
      return { status: response.status, body: await response.json() };
    },
    { path: batchPath, itemId: items.translate },
  );
  assert.deepEqual(write, { status: 200, body: { status: "teacher-skipped" } });
  const after = await page.evaluate(
    async (path) => (await fetch(path)).json(),
    answersPath,
  );
  assert.deepEqual(after, before, "the teacher's save changes no answer");
  assert.equal(traffic.batches.length, 1);

  await s.lessons.getByRole("button", { name: lessonTitle }).click();
  await card(s.section, "translate").status("Correct").waitFor();
  assert.equal(await s.section.getByRole("textbox").count(), 0);
  assert.equal(
    await s.section.getByRole("button", { name: writes }).count(),
    0,
  );
  await card(s.section, "translate").root.scrollIntoViewIfNeeded();
  await capture(page, "teacher-lesson");
  await context.close();
}

/**
 * The three-way check on plan 05, on a phone: correct in other case and
 * accents, a two-word blank typed key by key, almost, wrong, and one wrong
 * answer marked correct, each from its card; then all four after a reload,
 * and the teacher's read-only view.
 */
async function lenient() {
  const { context, page, traffic, ...s } = await open("student");
  await s.toggle.click();
  const oneBlank = card(s.entry, "oneBlank");
  const twoBlanks = card(s.entry, "twoBlanks");
  const plural = card(s.entry, "plural");
  const translate = card(s.entry, "translate");
  const market = card(s.entry, "market");
  await oneBlank.blank(1, 1).waitFor();
  const book = (which) => keyOf(items[which]).join("; ");

  await oneBlank.blank(1, 1).fill("COBOARA");
  assert.equal(
    await green(oneBlank.blank(1, 1)),
    false,
    "a draft is not green",
  );
  await oneBlank.check.click();
  await oneBlank.status("Correct").waitFor();
  await statusIs(oneBlank.live, "Correct.");
  assert.equal(await oneBlank.blank(1, 1).inputValue(), "COBOARA");
  assert.equal(await green(oneBlank.blank(1, 1)), true, "correct is green");
  assert.equal(await oneBlank.mark.count(), 0);

  await market.blank(1, 1).pressSequentially("la piață", { delay: 30 });
  assert.equal(
    await market.blank(1, 1).inputValue(),
    "la piață",
    "a blank keeps the space typed between two words",
  );
  await market.check.click();
  await market.status("Correct").waitFor();
  assert.equal(await market.blank(1, 1).inputValue(), "la piață");

  const close = "Pisicile urca in autobus.";
  await plural.changed.fill(close);
  await plural.check.click();
  await plural.status("Almost").waitFor();
  await statusIs(plural.live, `Almost. The book has: ${book("plural")}`);
  assert.match(
    await plural.status("Almost").getAttribute("class"),
    /status-yellow/u,
  );
  assert.match(
    await plural.root.textContent(),
    /Book answer:\s*Pisicile urcă în autobuz\.Close\. Check the spelling or form against the book answer\./u,
  );
  assert.equal(await plural.changed.inputValue(), close);
  assert.equal(await green(plural.changed), false);
  await plural.mark.waitFor();
  await plural.changed.fill(`${close} Da.`);
  assert.equal(await plural.mark.count(), 0, "an edit hides Mark as correct");
  await plural.changed.fill(close);
  await plural.mark.waitFor();

  await twoBlanks.blank(1, 2).fill("ia");
  await twoBlanks.blank(2, 2).fill("doarme");
  await twoBlanks.check.click();
  await twoBlanks.status("Not correct").waitFor();
  await statusIs(
    twoBlanks.live,
    `Not correct. The book has: ${book("twoBlanks")}`,
  );
  assert.doesNotMatch(
    await twoBlanks.status("Not correct").getAttribute("class"),
    /status-(?:yellow|green)/u,
  );
  for (const answer of keyOf(items.twoBlanks))
    assert.ok((await twoBlanks.root.textContent()).includes(answer));

  const wrong = "Autobuzul este verde.";
  await translate.answer.fill(wrong);
  await translate.check.click();
  await translate.status("Not correct").waitFor();
  await statusIs(
    translate.live,
    `Not correct. The book has: ${book("translate")}`,
  );
  const marking = page.waitForRequest(
    (request) => new URL(request.url()).pathname === markPath,
  );
  await translate.mark.click();
  assert.deepEqual((await marking).postDataJSON(), { itemId: items.translate });
  await translate.status("Marked correct").waitFor();
  await statusIs(translate.live, "Marked correct.");
  assert.equal(await translate.mark.count(), 0);
  assert.equal(await focused(translate.check), true, "focus moves to Check");
  assert.equal(await translate.answer.inputValue(), wrong);
  assert.equal(await green(translate.answer), true, "marked correct is green");
  for (const answer of keyOf(items.translate))
    assert.ok((await translate.root.textContent()).includes(answer));
  assert.equal(await guarded(page), false);
  await assertNoSeparators(page, "student-marked");

  await page.reload();
  await s.toggle.click();
  await oneBlank.status("Correct").waitFor();
  assert.equal(await oneBlank.blank(1, 1).inputValue(), "COBOARA");
  assert.equal(await green(oneBlank.blank(1, 1)), true);
  await market.status("Correct").waitFor();
  assert.equal(await market.blank(1, 1).inputValue(), "la piață");
  await plural.status("Almost").waitFor();
  assert.equal(await plural.changed.inputValue(), close);
  await plural.mark.waitFor();
  await twoBlanks.status("Not correct").waitFor();
  assert.equal(await twoBlanks.blank(1, 2).inputValue(), "ia");
  assert.equal(await twoBlanks.blank(2, 2).inputValue(), "doarme");
  await twoBlanks.mark.waitFor();
  await translate.status("Marked correct").waitFor();
  assert.equal(await translate.answer.inputValue(), wrong);
  assert.equal(await green(translate.answer), true);
  assert.equal(await translate.mark.count(), 0);
  assert.deepEqual(await retryPlaceholders(page), []);
  assert.equal(
    traffic.batches.length,
    5,
    "each Check sent its card alone, and Mark as correct no batch",
  );
  await s.toggle.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const path = join(output, "lenient-reload-390.png");
  await s.entry.screenshot({ path, animations: "disabled" });
  captured.push(path);
  await capture(page, "student-lenient", phone);
  await context.close();

  const teacherView = await open("teacher", { viewport: desk });
  await teacherView.toggle.click();
  const marked = card(teacherView.entry, "translate");
  await marked.status("Marked correct").waitFor();
  assert.match(
    await marked.root.textContent(),
    /Snir’s answer:\s*Autobuzul este verde\./u,
  );
  await card(teacherView.entry, "plural").status("Almost").waitFor();
  assert.equal(
    await teacherView.index
      .getByRole("button", { name: "Mark as correct" })
      .count(),
    0,
  );
  assert.equal(await teacherView.index.getByRole("textbox").count(), 0);
  await capture(teacherView.page, "teacher-lenient");
  await teacherView.context.close();
}

/**
 * Separators never show raw. Through the API as Snir: a free answer holding
 * U+001F is refused and saves nothing, while two two-blank answers with three
 * values each save, the one with a book answer then marked correct, so each
 * lands in a text field. After a reload each field reads " / " in their place
 * and counts as no edit. U+001E and U+001F pasted into a blank or a text field
 * become spaces, and save that way. The teacher reads them all.
 */
async function separators() {
  const { context, page, traffic, ...s } = await open("student", {
    viewport: desk,
  });
  const marked = page.waitForResponse(
    (response) => new URL(response.url()).pathname === markPath,
  );
  const writes = await page.evaluate(
    async (posts) => {
      const results = [];
      for (const [path, body] of posts) {
        const response = await fetch(path, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        results.push([
          response.status,
          (await response.json()).attempt?.result ?? null,
        ]);
      }
      return results;
    },
    [
      [
        answersPath,
        { itemId: items.translate, answer: "Autobuzul este\u001fverde." },
      ],
      [
        answersPath,
        { itemId: items.twoBlanks, answer: blanks("ia", "doarme", "acum") },
      ],
      [
        answersPath,
        { itemId: items.driver, answer: blanks("galbenă", "mare", "nouă") },
      ],
      [markPath, { itemId: items.twoBlanks }],
    ],
  );
  assert.deepEqual(writes, [
    [400, null],
    [200, "wrong"],
    [200, "unchecked"],
    [200, "marked"],
  ]);
  await marked;
  await Promise.all(responses);
  await page.reload();
  await s.toggle.click();
  const translate = card(s.entry, "translate");
  const twoBlanks = card(s.entry, "twoBlanks");
  const driver = card(s.entry, "driver");
  const save = planSave(s.entry);
  await twoBlanks.status("Marked correct").waitFor();
  await driver.status("Unchecked").waitFor();
  await assertNoSeparators(page, "student-seeded");
  await translate.status("Marked correct").waitFor();
  assert.equal(
    await translate.answer.inputValue(),
    "Autobuzul este verde.",
    "the refused answer saved nothing",
  );
  assert.equal(await twoBlanks.answer.inputValue(), "ia / doarme / acum");
  assert.equal(await driver.answer.inputValue(), "galbenă / mare / nouă");
  assert.equal(await guarded(page), false, "a shown separator is no edit");
  await save.button.click();
  await statusIs(save.status, "Nothing new to save.");

  const oneBlank = card(s.entry, "oneBlank");
  const storyCard = card(s.entry, "story");
  await oneBlank.blank(1, 1).fill("coboară\u001eacum");
  await storyCard.answer.fill("Zuzu merge.\u001fAcasă.\u001eGata.");
  await assertNoSeparators(page, "student-pasted");
  assert.equal(await oneBlank.blank(1, 1).inputValue(), "coboară acum");
  assert.equal(await storyCard.answer.inputValue(), "Zuzu merge. Acasă. Gata.");
  await save.button.click();
  await statusIs(save.status, "Saved 2 answers: 1 not correct, 1 unchecked.");
  assert.deepEqual(traffic.batches.at(-1), {
    attempts: [
      { itemId: items.oneBlank, answer: "coboară acum" },
      { itemId: items.story, answer: "Zuzu merge. Acasă. Gata." },
    ],
  });
  await capture(page, "student-separators");
  await context.close();

  const teacherView = await open("teacher", { viewport: desk });
  await teacherView.toggle.click();
  const markedCard = card(teacherView.entry, "twoBlanks");
  await markedCard.status("Marked correct").waitFor();
  assert.match(
    await markedCard.root.textContent(),
    /Snir’s answer:\s*ia \/ doarme \/ acum/u,
  );
  assert.match(
    await card(teacherView.entry, "driver").root.textContent(),
    /Snir’s answer:\s*galbenă \/ mare \/ nouă/u,
  );
  await capture(teacherView.page, "teacher-separators");
  await teacherView.context.close();
}

/** A request to `path` that waits until `release()`, then `then(route)`. */
async function hold(page, path, then) {
  let release = () => {};
  const held = new Promise((resolve) => (release = resolve));
  await page.route(`**${path}`, async (route) => {
    await held;
    await then(route);
  });
  return () => release();
}

/**
 * Mark as correct while Snir edits the answer: Check sends nothing until the
 * mark lands, and the edit stays in its field, unsaved, whether the mark is
 * recorded or fails.
 */
async function marking() {
  const { context, page, traffic, ...s } = await open("student", {
    viewport: desk,
  });
  await s.toggle.click();
  const plural = card(s.entry, "plural");
  await plural.status("Almost").waitFor();
  const down = (route) =>
    route.fulfill({ status: 500, json: { error: "Down." } });
  const sent = traffic.batches.length;
  const markLands = await hold(page, markPath, (route) => route.fallback());
  const saveFails = await hold(page, batchPath, down);
  await plural.mark.click();
  const edit = "Pisicile dorm în autobuz.";
  await plural.changed.fill(edit);
  await plural.check.click({ force: true });
  markLands();
  await plural.status("Marked correct").waitFor();
  saveFails();
  await settle(page);
  assert.equal(
    await plural.changed.inputValue(),
    edit,
    "the mark keeps an edit made while it was out",
  );
  assert.equal(traffic.batches.length, sent, "Check waits for the mark");
  assert.equal(await plural.note.textContent(), "Not saved yet");
  assert.equal(await guarded(page), true);
  await page.unroute(`**${markPath}`);
  await page.unroute(`**${batchPath}`);
  await plural.check.click();
  await plural.status("Not correct").waitFor();
  assert.equal(await plural.changed.inputValue(), edit);

  const markFails = await hold(page, markPath, down);
  await plural.mark.click();
  const second = "Pisicile urcă în autobuzul mare.";
  await plural.changed.fill(second);
  markFails();
  await plural.note
    .filter({ hasText: "Your answer was not marked correct. Try again." })
    .waitFor();
  assert.equal(await plural.changed.inputValue(), second);
  assert.equal(await guarded(page), true);
  await page.unroute(`**${markPath}`);
  await plural.check.click();
  await plural.root
    .locator(".lesson-plan-answer")
    .getByText(second, { exact: true })
    .waitFor();
  assert.equal(await guarded(page), false);
  await capture(page, "student-marking");
  await context.close();
}

/**
 * A one-blank answer saved through the API as the whole sentence, as before
 * the blanks existed: after a reload the card shows the sentence once with
 * the word in its blank, checked against the book answer, and the blank
 * edits and saves from there. The teacher reads the sentence once.
 */
async function legacy() {
  const sentence = "Zuzu coboară din autobuz.";
  const { context, page, traffic, ...s } = await open("student", {
    viewport: desk,
  });
  const write = await page.evaluate(
    async ([path, body]) => {
      const response = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return [response.status, (await response.json()).attempt?.result];
    },
    [answersPath, { itemId: items.oneBlank, answer: sentence }],
  );
  assert.equal(write[0], 200);
  await page.reload();
  await s.toggle.click();
  const oneBlank = card(s.entry, "oneBlank");
  await oneBlank.root.locator(".lesson-plan-answer").waitFor();
  const text = await oneBlank.root.textContent();
  assert.doesNotMatch(text, /Zuzu\s*Zuzu/u, "the sentence shows once");
  assert.match(text, /Your answer:\s*Zuzu coboară din autobuz\./u);
  assert.equal(await oneBlank.blank(1, 1).inputValue(), "coboară");
  assert.equal(write[1], "correct", "checked by the word in its blank");
  await oneBlank.status("Correct").waitFor();
  assert.equal(await guarded(page), false, "the saved sentence is no edit");
  await oneBlank.blank(1, 1).fill("coboară repede");
  await oneBlank.check.click();
  await oneBlank.root
    .locator(".lesson-plan-answer")
    .getByText("Zuzu coboară repede din autobuz.", { exact: true })
    .waitFor();
  assert.deepEqual(traffic.batches.at(-1), {
    attempts: [{ itemId: items.oneBlank, answer: "coboară repede" }],
  });
  assert.equal(await oneBlank.blank(1, 1).inputValue(), "coboară repede");
  await context.close();

  const teacherView = await open("teacher", { viewport: desk });
  await teacherView.toggle.click();
  const read = card(teacherView.entry, "oneBlank");
  await read.root.getByText(/Snir’s answer/u).waitFor();
  assert.doesNotMatch(await read.root.textContent(), /Zuzu\s*Zuzu/u);
  await teacherView.context.close();
}

let server = null;
try {
  server = await boot();
  await walkthrough();
  await edges();
  await teacher();
  await lenient();
  await separators();
  await marking();
  await legacy();
  await assertResponsesQuiet();
  await stop(server);
  server = null;
  axe.report();
  console.log(
    `Homework cards verified. ${blocked.length} request(s) leaving the origin were aborted. Captures:\n${captured.join("\n")}`,
  );
} finally {
  axe.print();
  await browser.close();
  await stop(server);
}
