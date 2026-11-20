import assert from "node:assert/strict";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";

// Run against a fresh `npm run preview:teacher`. Screenshots and the
// recording go to SECTIONS_OUTPUT (default .impeccable/review/); keep them
// out of Git and attach them to the pull request instead.
const origin = "http://localhost:3188";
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
const devices = [
  ["desktop", 1280, 900],
  ["mobile", 390, 844],
];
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
  // Keep rounds in vocabulary order so the scoped round is predictable.
  await context.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return { context, page };
}
const { context, page } = await open();
const state = async () =>
  (await (await context.request.get(origin + "/api/state")).json()).state;
const vocabularySelect = () => page.locator("#vocabulary-section");
const practiceSelect = () => page.locator("#practice-section");
const optionTexts = (select) =>
  select.evaluate((element) =>
    [...element.options].map((option) => option.textContent),
  );
const optionValues = (select) =>
  select.evaluate((element) =>
    [...element.options].map((option) => option.value),
  );
// Native <option> cannot hold <bdi>, so a name ends with a left-to-right mark.
const withMark = (label) => `${label}\u200E`;
/** The select and every option are dir=ltr; values never carry direction marks. */
async function assertLtrPicker(select, expectedValues) {
  assert.equal(await select.getAttribute("dir"), "ltr");
  assert.deepEqual(
    await select.evaluate((element) =>
      [...element.options].map((option) => option.getAttribute("dir")),
    ),
    expectedValues.map(() => "ltr"),
  );
  const values = await optionValues(select);
  assert.deepEqual(values, expectedValues);
  for (const value of values)
    assert.doesNotMatch(
      value,
      /[\u2068\u2069\u200E]/u,
      "option values are plain",
    );
}
const noOverflow = () =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
async function settle() {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}
/**
 * axe-core on the current screen at one width. Serious and critical
 * violations fail the check at the end of the run (after every screen has
 * been scanned, so one run lists them all); moderate and minor are reported.
 */
const impacts = ["critical", "serious", "moderate", "minor"];
const axeRows = [];
const axeBlocking = [];
async function axe(name, device) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const counts = Object.fromEntries(impacts.map((impact) => [impact, 0]));
  const rest = [];
  for (const violation of violations) {
    counts[violation.impact] += violation.nodes.length;
    const where = violation.nodes
      .map((node) => node.target.join(" "))
      .join(", ");
    if (violation.impact === "serious" || violation.impact === "critical")
      axeBlocking.push(
        `${name} ${device}: ${violation.id} (${violation.impact}) at ${where}`,
      );
    else rest.push(`${violation.id} (${violation.impact}) at ${where}`);
  }
  axeRows.push({ name, device, counts, rest });
}
let axePrinted = false;
/** Prints the axe table; also called on failure so earlier scans still show. */
function printAxe() {
  if (axePrinted || !axeRows.length) return;
  axePrinted = true;
  const lines = ["axe (nodes by impact: critical/serious/moderate/minor):"];
  for (const { name, device, counts, rest } of axeRows)
    lines.push(
      `  ${name} ${device}: ${impacts.map((impact) => counts[impact]).join("/")}` +
        (rest.length ? ` — ${rest.join("; ")}` : ""),
    );
  console.log(lines.join("\n"));
}
function reportAxe() {
  printAxe();
  assert.deepEqual(axeBlocking, [], "no serious or critical axe violations");
}

const captured = [];
const targetRows = [];
/** Presses Tab until the element matching `selector` has keyboard focus. */
async function tabTo(selector) {
  for (let step = 0; step < 120; step++) {
    if (
      await page.evaluate((s) => document.activeElement?.matches(s), selector)
    )
      return;
    await page.keyboard.press("Tab");
  }
  assert.fail(`Tab never reached ${selector}`);
}
/** The focused element shows the shared 3px focus ring. */
const focusRing = () =>
  page.evaluate(() => {
    const element = document.activeElement;
    const style = getComputedStyle(element);
    return {
      visible: element.matches(":focus-visible"),
      style: style.outlineStyle,
      width: style.outlineWidth,
    };
  });
