import assert from "node:assert/strict";
import { chromium } from "playwright";
const origin = process.env.ORIGIN ?? "http://localhost:3188";
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
});
await context.route("**/*", (route) =>
  new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort(),
);
const page = await context.newPage();
let bookingPosts = 0;
page.on("request", (req) => {
  if (req.url().endsWith("/api/bookings") && req.method() === "POST")
    bookingPosts++;
});
try {
  await page.goto(origin + "/preview/start");
  const state = await (await context.request.get(origin + "/api/state")).json();
  const day = state.state.lessons[0].date;
  const initialCount = state.state.lessons.length;
  await page
    .getByRole("button", { name: "Book a lesson", exact: true })
    .click();
  await page.getByLabel("New date", { exact: true }).fill(day);
  await page
    .getByLabel("Start time (Israel time)", { exact: true })
    .fill("10:00");
  await page
    .getByText("Snir is not available at this time.", { exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByText("Snir is not available at this time.", { exact: true })
      .evaluate((el) => el.tagName),
    "STRONG",
  );
  await page
    .getByRole("button", { name: "Send lesson request", exact: true })
    .click();
  await page
    .getByRole("alertdialog", { name: "Send despite availability warnings?" })
    .waitFor();
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  assert.equal(bookingPosts, 0);
  await page
    .getByLabel("Start time (Israel time)", { exact: true })
    .fill("18:07");
  await page.getByText("Outside schedule hours", { exact: false }).waitFor();
  await page
    .getByRole("button", { name: "Send lesson request", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Yes, send request", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your suggestion is ready to share" })
    .waitFor();
  assert.equal(bookingPosts, 1);
  const review = await page
    .getByRole("link", { name: "Open proposal", exact: true })
    .getAttribute("href");
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .lessons.length,
    initialCount,
  );
  assert.equal(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    true,
  );
  await page.goto(origin + "/preview/student");
  await page.goto(origin + "/" + review);
  await page.getByText("Outside schedule hours", { exact: false }).waitFor();
  await page
    .getByRole("button", { name: "Approve new time", exact: true })
    .click();
  await page
    .getByText("Approved. The lesson is confirmed in Google Calendar.", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .lessons.length,
    initialCount + 1,
  );
  await page.goto(origin + "/#/lessons");
  await page
    .getByRole("button", { name: "Book a lesson", exact: true })
    .click();
  await page.getByLabel("New date", { exact: true }).fill(day);
  await page
    .getByLabel("Start time (Israel time)", { exact: true })
    .fill("12:00");
  await page
    .getByText("Teacher is not available at this time.", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Send lesson request", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Yes, send request", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your suggestion is ready to share" })
    .waitFor();
  const secondReview = await page
    .getByRole("link", { name: "Open proposal", exact: true })
    .getAttribute("href");
  await page.goto(origin + "/preview/start");
  await page.goto(origin + "/" + secondReview);
  await page
    .getByText("Teacher is not available at this time.", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Approve new time", exact: true })
    .click();
  await page
    .getByText("Approved. The lesson is confirmed in Google Calendar.", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .lessons.length,
    initialCount + 2,
  );
  await page.goto(origin + "/#/lessons");
  await page
    .getByRole("button", { name: "Book a lesson", exact: true })
    .click();
  await page.getByLabel("New date", { exact: true }).fill(day);
  await page
    .getByLabel("Start time (Israel time)", { exact: true })
    .fill("20:23");
  await page.getByText("Outside schedule hours", { exact: false }).waitFor();
  let interruptedId;
  await page.route("**/api/bookings", async (route) => {
    interruptedId = route.request().postDataJSON().requestId;
    await route.fetch();
    await route.abort("failed");
  });
  await page
    .getByRole("button", { name: "Send lesson request", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Yes, send request", exact: true })
    .click();
  await page.getByRole("alert").waitFor();
  await page.unroute("**/api/bookings");
  await page.reload();
  await page
    .getByText("Resume this request at its saved time", { exact: false })
    .waitFor();
  assert.equal(
    await page
      .getByLabel("Start time (Israel time)", { exact: true })
      .inputValue(),
    "20:23",
  );
  assert.equal(
    await page
      .getByLabel("Start time (Israel time)", { exact: true })
      .isDisabled(),
    true,
  );
  await page
    .getByRole("button", { name: "Send lesson request", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Yes, send request", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your suggestion is ready to share" })
    .waitFor();
  assert.equal(
    await page
      .getByRole("link", { name: "Open proposal", exact: true })
      .getAttribute("href"),
    `#/review/${interruptedId}`,
  );
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("buna-pending-booking")),
    null,
  );
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .lessons.length,
    initialCount + 2,
  );
  await page.screenshot({
    path: "/tmp/buna-scheduling-mobile.png",
    fullPage: true,
  });
  console.log(
    "Verified both roles, bold warnings, cancel sends nothing, arbitrary minute outside hours, pending leaves calendar unchanged, recipient approval creates the lesson, and lost-response reloads recover the same request.",
  );
} finally {
  await browser.close();
}
