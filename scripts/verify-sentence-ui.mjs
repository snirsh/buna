import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import { rateWord } from "../src/model.ts";
import data from "../server/practice-sentences.fixture.json" with { type: "json" };

// Run against a fresh `npm run preview:teacher`. Screenshots go to
// SECTIONS_OUTPUT (default .impeccable/review/); keep them out of Git.
const origin = process.env.ORIGIN ?? "http://localhost:3188";
const output = process.env.SECTIONS_OUTPUT
  ? new URL(`file://${process.env.SECTIONS_OUTPUT.replace(/\/?$/, "/")}`)
  : new URL("../.impeccable/review/", import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const modeKey = "buna-practice-mode";
const turnsKey = "buna-sentence-turns";
/** The data entry the card shows: its prompt reads before + "blank" + after. */
async function shown(page) {
  const prompt = await page.locator("#sentence-prompt").textContent();
  const entry = data.find(
    ({ ro }) => ro.replace(/\{[^{}]+\}/u, "blank") === prompt,
  );
  assert.ok(entry, `a data entry reads ${JSON.stringify(prompt)}`);
  return {
    ...entry,
    blank: /\{([^{}]+)\}/u.exec(entry.ro)[1],
    filled: entry.ro.replace(/[{}]/gu, ""),
  };
}
const sentencesOf = (key) => data.filter((entry) => entry.key === key);
/** The hint's text, `lang`, `dir` and computed direction. */
const hintOf = (locator) =>
  locator.evaluate((element) => ({
    text: element.textContent,
    lang: element.getAttribute("lang"),
    dir: element.getAttribute("dir"),
    direction: getComputedStyle(element).direction,
  }));
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jerusalem",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

async function open(options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...options,
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await context.addInitScript(() => {
    Math.random = () => 0.999999;
    const synthesis = new EventTarget();
    const speech = { calls: [] };
    synthesis.getVoices = () => [{ lang: "ro-RO", name: "Romanian" }];
    synthesis.cancel = () => {};
    synthesis.speak = (utterance) => speech.calls.push(utterance.text);
    Object.defineProperty(window, "speechSynthesis", {
      value: synthesis,
      configurable: true,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(text) {
          this.text = text;
        }
      },
      configurable: true,
    });
    window.__speechTest = speech;
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const loads = { count: 0 };
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/practice/sentences")
      loads.count++;
  });
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return { context, page, loads };
}

const axe = axeGate();
const frame = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
async function capture(page, name, element) {
  for (const [device, width, height] of [
    ["desktop", 1280, 900],
    ["mobile", 390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await frame(page);
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      true,
      `${name} ${width}: no horizontal scroll`,
    );
    const path = new URL(`${name}-${device}.jpg`, output).pathname;
    if (element)
      await page
        .locator(element)
        .screenshot({ path, animations: "disabled", quality: 90 });
    else {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path,
        fullPage: true,
        animations: "disabled",
        quality: 90,
      });
    }
    await axe.scan(page, name, String(width));
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await frame(page);
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name) =>
  page.getByRole("heading", { name, exact: true }).waitFor();
const input = (page) => page.locator("#practice-answer");
const gloss = (page) => page.locator("#sentence-gloss .sentence-hint");
const hebrewLine = (page) =>
  page.locator("#sentence-gloss .sentence-hint-hebrew");
async function onCard(page, hint) {
  await page.waitForFunction(
    (hint) =>
      document.querySelector("#sentence-gloss .sentence-hint")?.textContent ===
      hint,
    hint,
  );
}
async function answer(page, text) {
  await input(page).fill(text);
  await button(page, "Check answer").click();
}
async function afterGuard(page, key = "Enter") {
  await page.waitForTimeout(450);
  await page.keyboard.press(key);
}
const state = async (context) =>
  (await (await context.request.get(origin + "/api/state")).json()).state;
const switchLeft = async (page) =>
  (await page.locator(".practice-mode").boundingBox()).x;