async function capture(name, { scrollTop = true } = {}) {
  for (const [device, width, height] of devices) {
    await page.setViewportSize({ width, height });
    await settle();
    if (scrollTop) await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await noOverflow(), true, `${name} overflows at ${width}px`);
    if (device === "mobile") {
      const targets = await smallTargets();
      assert.ok(targets.measured > 0, `${name}: touch targets were measured`);
      targetRows.push(
        `  ${name}: ${targets.measured} controls, smallest ${targets.min}px`,
      );
      assert.deepEqual(
        targets.small,
        [],
        `${name}: section controls are at least 44px tall at 390px`,
      );
      // The stacked picker stays compact: no stretched select boxes.
      const wraps = await page
        .locator(".section-picker .select-wrap:not(:has(select[size]))")
        .evaluateAll((items) =>
          items.map((item) => item.getBoundingClientRect().height),
        );
      for (const height of wraps)
        assert.ok(height <= 56, `${name}: picker is ${height}px tall at 390px`);
    }
    const path = new URL(`sections-${name}-${device}.jpg`, output).pathname;
    await page.screenshot({ path, fullPage: true, animations: "disabled" });
    captured.push(path);
    await axe(name, device);
  }
  // Tablet width is checked for overflow only, without a screenshot.
  await page.setViewportSize({ width: 768, height: 1024 });
  await settle();
  assert.equal(await noOverflow(), true, `${name} overflows at 768px`);
  await page.setViewportSize({ width: 1280, height: 900 });
}
/** Visible section controls, and those shorter than a 44px touch target. */
const smallTargets = () =>
  page.evaluate(() => {
    const visible = [
      ...document.querySelectorAll(
        ".section-picker select, .section-picker .button, #word-section, .empty .button, .session-summary .button",
      ),
    ].filter((element) => element.getClientRects().length);
    return {
      measured: visible.length,
      min: Math.min(
        ...visible.map((element) =>
          Math.round(element.getBoundingClientRect().height),
        ),
      ),
      small: visible
        .filter((element) => element.getBoundingClientRect().height < 44)
        .map((element) => element.id || element.textContent),
    };
  });
/**
 * Reaches the select with Tab and checks its focus ring, then changes it:
 * by type-ahead for Latin names, by value for Hebrew ones (see below).
 */
async function chooseWithKeyboard(select, label) {
  const id = await select.getAttribute("id");
  await page.locator("#main").focus();
  for (let step = 0; step < 60; step++) {
    if ((await page.evaluate(() => document.activeElement?.id)) === id) break;
    await page.keyboard.press("Tab");
  }
  assert.equal(await page.evaluate(() => document.activeElement?.id), id);
  const outline = await select.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      visible: element.matches(":focus-visible"),
      style: style.outlineStyle,
      width: style.outlineWidth,
    };
  });
  assert.deepEqual(outline, { visible: true, style: "solid", width: "3px" });
  // Type-ahead: typing an option's name selects it without opening the menu.
  // (Headless Chrome on macOS opens a popup on arrow keys that it cannot drive.)
  // Hebrew has no key events to type with in Playwright (it inserts text), so
  // those names are chosen with selectOption (by value) after the focus checks.
  // So Hebrew type-ahead itself is not proven here; the Latin names are.
  if (/[^\x00-\x7f]/u.test(label)) await select.selectOption({ value: label });
  else await page.keyboard.type(label);
  assert.equal(await select.inputValue(), label);
  // Let React re-render (a new round may mount) before checking focus.
  await settle();
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    id,
    "focus stays on the picker",
  );
}

