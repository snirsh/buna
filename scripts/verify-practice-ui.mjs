import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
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
  }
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
  await capture("correct");
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .reviewCount,
    before.state.reviewCount,
  );
  await next();

  await heading("pisică");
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
  await text(
    "You practiced 7 words. 3 remembered, 3 return tomorrow and 1 comes back later today.",
  );
  await page.getByText("Shared space · Saved", { exact: true }).waitFor();
  await capture("summary");
  const after = await (await context.request.get(origin + "/api/state")).json();
  assert.equal(after.state.reviewCount, before.state.reviewCount + 9);
  assert.deepEqual(
    after.state.words.map((word) => word.successes),
    [1, 1, 0, 1, 0, 0, 0],
  );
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
  await page.goto(origin + "/#/practice");
  await heading("a avea");
  console.log(
    "Verified forgiving written practice: Hebrew, failed check retry without lost text, one more try before reveal, counted English typos, Romanian accent buttons and accent feedback, double Enter guard, override, hint scheduling, one loop-back pass for missed words, the session summary and persistence. Captured desktop and phone. No external requests allowed.",
  );
} finally {
  await browser.close();
}
