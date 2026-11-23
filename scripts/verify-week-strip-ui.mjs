import assert from "node:assert/strict";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";

// Today's week strip: each day button's accessible name starts with the text
// it shows (WCAG 2.5.3 Label in Name), Today has no serious or critical axe
// finding, and Tab walks the five days. Run against a fresh seeded preview.
// Pass its origin as ORIGIN, or PORT for http://localhost:PORT.
const origin =
  process.env.ORIGIN ??
  (process.env.PORT && `http://localhost:${process.env.PORT}`);
if (!origin) {
  console.error(
    "usage: ORIGIN=http://localhost:<port> npm run verify:weekstrip (or PORT=<port>)",
  );
  process.exit(2);
}

const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const axe = axeGate();
// Name mismatches from every width, asserted after the axe scans so one run
// shows both.
const mismatched = [];

/** Lowercase words and numbers, so "14:00" and "14 00" compare equal. */
const words = (text) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Chrome's computed accessible name for each `.week-day`, in DOM order. */
async function names(page) {
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", {
    nodeId: root.nodeId,
    selector: ".week-day",
  });
  const found = [];
  for (const nodeId of nodeIds) {
    const { nodes } = await cdp.send("Accessibility.getPartialAXTree", {
      nodeId,
      fetchRelatives: false,
    });
    found.push(nodes[0].name?.value ?? "");
  }
  await cdp.detach();
  return found;
}

/** What a sighted user reads on each `.week-day`: text outside hidden nodes. */
const days = (page) =>
  page.locator(".week-day").evaluateAll((buttons) =>
    buttons.map((button) => {
      const shown = [];
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const text = node.textContent.trim();
        if (
          text &&
          !node.parentElement.closest('.sr-only, [aria-hidden="true"]')
        )
          shown.push(text);
      }
      const foot = button.querySelector(".week-day-foot");
      return {
        visible: shown.join(" "),
        kind: button.classList.contains("completed")
          ? "completed"
          : foot && /\d/.test(foot.textContent)
            ? "planned"
            : "empty",
      };
    }),
  );

async function check(width) {
  const label = `today ${width}`;
  const context = await browser.newContext({
    viewport: { width, height: 844 },
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await page.goto(origin + "/preview/student");
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    await page.goto(origin + "/#/today");
    await page.locator(".week-strip").waitFor();
    await page.evaluate(() => document.fonts.ready);
    // Entry animations finish first; a scan mid-animation misreads contrast.
    await page.waitForTimeout(1000);

    const shown = await days(page);
    const named = await names(page);
    assert.equal(shown.length, 5, `${label}: five week days`);
    assert.equal(named.length, 5, `${label}: five accessible names`);
    const kinds = shown.map((day) => day.kind);
    assert.ok(kinds.includes("planned"), `${label}: a planned day to check`);
    assert.ok(kinds.includes("empty"), `${label}: an empty day to check`);

    shown.forEach(({ visible, kind }, i) => {
      const name = named[i];
      console.log(`  ${label}: [${kind}] "${visible}" → "${name}"`);
      const want = words(visible);
      if (words(name).slice(0, want.length).join(" ") !== want.join(" "))
        mismatched.push(`${label}: "${name}" does not start with "${visible}"`);
      if (kind === "empty" && !name.endsWith("choose a lesson"))
        mismatched.push(
          `${label}: "${name}" does not end with "choose a lesson"`,
        );
      if (kind === "completed" && !name.endsWith("completed"))
        mismatched.push(`${label}: "${name}" does not end with "completed"`);
    });
    const first = page.locator(".week-day").first();
    await first.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    for (let i = 0; i < 5; i++) {
      if (i) await page.keyboard.press("Tab");
      assert.ok(
        await page
          .locator(".week-day")
          .nth(i)
          .evaluate(
            (button) =>
              document.activeElement === button &&
              button.matches(":focus-visible"),
          ),
        `${label}: Tab reaches day ${i + 1} with the focus ring`,
      );
    }

    await axe.scan(page, "today", width);
  } finally {
    await context.close();
  }
}

try {
  for (const width of [1280, 390]) await check(width);
  assert.deepEqual(mismatched, [], "names start with visible text");
  axe.report();
  console.log(
    "Verified Today's week strip at 1280 and 390: names start with visible text, Tab order, focus ring and axe.",
  );
} finally {
  axe.print();
  await browser.close();
}