try {
  const before = await state();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  // Sections are subject headings of the doc tab "חוברת מתכללת", so the picker
  // follows booklet order, not the order the words were added in.
  const bookletOrder = [
    "ימים, חודשים ושעות",
    "שגרה יומיומית ופעלים",
    "תיאור אנשים ומקומות",
    "הבית שלי: חדרים ורהיטים",
    "מזג האוויר ועונות השנה",
    "Unsorted",
  ];
  const people = "תיאור אנשים ומקומות";
  const home = "הבית שלי: חדרים ורהיטים";
  const counts = new Map();
  for (const word of before.words) {
    const label = word.section ?? "Unsorted";
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  assert.deepEqual([...counts.keys()].sort(), [...bookletOrder].sort());
  const expected = new Map(
    bookletOrder.map((label) => [label, counts.get(label)]),
  );
  assert.equal(expected.get(people), 5);
  assert.equal(expected.get("Unsorted"), 2);

  // All sections: grouped under headings, counts from /api/state.
  await page.goto(origin + "/#/vocabulary");
  await vocabularySelect().waitFor();
  assert.deepEqual(await optionTexts(vocabularySelect()), [
    `All sections (${before.words.length})`,
    ...[...expected].map(([label, count]) => `${withMark(label)} (${count})`),
  ]);
  assert.deepEqual(await page.locator(".vocab-group h2").allTextContents(), [
    ...expected.keys(),
  ]);
  // Hebrew names render right-to-left inside the LTR page.
  await assertLtrPicker(vocabularySelect(), ["", ...bookletOrder]);
  assert.deepEqual(
    await page
      .locator(".vocab-group h2 bdi")
      .evaluateAll((names) =>
        names.map((name) => [
          name.getAttribute("dir"),
          getComputedStyle(name).direction,
        ]),
      ),
    bookletOrder.map((label) => ["auto", label === "Unsorted" ? "ltr" : "rtl"]),
  );
  // Booklet headings carry a quiet English label; Unsorted has none.
  assert.deepEqual(
    await page
      .locator(".vocab-group-heading .section-en")
      .evaluateAll((labels) =>
        labels.map((label) => [label.textContent, label.getAttribute("lang")]),
      ),
    [
      ["Days, months & time", "en"],
      ["Daily routine & verbs", "en"],
      ["Describing people & places", "en"],
      ["My home: rooms & furniture", "en"],
      ["Weather & seasons", "en"],
    ],
  );
  // Unsorted gets a plain note in the same place; each count sits at the end.
  assert.equal(
    await page.locator(".vocab-group-heading .section-note").textContent(),
    "Words without a section",
  );
  assert.deepEqual(
    await page.locator(".vocab-group-heading .section-count").allTextContents(),
    [...expected.values()].map(
      (count) => `${count} ${count === 1 ? "word" : "words"}`,
    ),
  );
  // Hebrew headings are their own RTL blocks whose font stack falls through
  // to system faces with Hebrew (this reads the declared stack, not the face
  // the platform picked).
  const heading = await page
    .locator(".vocab-group h2")
    .first()
    .evaluate((name) => ({
      lang: name.getAttribute("lang"),
      direction: getComputedStyle(name).direction,
      font: getComputedStyle(name.querySelector("bdi")).fontFamily,
      tracking: getComputedStyle(name.querySelector("bdi")).letterSpacing,
    }));
  assert.equal(heading.lang, "he");
  assert.equal(heading.direction, "rtl");
  assert.match(heading.font, /system-ui/u);
  assert.match(heading.tracking, /^(0px|normal)$/u);
  const dueToday = before.words.filter((word) => word.due <= today).length;
  assert.equal(
    await page.locator("#vocabulary-section-summary").textContent(),
    `${before.words.length} words · ${dueToday} due today · ${expected.size} sections`,
  );
  for (const [label, count] of expected)
    assert.equal(
      await page
        .getByRole("region", { name: label, exact: true })
        .locator(".vocab-entry")
        .count(),
      count,
    );
  await capture("all");

  // One section, chosen by keyboard alone.
  await chooseWithKeyboard(vocabularySelect(), people);
  // The summary under the picker gives counts and the English label; the
  // Hebrew name is in the select, so it is not repeated inside a sentence.
  await page
    .locator("#vocabulary-section-summary")
    .filter({ hasText: "5 words · 5 due today · Describing people & places" })
    .waitFor();
  assert.equal(
    await vocabularySelect().getAttribute("aria-describedby"),
    "vocabulary-section-summary",
  );
  assert.equal(await page.locator(".vocab-group").count(), 0);
  assert.deepEqual(
    await page
      .locator(".vocab-entry .word-title")
      .evaluateAll((titles) =>
        titles.map((title) => title.firstChild.textContent),
      ),
    ["mamă", "frate", "fată", "tată", "bunic"],
  );
  await capture("one-section");

  // Search stays inside the section.
  const search = page.getByPlaceholder("Find a word or meaning");
  await search.fill("rain");
  await page.getByRole("heading", { name: "No matching words yet" }).waitFor();
  await search.fill("father");
  assert.deepEqual(
    await page
      .locator(".vocab-entry .word-title")
      .evaluateAll((titles) =>
        titles.map((title) => title.firstChild.textContent),
      ),
    ["tată", "bunic"],
  );
  await search.fill("");

  // A reload keeps the chosen section for this tab.
  await page.reload();
  await vocabularySelect().waitFor();
  assert.equal(await vocabularySelect().inputValue(), people);

  // Unsorted lists the self-added words that have no section.
  await vocabularySelect().selectOption({ value: "Unsorted" });
  await page
    .locator("#vocabulary-section-summary")
    .filter({ hasText: "2 words · 0 due today · Words without a section" })
    .waitFor();
  assert.deepEqual(
    await page.locator(".vocab-entry .word-title").allTextContents(),
    ["uneoriAdded by you", "astăziAdded by you"],
  );
  await capture("unsorted");

  // Search across all sections names each word's section.
  await vocabularySelect().selectOption({ value: "" });
  await search.fill("a");
  assert.equal(await page.locator(".vocab-group").count(), 0);
  // The tag pairs the Hebrew name (its own RTL block) with the English label.
  const tag = page
    .locator(".vocab-entry", { hasText: "pisică" })
    .locator(".word-section");
  assert.deepEqual(
    await tag
      .locator(":scope > span")
      .evaluateAll((parts) =>
        parts.map((part) => [
          part.textContent,
          part.getAttribute("lang"),
          getComputedStyle(part).direction,
        ]),
      ),
    [
      [home, "he", "rtl"],
      ["My home: rooms & furniture", "en", "ltr"],
    ],
  );
  // The search box shows one focus ring around the whole field.
  await search.focus();
  assert.equal(
    await page
      .locator(".search-field")
      .evaluate((field) => getComputedStyle(field).outlineStyle),
    "solid",
  );
  await capture("search-all");
  await search.fill("");

  // Practice this section starts a round with only that section's words.
  await vocabularySelect().selectOption({ value: people });
  await page
    .getByRole("button", {
      name: `Practice this section: ${people}, 5 words due`,
      exact: true,
    })
    .click();
  await practiceSelect().waitFor();
  assert.equal(await practiceSelect().inputValue(), people);
  // The picker heads the study card: the section is the round's scope.
  assert.equal(
    await page.locator(".review-workspace > .section-picker").count(),
    1,
  );
  // The live summary under the picker announces the round.
  const status = page
    .getByRole("status")
    .filter({ hasText: "5 of 5 due words · Describing people & places" });
  await status.waitFor();
  assert.equal(await status.getAttribute("id"), "practice-section-summary");
  assert.equal(
    await status.locator('span[lang="en"]').textContent(),
    "Describing people & places",
  );
  // Each option reads "<name + LRM> (<n> due)" with counts from /api/state.
  const dueByLabel = new Map();
  for (const word of before.words) {
    const label = word.section ?? "Unsorted";
    dueByLabel.set(
      label,
      (dueByLabel.get(label) ?? 0) + (word.due <= today ? 1 : 0),
    );
  }
  await assertLtrPicker(practiceSelect(), ["", ...bookletOrder]);
  const practiceTexts = await optionTexts(practiceSelect());
  assert.deepEqual(
    practiceTexts.slice(1),
    bookletOrder.map(
      (label) => `${withMark(label)} (${dueByLabel.get(label)} due)`,
    ),
  );
  assert.equal(
    practiceTexts[bookletOrder.indexOf(people) + 1],
    `${withMark(people)} (5 due)`,
  );
  await page.getByText("Practice 5 words", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("progressbar", { name: "Words reviewed" })
      .getAttribute("aria-valuemax"),
    "5",
  );
  await capture("practice-people");
  // A native dropdown may not render in headless screenshots, so also show the
  // picker as an expanded list: every option with its Hebrew name and count.
  await practiceSelect().evaluate((select) => (select.size = 7));
  await capture("picker-list", { scrollTop: false });
  await practiceSelect().evaluate((select) => select.removeAttribute("size"));
  const roundWords = [];
  for (let step = 0; step < 5; step++) {
    roundWords.push(
      await page
        .locator(".written-recall h2, .written-recall h3")
        .first()
        .textContent(),
    );
    if (step === 0) {
      // Remembering mamă moves it to a later date; the round's due count
      // stays the one it started with.
      await page.locator("#practice-answer").fill("mother");
      await page.locator("#practice-answer").press("Enter");
      await page
        .getByRole("heading", { name: "Correct", exact: true })
        .waitFor();
    } else
      await page
        .getByRole("button", { name: "I don’t know", exact: true })
        .click();
    await page.waitForTimeout(450);
    await page.getByRole("button", { name: "Next word", exact: true }).click();
    if (step === 0)
      await page
        .getByRole("status")
        .filter({ hasText: "5 of 5 due words · Describing people & places" })
        .waitFor();
  }
  assert.deepEqual(roundWords, ["mamă", "frate", "fată", "tată", "bunic"]);

  // Switching by keyboard to a section with due words starts its round; the
  // recall card mounts without taking focus off the picker.
  await chooseWithKeyboard(practiceSelect(), home);
  await page.locator("#practice-answer").waitFor();
  await page.getByText("Word 1 of 1", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    "practice-section",
    "focus stays on the picker when a round with words starts",
  );
  await chooseWithKeyboard(practiceSelect(), "Unsorted");
  await page
    .getByRole("heading", { name: "Nothing due in this section today." })
    .waitFor();
  // The empty state names the next review date instead of a dead end.
  const nothingDue = await page
    .getByRole("status")
    .filter({ hasText: /^No words due today · next review / })
    .textContent();
  assert.match(
    nothingDue,
    /^No words due today · next review \w{3} \d{1,2} \w{3} · Words without a section$/u,
  );
  await page
    .locator(".empty p", {
      hasText: "All 2 words wait for a later review date",
    })
    .waitFor();
  await capture("practice-nothing-due");
  await page
    .getByRole("button", { name: "Go over this section anyway", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({
      hasText:
        "Going over 2 of 2 words · earliest due first · Words without a section",
    })
    .waitFor();
  await page.getByText("Word 1 of 2", { exact: true }).waitFor();
  // Finish the round with correct answers to reach the round summary.
  const meanings = { uneori: "sometimes", astăzi: "today" };
  for (let step = 0; step < 2; step++) {
    const word = await page
      .locator(".written-recall h2, .written-recall h3")
      .first()
      .textContent();
    await page.locator("#practice-answer").fill(meanings[word]);
    await page.locator("#practice-answer").press("Enter");
    await page.getByRole("heading", { name: "Correct", exact: true }).waitFor();
    await page.waitForTimeout(450);
    await page.getByRole("button", { name: "Next word", exact: true }).click();
  }
  await page
    .getByRole("heading", { name: "A little more familiar.", exact: true })
    .waitFor();
  await page
    .getByRole("status")
    .filter({
      hasText:
        "Round finished · nothing left due today · Words without a section",
    })
    .waitFor();
  await capture("practice-summary");

  // Edit a word's section and see it persist; nothing else changes.
  // Wait for the five due-word ratings to save before taking the baseline.
  // The two Unsorted words were gone over before their date and remembered,
  // so they keep their schedule and add no review.
  let midway = await state();
  for (let tries = 0; midway.reviewCount < before.reviewCount + 5; tries++) {
    assert.ok(tries < 50, "practice ratings were saved");
    await page.waitForTimeout(200);
    midway = await state();
  }
  assert.equal(midway.reviewCount, before.reviewCount + 5);
  for (const romanian of ["uneori", "astăzi"]) {
    const was = before.words.find((word) => word.romanian === romanian);
    const now = midway.words.find((word) => word.romanian === romanian);
    assert.deepEqual(
      [now.due, now.successes, now.stage],
      [was.due, was.successes, was.stage],
      `${romanian} keeps its schedule after an early go-over`,
    );
  }
  await page.goto(origin + "/#/vocabulary");
  await vocabularySelect().selectOption({ value: "Unsorted" });
  // Keyboard only: Tab to the word's edit button, open it with Enter, then
  // Tab to the Section field; each stop shows the focus ring.
  await page.locator("#main").focus();
  await tabTo('[aria-label="Edit uneori"]');
  assert.deepEqual(await focusRing(), {
    visible: true,
    style: "solid",
    width: "3px",
  });
  await page.keyboard.press("Enter");
  await page.locator("#word-section").waitFor();
  await tabTo("#word-section");
  assert.deepEqual(await focusRing(), {
    visible: true,
    style: "solid",
    width: "3px",
  });
  assert.equal(await page.locator("#word-section").inputValue(), "");
  assert.deepEqual(
    await page
      .locator("#word-section-options option")
      .evaluateAll((options) => options.map((option) => option.value)),
    [
      "מדינות ולאומים",
      "ימים, חודשים ושעות",
      "אוכל, שתייה והזמנות במסעדה",
      "קניות, מחירים, צבעים ובגדים",
      "שגרה יומיומית ופעלים",
      "תיאור אנשים ומקומות",
      "התמצאות בעיר, תחבורה והנחיות",
      "הבית שלי: חדרים ורהיטים",
      "מזג האוויר ועונות השנה",
      "זמן פנוי ותחביבים",
      "הגוף והבריאות: אצל הרופא",
      "תוכניות לעתיד",
      "מה עשית אתמול? זמן עבר",
      "נסיעות: שדה התעופה והמלון",
      "חזרה מסכמת ומבחן עצמי לרמת A1",
    ],
    "the suggestions are the 15 booklet headings in booklet order",
  );
  assert.equal(await page.locator("#word-section").getAttribute("dir"), "auto");
  const hobbies = "זמן פנוי ותחביבים";
  await page.locator("#word-section").fill(hobbies);
  // The hint confirms a booklet match in English; the field switches to Hebrew.
  assert.equal(
    await page.locator("#section-help").textContent(),
    "Booklet section · Free time & hobbies",
  );
  assert.equal(await page.locator("#word-section").getAttribute("lang"), "he");
  await capture("edit-form");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByText("Shared space · Saved", { exact: true }).waitFor();
  await page.waitForFunction(async () =>
    (await (await fetch("/api/state")).json()).state.words.some(
      (word) =>
        word.romanian === "uneori" && word.section === "זמן פנוי ותחביבים",
    ),
  );
  const after = await state();
  assert.equal(after.words.length, midway.words.length);
  const changes = after.words.flatMap((word, index) => {
    const old = midway.words[index];
    return Object.keys({ ...old, ...word })
      .filter((key) => JSON.stringify(old[key]) !== JSON.stringify(word[key]))
      .map((key) => `${word.romanian}.${key}`);
  });
  assert.deepEqual(changes, ["uneori.section"]);
  assert.deepEqual(after.lessons, midway.lessons);
  assert.deepEqual(after.homework, midway.homework);
  assert.equal(after.reviewCount, midway.reviewCount);
  await page.reload();
  await vocabularySelect().waitFor();
  // Booklet order: Free time & hobbies (item 10) follows the home section (8)
  // and weather (9); Unsorted now holds one word.
  assert.deepEqual(
    (await optionTexts(vocabularySelect())).slice(1),
    [
      ["ימים, חודשים ושעות", 1],
      ["שגרה יומיומית ופעלים", 1],
      ["תיאור אנשים ומקומות", 5],
      ["הבית שלי: חדרים ורהיטים", 2],
      ["מזג האוויר ועונות השנה", 1],
      ["זמן פנוי ותחביבים", 1],
      ["Unsorted", 1],
    ].map(([label, count]) => `${withMark(label)} (${count})`),
  );
  await context.close();
  console.log(["Touch targets at 390px:", ...targetRows].join("\n"));
  reportAxe();

  // A short recording: pick a section, then practice it.
  const videoDir = join(new URL(output).pathname, "recordings");
  await rm(videoDir, { recursive: true, force: true });
  const size = { width: 1280, height: 900 };
  const recorded = await open({
    viewport: size,
    recordVideo: { dir: videoDir, size },
  });
  const pause = (ms = 700) => recorded.page.waitForTimeout(ms);
  await recorded.page.goto(origin + "/#/vocabulary");
  await recorded.page.locator("#vocabulary-section").waitFor();
  await pause(1200);
  await recorded.page
    .locator("#vocabulary-section")
    .selectOption({ value: people });
  await pause(1500);
  await recorded.page
    .getByRole("button", {
      name: new RegExp(`^Practice this section: ${people}, `, "u"),
    })
    .click();
  await pause(1500);
  // Earlier steps rescheduled some of these words, so answer whichever
  // word the round opens with.
  const shown = await recorded.page
    .locator(".written-recall h2, .written-recall h3")
    .first()
    .textContent();
  const meaning = after.words.find((word) => word.romanian === shown).meaning;
  await recorded.page.locator("#practice-answer").fill(meaning);
  await pause();
  await recorded.page.locator("#practice-answer").press("Enter");
  await recorded.page
    .getByRole("heading", { name: "Correct", exact: true })
    .waitFor();
  await pause(1500);
  await recorded.context.close();
  const [video] = await readdir(videoDir);
  assert.ok(video, "Playwright wrote a recording");
  const videoPath = join(new URL(output).pathname, "sections-walkthrough.webm");
  await rename(join(videoDir, video), videoPath);
  await rm(videoDir, { recursive: true, force: true });
  captured.push(videoPath);

  console.log(
    [
      "Verified sections: picker follows the booklet's subject order with option counts matching /api/state, select and options are dir=ltr with Hebrew names closed by a left-to-right mark so counts stay in order (plain option values) and English secondary labels, grouped headings, the picker reached by Tab with a visible focus outline (Latin names chosen by type-ahead; Hebrew names by value, since Playwright can't type Hebrew keys), search inside a section with a bilingual section tag, a reload keeps the section, Unsorted shows the self-added words, Practice this section runs only that section's words with the picker heading the card, the round's due count stays frozen after a rating, switching to a section with due words keeps focus on the picker, Go over this section anyway keeps remembered early words on their schedule, editing a word's section persists and changes only that field. No horizontal overflow at 390, 768 and 1280; no serious or critical axe violations at 1280 and 390. No external requests allowed.",
      ...captured,
    ].join("\n"),
  );
} finally {
  printAxe();
  await browser.close();
}
