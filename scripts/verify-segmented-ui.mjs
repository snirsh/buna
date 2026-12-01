import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";

// Hovers every segmented button on each screen that has one and checks its
// text, and its count chip's, against the colour actually behind it (WCAG AA
// 4.5:1), then runs axe with an unselected button hovered. Run against a
// fresh seeded preview: ORIGIN=http://localhost:<port>, or PORT=<port>.
// SEGMENTED_OUTPUT, if set, receives one screenshot per screen and width of
// the segmented control with an unselected button hovered.
const rawOrigin =
  process.env.ORIGIN ||
  (process.env.PORT && `http://localhost:${process.env.PORT}`);
const parsed = rawOrigin && URL.canParse(rawOrigin) && new URL(rawOrigin);
if (!parsed || !["http:", "https:"].includes(parsed.protocol)) {
  console.error(
    "usage: ORIGIN=http://localhost:<port> npm run verify:segmented (or PORT=<port>)",
  );
  process.exit(2);
}
const origin = parsed.origin;
const output =
  process.env.SEGMENTED_OUTPUT && resolve(process.env.SEGMENTED_OUTPUT);
if (output) await mkdir(output, { recursive: true });

const minimum = 4.5;
// Writing's task switch and the exam drill filters share these rules; the
// preview seeds no prompts or drill items, so neither renders there.
const screens = [
  { name: "vocabulary", who: "student" },
  { name: "homework", who: "student" },
  { name: "homework", who: "teacher" },
  { name: "practice", who: "student" },
];
const signIn = { student: "/preview/student", teacher: "/preview/start" };

const axe = axeGate();
const seen = new Map();
const failures = [];

/** Text and count-chip contrast of a button, against the colour painted behind each. */
const measure = (button) =>
  button.evaluate((el) => {
    const parse = (value) => {
      const match = /^rgba?\(([^)]+)\)$/.exec(value);
      if (!match) throw new Error(`unsupported computed colour: ${value}`);
      const [r, g, b, a = 1] = match[1].split(/[\s,/]+/).map(Number);
      return { r, g, b, a };
    };
    const over = (top, bottom) => {
      const a = top.a + bottom.a * (1 - top.a);
      const mix = (t, u) =>
        a ? (t * top.a + u * bottom.a * (1 - top.a)) / a : 0;
      return {
        r: mix(top.r, bottom.r),
        g: mix(top.g, bottom.g),
        b: mix(top.b, bottom.b),
        a,
      };
    };
    // Each element paints its background under what it holds, and its
    // opacity fades the text and that background together.
    const painted = (node) => {
      let text = parse(getComputedStyle(node).color);
      let behind = { r: 0, g: 0, b: 0, a: 0 };
      for (let at = node; at; at = at.parentElement) {
        const style = getComputedStyle(at);
        const fill = parse(style.backgroundColor);
        const fade = Number(style.opacity);
        text = over(text, fill);
        behind = over(behind, fill);
        text.a *= fade;
        behind.a *= fade;
      }
      const canvas = { r: 255, g: 255, b: 255, a: 1 };
      return { text: over(text, canvas), background: over(behind, canvas) };
    };
    const luminance = ({ r, g, b }) => {
      const [R, G, B] = [r, g, b].map((c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * R + 0.7152 * G + 0.0722 * B;
    };
    const hex = ({ r, g, b }) =>
      "#" +
      [r, g, b]
        .map((c) => Math.round(c).toString(16).padStart(2, "0"))
        .join("");
    const pair = (node) => {
      const { text, background } = painted(node);
      const [light, dark] = [luminance(text), luminance(background)].sort(
        (x, y) => y - x,
      );
      return {
        text: hex(text),
        background: hex(background),
        ratio: Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100,
      };
    };
    return {
      label: el.textContent.replace(/\s+/g, " ").trim(),
      selected: el.classList.contains("selected"),
      disabled: el.disabled,
      button: pair(el),
      chips: [...el.querySelectorAll(":scope > span")].map(pair),
    };
  });

// Waits out entry animations and hover transitions; a scan mid-animation
// misreads contrast.
const settle = (page) =>
  page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished),
    ).then(() => undefined),
  );

async function check(screen, width) {
  const label = `${screen.who} ${screen.name} ${width}`;
  const context = await browser.newContext({
    viewport: { width, height: 844 },
  });
  try {
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(origin + signIn[screen.who]);
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    await page.goto(`${origin}/#/${screen.name}`);
    const buttons = page.locator(".segmented button:visible");
    await buttons.first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await settle(page);

    const count = await buttons.count();
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      await button.hover();
      await settle(page);
      const found = await measure(button);
      const state = `hover${found.selected ? " selected" : ""}${found.disabled ? " disabled" : ""}`;
      for (const [part, result] of [
        ["text", found.button],
        ...found.chips.map((chip) => ["chip", chip]),
      ]) {
        const key = `${state} ${part}: ${result.text} on ${result.background}`;
        seen.set(key, result.ratio);
        if (result.ratio < minimum)
          failures.push(
            `${label} "${found.label}" ${key} is ${result.ratio}:1`,
          );
      }
    }

    const unselected = page
      .locator(".segmented button:not(.selected):visible")
      .first();
    await unselected.hover();
    await settle(page);
    if (output)
      await unselected.locator("..").screenshot({
        path: join(output, `${screen.who}-${screen.name}-${width}.png`),
        animations: "disabled",
      });
    await axe.scan(page, `${screen.who} ${screen.name} (hovered)`, width);
    return count;
  } finally {
    await context.close();
  }
}

// Playwright's own Chromium unless CHROME_EXECUTABLE names another build.
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
});
try {
  let hovered = 0;
  for (const screen of screens)
    for (const width of [1280, 390]) hovered += await check(screen, width);
  console.log("Hovered segmented states (text on backdrop: ratio):");
  for (const [key, ratio] of [...seen].sort())
    console.log(`  ${key}: ${ratio}:1`);
  axe.report();
  assert.deepEqual(
    failures,
    [],
    `every hovered segmented button reaches ${minimum}:1`,
  );
  console.log(
    `Verified ${hovered} hovered segmented buttons on ${screens.length} screens at 1280 and 390: every text and count chip is at least ${minimum}:1, and axe found no serious or critical issue.`,
  );
} finally {
  axe.print();
  await browser.close();
}
