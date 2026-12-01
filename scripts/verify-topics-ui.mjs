import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import { TOPIC_GROUPS, topicSphere, topicSpheres } from "../src/topics.ts";

// Run against a fresh `npm run preview:teacher`. The preview has no topic
// assignments, so GET /api/topics is answered here with invented rows keyed to
// the preview's own words, plus one spelling that is not on its list.
// Screenshots go to .impeccable/review/; keep them out of Git.
const origin = process.env.ORIGIN ?? "http://localhost:3188";
const output = new URL("../.impeccable/review/", import.meta.url);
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
const assignments = [
  { id: "verify-family-mama", wordKey: "mamă", sphere: "family" },
  { id: "verify-family-bunic", wordKey: "bunic", sphere: "family" },
  { id: "verify-time-luni", wordKey: "luni", sphere: "time" },
  { id: "verify-time-uneori", wordKey: "uneori", sphere: "time" },
  { id: "verify-time-astazi", wordKey: "astăzi", sphere: "time" },
  { id: "verify-time-marti", wordKey: "marți", sphere: "time" },
  { id: "verify-people-frate", wordKey: "frate", sphere: "people" },
  { id: "verify-people-tata", wordKey: "tată", sphere: "people" },
];
let topicRequests = 0;
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
});
await context.route("**/*", (route) =>
  new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort(),
);
// Registered last, so it answers before the catch-all above.
await context.route(`${origin}/api/topics`, (route) => {
  topicRequests += 1;
  return route.fulfill({ json: { assignments } });
});
async function load(hash) {
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/" + hash);
  return page;
}
const page = await load("preview/student");
await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();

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
const headingLevels = () =>
  page.evaluate(() =>
    [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")]
      .filter((heading) => heading.getClientRects().length)
      .map((heading) => Number(heading.tagName[1])),
  );
/** The topic screen's own buttons (not the app toolbar), and those under 44px. */
const smallTargets = () =>
  page.evaluate(() => {
    const visible = [...document.querySelectorAll("#main button")].filter(
      (button) =>
        !button.closest(".workspace-toolbar, .sync-status") &&
        button.getClientRects().length,
    );
    const height = (button) =>
      Math.round(button.getBoundingClientRect().height);
    return {
      measured: visible.length,
      min: Math.min(...visible.map(height)),
      small: visible
        .filter((button) => button.getBoundingClientRect().height < 44)
        .map((button) => `${button.textContent.trim().slice(0, 40)} ${height(button)}px`),
    };
  });
const axe = axeGate();
const captured = [];
const targetRows = [];
const layoutRows = [];

// `measureTargets` is false for the detail page: its "All topics" link and Study
// button predate this change (the app-wide button floor is 43px), so only the
// cards this PR touches are held to 44px.
async function capture(name, check, measureTargets = true) {
  for (const [device, width, height] of devices) {
    await page.setViewportSize({ width, height });
    await settle();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await noOverflow(), true, `${name} overflows at ${width}px`);
    const levels = await headingLevels();
    assert.equal(levels[0], 1, `${name} starts with its h1 at ${width}px`);
    assert.equal(
      levels.filter((level) => level === 1).length,
      1,
      `${name} has one h1 at ${width}px`,
    );
    levels.forEach((level, index) =>
      assert.ok(
        index === 0 || level <= levels[index - 1] + 1,
        `${name} skips a heading level at ${width}px: ${levels.join(" ")}`,
      ),
    );
    if (check) await check(width);
    if (device === "mobile" && measureTargets) {
      const targets = await smallTargets();
      assert.ok(targets.measured > 0, `${name}: touch targets were measured`);
      targetRows.push(
        `  ${name}: ${targets.measured} buttons, smallest ${targets.min}px`,
      );
      assert.deepEqual(
        targets.small,
        [],
        `${name}: buttons are at least 44px tall at 390px`,
      );
    }
    const path = new URL(`topics-${name}-${device}.jpg`, output).pathname;
    await page.screenshot({ path, fullPage: true, animations: "disabled" });
    captured.push(path);
    await axe.scan(page, name, device);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** Two labelled groups, every topic once, Hebrew names right-to-left. */
async function checkCoverage(width) {
  assert.deepEqual(await headingLevels(), [1, 2, 2]);
  assert.deepEqual(
    await page.locator(".topic-group > h2").allTextContents(),
    TOPIC_GROUPS.map((group) => group.label),
  );
  for (const group of TOPIC_GROUPS)
    assert.deepEqual(
      await page
        .getByRole("region", { name: group.label, exact: true })
        .locator(".topic-card .topic-english")
        .allTextContents(),
      topicSpheres
        .filter((sphere) => sphere.group === group.id)
        .map((sphere) => sphere.en),
      `${group.label} holds its topics in order at ${width}px`,
    );
  assert.deepEqual(
    await page
      .locator(".topic-card .topic-hebrew")
      .evaluateAll((names) =>
        names.map((name) => [
          name.textContent,
          name.getAttribute("lang"),
          getComputedStyle(name).direction,
        ]),
      ),
    topicSpheres.map((sphere) => [sphere.he, "he", "rtl"]),
  );
  // A group heading ranks below the h1 and above the card names, and sits
  // nearer its own cards than the content before it.
  const layout = await page.evaluate(() => {
    const size = (element) => parseFloat(getComputedStyle(element).fontSize);
    const h1 = size(document.querySelector("h1"));
    const card = size(document.querySelector(".topic-card .topic-english"));
    return [...document.querySelectorAll(".topic-group")].map((section) => {
      const heading = section.querySelector("h2").getBoundingClientRect();
      const grid = section.querySelector(".topic-grid").getBoundingClientRect();
      const before = section.previousElementSibling.getBoundingClientRect();
      return {
        h1,
        h2: size(section.querySelector("h2")),
        card,
        above: Math.round(heading.top - before.bottom),
        below: Math.round(grid.top - heading.bottom),
      };
    });
  });
  for (const row of layout) {
    assert.ok(
      row.h1 > row.h2 && row.h2 > row.card,
      `heading sizes at ${width}px: ${JSON.stringify(row)}`,
    );
    assert.ok(
      row.above > row.below,
      `group heading spacing at ${width}px: ${JSON.stringify(row)}`,
    );
  }
  layoutRows.push(
    `  ${width}px: ` +
      layout
        .map(
          (row) =>
            `h2 ${row.h2}px (h1 ${row.h1}px, card name ${row.card}px), ${row.above}px above, ${row.below}px below`,
        )
        .join("; "),
  );
}

try {
  const { words } = (
    await (await context.request.get(origin + "/api/state")).json()
  ).state;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  /** What a topic should count, read off /api/state and the mocked rows. */
  function expected(sphere) {
    const keys = assignments
      .filter((row) => row.sphere === sphere)
      .map((row) => row.wordKey);
    const matched = words.filter((word) => keys.includes(word.romanian));
    const stage = (name) =>
      matched.filter((word) => word.stage === name).length;
    return {
      words: matched,
      known: stage("familiar"),
      learning: stage("learning"),
      new: stage("new"),
      practiceDone: matched.length - stage("new"),
      due: matched.filter((word) => word.due <= today).length,
      missing: keys.filter((key) => !words.some((w) => w.romanian === key))
        .length,
    };
  }
  const time = expected("time");
  const people = expected("people");
  // luni, uneori and astăzi are preview words; marți is not.
  assert.deepEqual([time.words.length, time.missing], [3, 1]);
  assert.deepEqual([people.words.length, people.missing], [2, 0]);
  const counts = (topic) => [
    `${topic.known} known`,
    `${topic.learning} learning`,
    `${topic.new} new`,
  ];
  const timeSphere = topicSphere("time");
  const peopleSphere = topicSphere("people");

  // Coverage: the intro counts each group from the table.
  await page.goto(origin + "/#/topics");
  await page
    .getByRole("heading", { level: 1, name: "Which topics are thin." })
    .waitFor();
  await page.locator(".topic-card").first().waitFor();
  assert.ok(topicRequests > 0, "the page read the mocked /api/topics");
  const inGroup = (id) =>
    topicSpheres.filter((sphere) => sphere.group === id).length;
  assert.match(
    await page.locator(".page-heading p").textContent(),
    new RegExp(
      `^${inGroup("exam")} topics from the B1 exam and ${inGroup("everyday")} for everyday language\\. Known means familiar`,
      "u",
    ),
  );
  assert.equal(await page.locator(".topic-card").count(), topicSpheres.length);
  const timeCard = page
    .getByRole("region", { name: "Everyday language", exact: true })
    .locator(".topic-card", { hasText: timeSphere.en });
  assert.deepEqual(
    await timeCard.locator(".topic-counts > span").allTextContents(),
    counts(time),
  );
  // Every topic has no known word, so the one with most new words is thinnest.
  assert.equal(
    await page.locator(".topic-weak").textContent(),
    `The thinnest topic is ${timeSphere.en}, ${timeSphere.he}: ${time.known} of ${time.words.length} known.`,
  );
  await capture("coverage", checkCoverage);

  // Keyboard only: Tab past the exam topics to the first everyday topic.
  await page.locator("#main").focus();
  await tabTo('[aria-labelledby="topic-group-everyday"] .topic-card');
  assert.deepEqual(await focusRing(), {
    visible: true,
    style: "solid",
    width: "3px",
  });
  assert.equal(
    await page.evaluate(
      () => document.activeElement.querySelector(".topic-english").textContent,
    ),
    timeSphere.en,
  );
  await page.keyboard.press("Enter");
  const title = page.getByRole("heading", { level: 1 });
  await title.filter({ hasText: timeSphere.he }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), "#/topics?pack=time");
  assert.deepEqual(
    await title.evaluate((heading) => [
      heading.textContent,
      heading.getAttribute("lang"),
      getComputedStyle(heading).direction,
    ]),
    [timeSphere.he, "he", "rtl"],
  );
  const stats = page.locator(".topic-detail-stats p");
  assert.deepEqual(await stats.first().locator("span").allTextContents(), counts(time));
  assert.equal(
    await stats.nth(1).textContent(),
    `Practice done ${time.practiceDone} of ${time.words.length} · ` +
      (time.due ? `${time.due} due today` : "nothing due today"),
  );
  assert.equal(
    await stats.nth(2).textContent(),
    "1 assigned spelling is not on your list, so it is not counted.",
  );
  assert.deepEqual(
    await page.locator(".topic-word-ro").allTextContents(),
    ["familiar", "learning", "new"].flatMap((stage) =>
      time.words
        .filter((word) => word.stage === stage)
        .map((word) => word.romanian),
    ),
  );
  await capture("detail", undefined, false);

  // Study this pack, by keyboard, opens a round limited to the topic.
  await page.locator("#main").focus();
  await tabTo(".topic-actions .button");
  assert.deepEqual(await focusRing(), {
    visible: true,
    style: "solid",
    width: "3px",
  });
  await page.keyboard.press("Enter");
  await page.locator(".topic-practice-bar").waitFor();
  assert.equal(
    await page.evaluate(() => location.hash),
    "#/practice?topic=time",
  );
  assert.deepEqual(
    await page.locator(".topic-practice-names > span").allTextContents(),
    [timeSphere.he, timeSphere.en, timeSphere.ro],
  );
  await settle();
  const practicePath = new URL("topics-practice-desktop.jpg", output).pathname;
  await page.screenshot({ path: practicePath, fullPage: true });
  captured.push(practicePath);

  // A direct load opens a pack; an unknown pack falls back to all topics.
  const direct = await load("#/topics?pack=people");
  await direct
    .getByRole("heading", { level: 1, name: peopleSphere.he, exact: true })
    .waitFor();
  assert.equal(
    await direct.evaluate(() => location.hash),
    "#/topics?pack=people",
  );
  assert.deepEqual(
    await direct
      .locator(".topic-detail-stats p")
      .first()
      .locator("span")
      .allTextContents(),
    counts(people),
  );
  await direct.close();
  const unknown = await load("#/topics?pack=nope");
  await unknown
    .getByRole("heading", { level: 1, name: "Which topics are thin." })
    .waitFor();
  assert.equal(await unknown.evaluate(() => location.hash), "#/topics");
  await unknown.close();

  console.log(["Group headings:", ...layoutRows].join("\n"));
  console.log(["Touch targets at 390px:", ...targetRows].join("\n"));
  axe.report();
  console.log(
    [
      `Verified topics: ${topicSpheres.length} cards in two labelled groups (${TOPIC_GROUPS.map((group) => `${group.label} ${inGroup(group.id)}`).join(", ")}) under one h1 with h2 group headings, the intro counts from the table, Hebrew names lang=he and right-to-left, the thinnest-topic callout naming an everyday topic, Tab to an everyday card with the 3px focus ring and Enter to its pack (#/topics?pack=time) with counts matching /api/state and the mocked rows, Study this pack by keyboard to #/practice?topic=time with the practice bar naming the topic, a direct load of #/topics?pack=people, and #/topics?pack=nope falling back to #/topics. Topic buttons at least 44px at 390. No horizontal overflow at 1280 and 390; no serious or critical axe violations on coverage and detail at both widths. No external requests allowed.`,
      ...captured,
    ].join("\n"),
  );
} finally {
  axe.print();
  await browser.close();
}
