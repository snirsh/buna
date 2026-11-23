import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { axeGate } from "./axe-gate.mjs";
import { chromium } from "playwright";

// Run against a fresh `npm run preview:teacher`. Screenshots go to
// ENGLISH_OUTPUT (default .impeccable/review/); keep them out of Git.
const origin = process.env.ORIGIN ?? "http://localhost:3188";
const output = process.env.ENGLISH_OUTPUT
  ? new URL(`file://${process.env.ENGLISH_OUTPUT.replace(/\/?$/, "/")}`)
  : new URL("../.impeccable/review/", import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const devices = [
  ["desktop", 1280, 900],
  ["mobile", 390, 844],
];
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
const axe = axeGate();
const captured = [];
const state = async () =>
  (await (await context.request.get(origin + "/api/state")).json()).state;
/** Waits for the debounced save, then returns the stored English meaning. */
async function storedEnglish(romanian) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const word = (await state()).words.find(
      (word) => word.romanian === romanian,
    );
    if (word) return word.english;
    await page.waitForTimeout(200);
  }
  assert.fail(`“${romanian}” never reached /api/state`);
}
const row = (romanian) =>
  page.locator(".vocab-entry").filter({
    has: page.locator(".word-title", { hasText: new RegExp(`^${romanian}`) }),
  });
const englishLines = (romanian) => row(romanian).locator(".word-english");
const formError = page.locator("#word-form-error");
const englishField = page.locator("#word-english");
const activeId = () => page.evaluate(() => document.activeElement?.id);
const noOverflow = () =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
async function settle() {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}
async function capture(name, check = async () => {}) {
  for (const [device, width, height] of devices) {
    await page.setViewportSize({ width, height });
    await settle();
    assert.equal(await noOverflow(), true, `${name} overflows at ${width}px`);
    await check(device);
    const path = new URL(`english-${name}-${device}.png`, output).pathname;
    await page.screenshot({ path, fullPage: true, animations: "disabled" });
    captured.push(path);
    await axe.scan(page, name, device);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await settle();
}
async function openForm() {
  await page
    .getByRole("button", { name: "Add a word", exact: true })
    .first()
    .click();
  await page.getByRole("heading", { name: "Keep a new word" }).waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("lang")),
    "ro",
    "the form opens on the Romanian field",
  );
}
async function expectError(copy) {
  await formError.filter({ hasText: copy }).waitFor();
  assert.equal(await formError.getAttribute("role"), "alert");
  assert.equal(await activeId(), "word-english", "focus moves to English");
  assert.equal(await englishField.getAttribute("aria-invalid"), "true");
  assert.equal(
    await englishField.getAttribute("aria-describedby"),
    "english-help word-form-error",
  );
  assert.equal(
    await formError.evaluate(
      (error) => error.previousElementSibling?.id ?? null,
    ),
    "word-english",
    "the gloss error sits right under the English field",
  );
}

