import assert from "node:assert/strict";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";

// Run against a fresh `npm run preview:teacher`. Screenshots and recordings go
// to SHORTCUTS_OUTPUT (default .impeccable/review/); keep them out of Git and
// attach them to the pull request instead.
const origin = process.env.ORIGIN ?? "http://localhost:3188";
const output = process.env.SHORTCUTS_OUTPUT
  ? new URL(`file://${process.env.SHORTCUTS_OUTPUT.replace(/\/?$/, "/")}`)
  : new URL("../.impeccable/review/", import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const desktop = { width: 1280, height: 900 };
const phone = { width: 390, height: 844 };
const phoneOptions = {
  viewport: phone,
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
};

async function open(options = {}, initScript) {
  const context = await browser.newContext({ viewport: desktop, ...options });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  // Rounds keep vocabulary order; a Romanian voice makes Listen buttons show.
  // A minimal devtools hook counts React commits, for the drag-cost check.
  await context.addInitScript(() => {
    window.__commits = 0;
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      onCommitFiberRoot: () => window.__commits++,
      onCommitFiberUnmount: () => {},
      onPostCommitFiberRoot: () => {},
      checkDCE: () => {},
    };
    Math.random = () => 0.999999;
    const synthesis = new EventTarget();
    synthesis.getVoices = () => [{ lang: "ro-RO", name: "Romanian" }];
    synthesis.cancel = () => {};
    synthesis.speak = () => {};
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
  });
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  await page.goto(origin + "/#/practice");
  await page.locator("#practice-section").waitFor();
  return { context, page };
}

const state = async (context) =>
  (await (await context.request.get(origin + "/api/state")).json()).state;
/** Waits until the server has every rating sent so far. */
async function savedReviews(context, count) {
  for (let tries = 0; ; tries++) {
    const current = await state(context);
    if (current.reviewCount === count) return current;
    assert.ok(tries < 50, `expected ${count} saved reviews`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
const statusText = (page) =>
  page
    .locator("[data-practice-status]")
    .evaluate((element) => element.textContent.trim());
async function waitForStatus(page, text) {
  await page.waitForFunction(
    (expected) =>
      document.querySelector("[data-practice-status]")?.textContent.trim() ===
      expected,
    text,
  );
}
const card = (page) => page.locator(".flip-card");
const toggle = (page) => page.locator(".flip-toggle");
const expanded = async (page) =>
  (await toggle(page).getAttribute("aria-expanded")) === "true";
const prompt = (page) => card(page).locator("h2").textContent();
const activeText = (page) =>
  page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
const counter = (page) => page.locator(".review-count > span").first();
const noOverflow = (page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}
const captured = [];
const axe = axeGate();
/** Scans the screen as it is at 1280 and at 390, then restores the viewport. */
async function scanWidths(page, screen) {
  const size = page.viewportSize();
  for (const viewport of [desktop, phone]) {
    if (viewport.width !== page.viewportSize().width) {
      await page.setViewportSize(viewport);
      await settle(page);
    }
    await axe.scan(page, screen, String(viewport.width));
  }
  if (size.width !== page.viewportSize().width) {
    await page.setViewportSize(size);
    await settle(page);
  }
}
// Viewport captures only: a full-page capture re-evaluates the hover and
// pointer media queries and would show the keyboard hint on a phone.
async function shot(page, name, device, options) {
  if (!options)
    await page
      .locator(".review-workspace")
      .evaluate((element) => element.scrollIntoView({ block: "start" }));
  await settle(page);
  const path = new URL(`practice-flip-${name}-${device}.jpg`, output).pathname;
  await page.screenshot({ path, animations: "disabled", ...(options ?? {}) });
  captured.push(path);
  await scanWidths(page, `flip-${name} (${device})`);
}
/** The grade buttons and the shortcut hint under them, in the viewport. */
async function hintShot(page, device, name = "hint") {
  await page
    .locator(".flip-grades")
    .evaluate((element) => element.scrollIntoView({ block: "center" }));
  await settle(page);
  const grades = await page.locator(".flip-grades").boundingBox();
  const hint = await page.locator(".review-hint.shortcut-hint").boundingBox();
  await shot(page, name, device, {
    clip: {
      x: grades.x,
      y: grades.y,
      width: grades.width,
      height: hint.y + hint.height + 16 - grades.y,
    },
  });
}
const centerCard = (page) =>
  card(page).evaluate((element) => element.scrollIntoView({ block: "center" }));
async function chooseFlip(page) {
  await page
    .getByRole("group", { name: "Practice mode" })
    .getByRole("button", { name: "Flip", exact: true })
    .click();
  await card(page).waitFor();
}
// The preview seed's five due family words sit in this booklet section.
const peopleSection = "תיאור אנשים ומקומות";
/** Picks the people section and, if nothing there is due, goes over it anyway. */
async function familyRound(page) {
  await roundStarts(page.context());
  await page
    .locator("#practice-section")
    .selectOption({ value: peopleSection });
  await page
    .locator(".section-summary")
    .filter({ hasText: "Describing people & places" })
    .waitFor();
  const goOver = page.getByRole("button", {
    name: "Go over this section anyway",
    exact: true,
  });
  await page.waitForFunction(
    () =>
      !!document.querySelector(".flip-card, .written-recall, .empty-state") ||
      [...document.querySelectorAll("button")].some(
        (button) => button.textContent.trim() === "Go over this section anyway",
      ),
  );
  if (await goOver.isVisible()) await goOver.click();
  await page.locator(".flip-card, .written-recall").first().waitFor();
}

/** Touch drag through CDP, in steps, so pointer events fire as on a phone. */
async function touchDrag(
  page,
  client,
  from,
  to,
  { steps = 8, wait = 0, release = true } = {},
) {
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: from.x, y: from.y }],
  });
  for (let step = 1; step <= steps; step++) {
    const x = from.x + ((to.x - from.x) * step) / steps;
    const y = from.y + ((to.y - from.y) * step) / steps;
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y }],
    });
    if (wait) await page.waitForTimeout(wait);
  }
  if (release) await endTouch(client);
}
const endTouch = (client) =>
  client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
