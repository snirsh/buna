import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";

// Run against a fresh seeded preview. Pass its origin as ORIGIN, or PORT for
// http://localhost:PORT. CREDIT_OUTPUT, if set, receives one screenshot per
// screen and width; without it the script writes no file.
const origin =
  process.env.ORIGIN ??
  (process.env.PORT && `http://localhost:${process.env.PORT}`);
if (!origin) {
  console.error(
    "usage: ORIGIN=http://localhost:<port> npm run verify:credit (or PORT=<port>)",
  );
  process.exit(2);
}
const output =
  process.env.CREDIT_OUTPUT &&
  new URL(`file://${process.env.CREDIT_OUTPUT.replace(/\/?$/, "/")}`);
if (output) await mkdir(output, { recursive: true });

const appFooter = {
  scope: "footer.app-footer",
  texts: ["Romanian, together."],
  line: "Shared learning space · Israel time · made by Snir Sharristh",
  links: ["Privacy and your data"],
};
const app = (view) => ({
  name: view,
  path: `/#/${view}`,
  who: "student",
  ready: "footer.app-footer",
  ...appFooter,
});
const publicPage = (name) => ({
  name,
  path: `/${name}.html`,
  ready: "body > footer",
  scope: "body > footer",
  texts: [],
  links: ["About Bună", "Privacy", "Contact Snir"],
});
// Today's week strip has a known axe finding on main (label-content-name-mismatch
// on its five .week-day buttons). Scan the rest of Today until the strip is fixed.
const screens = [
  {
    ...app("today"),
    axeExclude: ".week-day",
    narrowest: 320,
    wrap: true,
  },
  // Vocabulary renders lang="he" meaning blocks; practice has Hebrew only in
  // its topic options.
  { ...app("vocabulary"), hebrew: true, hebrewBlocks: true },
  { ...app("practice"), hebrew: true },
  app("homework"),
  app("lessons"),
  app("settings"),
  {
    name: "sign-in",
    path: "/",
    ready: ".auth-card h1",
    scope: ".auth-page",
    texts: [],
    links: ["About Bună", "Privacy and your data"],
    narrowest: 320,
  },
  { ...publicPage("about"), narrowest: 320 },
  publicPage("privacy"),
  {
    name: "review",
    who: "teacher",
    ready: ".proposal-review h1",
    scope: ".proposal-page",
    texts: [],
    links: [],
  },
];

const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const signIn = { student: "/preview/student", teacher: "/preview/start" };
const axe = axeGate();

async function open(screen, width) {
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
  if (screen.who) {
    await page.goto(origin + signIn[screen.who]);
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  }
  return { context, page };
}

async function reviewPath() {
  const { context, page } = await open({ who: "teacher" }, 1280);
  try {
    const href = await page
      .getByRole("region", { name: "Open lesson suggestions" })
      .getByRole("link")
      .first()
      .getAttribute("href");
    assert.ok(href, "an open lesson suggestion to review");
    return "/" + new URL(href, origin).hash;
  } finally {
    await context.close();
  }
}

/** True when the element at the point is `link` or sits inside it. */
const hits = (link, dy) =>
  link.evaluate((a, dy) => {
    a.scrollIntoView({ block: "center", behavior: "instant" });
    const r = a.getBoundingClientRect();
    const at = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2 + dy,
    );
    return at?.closest("a") === a;
  }, dy);

/** Points 2px inside the link's box, across its width, that another element takes. */
const lostPoints = (link) =>
  link.evaluate((a) => {
    a.scrollIntoView({ block: "center", behavior: "instant" });
    const r = a.getBoundingClientRect();
    const lost = [];
    for (const y of [r.top + 2, r.top + r.height / 2, r.bottom - 2])
      for (let i = 0; i <= 10; i++) {
        const x = r.left + 2 + ((r.width - 4) * i) / 10;
        if (document.elementFromPoint(x, y)?.closest("a") !== a)
          lost.push(`${Math.round(x - r.left)},${Math.round(y - r.top)}`);
      }
    return lost;
  });

