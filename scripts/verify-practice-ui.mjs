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
const next = () =>
  page.getByRole("button", { name: "Next word", exact: true }).click();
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
  await page.getByRole("heading", { name: "Correct", exact: true }).waitFor();
  await capture("correct");
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .reviewCount,
    before.state.reviewCount,
  );
  await next();
  await input().fill("dog");
  await input().press("Enter");
  await page.getByRole("heading", { name: "Not quite", exact: true }).waitFor();
  await capture("retry");
  await next();
  await page.getByRole("button", { name: "I don’t know", exact: true }).click();
  await page
    .getByRole("heading", { name: "Let’s learn it", exact: true })
    .waitFor();
  await next();
  await input().fill("brohter");
  await input().press("Enter");
  await page
    .getByRole("heading", { name: "Almost. Check the spelling.", exact: true })
    .waitFor();
  await next();
  await input().fill("discard this on switching");
  await page
    .getByRole("button", { name: "Romanian → meaning", exact: true })
    .click();
  assert.equal(await input().inputValue(), "");
  await input().fill("fata");
  await input().press("Enter");
  await page
    .getByRole("heading", { name: "Almost. Check the spelling.", exact: true })
    .waitFor();
  await next();
  await page
    .getByRole("button", { name: "Meaning → Romanian", exact: true })
    .click();
  await input().fill("dad");
  await input().press("Enter");
  await page.getByRole("heading", { name: "Not quite", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "My answer means the same", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Marked correct", exact: true })
    .waitFor();
  await next();
  await page
    .getByRole("button", { name: "Show connection", exact: true })
    .click();
  await input().fill("grandfather");
  await input().press("Enter");
  await page.getByRole("heading", { name: "Correct", exact: true }).waitFor();
  await page
    .getByText("Correct with a hint. Review again tomorrow.", { exact: true })
    .waitFor();
  await next();
  await page
    .getByRole("heading", { name: "A little more familiar.", exact: true })
    .waitFor();
  await page.getByText("Shared space · Saved", { exact: true }).waitFor();
  const after = await (await context.request.get(origin + "/api/state")).json();
  assert.equal(after.state.reviewCount, before.state.reviewCount + 7);
  assert.deepEqual(
    after.state.words.map((word) => word.successes),
    [1, 0, 0, 0, 0, 1, 0],
  );
  assert.deepEqual(
    after.state.words.map((word) => word.connection),
    before.state.words.map((word) => word.connection),
  );
  assert.deepEqual(after.state.lessons, before.state.lessons);
  assert.deepEqual(after.state.homework, before.state.homework);
  await page.evaluate(() => {
    Math.random = () => 0;
  });
  await page
    .getByRole("button", { name: "Review remaining words", exact: true })
    .click();
  await page.getByRole("heading", { name: "a avea", exact: true }).waitFor();
  await page.evaluate(() => {
    Math.random = () => 0.999999;
  });
  await input().fill("a draft answer");
  await page.getByRole("heading", { name: "a avea", exact: true }).waitFor();
  await page.goto(origin + "/#/vocabulary");
  await page
    .getByRole("heading", { name: "Words worth keeping.", exact: true })
    .waitFor();
  await page.goto(origin + "/#/practice");
  await page.getByRole("heading", { name: "pisică", exact: true }).waitFor();
  console.log(
    "Verified fresh session shuffles and a stable queue during answering. Verified isolated written practice: Hebrew, Enter submission, retry without lost text, wrong answers, skip, spelling, reverse direction, override, hint scheduling and persistence. Captured desktop and phone. No external requests allowed.",
  );
} finally {
  await browser.close();
}