async function cardCenter(page) {
  const box = await card(page).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 140) };
}

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jerusalem",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
/** Each word's review date when the current round began. */
let roundDue = new Map();
async function roundStarts(context) {
  roundDue = new Map(
    (await state(context)).words.map((word) => [word.romanian, word.due]),
  );
}
const expectWords = new Map();
/**
 * Records a grade and returns how many reviews it saves: Got it on a word
 * before its review date keeps the schedule and saves nothing.
 */
function graded(romanian, rating) {
  if (rating === "easy" && roundDue.get(romanian) > today) return 0;
  const word = expectWords.get(romanian) ?? { successes: 0 };
  word.successes = rating === "easy" ? word.successes + 1 : 0;
  expectWords.set(romanian, word);
  return 1;
}
async function checkSuccesses(context) {
  const words = (await state(context)).words;
  for (const [romanian, { successes }] of expectWords)
    assert.equal(
      words.find((word) => word.romanian === romanian).successes,
      successes,
      `${romanian} successes`,
    );
}

try {
  // Type mode is loaded the same way as Flip, as the reference.
  for (const mode of ["type", "flip"]) await coldLoad(mode);

  // ---- Desktop: keyboard -------------------------------------------------
  const { context, page } = await open();
  const before = await state(context);
  await roundStarts(context);
  let reviews = before.reviewCount;
  assert.equal(
    await page
      .getByRole("button", { name: "Type", exact: true })
      .getAttribute("aria-pressed"),
    "true",
    "Type is the default mode",
  );
  await counter(page).filter({ hasText: "Word 1 of 7" }).waitFor();

  // Type mode: digits and Space type into the answer and grade nothing.
  const answer = page.locator("#practice-answer");
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    "practice-answer",
  );
  await page.keyboard.type("1 2 3");
  assert.equal(await answer.inputValue(), "1 2 3");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  assert.equal(await answer.inputValue(), "1 2 3");
  await counter(page).filter({ hasText: "Word 1 of 7" }).waitFor();
  // Esc shows the answer, → moves on after the double-press guard.
  await page.keyboard.press("Escape");
  await page
    .getByRole("heading", { name: "Let’s learn it", exact: true })
    .waitFor();
  assert.equal(await activeText(page), "Next word");
  await page.waitForTimeout(450);
  await page.keyboard.press("ArrowRight");
  await counter(page).filter({ hasText: "Word 2 of 8" }).waitFor();
  reviews += graded("mamă", "forgot");
  await savedReviews(context, reviews);

  // Flip mode.
  await chooseFlip(page);
  assert.equal(
    await page
      .getByRole("button", { name: "Flip", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("buna-practice-mode")),
    "flip",
  );
  assert.equal(await activeText(page), "Show meaning", "focus on Show meaning");
  assert.equal(await prompt(page), "pisică");
  const keysHint = page.locator(".shortcut-hint .hint-keys");
  assert.equal(await keysHint.isVisible(), true);
  assert.equal(
    (await keysHint.textContent()).replace(/\s+/g, " ").trim(),
    "Space flip · 1 Again · 2 Almost · 3 Got it",
  );
  assert.equal(
    await page.locator(".shortcut-hint .hint-touch").isVisible(),
    false,
  );
  assert.equal(
    await page
      .getByRole("button", { name: /^Got it\W+Later$/ })
      .getAttribute("aria-keyshortcuts"),
    "3 ArrowRight",
  );
  assert.equal(
    await page
      .getByRole("group", { name: "How well did you know it?" })
      .count(),
    1,
  );
  // Reached by keyboard, Show meaning carries the one focus ring; the card
  // around it draws none.
  await card(page)
    .getByRole("button", {
      name: "Slower: listen to word in Romanian",
      exact: true,
    })
    .focus();
  await page.keyboard.press("Tab");
  assert.equal(await activeText(page), "Show meaning");
  const ring = (locator) =>
    locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return `${style.outlineStyle} ${style.outlineWidth}`;
    });
  assert.equal(await ring(toggle(page)), "solid 3px");
  assert.equal((await ring(card(page))).startsWith("none"), true);
  await shot(page, "front", "desktop");

  // A grade key before the flip is blocked and announced.
  await page.keyboard.press("3");
  await waitForStatus(page, "Flip the card first");
  assert.equal(await expanded(page), false);
  await page.keyboard.press("1");
  await page.waitForTimeout(100);
  assert.equal(await statusText(page), "Flip the card first");
  assert.equal((await state(context)).reviewCount, reviews);

  // Space on the focused Show meaning button reveals it natively, once.
  await page.keyboard.press("Space");
  await waitForStatus(page, "Meaning: cat");
  assert.equal(await expanded(page), true);
  assert.equal(await activeText(page), "Hide meaning");
  await shot(page, "revealed", "desktop");
  await hintShot(page, "desktop");
  // Grade buttons follow Hide meaning in the tab order, with the focus ring.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.equal(await activeText(page), "2Almost,Tomorrow");
  assert.equal(
    await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement);
      return `${style.outlineStyle} ${style.outlineWidth}`;
    }),
    "solid 3px",
  );
  await hintShot(page, "desktop", "focus-grade");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await activeText(page), "Hide meaning");

  // Each grade key, with the announcement and focus back on Show meaning.
  const keyRound = [
    ["3", "Got it", "easy", "a avea"],
    ["1", "Again", "forgot", "frate"],
    ["2", "Almost", "difficult", "fată"],
    ["ArrowRight", "Got it", "easy", "tată"],
    ["ArrowLeft", "Again", "forgot", "bunic"],
  ];
  let position = 2;
  let total = 8;
  for (const [key, label, rating, next] of keyRound) {
    if (!(await expanded(page))) {
      await page.keyboard.press("Space");
      assert.equal(await expanded(page), true);
    }
    const word = await prompt(page);
    await page.keyboard.press(key);
    if (rating === "forgot") total++;
    position++;
    await waitForStatus(
      page,
      `${label}. Next: ${next}, word ${position} of ${total}`,
    );
    reviews += graded(word, rating);
    assert.equal(await prompt(page), next);
    assert.equal(await expanded(page), false);
    assert.equal(await activeText(page), "Show meaning", `focus after ${key}`);
  }
  await savedReviews(context, reviews);
  await checkSuccesses(context);

  // Space and Enter also flip when focus is outside any control; Space hides again.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Space");
  assert.equal(await expanded(page), true);
  await page.keyboard.press("Enter");
  assert.equal(await expanded(page), false);
  await page.keyboard.press("Space");
  assert.equal(await expanded(page), true);
  // Arrows and digits on the section picker belong to the picker.
  const picker = page.locator("#practice-section");
  await picker.focus();
  for (const key of ["3", "1", "ArrowRight", "ArrowLeft", " "])
    await page.keyboard.press(key);
  await page.keyboard.press("Escape");
  assert.equal(await picker.inputValue(), "");
  assert.equal(await prompt(page), "bunic");
  assert.equal(await expanded(page), true);
  assert.equal((await state(context)).reviewCount, reviews);

  // With the word form open, keys do nothing to the card, even off the form.
  await page
    .getByRole("button", { name: "Add a word", exact: true })
    .first()
    .click();
  await page.locator(".capture-panel").waitFor();
  await page.keyboard.type("1");
  await page.evaluate(() => document.activeElement?.blur());
  for (const key of ["1", "3", "Space", "ArrowLeft"])
    await page.keyboard.press(key);
  assert.equal(await expanded(page), true);
  assert.equal(await prompt(page), "bunic");
  assert.equal((await state(context)).reviewCount, reviews);
  await page
    .getByRole("button", { name: "Close word form", exact: true })
    .click();
  await page.locator(".capture-panel").waitFor({ state: "detached" });

  // Finish the round with keys: bunic, then the three words that come back.
  await page.keyboard.press("3");
  reviews += graded("bunic", "easy");
  for (const key of ["3", "2", "3"]) {
    await page.waitForFunction(
      () =>
        document.querySelector(".flip-toggle")?.textContent === "Show meaning",
    );
    await page
      .locator(".status-yellow", { hasText: "One more look" })
      .waitFor();
    const word = await prompt(page);
    await toggle(page).focus();
    await page.keyboard.press("Enter");
    assert.equal(await expanded(page), true);
    await page.keyboard.press(key);
    reviews += graded(word, key === "3" ? "easy" : "difficult");
  }
  await waitForStatus(page, "Got it. Round complete.");
  await page
    .getByRole("heading", { name: "A little more familiar." })
    .waitFor();
  const after = await savedReviews(context, reviews);
  await checkSuccesses(context);
  assert.equal(after.reviewCount, before.reviewCount + 10);
  assert.deepEqual(after.lessons, before.lessons);
  assert.deepEqual(after.homework, before.homework);

  // The mode is remembered after a reload.
  await page.reload();
  await page.locator("#practice-section").waitFor();
  await familyRound(page);
  await card(page).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Flip", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  await context.close();

  // ---- Phone: touch -------------------------------------------------------
  const mobile = await open(phoneOptions);
  const client = await mobile.context.newCDPSession(mobile.page);
  let mobileReviews = (await state(mobile.context)).reviewCount;
  await familyRound(mobile.page);
  await chooseFlip(mobile.page);
  const touchHint = mobile.page.locator(".shortcut-hint .hint-touch");
  assert.equal(await touchHint.isVisible(), true);
  assert.equal(
    (await touchHint.textContent()).trim(),
    "Tap to flip · swipe right Got it · swipe left Again",
  );
  assert.equal(
    await mobile.page.locator(".shortcut-hint .hint-keys").isVisible(),
    false,
  );
  const targets = await mobile.page
    .locator(".review-workspace button")
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const { width, height } = button.getBoundingClientRect();
        return { name: button.textContent.trim(), width, height };
      }),
    );
  console.log(
    "Targets at 390:",
    targets
      .map(
        ({ name, width, height }) =>
          `${name} ${Math.round(width)}x${Math.round(height)}`,
      )
      .join(", "),
  );
  for (const { name, height } of targets)
    assert.ok(height >= 44, `${name} is ${height}px tall at 390`);
  assert.equal(await noOverflow(mobile.page), true);
  await shot(mobile.page, "front", "mobile");

  // Before the flip, swipes do nothing and the card does not move.
  let start = await cardCenter(mobile.page);
  await touchDrag(mobile.page, client, start, { x: start.x + 160, y: start.y });
  await mobile.page.waitForTimeout(250);
  assert.equal((await state(mobile.context)).reviewCount, mobileReviews);

  // Tap flips; tapping Listen plays audio and does not flip.
  await card(mobile.page).locator("h2").tap();
  assert.equal(await expanded(mobile.page), true);
  await card(mobile.page).locator("h2").tap();
  assert.equal(await expanded(mobile.page), false);
  await card(mobile.page).locator("h2").tap();
  assert.equal(await expanded(mobile.page), true);
  await card(mobile.page)
    .getByRole("button", { name: "Listen to word in Romanian", exact: true })
    .tap();
  assert.equal(await expanded(mobile.page), true);
  await shot(mobile.page, "revealed", "mobile");
  await hintShot(mobile.page, "mobile");

  // Swipe right, held mid-drag: the card moves, the Got it badge locks.
  await centerCard(mobile.page);
  start = await cardCenter(mobile.page);
  let word = await prompt(mobile.page);
  await touchDrag(
    mobile.page,
    client,
    start,
    { x: start.x + 130, y: start.y + 6 },
    { release: false },
  );
  await settle(mobile.page);
  const mid = await card(mobile.page).evaluate((element) => ({
    classes: element.className,
    transform: getComputedStyle(element).transform,
    badge: getComputedStyle(element.querySelector(".swipe-badge-right"))
      .opacity,
  }));
  assert.match(mid.classes, /swipe-right/);
  assert.match(mid.classes, /swipe-locked/);
  assert.notEqual(mid.transform, "none");
  assert.equal(mid.badge, "1");
  await shot(mobile.page, "midswipe", "mobile", {});
  await endTouch(client);
  mobileReviews += graded(word, "easy");
  await mobile.page.waitForFunction(
    (previous) =>
      document.querySelector(".flip-card h2")?.textContent !== previous,
    word,
  );
  assert.match(await statusText(mobile.page), /^Got it\. Next: /);

  // Swipe left grades Again, even if Space is pressed while it slides out.
  await card(mobile.page).locator("h2").tap();
  word = await prompt(mobile.page);
  start = await cardCenter(mobile.page);
  await touchDrag(mobile.page, client, start, { x: start.x - 140, y: start.y });
  const pressedMidExit = await mobile.page.evaluate(() => {
    const exiting = !!document.querySelector(".flip-card.swipe-dragging");
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true }),
    );
    return exiting;
  });
  assert.equal(pressedMidExit, true, "Space landed during the exit");
  mobileReviews += graded(word, "forgot");
  await mobile.page.waitForFunction(
    (previous) =>
      document.querySelector(".flip-card h2")?.textContent !== previous,
    word,
  );
  assert.match(await statusText(mobile.page), /^Again\. Next: /);

  // A short swipe returns the card and grades nothing.
  await card(mobile.page).locator("h2").tap();
  word = await prompt(mobile.page);
  start = await cardCenter(mobile.page);
  await touchDrag(mobile.page, client, start, { x: start.x + 40, y: start.y });
  await mobile.page.waitForTimeout(250);
  assert.equal(await prompt(mobile.page), word);
  assert.equal(
    await card(mobile.page).evaluate(
      (element) => getComputedStyle(element).transform,
    ),
    "none",
  );
  assert.equal(await expanded(mobile.page), true);

  // A slow drag on a 4x slower CPU stays smooth: no long tasks, and React
  // renders only when the lean changes, not on each of the 24 moves.
  await mobile.page.evaluate(() => {
    window.__dragLongTasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.__dragLongTasks.push(Math.round(entry.duration));
    }).observe({ type: "longtask" });
  });
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  // Let the last grade's save and status updates finish first.
  for (let quiet = 0, last = -1; quiet < 3;) {
    const now = await mobile.page.evaluate(() => window.__commits);
    quiet = now === last ? quiet + 1 : 0;
    last = now;
    await mobile.page.waitForTimeout(200);
  }
  const commitsBefore = await mobile.page.evaluate(() => window.__commits);
  await touchDrag(
    mobile.page,
    client,
    start,
    { x: start.x + 80, y: start.y },
    { steps: 24, wait: 16 },
  );
  await mobile.page.waitForTimeout(250);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const drag = await mobile.page.evaluate(
    (before) => ({
      commits: window.__commits - before,
      longTasks: window.__dragLongTasks,
    }),
    commitsBefore,
  );
  console.log(
    `Drag at 4x CPU: ${drag.commits} React commits for 24 moves; long tasks: ${drag.longTasks.length ? drag.longTasks.join(", ") + " ms" : "none"}`,
  );
  assert.deepEqual(drag.longTasks, [], "no long tasks during a drag");
  assert.ok(drag.commits <= 4, `${drag.commits} React commits during a drag`);
  assert.equal(await prompt(mobile.page), word);

  // A drag from the screen edge is left to the browser's back swipe.
  await touchDrag(
    mobile.page,
    client,
    { x: 10, y: start.y },
    { x: 220, y: start.y },
  );
  await mobile.page.waitForTimeout(250);
  assert.equal(await prompt(mobile.page), word);

  // A vertical drag scrolls the page and grades nothing.
  await mobile.page.evaluate(() => window.scrollTo(0, 0));
  const scrollBefore = await mobile.page.evaluate(() => window.scrollY);
  start = await cardCenter(mobile.page);
  await touchDrag(
    mobile.page,
    client,
    start,
    { x: start.x + 10, y: start.y - 260 },
    { steps: 12 },
  );
  await mobile.page.waitForTimeout(400);
  const scrollAfter = await mobile.page.evaluate(() => window.scrollY);
  assert.ok(
    scrollAfter > scrollBefore,
    `vertical drag scrolled (${scrollBefore} → ${scrollAfter})`,
  );
  assert.equal(await prompt(mobile.page), word);
  await savedReviews(mobile.context, mobileReviews);
  await checkSuccesses(mobile.context);

  // Buttons alone complete the round.
  for (let step = 0; step < 20; step++) {
    if (
      await mobile.page
        .getByRole("heading", { name: "A little more familiar." })
        .isVisible()
    )
      break;
    word = await prompt(mobile.page);
    if (!(await expanded(mobile.page)))
      await mobile.page
        .getByRole("button", { name: "Show meaning", exact: true })
        .tap();
    await mobile.page
      .getByRole("button", { name: /^Almost\W+Tomorrow$/ })
      .tap();
    mobileReviews += graded(word, "difficult");
    await mobile.page.waitForFunction(
      (previous) =>
        document.querySelector(".flip-card h2")?.textContent !== previous ||
        !!document.querySelector(".session-summary"),
      word,
    );
  }
  await mobile.page
    .getByRole("heading", { name: "A little more familiar." })
    .waitFor();
  await savedReviews(mobile.context, mobileReviews);
  await checkSuccesses(mobile.context);
  assert.equal(await noOverflow(mobile.page), true);

  // A desktop-width touch screen: the same feedback, 96px threshold.
  await mobile.page.setViewportSize(desktop);
  await familyRound(mobile.page);
  await card(mobile.page).locator("h2").tap();
  await centerCard(mobile.page);
  start = await cardCenter(mobile.page);
  word = await prompt(mobile.page);
  await touchDrag(
    mobile.page,
    client,
    start,
    { x: start.x - 110, y: start.y },
    { release: false },
  );
  await settle(mobile.page);
  assert.match(
    await card(mobile.page).getAttribute("class"),
    /swipe-left swipe-locked/,
  );
  await shot(mobile.page, "midswipe", "desktop", {});
  await endTouch(client);
  mobileReviews += graded(word, "forgot");
  await savedReviews(mobile.context, mobileReviews);
  await checkSuccesses(mobile.context);
  await mobile.context.close();

  // ---- Reduced motion -----------------------------------------------------
  const calm = await open({ ...phoneOptions, reducedMotion: "reduce" });
  const calmClient = await calm.context.newCDPSession(calm.page);
  let calmReviews = (await state(calm.context)).reviewCount;
  await familyRound(calm.page);
  await chooseFlip(calm.page);
  await card(calm.page).locator("h2").tap();
  word = await prompt(calm.page);
  await centerCard(calm.page);
  start = await cardCenter(calm.page);
  await touchDrag(
    calm.page,
    calmClient,
    start,
    { x: start.x + 130, y: start.y },
    { release: false },
  );
  await settle(calm.page);
  const still = await card(calm.page).evaluate((element) => ({
    classes: element.className,
    transform: getComputedStyle(element).transform,
    badge: getComputedStyle(element.querySelector(".swipe-badge-right"))
      .opacity,
  }));
  assert.equal(still.transform, "none");
  assert.match(still.classes, /swipe-right swipe-locked/);
  assert.equal(still.badge, "1");
  await shot(calm.page, "midswipe-reduced", "mobile", {});
  await endTouch(calmClient);
  // Applied at once, with no slide-out.
  await calm.page.waitForFunction(
    (previous) =>
      document.querySelector(".flip-card h2")?.textContent !== previous,
    word,
    { timeout: 100 },
  );
  calmReviews += graded(word, "easy");
  await savedReviews(calm.context, calmReviews);
  await checkSuccesses(calm.context);
  await calm.context.close();

  // ---- Cold load ------------------------------------------------------------
  // Reported, not asserted: a phone on Lighthouse's mobile settings (150ms
  // RTT, 1.6 Mbps down, 4x CPU), applied by DevTools rather than simulated.
  // Runs first, while the fresh preview still has due words to show.
  async function coldLoad(mode) {
    const cold = await open(
      phoneOptions,
      `localStorage.setItem("buna-practice-mode", ${JSON.stringify(mode)})`,
    );
    const coldClient = await cold.context.newCDPSession(cold.page);
    await coldClient.send("Network.enable");
    await coldClient.send("Network.setCacheDisabled", { cacheDisabled: true });
    await coldClient.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await coldClient.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cold.page.addInitScript(() => {
      window.__vitals = { lcp: 0, cls: 0, longTasks: [] };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          window.__vitals.lcp = entry.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          if (!entry.hadRecentInput) window.__vitals.cls += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          window.__vitals.longTasks.push(entry.duration);
      }).observe({ type: "longtask", buffered: true });
    });
    await cold.page.reload();
    await cold.page
      .locator(mode === "flip" ? ".flip-card" : ".written-recall")
      .waitFor({ timeout: 30000 });
    await cold.page.waitForTimeout(3000);
    const vitals = await cold.page.evaluate(() => {
      const [navigation] = performance.getEntriesByType("navigation");
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return {
        ...window.__vitals,
        fcp: fcp?.startTime ?? 0,
        documentKb: Math.round(navigation.decodedBodySize / 1024),
      };
    });
    const blocking = vitals.longTasks.reduce(
      (sum, duration) => sum + Math.max(0, duration - 50),
      0,
    );
    console.log(
      `${mode === "flip" ? "Flip" : "Type"} mode cold load (DevTools-throttled phone): FCP ${Math.round(vitals.fcp)} ms, LCP ${Math.round(vitals.lcp)} ms, CLS ${vitals.cls.toFixed(3)}, blocking time ${Math.round(blocking)} ms over ${vitals.longTasks.length} long tasks (longest ${Math.round(Math.max(0, ...vitals.longTasks))} ms), document ${vitals.documentKb} KB`,
    );
    await cold.context.close();
  }

  // ---- Recordings ---------------------------------------------------------
  /**
   * Grades any family word due today with Almost, off camera, so each
   * recording starts on the same go-over round of all five words.
   */
  async function clearFamilyDue() {
    const { context, page } = await open();
    let saved = (await state(context)).reviewCount;
    await familyRound(page);
    await chooseFlip(page);
    const summary = page.locator(".section-summary");
    if (!(await summary.textContent()).startsWith("Going over"))
      while (
        !(await page
          .getByRole("heading", { name: "A little more familiar." })
          .isVisible())
      ) {
        const word = await prompt(page);
        await page.getByRole("button", { name: "Show meaning" }).click();
        await page.getByRole("button", { name: /^Almost\W+Tomorrow$/ }).click();
        saved++;
        await page.waitForFunction(
          (previous) =>
            document.querySelector(".flip-card h2")?.textContent !== previous ||
            !!document.querySelector(".session-summary"),
          word,
        );
      }
    await savedReviews(context, saved);
    await context.close();
  }
  async function record(name, options, initScript, run) {
    await clearFamilyDue();
    const videoDir = join(new URL(output).pathname, "recordings");
    await rm(videoDir, { recursive: true, force: true });
    const session = await open(
      { ...options, recordVideo: { dir: videoDir, size: options.viewport } },
      initScript,
    );
    await run(session);
    await session.context.close();
    const [video] = await readdir(videoDir);
    assert.ok(video, "Playwright wrote a recording");
    const path = join(new URL(output).pathname, name);
    await rename(join(videoDir, video), path);
    await rm(videoDir, { recursive: true, force: true });
    captured.push(path);
  }

  // Recording only: a badge naming the last key pressed.
  await record(
    "shortcuts-desktop.webm",
    { viewport: desktop },
    () => {
      addEventListener(
        "keydown",
        (event) => {
          let badge = document.getElementById("recording-key");
          if (!badge) {
            badge = document.createElement("div");
            badge.id = "recording-key";
            badge.setAttribute("aria-hidden", "true");
            badge.style.cssText =
              "position:fixed;right:24px;bottom:24px;z-index:99;padding:10px 18px;border-radius:10px;background:#242b30;color:#fff;font:700 22px/1 Figtree,sans-serif;pointer-events:none";
            document.body.append(badge);
          }
          const names = {
            " ": "Space",
            ArrowLeft: "←",
            ArrowRight: "→",
            ArrowDown: "↓",
          };
          badge.textContent = `Key: ${names[event.key] ?? event.key}`;
        },
        true,
      );
    },
    async ({ page }) => {
      const pause = (ms = 900) => page.waitForTimeout(ms);
      await familyRound(page);
      await chooseFlip(page);
      await pause(1200);
      for (const key of ["3", "2", "1", "3", "3"]) {
        if (
          await page
            .getByRole("heading", { name: "A little more familiar." })
            .isVisible()
        )
          break;
        await page.keyboard.press("Space");
        await pause();
        await page.keyboard.press(key);
        await pause();
      }
      for (let step = 0; step < 5; step++) {
        if (
          await page
            .getByRole("heading", { name: "A little more familiar." })
            .isVisible()
        )
          break;
        await page.keyboard.press("Space");
        await pause(600);
        await page.keyboard.press("3");
        await pause(600);
      }
      await page
        .getByRole("heading", { name: "A little more familiar." })
        .waitFor();
      await pause(1500);
    },
  );

  // Recording only: a dot under the finger.
  await record(
    "swipes-phone.webm",
    phoneOptions,
    () => {
      const show = (event) => {
        if (event.pointerType === "mouse") return;
        let dot = document.getElementById("recording-touch");
        if (!dot) {
          dot = document.createElement("div");
          dot.id = "recording-touch";
          dot.setAttribute("aria-hidden", "true");
          dot.style.cssText =
            "position:fixed;z-index:99;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;background:rgba(50,103,127,.45);border:2px solid #32677f;pointer-events:none";
          document.body.append(dot);
        }
        dot.style.left = `${event.clientX}px`;
        dot.style.top = `${event.clientY}px`;
        dot.style.display =
          event.type === "pointerup" || event.type === "pointercancel"
            ? "none"
            : "block";
      };
      for (const type of [
        "pointerdown",
        "pointermove",
        "pointerup",
        "pointercancel",
      ])
        addEventListener(type, show, true);
    },
    async ({ context, page }) => {
      const cdp = await context.newCDPSession(page);
      const pause = (ms = 900) => page.waitForTimeout(ms);
      const tap = async (point) => {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [point],
        });
        await pause(150);
        await endTouch(cdp);
      };
      await familyRound(page);
      await chooseFlip(page);
      await pause(1200);
      let point = await cardCenter(page);
      await tap(point);
      await pause();
      await touchDrag(
        page,
        cdp,
        point,
        { x: point.x + 150, y: point.y + 8 },
        { steps: 12, wait: 45 },
      );
      await pause(1200);
      point = await cardCenter(page);
      await tap(point);
      await pause();
      await touchDrag(
        page,
        cdp,
        point,
        { x: point.x - 150, y: point.y + 8 },
        { steps: 12, wait: 45 },
      );
      await pause(1200);
      point = await cardCenter(page);
      await tap(point);
      await pause();
      await touchDrag(
        page,
        cdp,
        point,
        { x: point.x + 45, y: point.y },
        { steps: 12, wait: 45 },
      );
      await pause(1500);
    },
  );

  axe.report();
  console.log(
    [
      "Verified practice shortcuts and swipes:Type stays the default; digits, Space and arrows typed in the answer stay in the answer; Esc shows the answer and → moves on after the guard. Flip: the mode is remembered; Show meaning has focus on every new card; grade keys before the flip are blocked and announced; Space, Enter, 1/2/3 and ←/↓/→ flip and grade with matching status text; keys on the section picker and with the word form open do nothing to the card; ratings, successes and reviewCount match /api/state; lessons and homework unchanged. Phone: tap flips, Listen does not; swipe right and left grade with a locked badge mid-drag; short, edge-start and before-flip swipes grade nothing; a vertical drag scrolls; buttons alone finish a round; 44px targets; no horizontal overflow. Reduced motion: the card stays still, the badge shows, the grade applies at once. Every captured Flip state has no serious or critical axe violations at 1280 and 390. No external requests allowed.",
      ...captured,
    ].join("\n"),
  );
} finally {
  axe.print();
  await browser.close();
}