try {
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  const seeded = await state();
  assert.equal(
    seeded.words.find((word) => word.romanian === "a citi")?.english,
    "",
    "the preview seeds a word without English",
  );
  await page.goto(origin + "/#/vocabulary");
  await row("a alerga").waitFor();

  await capture("vocabulary", async () => {
    assert.deepEqual(await englishLines("a alerga").allTextContents(), [
      "to run",
    ]);
    assert.equal(await englishLines("a alerga").getAttribute("lang"), "en");
    assert.equal(await englishLines("a alerga").getAttribute("dir"), "ltr");
    assert.equal(
      await row("a alerga").locator(".word-meaning > bdi").getAttribute("dir"),
      "auto",
    );
    assert.equal(
      await row("a alerga").locator(".word-meaning > bdi").getAttribute("lang"),
      "he",
      "a Hebrew meaning is marked as Hebrew",
    );
    assert.equal(
      await row("mamă").locator(".word-meaning > bdi").getAttribute("lang"),
      null,
      "an English meaning keeps the page language",
    );
    assert.equal(await englishLines("mamă").count(), 0, "same text, no line");
    assert.equal(
      await englishLines("a citi").count(),
      0,
      "no English, no line",
    );
  });

  const search = page.getByRole("textbox", { name: "Search vocabulary" });
  await search.fill("to run");
  await settle();
  assert.deepEqual(
    await page
      .locator(".vocab-entry .word-title")
      .evaluateAll((titles) =>
        titles.map((title) => title.firstChild?.textContent),
      ),
    ["a alerga"],
    "search matches the English meaning",
  );
  await search.fill("");

  await openForm();
  await page.keyboard.type("a merge");
  await page.keyboard.press("Tab");
  await page.keyboard.type("ללכת");
  await page.keyboard.press("Tab");
  assert.equal(await activeId(), "word-english", "Tab reaches English next");
  assert.equal(
    await englishField.inputValue(),
    "",
    "a Hebrew meaning is not copied",
  );
  assert.deepEqual(
    await englishField.evaluate((element) => {
      const style = getComputedStyle(element);
      return [
        element.matches(":focus-visible"),
        style.outlineStyle,
        style.outlineWidth,
      ];
    }),
    [true, "solid", "3px"],
    "the English field shows the focus ring",
  );
  assert.equal(await englishField.getAttribute("aria-invalid"), null);
  await page.keyboard.press("Enter");
  await expectError("Add the English meaning. Every word needs one.");
  await capture("form-error-empty", async (device) => {
    await englishField.scrollIntoViewIfNeeded();
    assert.equal(
      await formError.evaluate((error) => {
        const box = error.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.innerHeight;
      }),
      true,
      `the gloss error is on screen with the field at ${device}`,
    );
    if (device !== "mobile") return;
    const box = await englishField.boundingBox();
    assert.ok(
      box && box.height >= 44,
      `English field is ${box?.height}px tall at 390px`,
    );
  });

  await englishField.focus();
  await page.keyboard.type("ללכת");
  assert.equal(await formError.count(), 0, "typing clears the error");
  await page.keyboard.press("Enter");
  await expectError(
    "The English meaning has Hebrew letters. Write it in English.",
  );
  await capture("form-error-hebrew");

  await englishField.fill("to go");
  await capture("form-filled");
  await englishField.press("Enter");
  await page.locator(".toast").filter({ hasText: "“a merge” saved" }).waitFor();
  await englishLines("a merge").filter({ hasText: "to go" }).waitFor();
  assert.equal(
    await storedEnglish("a merge"),
    "to go",
    "/api/state holds the gloss",
  );

  await openForm();
  await page.keyboard.type("a dormi");
  await page.keyboard.press("Tab");
  await page.keyboard.type("to sleep");
  assert.equal(
    await englishField.inputValue(),
    "to sleep",
    "an English meaning fills English",
  );
  await page.keyboard.press("Enter");
  await page.locator(".toast").filter({ hasText: "“a dormi” saved" }).waitFor();
  assert.equal(await englishLines("a dormi").count(), 0);
  assert.equal(await storedEnglish("a dormi"), "to sleep");

  await page.getByRole("button", { name: "Edit a dormi", exact: true }).click();
  await page.getByRole("heading", { name: "Edit your word" }).waitFor();
  await page
    .getByRole("textbox", { name: "Meaning", exact: true })
    .fill("to nap");
  assert.equal(
    await englishField.inputValue(),
    "to nap",
    "a gloss copied from the meaning follows a meaning edit",
  );
  await englishField.press("Enter");
  await page.locator(".toast").filter({ hasText: "“a dormi” saved" }).waitFor();
  for (let attempt = 0; attempt < 50; attempt++) {
    const word = (await state()).words.find(
      (word) => word.romanian === "a dormi",
    );
    if (word?.meaning === "to nap") break;
    await page.waitForTimeout(200);
  }
  assert.equal(await storedEnglish("a dormi"), "to nap");

  const storedRun = async (done) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const word = (await state()).words.find(
        (word) => word.romanian === "a alerga",
      );
      if (word && done(word)) return word;
      await page.waitForTimeout(200);
    }
    assert.fail("“a alerga” never reached the expected stored state");
  };
  await page.goto(origin + "/preview/start");
  const shared = await (
    await context.request.get(origin + "/api/state")
  ).json();
  const confirmed = await context.request.put(origin + "/api/state", {
    headers: { origin },
    data: {
      revision: shared.revision,
      state: {
        ...shared.state,
        words: shared.state.words.map((word) =>
          word.romanian === "a alerga"
            ? { ...word, reviewedByTeacher: true }
            : word,
        ),
      },
    },
  });
  assert.equal(confirmed.status(), 200, "Teacher checks “a alerga”");
  await page.goto(origin + "/preview/student");
  await page.goto(origin + "/#/vocabulary");
  const editRun = async () => {
    await page
      .getByRole("button", { name: "Edit a alerga", exact: true })
      .click();
    await page.getByRole("heading", { name: "Edit your word" }).waitFor();
  };
  await editRun();
  assert.equal(
    await englishField.inputValue(),
    "to run",
    "a stored gloss under a Hebrew meaning opens in the English field",
  );
  await page
    .getByRole("textbox", { name: "Connection", exact: true })
    .fill("my morning jog");
  await englishField.press("Enter");
  assert.deepEqual(
    await storedRun((word) => word.connection === "my morning jog").then(
      ({ english, reviewedByTeacher }) => [english, reviewedByTeacher],
    ),
    ["to run", true],
    "an unrelated edit keeps the gloss and Teacher's check",
  );
  await editRun();
  await englishField.fill("to sprint");
  await englishField.press("Enter");
  assert.equal(
    (await storedRun((word) => word.english === "to sprint")).reviewedByTeacher,
    false,
    "a gloss edit clears Teacher's check",
  );

  axe.report();
  console.log(
    [
      "Verified English meanings: a Hebrew meaning shows its English line (lang=en, dir=ltr) under a bdi dir=auto lang=he meaning; a gloss equal to the meaning and a word without English show none; search finds a word by its English; the add form reached by keyboard puts English after Meaning with a visible focus ring, refuses an empty and a Hebrew gloss with an inline alert, focus on the field and aria-invalid, saves a valid gloss to /api/state, fills English from an English meaning, keeps a copied gloss in step when that meaning is edited, keeps a stored gloss and Teacher's check through an unrelated edit of a Hebrew-meaning word, and clears the check when the gloss changes. No horizontal overflow and the English field is at least 44px tall at 390; no serious or critical axe violations at 1280 and 390. No external requests allowed.",
      ...captured,
    ].join("\n"),
  );
} finally {
  axe.print();
  await browser.close();
}
