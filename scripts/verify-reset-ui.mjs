import assert from "node:assert/strict";
import { mkdir, rename } from "node:fs/promises";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";

// Checks the forgot-password and reset screens in a browser, then the whole
// reset flow with the link from the preview's captured Gmail send.
//
// Run it once against a fresh seeded preview. Pass its origin as ORIGIN, or
// PORT for http://localhost:PORT. The run spends 9 of the preview address's 20
// rate-limited auth requests, changes the learner's password and ends the
// preview's seeded sessions, so every other verify:* script needs its own
// fresh preview. RESET_OUTPUT, if set, receives screenshots and
// reset-flow.webm; without it the script writes no file.
const origin =
  process.env.ORIGIN ??
  (process.env.PORT && `http://localhost:${process.env.PORT}`);
if (!origin) {
  console.error(
    "usage: ORIGIN=http://localhost:<port> npm run verify:reset (or PORT=<port>)",
  );
  process.exit(2);
}
const output =
  process.env.RESET_OUTPUT &&
  new URL(`file://${process.env.RESET_OUTPUT.replace(/\/?$/, "/")}`);
if (output) await mkdir(output, { recursive: true });

const learner = "learner@example.com";
const oldPassword = "disposable-preview-password";
const newPassword = "a-new-preview-password";
const neutral =
  "If that email belongs to a Bună account, we sent a reset link. It works for 60 minutes.";
const invalid = "This reset link is invalid or expired. Request a new one.";
const ring = "solid 3px rgb(50, 103, 127)";

const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const axe = axeGate();

async function open(width, video) {
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    ...(video ? { recordVideo: { dir: video.pathname } } : {}),
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  return { context, page };
}

async function mail() {
  const response = await fetch(`${origin}/preview/mail`);
  assert.equal(response.status, 200, "the preview lists its sent mail");
  const list = await response.json();
  assert.ok(Array.isArray(list), "the preview mail list is an array");
  return list;
}

function resetLink(mime) {
  const to = mime
    .split("\r\n\r\n")[0]
    .split("\r\n")
    .filter((line) => /^to:/i.test(line));
  assert.deepEqual(
    to,
    [`To: ${learner}`],
    "the reset mail goes to the learner",
  );
  const text =
    /text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(
      mime,
    )?.[1];
  assert.ok(text, "the reset mail has a text part");
  const link = /Choose a new password: (\S+)/.exec(
    Buffer.from(text.replace(/\r\n/g, ""), "base64").toString(),
  )?.[1];
  assert.ok(
    link?.startsWith(`${origin}/#/reset?token=`),
    `the mail links to ${origin}/#/reset?token=…`,
  );
  return link;
}

/** True when the element at the point is `element` or sits inside it. */
const hits = (element, dy) =>
  element.evaluate((target, dy) => {
    target.scrollIntoView({ block: "center", behavior: "instant" });
    const r = target.getBoundingClientRect();
    const at = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2 + dy,
    );
    return !!at && target.contains(at);
  }, dy);

/** Points 2px inside the element's box, across its width, that another element takes. */
const lostPoints = (element) =>
  element.evaluate((target) => {
    target.scrollIntoView({ block: "center", behavior: "instant" });
    const r = target.getBoundingClientRect();
    const lost = [];
    for (const y of [r.top + 2, r.top + r.height / 2, r.bottom - 2])
      for (let i = 0; i <= 10; i++) {
        const x = r.left + 2 + ((r.width - 4) * i) / 10;
        const at = document.elementFromPoint(x, y);
        if (!at || !target.contains(at))
          lost.push(`${Math.round(x - r.left)},${Math.round(y - r.top)}`);
      }
    return lost;
  });

/** No horizontal overflow at the current width and at 320. */
async function fits(page, label) {
  const width = page.viewportSize().width;
  for (const at of [width, 320]) {
    await page.setViewportSize({ width: at, height: 844 });
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      `${label}: no horizontal overflow at ${at}`,
    );
  }
  await page.setViewportSize({ width, height: 844 });
}

const active = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el?.tagName.toLowerCase(),
      text: el?.textContent.trim(),
      label: el?.closest("label")?.firstChild?.textContent.trim(),
      type: el?.getAttribute("type"),
      autocomplete: el?.getAttribute("autocomplete"),
    };
  });

