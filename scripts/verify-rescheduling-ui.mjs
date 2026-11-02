import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ?? "playwright"
);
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
const page = await context.newPage();
page.setDefaultTimeout(10000);
page.setDefaultNavigationTimeout(15000);
async function login() {
  await page
    .getByRole("textbox", { name: "Email", exact: true })
    .fill("teacher@example.com");
  await page
    .getByRole("textbox", { name: "Password", exact: true })
    .fill("disposable-preview-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function capture(name, width, height) {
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
    `${name} must not overflow`,
  );
  await page.screenshot({
    path: new URL(name, output).pathname,
    fullPage: true,
    animations: "disabled",
  });
}
try {
  console.log("Opening isolated preview");
  await page.goto(origin + "/preview/start");
  await page.waitForFunction(
    () =>
      document.querySelector('input[type="email"]') ||
      document.querySelector('[aria-label="Open lesson suggestions"]'),
  );
  if (
    await page.getByRole("textbox", { name: "Email", exact: true }).isVisible()
  )
    await login();
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  await page.goto(origin + "/#/lessons");
  const link = page
    .getByRole("region", { name: "Open lesson suggestions" })
    .getByRole("link")
    .first();
  await link.waitFor().catch(async (error) => {
    console.log(await page.locator("body").innerText());
    throw error;
  });
  const href = await link.getAttribute("href");
  assert.match(href ?? "", /^#\/review\/[a-f0-9-]+$/);
  console.log("Opening review");
  await link.click();
  await page
    .getByRole("button", { name: "Approve new time", exact: true })
    .waitFor();
  const reviewUrl = page.url(),
    id = reviewUrl.split("/").at(-1);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page
    .getByText("Sign in to review the suggested lesson change.", {
      exact: false,
    })
    .waitFor();
  await login();
  await page
    .getByRole("button", { name: "Approve new time", exact: true })
    .waitFor();
  assert.equal(page.url(), reviewUrl);
  console.log("Capturing review");
  await capture("reschedule-review-desktop-final.jpg", 1280, 900);
  await capture("reschedule-review-mobile-final.jpg", 402, 874);
  await page.goto(`${origin}/api/proposals/${id}/email-preview`);
  await page
    .getByRole("link", { name: "Review proposed time", exact: true })
    .waitFor();
  await capture("reschedule-email-desktop-final.jpg", 1280, 900);
  await capture("reschedule-email-mobile-final.jpg", 402, 874);
  await page.goto(reviewUrl);
  await page
    .getByRole("button", { name: "Approve new time", exact: true })
    .click();
  await page
    .getByText(
      "Approved. The original lesson has been updated in Google Calendar.",
      { exact: true },
    )
    .waitFor();
  await page
    .getByRole("link", { name: "Back to Lessons", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Your lessons", exact: true })
    .getByRole("button", { name: /14:00–15:30/ })
    .click();
  await page
    .getByRole("button", { name: "Suggest another time", exact: true })
    .click();
  const date = page.getByLabel("New date", { exact: true }),
    day = new Date((await date.inputValue()) + "T12:00:00Z");
  day.setUTCDate(day.getUTCDate() + 1);
  while ([5, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  await date.fill(day.toISOString().slice(0, 10));
  const composer = page.getByRole("region", {
    name: "Suggest another lesson time",
    exact: true,
  });
  await composer.getByRole("button", { name: "08:00", exact: true }).click();
  await composer
    .getByRole("button", { name: "Create review link", exact: true })
    .click();
  await page
    .getByRole("heading", {
      name: "Your suggestion is ready to share",
      exact: true,
    })
    .waitFor();
  await capture("reschedule-share-desktop-final.jpg", 1280, 900);
  await capture("reschedule-share-mobile-final.jpg", 402, 874);
  await page
    .getByRole("button", { name: "Email review link", exact: true })
    .click();
  await page
    .getByText(
      "Email submitted to Google for learner@example.com. Delivery is handled by Google.",
      { exact: true },
    )
    .waitFor();
  console.log(
    "Verified isolated rescheduling UI: sign-in deep link, review, same-event approval, composer, share URL and simulated email. Captured desktop and 402×874 screenshots. No external requests allowed.",
  );
} finally {
  await browser.close();
}
