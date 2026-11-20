import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
const origin = "http://localhost:3188";
const output = new URL("../.impeccable/review/", import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
});
await context.route("**/*", (route) =>
  new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort(),
);
// Keep the grading scenario deterministic; exercise a different shuffle below.
await context.addInitScript(() => {
  Math.random = () => 0.999999;
  const synthesis = new EventTarget();
  const speech = { voices: [], calls: [], current: null, cancels: 0 };
  synthesis.getVoices = () => speech.voices;
  synthesis.cancel = () => {
    speech.current = null;
    speech.cancels++;
  };
  synthesis.speak = (utterance) => {
    speech.current = utterance;
    speech.calls.push({
      text: utterance.text,
      lang: utterance.lang,
      rate: utterance.rate,
      voice: utterance.voice.lang,
    });
  };
  speech.load = () => {
    speech.voices = [
      { lang: "en-US", name: "English" },
      { lang: "ro-RO", name: "Romanian" },
    ];
    synthesis.dispatchEvent(new Event("voiceschanged"));
  };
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
const input = () => page.locator("#practice-answer");
const heading = (name) =>
  page.getByRole("heading", { name, exact: true }).waitFor();
const text = (value) => page.getByText(value, { exact: true }).waitFor();
// Next word ignores presses in the first 400ms after feedback appears.
const next = async () => {
  await page.waitForTimeout(450);
  await page.getByRole("button", { name: "Next word", exact: true }).click();
};
async function capture(name) {
  for (const [device, width, height] of [
    ["desktop", 1280, 900],
    ["mobile", 402, 874],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      true,
    );
    await page.screenshot({
      path: new URL(`practice-${name}-${device}.jpg`, output).pathname,
      fullPage: true,
      animations: "disabled",
    });
    if (device === "desktop") await axe(name, "1280");
  }
  // The phone capture keeps its 402px frame; accessibility is checked at 390.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await axe(name, "390");
  await page.setViewportSize({ width: 1280, height: 900 });
}
/**
 * axe-core on the current screen. Serious and critical violations fail the
 * run at the end, after every screen is scanned; the rest are reported.
 */
const impacts = ["critical", "serious", "moderate", "minor"];
const axeRows = [];
const axeBlocking = [];
async function axe(name, width) {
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
        `${name} ${width}: ${violation.id} (${violation.impact}) at ${where}`,
      );
    else rest.push(`${violation.id} (${violation.impact}) at ${where}`);
  }
  axeRows.push({ name, width, counts, rest });
}
function reportAxe() {
  const lines = ["axe (nodes by impact: critical/serious/moderate/minor):"];
  for (const { name, width, counts, rest } of axeRows)
    lines.push(
      `  ${name} ${width}: ${impacts.map((impact) => counts[impact]).join("/")}` +
        (rest.length ? ` — ${rest.join("; ")}` : ""),
    );
  console.log(lines.join("\n"));
  assert.deepEqual(axeBlocking, [], "no serious or critical axe violations");
}
try {
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  const before = await (
    await context.request.get(origin + "/api/state")
  ).json();
  await page.goto(origin + "/#/practice");
  await input().waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Check answer", exact: true })
      .isDisabled(),
    true,
  );
  await text("0 session XP");
  await text("Practice 7 words");
  await text(
    "Romanian audio needs a Romanian voice on this device. Check your device's speech settings or try another browser.",
  );
  assert.equal(
    await page
      .getByRole("button", { name: "Listen to word in Romanian", exact: true })
      .count(),
    0,
  );
  await page.evaluate(() => window.__speechTest.load());
  const listen = () =>
    page.getByRole("button", {
      name: "Listen to word in Romanian",
      exact: true,
    });
  await listen().click();
  assert.deepEqual(
    await page.evaluate(() => window.__speechTest.calls.at(-1)),
    { text: "mamă", lang: "ro-RO", rate: 1, voice: "ro-RO" },
  );
  await page
    .getByRole("button", {
      name: "Slower: listen to word in Romanian",
      exact: true,
    })
    .click();
  assert.deepEqual(
    await page.evaluate(() => window.__speechTest.calls.at(-1)),
    { text: "mamă", lang: "ro-RO", rate: 0.65, voice: "ro-RO" },
  );
  await page
    .getByRole("button", { name: "Stop word audio", exact: true })
    .click();
  assert.equal(await page.evaluate(() => window.__speechTest.current), null);
  await listen().click();
  await page.evaluate(() => window.__speechTest.current.onerror());
  await text("Audio could not play. Try Listen again.");
  await listen().click();
  await page.evaluate(() => window.__speechTest.current.onend());
  await page
    .getByRole("button", { name: "Stop word audio", exact: true })
    .waitFor({ state: "hidden" });
  await capture("ready");
  await input().fill("אמא");
  await page.route(
    "**/api/practice/check",
    async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Temporary check failure. Try again." }),
      });
    },
    { times: 1 },
  );
  await input().press("Enter");
  await page
    .getByRole("alert")
    .filter({ hasText: "Temporary check failure" })
    .waitFor();
  assert.equal(await input().inputValue(), "אמא");
  await input().press("Enter");
  await heading("Correct");
  await page
    .getByRole("button", { name: "Listen to example in Romanian", exact: true })
    .click();
  assert.deepEqual(
    await page.evaluate(() => window.__speechTest.calls.at(-1)),
    { text: "Familia mea.", lang: "ro-RO", rate: 1, voice: "ro-RO" },
  );
  await capture("correct");
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .reviewCount,
    before.state.reviewCount,
  );
  await next();

  await heading("pisică");
  await text("10 session XP");
  await text("1 in a row");
  assert.equal(await page.evaluate(() => window.__speechTest.current), null);
  await input().fill("dog");
  await input().press("Enter");
  await text("Not quite. Give it one more try.");
  assert.equal(await input().inputValue(), "dog");
  assert.equal(
    await page
      .getByRole("button", { name: "Check answer", exact: true })
      .isDisabled(),
    true,
  );
  await page
    .getByRole("button", { name: "Show answer", exact: true })
    .waitFor();
  await capture("retry");
  await input().fill("puppy");
  await input().press("Enter");
  await heading("Not quite");
  await text("Your answers: dog · puppy");
  await text("This word comes back once more before you finish.");
  await next();

  await heading("a avea");
  await page.getByRole("button", { name: "I don’t know", exact: true }).click();
  await heading("Let’s learn it");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  await heading("Let’s learn it");
  await next();

  await heading("frate");
  await input().fill("brohter");
  await input().press("Enter");
  await heading("Correct");
  await text("Small typo, counted.");
  await text("Remembered. Your next review will be later.");
  await next();

  await heading("fată");
  await input().fill("discard this on switching");
  await page
    .getByRole("button", { name: "Romanian → meaning", exact: true })
    .click();
  assert.equal(await input().inputValue(), "");
  await heading("daughter");
  assert.equal(
    await page
      .getByRole("group", { name: /Romanian (word|example) audio/ })
      .count(),
    0,
  );
  await input().fill("fata");
  await input().press("Enter");
  await text("Almost. Check the accents.");
  assert.equal(await input().inputValue(), "fata");
  await input().press("Backspace");
  await page.getByRole("button", { name: "Insert ă", exact: true }).click();
  assert.equal(await input().inputValue(), "fată");
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    "practice-answer",
  );
  await input().press("Enter");
  await heading("Correct on the second try");
  await page
    .getByRole("button", { name: "Listen to word in Romanian", exact: true })
    .waitFor();
  await text("Second try counts. Review again tomorrow.");
  await next();

  await heading("father");
  await input().fill("dad");
  await input().press("Enter");
  await text("Not quite. Give it one more try.");
  await input().fill("tata");
  await input().press("Enter");
  await heading("Almost. Check the accents.");
  assert.equal(
    await page.locator(".slip-compare mark").first().textContent(),
    "ă",
  );
  await capture("almost");
  await next();

  await page
    .getByRole("button", { name: "Meaning → Romanian", exact: true })
    .click();
  await heading("bunic");
  await page
    .getByRole("button", { name: "Show connection", exact: true })
    .click();
  await input().fill("grandfater");
  await input().press("Enter");
  await heading("Correct");
  await text("Correct with a hint. Review again tomorrow.");
  await next();

  await heading("pisică");
  await text("One more look");
  await text("Word 8 of 9");
  await text("Bring the tricky words back");
  assert.equal(
    await page
      .getByRole("progressbar", { name: "Words reviewed" })
      .getAttribute("aria-valuenow"),
    "7",
  );
  assert.equal(
    await page
      .getByRole("progressbar", { name: "Words reviewed" })
      .getAttribute("aria-valuemax"),
    "7",
  );
  await input().fill("kitty");
  await input().press("Enter");
  await text("Not quite. Give it one more try.");
  await input().fill("kitten");
  await input().press("Enter");
  await heading("Not quite");
  await page
    .getByRole("button", { name: "My answer means the same", exact: true })
    .click();
  await heading("Marked correct");
  await next();

  await heading("a avea");
  await page.getByRole("button", { name: "I don’t know", exact: true }).click();
  await text("This word will return for another try today.");
  await next();

  await heading("A little more familiar.");
  await text("1 word brought back");
  await page
    .getByLabel("Round rewards")
    .getByText("45 XP", { exact: true })
    .waitFor();
  await text(
    "You practiced 7 words. 3 remembered, 3 return tomorrow and 1 comes back later today.",
  );
  await page.getByText("Shared space · Saved", { exact: true }).waitFor();
  await capture("summary");
  const after = await (await context.request.get(origin + "/api/state")).json();
  assert.equal(after.state.reviewCount, before.state.reviewCount + 9);
  assert.deepEqual(
    after.state.words.slice(0, 7).map((word) => word.successes),
    [1, 1, 0, 1, 0, 0, 0],
  );
  // The preview's Unsorted words are not due and stay untouched.
  assert.deepEqual(after.state.words.slice(7), before.state.words.slice(7));
  assert.deepEqual(
    after.state.words.map((word) => word.connection),
    before.state.words.map((word) => word.connection),
  );
  assert.deepEqual(after.state.lessons, before.state.lessons);
  assert.deepEqual(after.state.homework, before.state.homework);
  await page
    .getByRole("button", { name: "Review remaining words", exact: true })
    .click();
  await heading("a avea");
  await input().fill("a draft answer");
  await heading("a avea");
  await page.goto(origin + "/#/vocabulary");
  await page
    .getByRole("heading", { name: "Words worth keeping.", exact: true })
    .waitFor();
  await page.getByRole("button", { name: /^a avea Added by you$/ }).click();
  await page
    .getByRole("button", { name: "Listen to word in Romanian", exact: true })
    .click();
  assert.equal(
    await page.evaluate(() => window.__speechTest.calls.at(-1).text),
    "a avea",
  );
  await page.goto(origin + "/#/practice");
  await heading("a avea");
  assert.equal(await page.evaluate(() => window.__speechTest.current), null);
  reportAxe();
  console.log(
    "Verified forgiving written practice: Hebrew, failed check retry without lost text, one more try before reveal, counted English typos, Romanian accent buttons and accent feedback, double Enter guard, override, hint scheduling, one loop-back pass for missed words, the session summary and persistence. Verified session XP, recovery rewards, stable retry progress, and Romanian speech availability, delayed voices, language, normal/slow playback, stop, errors, examples and reverse-mode concealment with a deterministic speech adapter. Actual audible synthesis was not tested. Captured desktop and phone. No external requests allowed.",
  );
} finally {
  await browser.close();
}