/** The focused heading's text and outline style. */
const headingFocus = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el?.tagName === "H1"
      ? {
          text: el.textContent.trim(),
          outline: getComputedStyle(el).outlineStyle,
        }
      : { text: `not a heading: ${el?.tagName}`, outline: "" };
  });

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  // Entry animations finish first; a scan mid-animation misreads contrast.
  await page.waitForTimeout(600);
}

async function shoot(page, name, width) {
  if (output)
    await page.screenshot({
      path: new URL(`${name}-${width}.png`, output).pathname,
      animations: "disabled",
    });
}

async function screens(width) {
  const { context, page } = await open(width);
  const resets = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/password/reset")
      resets.push(request);
  });
  try {
    // 1. Login
    await page.goto(origin + "/");
    await page.locator(".auth-card h1").waitFor();
    await settle(page);
    const forgot = page.getByRole("link", { name: "Forgot password?" });
    assert.equal(await forgot.count(), 1, `login ${width}: one forgot link`);
    assert.equal(await forgot.getAttribute("href"), "#/forgot");
    for (const dy of [-21, 0, 21])
      assert.ok(
        await hits(forgot, dy),
        `login ${width}: forgot link tap area at ${dy}px`,
      );
    assert.deepEqual(
      await lostPoints(page.getByRole("button", { name: "Sign in" })),
      [],
      `login ${width}: Sign in keeps its own taps`,
    );
    await fits(page, `login ${width}`);
    await axe.scan(page, "login", width);
    await shoot(page, "login", width);

    // 2. Keyboard
    await page.getByLabel("Password").focus();
    await page.keyboard.press("Tab");
    assert.equal((await active(page)).text, "Sign in");
    await page.keyboard.press("Tab");
    assert.deepEqual(
      await forgot.evaluate((a) => {
        const style = getComputedStyle(a);
        return {
          focused: document.activeElement === a && a.matches(":focus-visible"),
          outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
        };
      }),
      { focused: true, outline: ring },
      `login ${width}: Tab reaches the forgot link with the focus ring`,
    );
    await page.keyboard.press("Enter");

    // 3. Forgot form
    await page
      .getByRole("heading", { name: "Forgot your password?" })
      .waitFor();
    await settle(page);
    assert.equal(await page.evaluate(() => location.hash), "#/forgot");
    assert.deepEqual(
      await active(page),
      {
        tag: "input",
        text: "",
        label: "Email",
        type: "email",
        autocomplete: "email",
      },
      `forgot ${width}: the email field has focus`,
    );
    const email = page.getByLabel("Email");
    assert.equal(await email.getAttribute("required"), "");
    assert.equal(await email.getAttribute("aria-describedby"), "forgot-intro");
    for (const name of ["Send reset link", "Back to sign in"]) {
      const control = page.getByRole(
        name === "Back to sign in" ? "link" : "button",
        { name },
      );
      assert.ok(
        (await hits(control, -21)) && (await hits(control, 21)),
        `forgot ${width}: "${name}" is at least 44px tall to the pointer`,
      );
    }
    await fits(page, `forgot ${width}`);
    await axe.scan(page, "forgot", width);
    await shoot(page, "forgot", width);

    // 4. Sent state
    const before = (await mail()).length;
    await email.fill(`nobody-${width}@example.com`);
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Check your email" }).waitFor();
    await settle(page);
    assert.deepEqual(
      await headingFocus(page),
      { text: "Check your email", outline: "none" },
      `forgot sent ${width}: the heading has focus without a ring over the text`,
    );
    assert.equal(await page.getByRole("status").textContent(), neutral);
    assert.equal(
      (await mail()).length,
      before,
      "an unknown email sends nothing",
    );
    await fits(page, `forgot sent ${width}`);
    await axe.scan(page, "forgot sent", width);
    await shoot(page, "forgot-sent", width);

    // 5. Reset form
    await page.goto(`${origin}/#/reset?token=${"x".repeat(43)}`);
    await page
      .getByRole("heading", { name: "Choose a new password" })
      .waitFor();
    await settle(page);
    assert.equal(
      await page.evaluate(() => location.hash),
      "#/reset",
      `reset ${width}: the token leaves the address bar`,
    );
    assert.deepEqual(
      await active(page),
      {
        tag: "input",
        text: "",
        label: "New password",
        type: "password",
        autocomplete: "new-password",
      },
      `reset ${width}: the new password field has focus`,
    );
    await fits(page, `reset ${width}`);
    await axe.scan(page, "reset form", width);
    await shoot(page, "reset", width);

    // 6. Validation error
    const field = page.getByLabel("New password");
    await field.fill("short");
    await page.keyboard.press("Enter");
    await page.getByRole("alert").waitFor();
    assert.equal(
      await page.getByRole("alert").textContent(),
      "That password is too short. Use at least 12 characters.",
    );
    assert.equal(await field.getAttribute("aria-invalid"), "true");
    assert.equal(
      await field.getAttribute("aria-describedby"),
      "reset-rule reset-error",
    );
    assert.equal((await active(page)).label, "New password");
    assert.equal(
      resets.length,
      0,
      `reset ${width}: a short password sends nothing`,
    );
    await fits(page, `reset validation error ${width}`);
    await axe.scan(page, "reset validation error", width);

    // 7. Reset error
    await field.fill("twelve-chars");
    await page.keyboard.press("Enter");
    await page
      .getByRole("heading", { name: "This link can’t be used" })
      .waitFor();
    await settle(page);
    assert.equal(resets.length, 1);
    assert.deepEqual(
      await headingFocus(page),
      { text: "This link can’t be used", outline: "none" },
      `reset error ${width}: the heading has focus without a ring over the text`,
    );
    assert.equal(await page.getByRole("alert").textContent(), invalid);
    const again = page.getByRole("link", { name: "Request a new link" });
    assert.equal(await again.getAttribute("href"), "#/forgot");
    assert.ok(
      (await again.boundingBox()).height >= 44,
      `reset error ${width}: "Request a new link" is at least 44px tall`,
    );
    await fits(page, `reset error ${width}`);
    await axe.scan(page, "reset error", width);
    await shoot(page, "reset-error", width);

    // 8. A reloaded reset page has lost its token: ask for the email link again.
    await page.reload();
    await page
      .getByRole("heading", { name: "Open your reset link again" })
      .waitFor();
    assert.equal(
      await page.getByRole("alert").count(),
      0,
      `reset missing ${width}: a lost token is not reported as a bad link`,
    );
    assert.equal(
      await page
        .getByRole("link", { name: "Request a new link" })
        .getAttribute("href"),
      "#/forgot",
    );
    await fits(page, `reset missing ${width}`);
    await axe.scan(page, "reset missing", width);
    return neutral;
  } finally {
    await context.close();
  }
}