const noOverflow = (page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

async function neighboursKeepTheirTaps(scope, screen, label) {
  for (const name of screen.links)
    assert.deepEqual(
      await lostPoints(scope.getByRole("link", { name, exact: true })),
      [],
      `${label}: "${name}" still takes its own taps`,
    );
}

async function check(screen, width) {
  const label = `${screen.name} ${width}`;
  const { context, page } = await open(screen, width);
  try {
    await page.goto(origin + screen.path);
    await page.locator(screen.ready).first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    // Entry animations finish first; a scan mid-animation misreads contrast.
    await page.waitForTimeout(1000);

    const link = page.getByRole("link", {
      name: "Snir Sharristh",
      exact: true,
    });
    assert.equal(await link.count(), 1, `${label}: one credit link`);
    assert.deepEqual(
      await link.evaluate((a) => ({
        href: a.getAttribute("href"),
        target: a.getAttribute("target"),
        rel: a.getAttribute("rel"),
        text: a.closest(".credit")?.textContent.replace(/\s+/g, " ").trim(),
      })),
      {
        href: "https://snirsh.codes",
        target: "_blank",
        rel: "noopener noreferrer",
        text: "made by Snir Sharristh",
      },
      `${label}: credit text and link`,
    );
    const scope = page.locator(screen.scope);
    assert.equal(await scope.locator(".credit").count(), 1, `${label}: scope`);
    for (const text of screen.texts)
      assert.ok(
        (await scope.textContent()).includes(text),
        `${label}: keeps "${text}"`,
      );
    if (screen.line)
      assert.equal(
        await link.evaluate((a) =>
          a
            .closest(".credit")
            .parentElement.textContent.replace(/\s+/g, " ")
            .trim(),
        ),
        screen.line,
        `${label}: the credit's footer line reads as one sentence`,
      );
    for (const name of screen.links)
      assert.equal(
        await scope.getByRole("link", { name, exact: true }).count(),
        1,
        `${label}: keeps the "${name}" link`,
      );

    assert.ok(await noOverflow(page), `${label}: no horizontal overflow`);
    for (const dy of [-21, 0, 21])
      assert.ok(await hits(link, dy), `${label}: credit tap area at ${dy}px`);
    await neighboursKeepTheirTaps(scope, screen, label);
    if (width === screen.narrowest) {
      if (screen.wrap) {
        // Large text settings push the credit onto a second line; its tap
        // area then reaches into the next footer row.
        await page.addStyleTag({
          content: ".app-footer { letter-spacing: 0.02em; }",
        });
        const wrapped = `${label} with the credit wrapped`;
        assert.ok(
          await link.evaluate(
            (a) =>
              a.closest(".credit").getBoundingClientRect().top >
              a.closest(".credit").parentElement.getBoundingClientRect().top +
                1,
          ),
          `${wrapped}: the credit moved to its own line`,
        );
        assert.ok(await noOverflow(page), `${wrapped}: no horizontal overflow`);
        await neighboursKeepTheirTaps(scope, screen, wrapped);
      }
      return;
    }

    if (output)
      await page.screenshot({
        path: new URL(`${screen.name}-${width}.png`, output).pathname,
        animations: "disabled",
      });
    await link.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.deepEqual(
      await link.evaluate((a) => {
        const style = getComputedStyle(a);
        return {
          focused: document.activeElement === a && a.matches(":focus-visible"),
          outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
        };
      }),
      { focused: true, outline: "solid 3px rgb(50, 103, 127)" },
      `${label}: Tab reaches the credit with the focus ring`,
    );
    if (screen.line) {
      const { credit, line } = await link.evaluate((a) => {
        const box = (el) => {
          const { top, height } = el.getBoundingClientRect();
          return { top, height };
        };
        const credit = a.closest(".credit");
        return { credit: box(credit), line: box(credit.parentElement) };
      });
      assert.ok(
        Math.abs(credit.top - line.top) <= 1 &&
          Math.abs(credit.height - line.height) <= 1,
        `${label}: the credit adds no line (credit ${credit.top}+${credit.height}, line ${line.top}+${line.height})`,
      );
    }
    if (screen.hebrew) {
      const directions = await page.evaluate(() => ({
        onPage: /[֐-׿]/u.test(document.body.textContent),
        credit: getComputedStyle(document.querySelector(".credit")).direction,
        hebrew: [...document.querySelectorAll('[lang="he"]')].map(
          (el) => getComputedStyle(el).direction,
        ),
      }));
      assert.ok(directions.onPage, `${label}: Hebrew text on the page`);
      assert.equal(directions.credit, "ltr", `${label}: credit stays LTR`);
      if (screen.hebrewBlocks)
        assert.ok(
          directions.hebrew.length > 0,
          `${label}: lang="he" blocks found`,
        );
      assert.ok(
        directions.hebrew.every((direction) => direction === "rtl"),
        `${label}: lang="he" stays RTL (${directions.hebrew.join(", ")})`,
      );
    }
    await axe.scan(page, screen.name, width, { exclude: screen.axeExclude });
  } finally {
    await context.close();
  }
}

try {
  screens.find((screen) => screen.name === "review").path = await reviewPath();
  for (const screen of screens)
    for (const width of [1280, 390, screen.narrowest].filter(Boolean))
      await check(screen, width);
  console.log(
    "Today skips .week-day: the week strip has a known axe finding on main.",
  );
  axe.report();
  console.log(
    `Verified the credit on ${screens.length} screens at 1280 and 390 (320 on ${screens
      .filter((screen) => screen.narrowest)
      .map((screen) => screen.name)
      .join(
        ", ",
      )}): text, link, rel, tap area, focus ring, layout, RTL and axe.`,
  );
} finally {
  axe.print();
  await browser.close();
}
