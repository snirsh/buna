import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
const origin = process.env.ORIGIN ?? "http://localhost:3188";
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
async function capture(name, width, height) {
  await page.setViewportSize({ width, height });
  await page.locator(".wordmark").waitFor();
  assert.equal(await page.locator(".wordmark img, .wordmark svg").count(), 0);
  assert.equal((await page.locator(".wordmark").textContent()).trim(), "bună.");
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.evaluate(() => scrollTo(0, 0));
  assert.equal(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    true,
    name + " overflow",
  );
  await page.screenshot({
    path: new URL(name + ".jpg", output).pathname,
    fullPage: true,
    animations: "disabled",
  });
}
try {
  for (const [path, type] of [
    ["buna-logo.svg", "image/svg+xml"],
    ["buna-icon.svg", "image/svg+xml"],
    ["favicon-32.png", "image/png"],
    ["apple-touch-icon.png", "image/png"],
    ["buna-logo.png", "image/png"],
  ]) {
    const response = await context.request.get(origin + "/brand/" + path);
    assert.equal(response.status(), 200);
    assert.ok(response.headers()["content-type"].includes(type));
  }
  await page.goto(origin);
  await page
    .getByRole("heading", { name: "Bună, you.", exact: true })
    .waitFor();
  await capture("brand-auth-desktop", 1280, 900);
  await capture("brand-auth-mobile", 402, 874);
  assert.equal(
    await page
      .locator('link[rel="apple-touch-icon"]')
      .evaluate((link) => new URL(link.href).pathname),
    "/brand/apple-touch-icon.png",
  );
  await page.goto(origin + "/about.html");
  await capture("brand-about-mobile", 402, 874);
  await page.goto(origin + "/privacy.html");
  await page.waitForFunction(
    () => document.querySelector(".wordmark")?.textContent.trim() === "bună.",
  );
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  await page.goto(origin + "/#/today");
  await capture("brand-app-desktop", 1280, 900);
  await capture("brand-app-intermediate", 900, 900);
  await capture("brand-app-mobile", 402, 874);
  await page.goto(origin + "/preview/start");
  const proposal = page
    .getByRole("region", { name: "Open lesson suggestions" })
    .getByRole("link")
    .first();
  const href = await proposal.getAttribute("href");
  assert.ok(href);
  await proposal.click();
  await capture("brand-review-mobile", 402, 874);
  const id = href.split("/").at(-1);
  await page.goto(`${origin}/api/proposals/${id}/email-preview`);
  await page.waitForFunction(() =>
    [...document.images].every(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  const emailLogo = page.getByRole("img", { name: "Bună", exact: true });
  assert.equal(await emailLogo.count(), 0);
  await page.getByText("bună.", { exact: true }).waitFor();
  await page.screenshot({
    path: new URL("brand-email-mobile.jpg", output).pathname,
    fullPage: true,
  });
  console.log(
    "Verified original text wordmark in sign-in, desktop/intermediate/phone headers, public pages, proposal review, and email; standalone icons remain separate. Read-only disposable preview; no external requests.",
  );
} finally {
  await browser.close();
}