async function noScrollAt(page, name, width) {
  await page.setViewportSize({ width, height: 800 });
  await frame(page);
  assert.equal(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    true,
    `${name} ${width}: no horizontal scroll`,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await frame(page);
}
/** Holds the next sentences request until `release()`; never, if not called. */
async function holdSentences(page) {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(
    "**/api/practice/sentences",
    async (route) => {
      await held;
      await route.continue().catch(() => {});
    },
    { times: 1 },
  );
  return release;
}
const footerTop = (page) =>
  page
    .locator("footer.app-footer")
    .evaluate((footer) => footer.getBoundingClientRect().top + window.scrollY);

try {
  const slow = await open();
  await slow.page.evaluate(
    (key) => localStorage.setItem(key, "sentence"),
    modeKey,
  );
  await holdSentences(slow.page);
  await slow.page.goto(origin + "/#/practice");
  const loading = slow.page.locator(".sentence-loading");
  await loading.getByText("Loading sentences…").waitFor();
  await loading
    .getByRole("button", { name: "Practise in Type mode" })
    .waitFor();
  await slow.page
    .getByRole("heading", { name: "Sentences could not load.", exact: true })
    .waitFor({ timeout: 20000 });
  await slow.page.getByText("Check your connection and try again.").waitFor();
  await button(slow.page, "Practise in Type mode").waitFor();
  await capture(slow.page, "sentence-failed");

  const shifts = {};
  for (const [device, width, height] of [
    ["desktop", 1280, 900],
    ["mobile", 390, 844],
  ]) {
    await slow.page.setViewportSize({ width, height });
    if (device === "mobile") {
      await slow.page.evaluate(() => {
        location.hash = "#/today";
      });
      await slow.page.reload();
    }
    const release = await holdSentences(slow.page);
    if (device === "desktop") await button(slow.page, "Try again").click();
    else await slow.page.goto(origin + "/#/practice");
    await loading.waitFor();
    await slow.page.evaluate(() => document.fonts.ready);
    await frame(slow.page);
    const waiting = await footerTop(slow.page);
    release();
    await slow.page.locator(".sentence-recall").waitFor();
    await frame(slow.page);
    shifts[device] = (await footerTop(slow.page)) - waiting;
    console.log(`${device}: footer ${waiting} -> ${waiting + shifts[device]}`);
  }
  for (const [device, shift] of Object.entries(shifts))
    assert.ok(
      Math.abs(shift) <= 40,
      `${device}: the footer moves ${shift}px when the round replaces the loading box`,
    );
  await slow.page.setViewportSize({ width: 1280, height: 900 });

  const loadsBefore = slow.loads.count;
  await slow.page.evaluate(() => {
    location.hash = "#/today";
  });
  await slow.page.locator(".sentence-recall").waitFor({ state: "detached" });
  await slow.page.evaluate(() => {
    window.__sawLoading = false;
    new MutationObserver(() => {
      if (document.querySelector(".sentence-loading"))
        window.__sawLoading = true;
    }).observe(document.body, { childList: true, subtree: true });
    location.hash = "#/practice";
  });
  await slow.page.locator(".sentence-recall").waitFor();
  assert.equal(
    await slow.page.evaluate(() => window.__sawLoading),
    false,
    "a return to Practice shows the round without the loading box",
  );
  assert.equal(slow.loads.count, loadsBefore, "the sentences load once a page");

  await holdSentences(slow.page);
  await slow.page.reload();
  await loading.getByRole("button", { name: "Practise in Type mode" }).click();
  await slow.page.locator(".written-recall:not(.sentence-recall)").waitFor();
  assert.equal(
    await slow.page.evaluate((key) => localStorage.getItem(key), modeKey),
    "type",
  );
  await slow.context.close();

  const { context, page, loads } = await open();
  const before = await state(context);

  // A stored mode this version does not know opens Type.
  await page.goto(origin + "/#/practice");
  await input(page).waitFor();
  await page.evaluate((key) => localStorage.setItem(key, "cloze"), modeKey);
  await page.reload();
  await page.locator(".written-recall").waitFor();
  assert.equal(await page.locator(".sentence-recall").count(), 0);
  assert.equal(
    await button(page, "Type").getAttribute("aria-pressed"),
    "true",
    "an unknown stored mode falls back to Type",
  );
  assert.deepEqual(
    await page
      .locator(".practice-mode button")
      .evaluateAll((buttons) => buttons.map((item) => item.textContent)),
    ["Type", "Flip", "Sentence"],
  );
  const direction = page.locator(".review-toolbar-actions > .text-link");
  assert.equal(await direction.count(), 1, "Type shows the direction link");
  const typeLeft = await switchLeft(page);
  await capture(page, "mode-control", ".review-toolbar");
  assert.equal(loads.count, 0, "no sentence request before Sentence is chosen");

  await button(page, "Sentence").click();
  await page.locator(".sentence-recall").waitFor();
  assert.equal(loads.count, 1, "choosing Sentence loads the sentences once");
  assert.equal(
    await page.evaluate((key) => localStorage.getItem(key), modeKey),
    "sentence",
  );
  assert.equal(await direction.count(), 0, "no direction link in Sentence");
  await page
    .locator(".practice-direction-note", { hasText: "Answer in Romanian" })
    .waitFor();
  assert.ok(
    Math.abs((await switchLeft(page)) - typeLeft) < 0.5,
    "the mode switch does not move between modes at 1280",
  );

  // The choice survives a reload, which loads the sentences on mount.
  await page.reload();
  await onCard(page, "mother");
  assert.equal(loads.count, 2);
  await page.getByText("Practice 7 words", { exact: true }).waitFor();
  await page
    .getByText("sentences for 13 of 14 words", { exact: false })
    .first()
    .waitFor();
  const prompt = page.locator("#sentence-prompt");
  assert.equal(await prompt.getAttribute("lang"), "ro");
  const front = await page.locator(".sentence-recall").innerText();
  const mother = await shown(page);
  assert.equal(
    mother.ro,
    sentencesOf("mamă")[0].ro,
    "a new device starts at the word's first sentence",
  );
  assert.ok(!front.includes(mother.blank), "the front hides the answer");
  assert.deepEqual(
    await hintOf(gloss(page)),
    { text: "mother", lang: "en", dir: "ltr", direction: "ltr" },
    "the hint is the English gloss",
  );
  assert.equal(
    await page.locator('#sentence-gloss [lang="he"]').count(),
    0,
    "no Hebrew in the hint of a word with an English meaning",
  );
  assert.equal(
    await page.locator(".sentence-recall .romanian-speech").count(),
    0,
    "no Listen on the front",
  );
  assert.equal(
    await input(page).getAttribute("aria-describedby"),
    "sentence-prompt sentence-gloss",
  );
  assert.equal(await page.locator(".accent-keys button").count(), 5);
  await capture(page, "sentence-front");
  await noScrollAt(page, "sentence-front", 320);

  // A refused check shows the server's message and keeps the answer.
  await page.route("**/api/practice/check", (route) =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        error: "This sentence changed. Reload practice before checking it.",
      }),
    }),
  );
  await answer(page, "mamă");
  await page
    .locator(".form-error", {
      hasText: "This sentence changed. Reload practice before checking it.",
    })
    .waitFor();
  assert.equal(await input(page).inputValue(), "mamă");
  await page.unroute("**/api/practice/check");

  // mamă: a miss, then the accent key completes it on the second try.
  // A missing accent alone is correct; verify-forgiving-ui.mjs covers it.
  await answer(page, "xyz");
  await page
    .locator(".retry-message", { hasText: "Not quite. Give it one more try." })
    .waitFor();
  assert.equal(await input(page).inputValue(), "xyz");
  assert.equal(
    await input(page).getAttribute("aria-describedby"),
    "sentence-prompt sentence-gloss practice-retry",
  );
  await capture(page, "sentence-almost");
  await input(page).fill("mama");
  await input(page).evaluate((field) => field.setSelectionRange(3, 4));
  await button(page, "Insert ă").click();
  assert.equal(
    await input(page).inputValue(),
    "mamă",
    "ă replaces the selection",
  );
  await button(page, "Check answer").click();
  await heading(page, "Correct on the second try");
  await afterGuard(page);

  // pisică: right first time; Listen speaks the whole sentence.
  await onCard(page, "cat");
  const cat = await shown(page);
  await answer(page, cat.blank);
  await heading(page, "Correct");
  await page.locator(".sentence-filled mark", { hasText: cat.blank }).waitFor();
  await page
    .locator(".practice-feedback .example-sentence", { hasText: cat.en })
    .waitFor();
  await button(page, "Listen to sentence in Romanian").click();
  assert.equal(
    await page.evaluate(() => window.__speechTest.calls.at(-1)),
    cat.filled,
  );
  assert.equal(
    await page.locator(".sentence-word").count(),
    0,
    "no Word line when the blank is the word itself",
  );
  await capture(page, "sentence-correct");
  await page.keyboard.press("Enter");
  assert.equal(
    await gloss(page).textContent(),
    "cat",
    "Enter waits for the guard",
  );
  await afterGuard(page, "ArrowRight");

  // a avea: two misses.
  await onCard(page, "to have");
  const firstShown = { "to have": await shown(page) };
  await answer(page, "xyz");
  await page
    .locator(".retry-message", { hasText: "Not quite. Give it one more try." })
    .waitFor();
  assert.deepEqual(
    await input(page).evaluate((field) => [
      field.selectionStart,
      field.selectionEnd,
      document.activeElement === field,
    ]),
    [0, 3, true],
    "a wrong answer is selected for retyping",
  );
  await capture(page, "sentence-miss");
  await answer(page, "abc");
  await heading(page, "Not quite");
  await page.locator(".practice-retry .sentence-filled mark").waitFor();
  assert.ok(
    (
      await page.locator(".practice-retry .sentence-filled").textContent()
    ).includes(`answer: ${firstShown["to have"].blank}`),
    "screen readers hear which word filled the blank",
  );
  assert.equal(
    await page
      .locator(".sentence-filled mark")
      .evaluate((mark) => getComputedStyle(mark).fontWeight),
    "600",
    "the filled word is bold",
  );
  await page
    .locator(".sentence-word", { hasText: "a avea" })
    .waitFor({ timeout: 2000 });
  await button(page, "My answer means the same").waitFor();
  await capture(page, "sentence-feedback");
  await noScrollAt(page, "sentence-feedback", 320);
  await afterGuard(page, "ArrowRight");

  // frate: Esc reveals.
  await onCard(page, "brother");
  firstShown.brother = await shown(page);
  await input(page).focus();
  await page.keyboard.press("Escape");
  await heading(page, "Let’s learn it");
  await afterGuard(page);

  await onCard(page, "daughter");
  await page.route(
    "**/api/practice/check",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          verdict: "close",
          slip: "form",
          expected: "fată",
          match: "fată",
        }),
      }),
    { times: 1 },
  );
  await answer(page, "fete");
  await page
    .locator(".retry-message", { hasText: "Almost. Check the form." })
    .waitFor();
  await answer(page, "fată");
  await heading(page, "Correct on the second try");
  await afterGuard(page);

  await onCard(page, "father");
  firstShown.father = await shown(page);
  await answer(page, "tatăl meu");
  await page.locator(".retry-message").waitFor();
  await answer(page, "mamă");
  await heading(page, "Not quite");
  await afterGuard(page);

  await onCard(page, "grandfather");
  await answer(page, "bunic");
  await heading(page, "Correct");
  await afterGuard(page);

  // The retry pass brings the three missed words back once, each in another
  // sentence, and the server grades the rotated sentence.
  for (const hint of ["to have", "brother", "father"]) {
    await onCard(page, hint);
    await page
      .locator(".status-yellow", { hasText: "One more look" })
      .waitFor();
    const retry = await shown(page);
    assert.notEqual(
      retry.ro,
      firstShown[hint].ro,
      `${hint}: the retry shows another sentence`,
    );
    await answer(page, retry.blank);
    await heading(page, "Correct");
    await afterGuard(page);
  }
  await heading(page, "A little more familiar.");
  await button(page, "Practise in Type mode").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await frame(page);
  assert.ok(
    (await button(page, "Practise in Type mode").boundingBox()).height >= 44,
    "the Type link on the summary is a 44px target on a phone",
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await frame(page);

  const ratings = {
    mamă: ["difficult"],
    pisică: ["easy"],
    "a avea": ["forgot", "easy"],
    frate: ["forgot", "easy"],
    fată: ["difficult"],
    tată: ["forgot", "easy"],
    bunic: ["easy"],
  };
  const saved = Date.now() + 10000;
  while ((await state(context)).reviewCount < before.reviewCount + 10) {
    assert.ok(Date.now() < saved, "all ten ratings are saved");
    await page.waitForTimeout(100);
  }
  const after = await state(context);
  for (const [romanian, sequence] of Object.entries(ratings)) {
    const was = before.words.find((word) => word.romanian === romanian);
    const expected = sequence.reduce(
      (word, rating) => rateWord(word, rating, today),
      was,
    );
    const now = after.words.find((word) => word.romanian === romanian);
    assert.deepEqual(
      [now.due, now.successes, now.stage],
      [expected.due, expected.successes, expected.stage],
      `${romanian} is scheduled as Type would schedule it`,
    );
  }
  assert.equal(after.reviewCount, before.reviewCount + 10);
  for (const romanian of ["luni", "ploaia", "bucătăria", "uneori", "astăzi"])
    assert.deepEqual(
      after.words.find((word) => word.romanian === romanian),
      before.words.find((word) => word.romanian === romanian),
      `${romanian} is untouched`,
    );

  // The device counts each word's finished cards, so after a reload a word
  // comes back in its next sentence.
  const idOf = (romanian) =>
    before.words.find((word) => word.romanian === romanian).id;
  const turns = JSON.parse(
    await page.evaluate((key) => localStorage.getItem(key), turnsKey),
  );
  for (const [romanian, sequence] of Object.entries(ratings))
    assert.equal(
      turns[idOf(romanian)],
      sequence.length,
      `${romanian}: one turn for each finished card`,
    );
  await page.reload();
  await page
    .getByText("sentences for 13 of 14 words", { exact: false })
    .first()
    .waitFor();
  await page
    .locator("#practice-section")
    .selectOption({ value: "שגרה יומיומית ופעלים" });
  const goOver = page.getByRole("button", { name: /^Go over this section/ });
  const seen = new Set();
  while (!seen.has("a alerga") || !seen.has("a citi")) {
    await page.locator("#sentence-prompt").or(goOver).first().waitFor();
    if (await goOver.isVisible()) {
      await goOver.click();
      continue;
    }
    const card = await shown(page);
    if (card.key === "a avea" && !seen.has("a avea"))
      assert.equal(
        card.ro,
        sentencesOf("a avea")[2].ro,
        "after a reload, a avea shows its third sentence",
      );
    if (card.key === "a alerga") {
      assert.deepEqual(await hintOf(gloss(page)), {
        text: "to run",
        lang: "en",
        dir: "ltr",
        direction: "ltr",
      });
      assert.equal(
        await page.locator('#sentence-gloss [lang="he"]').count(),
        0,
        "no Hebrew in the hint before the answer",
      );
    }
    if (card.key === "a citi") {
      assert.deepEqual(
        await hintOf(gloss(page)),
        { text: "לקרוא", lang: "he", dir: "rtl", direction: "rtl" },
        "a word without an English meaning shows its saved meaning, right to left",
      );
      assert.equal(
        await input(page).getAttribute("aria-describedby"),
        "sentence-prompt sentence-gloss",
      );
      await capture(page, "sentence-fallback");
      await noScrollAt(page, "sentence-fallback", 320);
    }
    seen.add(card.key);
    await answer(page, card.blank);
    await heading(page, "Correct");
    if (card.key === "a alerga") {
      assert.deepEqual(
        await hintOf(hebrewLine(page)),
        { text: "לרוץ", lang: "he", dir: "rtl", direction: "rtl" },
        "after the answer, the saved Hebrew meaning joins the English hint",
      );
      await capture(page, "sentence-hebrew-after");
      await noScrollAt(page, "sentence-hebrew-after", 320);
    }
    if (card.key === "a citi")
      assert.equal(
        await hebrewLine(page).count(),
        0,
        "the Hebrew fallback is not repeated after the answer",
      );
    await afterGuard(page);
    await page.locator(".practice-feedback").waitFor({ state: "detached" });
  }
  assert.ok(seen.has("a avea"), "the section round showed a avea");

  // A section whose only word has no sentence.
  await button(page, "Add a word").first().click();
  await page.locator(".capture-panel").waitFor();
  await page.getByLabel("Romanian word or phrase").fill("pâine");
  await page.getByLabel("Meaning", { exact: true }).fill("bread");
  await page.locator("#word-section").fill("Bakery");
  await button(page, "Save word").click();
  await page.locator(".capture-panel").waitFor({ state: "detached" });
  await page.locator("#practice-section").selectOption({ value: "Bakery" });
  await heading(page, "No sentences here yet.");
  await page
    .getByText(
      "The word in this section has no practice sentence yet. It stays due in Type and Flip.",
    )
    .waitFor();
  await button(page, "Dismiss notification").click();
  await capture(page, "sentence-empty");
  await button(page, "Practise in Type mode").click();
  await page.locator(".written-recall:not(.sentence-recall)").waitFor();
  assert.equal(await page.locator(".written-recall h2").textContent(), "pâine");
  assert.equal(
    await page.evaluate((key) => localStorage.getItem(key), modeKey),
    "type",
  );
  await context.close();

  // Phone: a left swipe on the feedback goes on to the next word.
  const phone = await open({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await phone.page.evaluate(
    (key) => localStorage.setItem(key, "sentence"),
    modeKey,
  );
  await phone.page.goto(origin + "/#/practice");
  await heading(phone.page, "You’re up to date.");
  await phone.page
    .locator("#practice-section")
    .selectOption({ value: "תיאור אנשים ומקומות" });
  await button(phone.page, "Go over this section anyway").click();
  await phone.page.locator(".sentence-recall").waitFor();
  const first = await gloss(phone.page).textContent();
  await answer(phone.page, "x");
  await phone.page.locator(".retry-message").waitFor();
  await button(phone.page, "Show answer").click();
  await heading(phone.page, "Let’s learn it");
  await phone.page.waitForTimeout(450);
  const box = await phone.page.locator(".sentence-recall").boundingBox();
  const client = await phone.context.newCDPSession(phone.page);
  const y = box.y + 80;
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + box.width * 0.75, y }],
  });
  for (let step = 1; step <= 8; step++)
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: box.x + box.width * (0.75 - step * 0.06), y }],
    });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await phone.page.waitForFunction(
    (first) =>
      document.querySelector("#sentence-gloss .sentence-hint")?.textContent !==
        first && !document.querySelector(".practice-feedback"),
    first,
  );
  await phone.context.close();

  axe.report();
  console.log(
    "Verified Sentence mode: the third mode in the switch; sentences load only when chosen and again on a reload that keeps the mode; an unknown stored mode opens Type; the direction link gives way to a note without moving the switch; a fill-in front that hides the answer and has no Listen; the hint is the English gloss (lang en, ltr); a word without an English meaning falls back to its Hebrew meaning (lang he, rtl); after the answer a Hebrew meaning joins the English hint as one quiet rtl line; the retry pass shows each missed word in another sentence and the server grades it; each finished card is one stored turn, and after a reload a word shows its next sentence; a refused check shows the server message; a miss, accent key at the caret, second-try correct, first-try correct with the filled sentence, translation and Listen speaking the whole sentence; two misses with the text selected, a reveal with Esc, the 400ms guard on Enter and →, the retry pass and the summary; scheduling matches Type for the same ratings and words without a sentence stay untouched; an empty section offers Type and Type picks up its word; another form of the word gets Check the form; the filled word is bold and announced as the answer; the summary's Type link is 44px on a phone; no horizontal scroll at 320; a stalled load offers Type and fails after 15 seconds with a plain message; Try again keeps the footer in place at 1280 and 390; a return to Practice shows the round without a new load; a left swipe goes on on a phone. Captured desktop 1280 and phone 390. No external requests allowed.",
  );
} finally {
  axe.print();
  await browser.close();
}