async function signIn(page, password) {
  await page.getByLabel("Email").fill(learner);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function happyPath() {
  const { context, page } = await open(1280, output);
  try {
    const before = (await mail()).length;
    await page.goto(origin + "/");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await page.getByLabel("Email").fill(learner);
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/password/forgot",
      ),
      page.getByRole("button", { name: "Send reset link" }).click(),
    ]);
    assert.equal(await response.text(), '{"ok":true}');
    await page.getByRole("heading", { name: "Check your email" }).waitFor();
    assert.equal(
      await page.getByRole("status").textContent(),
      neutral,
      "a known email shows the same sentence as an unknown one",
    );
    const sent = await mail();
    if (sent.length !== before + 1)
      throw new Error("no reset mail captured: restart the preview");
    const link = resetLink(sent.at(-1));

    await page.goto(link);
    await page.getByLabel("New password").fill(newPassword);
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), "#/today");
    await page.goBack();
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("heading", { name: "Open your reset link again" })
        .count(),
      0,
      "Back after a reset does not return to the spent reset page",
    );
    await page.waitForTimeout(500);

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByRole("button", { name: "Sign in" }).waitFor();
    await signIn(page, oldPassword);
    assert.equal(
      await page.getByRole("alert").textContent(),
      "Email or password is incorrect.",
      "the old password no longer works",
    );
    await signIn(page, newPassword);
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    await page.waitForTimeout(500);

    await page.goto(link);
    await page.getByLabel("New password").fill("yet-another-password");
    await page.keyboard.press("Enter");
    await page
      .getByRole("heading", { name: "This link can’t be used" })
      .waitFor();
    assert.equal(await page.getByRole("alert").textContent(), invalid);
    await page.waitForTimeout(800);
  } finally {
    await context.close();
    const video = page.video();
    if (output && video)
      await rename(
        await video.path(),
        new URL("reset-flow.webm", output).pathname,
      );
  }
}

try {
  for (const width of [1280, 390]) await screens(width);
  await happyPath();
  axe.report();
  console.log(
    "Verified the reset flow: login link, forgot form and neutral answer, reset form, validation and link errors, a reloaded link at 1280 and 390 (overflow at 320), keyboard and focus, axe, and the full reset with the captured mail link.",
  );
} finally {
  axe.print();
  await browser.close();
}
