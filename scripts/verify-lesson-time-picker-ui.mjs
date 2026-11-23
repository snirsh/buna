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
  viewport: { width: 1280, height: 1000 },
});
await context.route("**/*", (route) =>
  new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort(),
);
const page = await context.newPage();
page.setDefaultTimeout(10000);
async function composer(role) {
  await page.goto(
    origin + (role === "teacher" ? "/preview/start" : "/preview/student"),
  );
  const state = await (await context.request.get(origin + "/api/state")).json();
  await page.goto(origin + "/#/lessons");
  await page
    .getByRole("button", { name: "Book a lesson", exact: true })
    .click();
  await page
    .getByLabel("New date", { exact: true })
    .fill(state.state.lessons[0].date);
  await page.locator(".calendar-busy").first().waitFor();
  return state.state.lessons[0].date;
}
async function point(minute) {
  const viewport = page.locator(".calendar-scroll");
  await viewport.scrollIntoViewIfNeeded();
  await viewport.evaluate((element, minute) => {
    element.scrollTop = Math.max(0, minute * 1.2 - 80);
  }, minute);
  const box = await page
    .getByRole("slider", { name: "Lesson time on calendar" })
    .boundingBox();
  assert.ok(box);
  return { x: box.x + box.width / 3, y: box.y + minute * 1.2 + 2 };
}
try {
  const day = await composer("teacher");
  assert.match(
    await page.locator(".calendar-busy.self").first().innerText(),
    /Teacher \(you\)/,
  );
  assert.match(
    await page.locator(".calendar-busy.other").first().innerText(),
    /Snir/,
  );
  assert.ok(await page.locator(".calendar-free").count());
  const payload = await (
    await context.request.get(
      `${origin}/api/availability-day?date=${day}&duration=45`,
    )
  ).text();
  for (const secret of [
    "Example private meeting",
    "summary",
    "organizer",
    "preview-meeting",
  ])
    assert.equal(payload.includes(secret), false);
  let p = await point(480);
  await page.mouse.click(p.x, p.y);
  assert.equal(
    await page
      .getByLabel("Start time (Israel time)", { exact: true })
      .inputValue(),
    "08:00",
  );
  p = await point(600);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y + 72, { steps: 8 });
  await page.mouse.up();
  assert.equal(
    await page
      .getByLabel("Start time (Israel time)", { exact: true })
      .inputValue(),
    "10:00",
  );
  assert.equal(
    await page.getByLabel("Lesson length", { exact: true }).inputValue(),
    "60",
  );
  await page
    .getByText("Snir is not available at this time.", { exact: true })
    .waitFor();
  const slider = page.getByRole("slider", { name: "Lesson time on calendar" });
  await slider.focus();
  await slider.press("ArrowDown");
  assert.equal(
    await page
      .getByLabel("Start time (Israel time)", { exact: true })
      .inputValue(),
    "10:15",
  );
  await page.locator(".calendar-scroll").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: new URL("lesson-time-picker-desktop.png", output).pathname,
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByLabel("Start time (Israel time)", { exact: true })
    .fill("18:07");
  await page.getByText("Outside schedule hours", { exact: false }).waitFor();
  await page
    .getByRole("button", { name: "Send lesson request", exact: true })
    .click();
  await page
    .getByRole("alertdialog", { name: "Send despite availability warnings?" })
    .waitFor();
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  assert.equal(
    (await (await context.request.get(origin + "/api/state")).json()).state
      .lessons.length,
    1,
  );
  assert.equal(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    true,
  );
  await page
    .getByLabel("Start time (Israel time)", { exact: true })
    .fill("10:15");
  await page
    .getByText("Snir is not available at this time.", { exact: true })
    .waitFor();
  await page.locator(".calendar-scroll").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: new URL("lesson-time-picker-mobile.png", output).pathname,
    fullPage: true,
  });
  await composer("student");
  assert.match(
    await page.locator(".calendar-busy.self").first().innerText(),
    /Snir \(you\)/,
  );
  assert.match(
    await page.locator(".calendar-busy.other").first().innerText(),
    /Teacher/,
  );
  await page.route("**/api/availability-day?**", (route) =>
    route.abort("failed"),
  );
  await page.getByLabel("Lesson length", { exact: true }).selectOption("90");
  await page
    .getByText("Calendar availability is unknown.", { exact: false })
    .waitFor();
  assert.equal(await page.locator(".calendar-busy").count(), 0);
  assert.equal(await page.locator(".calendar-free").count(), 0);
  await page.unroute("**/api/availability-day?**");
  await page.getByLabel("New date", { exact: true }).fill("");
  assert.equal(
    await page.getByRole("slider", { name: "Lesson time on calendar" }).count(),
    0,
  );
  assert.equal(
    await page
      .getByRole("heading", { name: "Choose a lesson time", exact: true })
      .isVisible(),
    true,
  );
  await page.getByLabel("New date", { exact: true }).fill(day);
  await page.getByLabel("Lesson length", { exact: true }).selectOption("45");
  await page.locator(".calendar-busy").first().waitFor();
  const tomorrow = new Date(day + "T12:00:00Z");
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const nextDay = tomorrow.toISOString().slice(0, 10);
  const response = page.waitForResponse(
    (response) =>
      response.url().includes("/api/availability-day?") &&
      response.url().includes(nextDay),
  );
  await page.getByLabel("New date", { exact: true }).fill(nextDay);
  await response;
  await page.waitForFunction(
    () => document.querySelectorAll(".calendar-busy").length === 0,
  );
  console.log(
    "Verified actor-relative colors, private intervals, free selection, mouse range over busy time, duration snapping, keyboard steps, mobile exact-minute fallback, warning cancellation, stale day clearing and failed-read unknown state. No external requests allowed.",
  );
} finally {
  await browser.close();
}
