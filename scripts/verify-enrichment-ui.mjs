import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import { enrichmentBodySchema, wordEntryId } from "../src/enrichment.ts";
import { enrichmentRequest } from "../src/enrichment-request.ts";
import { topicSphere } from "../src/topics.ts";
import sentences from "../server/practice-sentences.fixture.json" with { type: "json" };
import homework from "../server/lesson-homework-v2.fixture.json" with { type: "json" };
import homeworkEnrichment from "../server/homework-enrichment.fixture.json" with { type: "json" };

// Shows word enrichment everywhere it appears, on a disposable preview, with
// /api/enrichment and /api/topics answered here from invented "Fixture:"
// content: Type feedback right and wrong, the Flip reveal, Sentence feedback,
// a Tap practice choice and a topic's word list. Then the same drill with an
// empty answer and with a 500, where nothing shows and the round goes on.
// Each scenario boots a fresh preview, so answers saved in one don't change
// the next round. Then, at 390px and again at 1280px, the homework cards of
// the invented bakery plan 09, with the real /api/enrichment reading
// server/homework-enrichment.fixture.json from the preview's own database: no
// panel before an answer is saved, each status with its own notes, a wrong
// answer's panel with Show answer only, a reload, the teacher's cards and a
// failing endpoint. Needs a build (`npm run verify:enrichment` builds).
// Screenshots go to ENRICHMENT_OUTPUT, else .impeccable/review/; keep them
// out of Git.
const origin = "http://localhost:3188";
const output =
  process.env.ENRICHMENT_OUTPUT ??
  fileURLToPath(new URL("../.impeccable/review/", import.meta.url));
await mkdir(output, { recursive: true });
const preview = fileURLToPath(new URL("preview-teacher.mjs", import.meta.url));
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const axe = axeGate();
const blocked = [];
const captured = [];

const longRo = `Fixture: ${"cuvântfoartelungfărăniciunspațiu".repeat(3)}`;
const longHe = `פיקסצ'ר: ${"מילהארוכהמאודבליאףרווח".repeat(3)}`;
/** One invented body; parsed, so a fixture that breaks a rule fails here. */
const fixture = (word) =>
  enrichmentBodySchema.parse({
    examples: [
      {
        ro: `Fixture: primul exemplu pentru ${word}.`,
        he: "פיקסצ'ר: דוגמה ראשונה.",
        en: `Fixture: first example for ${word}.`,
      },
      { ro: longRo, he: longHe, en: "Fixture: a long line that must wrap." },
    ],
    related: [
      {
        ro: "Fixture: înrudit",
        rel: "same_family",
        he: "פיקסצ'ר: קרוב",
        en: "Fixture: related",
      },
      {
        ro: "Fixture: opus",
        rel: "antonym",
        he: "פיקסצ'ר: הפוך",
        en: "Fixture: opposite",
      },
    ],
    usage: {
      en: "Fixture: how the word is used.",
      he: "פיקסצ'ר: איך משתמשים במילה.",
      grammar: ["Fixture: grammar line one", "Fixture: grammar line two"],
    },
    review_notes: [
      {
        when: "after_correct",
        en: "Fixture: note after a right answer.",
        he: "פיקסצ'ר: אחרי תשובה נכונה.",
      },
      {
        when: "after_wrong",
        en: "Fixture: note after a wrong answer.",
        he: "פיקסצ'ר: אחרי תשובה שגויה.",
      },
      {
        when: "always",
        en: "Fixture: note every time.",
        he: "פיקסצ'ר: בכל פעם.",
      },
    ],
  });
const notes = {
  correct: ["Fixture: note after a right answer.", "Fixture: note every time."],
  wrong: ["Fixture: note after a wrong answer.", "Fixture: note every time."],
  flip: ["Fixture: note every time."],
  all: [
    "Fixture: note after a right answer.",
    "Fixture: note after a wrong answer.",
    "Fixture: note every time.",
  ],
};
// Every preview word but astăzi has a body, so its topic row stays unchanged.
const enriched = [
  "mamă",
  "pisică",
  "a avea",
  "frate",
  "fată",
  "tată",
  "bunic",
  "luni",
  "ploaia",
  "bucătăria",
  "uneori",
  "a alerga",
  "a citi",
];
const bodies = Object.fromEntries(
  enriched.map((word) => [wordEntryId(word), fixture(word)]),
);
const assignments = [
  { id: "verify-time-luni", wordKey: "luni", sphere: "time" },
  { id: "verify-time-uneori", wordKey: "uneori", sphere: "time" },
  { id: "verify-time-astazi", wordKey: "astăzi", sphere: "time" },
  { id: "verify-family-mama", wordKey: "mamă", sphere: "family" },
];

async function boot(env = {}) {
  const server = spawn(process.execPath, [preview], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    let seen = "";
    server.stdout.on("data", (chunk) => {
      seen += chunk;
      if (seen.includes("Teacher preview:")) resolve();
    });
    server.once("exit", (code) =>
      reject(new Error(`The preview server exited with ${code}.`)),
    );
  });
  return server;
}
async function stop(server) {
  if (server.exitCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGTERM");
  await exited;
}

/**
 * A page in `context` that reaches only the preview, with a Romanian voice and
 * a fixed shuffle. Its page errors and console errors go to `errors`.
 */
async function openPage(context, errors) {
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (new URL(url).origin === origin) return route.fallback();
    blocked.push(url);
    return route.abort();
  });
  // A Romanian voice from the start, so every Listen button renders, and a
  // fixed shuffle, so each round's order is known.
  await context.addInitScript(() => {
    Math.random = () => 0.999999;
    const synthesis = new EventTarget();
    synthesis.getVoices = () => [
      { lang: "ro-RO", name: "Fixture Romanian", localService: true },
    ];
    synthesis.cancel = () => {};
    synthesis.speak = () => {};
    Object.defineProperty(window, "speechSynthesis", {
      value: synthesis,
      configurable: true,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(text) {
          this.text = text;
        }
      },
      configurable: true,
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // A 500 logs the failed resource; anything else is a bug.
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource")
    )
      errors.push(message.text());
  });
  return page;
}

/**
 * A fresh preview and a signed-in student page. `reply` is what
 * /api/enrichment answers: the bodies asked for, no entries, a 500, or a 500
 * for the first request and the bodies after it.
 */
async function scenario(reply, run) {
  const server = await boot();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const hits = [];
  const errors = [];
  try {
    await context.route(`${origin}/api/topics`, (route) =>
      route.fulfill({ json: { assignments } }),
    );
    await context.route(
      (url) => url.origin === origin && url.pathname === "/api/enrichment",
      (route) => {
        const url = new URL(route.request().url());
        hits.push(url.pathname + url.search);
        if (reply === "error" || (reply === "error-once" && hits.length === 1))
          return route.fulfill({
            status: 500,
            json: { error: "Fixture failure." },
          });
        const topic = url.searchParams.get("topic");
        const keys = topic
          ? assignments
              .filter((row) => row.sphere === topic)
              .map((row) => wordEntryId(row.wordKey))
          : url.search
              .slice("?keys=".length)
              .split(",")
              .map(decodeURIComponent);
        const entries =
          reply === "empty"
            ? {}
            : Object.fromEntries(
                keys.filter((key) => key in bodies).map((key) => [key, bodies[key]]),
              );
        return route.fulfill({ json: { entries } });
      },
    );
    const page = await openPage(context, errors);
    await page.goto(origin + "/preview/student");
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    const { state } = await (
      await context.request.get(origin + "/api/state")
    ).json();
    await run({ page, hits, state });
    assert.deepEqual(errors, [], `no page errors with ${reply}`);
  } finally {
    await context.close();
    await stop(server);
  }
}

const panel = (page) => page.locator(".enrichment");
const button = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name) =>
  page.getByRole("heading", { name, exact: true }).waitFor();
const input = (page) => page.locator("#practice-answer");
// Next word ignores presses in the first 400ms after feedback appears.
async function next(page) {
  await page.waitForTimeout(450);
  await button(page, "Next word").click();
}
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
const noOverflow = (page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
/** The round's due words, as the session picks them: due today or earlier. */
function dueWords(state) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return state.words.filter((word) => word.due <= today);
}
const pathFor = (romanian) =>
  enrichmentRequest({ keys: romanian.map(wordEntryId) }).paths[0];

/** The shown panel: its name, notes, closed disclosures, outside live regions. */
async function assertPanel(page, word, expected) {
  const region = await assertRegion(page, word, expected);
  assert.equal(
    await panel(page).filter({ visible: true }).count(),
    1,
    `one panel shows, for ${word}`,
  );
  await assertRomanianLtr(region, `the panel for ${word}`);
}

/** The panel named for `word` under `scope`, as `assertPanel` describes it. */
async function assertRegion(scope, word, expected) {
  const region = scope.getByRole("region", {
    name: `More about ${word}`,
    exact: true,
  });
  await region.waitFor();
  assert.deepEqual(
    await region.locator(".enrichment-notes p[lang=en]").allTextContents(),
    expected,
    `the notes for ${word}`,
  );
  assert.deepEqual(
    await region.locator("summary").allTextContents(),
    ["More examples", "Related words", "Usage & grammar"],
  );
  assert.deepEqual(
    await region
      .locator("details")
      .evaluateAll((all) => all.map((details) => details.open)),
    [false, false, false],
    "the disclosures start closed",
  );
  assert.equal(
    await region.evaluate(
      (element) =>
        !element.closest('[role="status"], [aria-live]:not([aria-live="off"])'),
    ),
    true,
    "the panel is not inside a live region",
  );
  assert.deepEqual(
    await region
      .locator('[lang="he"]')
      .evaluateAll((all) =>
        [...new Set(all.map((element) => getComputedStyle(element).direction))],
      ),
    ["rtl"],
    "Hebrew lines are right to left",
  );
  return region;
}

/** Every Romanian span under `scope` sets dir="ltr" alongside lang="ro". */
async function assertRomanianLtr(scope, where) {
  assert.deepEqual(
    await scope
      .locator('[lang="ro"]:not([dir="ltr"])')
      .evaluateAll((all) => all.map((element) => element.outerHTML)),
    [],
    `Romanian text in ${where} is marked left to right`,
  );
}

/** Every visible summary and Listen/Slower button in a panel is 44×44 or more. */
async function assertTargets(page, name) {
  const boxes = await page
    .locator(
      ".enrichment summary, .topic-word-more > summary, .enrichment .speech-actions button",
    )
    .evaluateAll((all) =>
      all
        .filter((element) => element.getClientRects().length)
        .map((element) => {
          const box = element.getBoundingClientRect();
          return {
            name: element.textContent.trim().slice(0, 30),
            width: Math.round(box.width),
            height: Math.round(box.height),
          };
        }),
    );
  assert.ok(boxes.length >= 3, `${name}: targets were measured`);
  assert.deepEqual(
    boxes.filter(({ width, height }) => width < 44 || height < 44),
    [],
    `${name}: every summary and speech button is at least 44×44`,
  );
  return boxes;
}

const targetRows = [];
/**
 * Screenshots at 390 and 1280 (the element, or the full page), axe at both,
 * 44px targets at 390, and no horizontal scroll at 320, 390 and 1280.
 */
async function capture(page, name, element) {
  await page.setViewportSize({ width: 320, height: 800 });
  await settle(page);
  assert.ok(await noOverflow(page), `${name} has no horizontal scroll at 320`);
  for (const [width, height] of [
    [390, 844],
    [1280, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await captureAt(page, name, element);
  }
}

/** One screenshot and scan at the page's own width, as `capture` describes it. */
async function captureAt(page, name, element) {
  const { width } = page.viewportSize();
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  assert.ok(
    await noOverflow(page),
    `${name} has no horizontal scroll at ${width}`,
  );
  if (width === 390 && (await panel(page).count())) {
    const boxes = await assertTargets(page, name);
    targetRows.push(
      `  ${name}: ${boxes.length} targets, smallest ${Math.min(...boxes.map((box) => box.height))}px tall, ${Math.min(...boxes.map((box) => box.width))}px wide`,
    );
  }
  const path = join(output, `${name}-${width}.png`);
  if (element)
    await page.locator(element).screenshot({ path, animations: "disabled" });
  else await page.screenshot({ path, fullPage: true, animations: "disabled" });
  captured.push(path);
  await axe.scan(page, name, String(width));
}

/** The focused element and whether it shows the shared 3px focus ring. */
const focused = (page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      text: element.textContent.trim(),
      ring:
        element.matches(":focus-visible") &&
        style.outlineStyle === "solid" &&
        style.outlineWidth === "3px",
      open: element.parentElement?.open ?? null,
    };
  });
/**
 * From the control just before the panel, Tab reaches each summary in order
 * with the focus ring; Enter opens it and Space closes it.
 */
async function keyboardDisclosures(page, before) {
  await page.locator(before).focus();
  for (const label of ["More examples", "Related words", "Usage & grammar"]) {
    await page.keyboard.press("Tab");
    assert.deepEqual(await focused(page), {
      tag: "summary",
      text: label,
      ring: true,
      open: false,
    });
    await page.keyboard.press("Enter");
    assert.equal((await focused(page)).open, true, `Enter opens ${label}`);
    await page.keyboard.press(" ");
    assert.equal((await focused(page)).open, false, `Space closes ${label}`);
  }
}

/** The sentence a Sentence card shows, from the fixture the preview loaded. */
async function shownSentence(page) {
  const prompt = await page.locator("#sentence-prompt").textContent();
  const entry = sentences.find(
    ({ ro }) => ro.replace(/\{[^{}]+\}/u, "blank") === prompt,
  );
  assert.ok(entry, `a fixture sentence reads ${JSON.stringify(prompt)}`);
  return { key: entry.key, blank: /\{([^{}]+)\}/u.exec(entry.ro)[1] };
}

// The invented bakery plan 09. Each card is one item; `plural` has no entry.
const bakery = homework.v2.plans[0];
const bakeryItems = new Map(
  bakery.exercises.groups
    .flatMap((group) => group.items)
    .map((item) => [item.id, item]),
);
const card = {
  phrase: "hw:09:8cf081352b",
  sentence: "hw:09:194538fedb",
  word: "hw:09:64fa49b63e",
  short: "hw:09:d6263e3c69",
  unkeyed: "hw:09:31aec348a7",
  open: "hw:09:49e81863e6",
  plural: "hw:09:3ab55439c4",
  definite: "hw:09:f7c7bdfce0",
};
const enrichedItems = new Map(
  homeworkEnrichment.entries.map((entry) => [entry.entry_id, entry.body]),
);
const cardOf = (item) => `.hw-card[data-item="${item}"]`;
const planRequest = "/api/enrichment?plan=09";

/** A signed-in page with plan 09 open, at `viewport`, and its enrichment requests. */
async function openBakery(as, viewport, errors, respond) {
  const context = await browser.newContext({ viewport });
  if (respond)
    await context.route(
      (url) => url.origin === origin && url.pathname === "/api/enrichment",
      respond,
    );
  const page = await openPage(context, errors);
  const hits = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/enrichment")
      hits.push(url.pathname + url.search);
  });
  await page.goto(
    origin + (as === "student" ? "/preview/student" : "/preview/start"),
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  const toggle = page
    .getByRole("region", { name: /^Lesson plans with homework/ })
    .getByRole("button", { name: new RegExp(`^${bakery.title}`) });
  /** Opens the plan and waits for its answers and its enrichment response. */
  const show = async () => {
    const asked = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/enrichment",
    );
    await toggle.click();
    await page
      .locator(".hw-plan-bar > p[role=status]", { hasText: /^(?:Snir|$)/u })
      .waitFor({ state: "attached" });
    const response = await asked;
    await response.finished();
    await settle(page);
    return response;
  };
  const response = await show();
  return { context, page, hits, response, toggle, show };
}

const statusIs = (page, item, status) =>
  page.locator(`${cardOf(item)}[data-status="${status}"]`).waitFor();
const inCard = (page, item, name) =>
  page.locator(cardOf(item)).getByRole("button", { name, exact: true });
async function answer(page, item, text, action = "Check") {
  await page
    .locator(`${cardOf(item)} [data-typed]`)
    .first()
    .fill(text);
  await inCard(page, item, action).click();
}
const cardPanels = (page, item) =>
  page.locator(`${cardOf(item)} .enrichment`).count();

/** The card's panel with the notes for `times`, full width, last, and outside the form. */
async function assertCardPanel(page, item, times) {
  const { prompt, promptLang } = bakeryItems.get(item);
  const region = await assertRegion(
    page.locator(cardOf(item)),
    prompt,
    enrichedItems
      .get(item)
      .review_notes.filter((note) => times.includes(note.when))
      .map((note) => note.en),
  );
  const label = region.locator(":scope > .sr-only > span");
  assert.equal(await label.textContent(), prompt);
  assert.equal(await label.getAttribute("lang"), promptLang);
  assert.equal(
    await label.getAttribute("dir"),
    promptLang === "he" ? "rtl" : "ltr",
  );
  assert.deepEqual(
    await region.evaluate((element) => {
      const card = element.parentElement;
      const style = getComputedStyle(card);
      const box = element.getBoundingClientRect();
      const inner = card.getBoundingClientRect();
      const visible = [...card.children].filter(
        (child) => !child.classList.contains("sr-only"),
      );
      return {
        inCard: card.className,
        last: visible.at(-1) === element,
        after: visible.at(-2).tagName,
        inForm: !!element.closest("form"),
        left: Math.round(
          box.left -
            inner.left -
            card.clientLeft -
            parseFloat(style.paddingLeft),
        ),
        right: Math.round(
          inner.right -
            box.right -
            card.clientLeft -
            parseFloat(style.paddingRight),
        ),
      };
    }),
    {
      inCard: "hw-card",
      last: true,
      after: "FORM",
      inForm: false,
      left: 0,
      right: 0,
    },
    `${item}: the panel is the last thing in the card, as wide as the card`,
  );
}

/** The cards that show a panel, in order. */
const shownPanels = (page) =>
  page
    .locator(".hw-card:has(> .enrichment)")
    .evaluateAll((cards) => cards.map((found) => found.dataset.item));
const inPlanOrder = (items) =>
  [...bakeryItems.keys()].filter((item) => items.includes(item));

const accents = (page, item) => page.locator(`${cardOf(item)} .hw-accents`);
/** How far a card's panel is below the top of the card. */
const panelTop = (page, item) =>
  page
    .locator(`${cardOf(item)} > .enrichment`)
    .evaluate(
      (element) =>
        element.getBoundingClientRect().top -
        element.parentElement.getBoundingClientRect().top,
    );

/**
 * Presses the first summary of an answered card for `hold` ms, with the mouse:
 * from its typed field, where the accent keys show above the panel, or from
 * nowhere, where they do not. The one press opens it, and the keys and the
 * panel stay as they were.
 */
async function pressSummary(page, item, from, hold) {
  const summary = page.locator(`${cardOf(item)} summary`).first();
  const field = page.locator(`${cardOf(item)} [data-typed]`).first();
  await field.scrollIntoViewIfNeeded();
  if (from === "field") {
    await field.focus();
    await accents(page, item).waitFor();
  } else {
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(500);
    assert.equal(await accents(page, item).isVisible(), false);
  }
  await summary.scrollIntoViewIfNeeded();
  await settle(page);
  const before = await summary.boundingBox();
  const top = await panelTop(page, item);
  const open = () => summary.evaluate((element) => element.parentElement.open);
  assert.equal(await open(), false);
  await page.mouse.move(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.mouse.down();
  await page.waitForTimeout(hold);
  assert.equal(
    (await summary.boundingBox()).y,
    before.y,
    "the panel stays under the pointer through the press",
  );
  assert.equal(await accents(page, item).isVisible(), from === "field");
  await page.mouse.up();
  await settle(page);
  assert.equal(await open(), true, `one press opens it, from ${from}`);
  await page.waitForTimeout(500);
  assert.equal(
    await accents(page, item).isVisible(),
    from === "field",
    "focus in the panel neither shows nor hides the accent keys",
  );
  assert.equal(await panelTop(page, item), top, "the panel has not moved");
  await summary.click();
  assert.equal(await open(), false);
}

/** What each control in a card's panels says, for the teacher to match. */
const panelControls = (page) =>
  page
    .locator(".hw-plan .enrichment :is(summary, button, a, input, textarea)")
    .evaluateAll((all) =>
      all.map((element) => [
        element.closest(".hw-card").dataset.item,
        element.tagName,
        element.textContent.trim(),
      ]),
    );

/** Plan 09's cards at one width, on one preview: student, reload, teacher, failure. */
async function homeworkCards(width, height) {
  const viewport = { width, height };
  const server = await boot({
    PREVIEW_LESSON_HOMEWORK: "fixture-v2",
    PREVIEW_WORD_ENRICHMENT: fileURLToPath(
      new URL("../server/homework-enrichment.fixture.json", import.meta.url),
    ),
  });
  const errors = [];
  const shown = inPlanOrder([
    card.phrase,
    card.word,
    card.short,
    card.unkeyed,
    card.open,
  ]);
  /** A picture and scan with the pointer out of the way. */
  const shoot = async (page, name, element) => {
    await page.mouse.move(0, 0);
    await captureAt(page, `homework-${name}`, element);
  };
  try {
    const student = await openBakery("student", viewport, errors);
    const { page, hits, response } = student;
    assert.deepEqual(hits, [planRequest], "one request for the opened plan");
    assert.equal(response.status(), 200);
    assert.deepEqual(
      Object.keys((await response.json()).entries).sort(),
      [...enrichedItems.keys()].sort(),
      "the real endpoint read the preview's own database",
    );
    assert.equal(await panel(page).count(), 0, "no panel before any answer");

    // Correct, and only while the sent answer stands.
    const phrase = page.locator(`${cardOf(card.phrase)} [data-typed]`).first();
    await phrase.fill("pâine albă");
    await statusIs(page, card.phrase, "unsaved");
    assert.equal(await panel(page).count(), 0, "no panel for a first draft");
    await inCard(page, card.phrase, "Check").click();
    await statusIs(page, card.phrase, "correct");
    await assertCardPanel(page, card.phrase, ["after_correct", "always"]);
    await phrase.fill("pâine");
    await statusIs(page, card.phrase, "unsaved");
    assert.equal(await panel(page).count(), 0, "no panel beside a new draft");
    await phrase.fill("pâine albă");
    await statusIs(page, card.phrase, "correct");
    await assertCardPanel(page, card.phrase, ["after_correct", "always"]);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(500);
    await shoot(page, "closed", cardOf(card.phrase));
    await page
      .locator(`${cardOf(card.phrase)} summary`, { hasText: "More examples" })
      .click();
    await page
      .locator(`${cardOf(card.phrase)} summary`, { hasText: "Usage & grammar" })
      .click();
    await shoot(page, "open", cardOf(card.phrase));
    await assertTargets(page, "open disclosures");
    for (const label of ["More examples", "Usage & grammar"])
      await page
        .locator(`${cardOf(card.phrase)} summary`, { hasText: label })
        .click();

    // Almost.
    await answer(page, card.word, "מאפיה");
    await statusIs(page, card.word, "almost");
    await assertCardPanel(page, card.word, ["after_near_miss", "always"]);

    // Wrong: with the book answer, and only with it.
    await answer(page, card.sentence, "Pâinea este rece.");
    await statusIs(page, card.sentence, "wrong");
    assert.equal(await cardPanels(page, card.sentence), 0, "no panel yet");
    await shoot(page, "wrong-hidden", cardOf(card.sentence));
    await inCard(page, card.sentence, "Show answer").click();
    await assertCardPanel(page, card.sentence, ["after_wrong", "always"]);
    await shoot(page, "wrong-revealed", cardOf(card.sentence));
    await page
      .locator(`${cardOf(card.sentence)} summary`, { hasText: "Related words" })
      .click();
    await inCard(page, card.sentence, "Hide answer").click();
    assert.equal(await cardPanels(page, card.sentence), 0, "hidden again");
    await inCard(page, card.sentence, "Show answer").click();
    await assertCardPanel(page, card.sentence, ["after_wrong", "always"]);

    // Tab goes from the field through the actions and the accent keys to the
    // panel, which stays under them.
    await page
      .locator(`${cardOf(card.sentence)} [data-typed]`)
      .first()
      .focus();
    await accents(page, card.sentence).waitFor();
    const top = await panelTop(page, card.sentence);
    const stops = [];
    for (let step = 0; step < 10; step++) {
      await page.keyboard.press("Tab");
      const { text, ring } = await focused(page);
      assert.equal(ring, true, `${text} shows the focus ring`);
      stops.push(text);
    }
    assert.deepEqual(stops, [
      "Hide answer",
      "Mark correct",
      "ă",
      "â",
      "î",
      "ș",
      "ț",
      "More examples",
      "Related words",
      "Usage & grammar",
    ]);
    await page.waitForTimeout(500);
    assert.equal(await accents(page, card.sentence).isVisible(), true);
    assert.equal(await panelTop(page, card.sentence), top, "no shift on Tab");
    for (const stop of ["Related words", "More examples", "ț"]) {
      await page.keyboard.press("Shift+Tab");
      assert.equal((await focused(page)).text, stop);
    }
    await keyboardDisclosures(
      page,
      `${cardOf(card.sentence)} .hw-accents button >> nth=-1`,
    );

    // Back into the panel from the next card: no accent keys until the form.
    await page.keyboard.press("Tab");
    await accents(page, card.sentence).waitFor({ state: "hidden" });
    const bare = await panelTop(page, card.sentence);
    for (const stop of ["Usage & grammar", "Related words", "More examples"]) {
      await page.keyboard.press("Shift+Tab");
      assert.equal((await focused(page)).text, stop);
      assert.equal(await accents(page, card.sentence).isVisible(), false);
      assert.equal(await panelTop(page, card.sentence), bare);
    }
    await page.keyboard.press("Shift+Tab");
    assert.equal((await focused(page)).text, "Mark correct");
    await accents(page, card.sentence).waitFor();

    // A press on a summary lands, whatever the accent keys do.
    await pressSummary(page, card.phrase, "field", 0);
    await pressSummary(page, card.phrase, "field", 800);
    await pressSummary(page, card.phrase, "nowhere", 100);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pressSummary(page, card.phrase, "field", 100);
    await pressSummary(page, card.phrase, "nowhere", 100);
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // Mark correct: the panel stays while it is in flight and when it fails.
    let fail;
    const failing = new Promise((resolve) => {
      fail = resolve;
    });
    const markPath = "**/api/lesson-homework/attempts/mark-correct";
    await page.route(markPath, async (route) => {
      await failing;
      await route.fulfill({ status: 500, json: { error: "Fixture failure." } });
    });
    await inCard(page, card.sentence, "Mark correct").click();
    await statusIs(page, card.sentence, "saving");
    await assertCardPanel(page, card.sentence, ["after_wrong", "always"]);
    fail();
    await statusIs(page, card.sentence, "failed");
    await assertCardPanel(page, card.sentence, ["after_wrong", "always"]);
    await page.unroute(markPath);

    // Marked, self-check and saved: the notes marked always.
    await answer(page, card.short, "o pâine");
    await statusIs(page, card.short, "wrong");
    assert.equal(await cardPanels(page, card.short), 0);
    await inCard(page, card.short, "Mark correct").click();
    await statusIs(page, card.short, "marked");
    await assertCardPanel(page, card.short, ["always"]);
    await inCard(page, card.short, "Undo").click();
    await statusIs(page, card.short, "wrong");
    assert.equal(await cardPanels(page, card.short), 0, "Undo hides it");
    await inCard(page, card.short, "Mark correct").click();
    await statusIs(page, card.short, "marked");
    await answer(page, card.unkeyed, "La brutărie.", "Save");
    await statusIs(page, card.unkeyed, "self-check");
    await assertCardPanel(page, card.unkeyed, ["always"]);
    await answer(page, card.open, "Îmi place pâinea caldă.", "Save");
    await statusIs(page, card.open, "saved");
    await assertCardPanel(page, card.open, ["always"]);

    // No entry: the card as it was.
    await answer(page, card.plural, "pâini calde");
    await statusIs(page, card.plural, "correct");
    assert.deepEqual(
      await shownPanels(page),
      inPlanOrder([...shown, card.sentence]),
      "an item without an entry shows no panel",
    );
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(500);
    await shoot(page, "no-enrichment", cardOf(card.plural));

    // Closing and opening the plan again asks for nothing new.
    await student.toggle.click();
    await page.locator(".hw-plan").waitFor({ state: "detached" });
    await student.toggle.click();
    await statusIs(page, card.phrase, "correct");
    await assertCardPanel(page, card.phrase, ["after_correct", "always"]);
    assert.deepEqual(hits, [planRequest], "still one request");

    // A reload brings the panels back, closed, and the wrong one hidden.
    await page.reload();
    await student.show();
    await statusIs(page, card.sentence, "wrong");
    assert.deepEqual(await shownPanels(page), shown);
    await assertCardPanel(page, card.phrase, ["after_correct", "always"]);
    await assertCardPanel(page, card.word, ["after_near_miss", "always"]);
    for (const item of [card.short, card.unkeyed, card.open])
      await assertCardPanel(page, item, ["always"]);
    await shoot(page, "plan", ".hw-plan");
    const controls = await panelControls(page);
    assert.deepEqual(hits, [planRequest, planRequest], "one per opened page");
    await student.context.close();

    // The teacher: the same panels, and nothing else to press.
    const teacher = await openBakery("teacher", viewport, errors);
    await statusIs(teacher.page, card.sentence, "wrong");
    assert.deepEqual(teacher.hits, [planRequest]);
    assert.deepEqual(await shownPanels(teacher.page), shown);
    assert.deepEqual(await panelControls(teacher.page), controls);
    assert.deepEqual(
      await teacher.page
        .locator(".hw-card :is(button, input, textarea):enabled")
        .evaluateAll((all) =>
          all
            .filter((element) => !element.closest(".enrichment"))
            .map((element) => element.textContent),
        ),
      ["Show answer"],
      "the teacher's one action",
    );
    await assertCardPanel(teacher.page, card.phrase, [
      "after_correct",
      "always",
    ]);
    await inCard(teacher.page, card.sentence, "Show answer").click();
    await assertCardPanel(teacher.page, card.sentence, [
      "after_wrong",
      "always",
    ]);
    await teacher.page
      .locator(`${cardOf(card.phrase)} summary`, { hasText: "More examples" })
      .click();
    await shoot(teacher.page, "teacher", ".hw-plan");
    await teacher.context.close();

    // A failing endpoint: the cards as they were, and they still check.
    const failed = await openBakery("student", viewport, errors, (route) =>
      route.fulfill({ status: 500, json: { error: "Fixture failure." } }),
    );
    await statusIs(failed.page, card.phrase, "correct");
    await answer(failed.page, card.definite, "brutarul");
    await statusIs(failed.page, card.definite, "correct");
    await inCard(failed.page, card.sentence, "Show answer").click();
    await failed.page.locator(`${cardOf(card.sentence)} .hw-book`).waitFor();
    assert.equal(await panel(failed.page).count(), 0, "no panel after a 500");
    assert.deepEqual(failed.hits, [planRequest], "a failure is not retried");
    await failed.page.evaluate(() => document.activeElement?.blur());
    await failed.page.waitForTimeout(500);
    await shoot(failed.page, "before", cardOf(card.phrase));
    await failed.context.close();
    assert.deepEqual(errors, [], `no page errors at ${width}`);
  } finally {
    await stop(server);
  }
}

try {
  // 1. Enrichment for every card: Type right and wrong, Flip, Sentence, Tap
  // practice and a topic's word list.
  await scenario("entries", async ({ page, hits, state }) => {
    const round = dueWords(state).map((word) => word.romanian);
    await page.goto(origin + "/#/practice");
    await heading(page, "mamă");
    assert.equal(await panel(page).count(), 0, "no panel before the answer");
    await input(page).fill("אמא");
    await input(page).press("Enter");
    await heading(page, "Correct");
    await assertPanel(page, "mamă", notes.correct);
    assert.deepEqual(hits, [pathFor(round)], "one request for the round");
    await capture(page, "after-type-feedback", ".review-workspace");
    await page.setViewportSize({ width: 390, height: 844 });
    await keyboardDisclosures(page, ".practice-feedback .speech-actions button >> nth=-1");
    await page.locator(".enrichment summary", { hasText: "More examples" }).click();
    assert.equal(
      await page
        .getByRole("group", { name: "Romanian example audio" })
        .count(),
      3,
      "the saved example and both enrichment examples have Listen",
    );
    await capture(page, "after-type-feedback-open", ".review-workspace");
    await next(page);

    await heading(page, "pisică");
    await input(page).fill("dog");
    await input(page).press("Enter");
    await page.getByText("Not quite. Give it one more try.", { exact: true }).waitFor();
    assert.equal(await panel(page).count(), 0, "no panel during the retry");
    await input(page).fill("puppy");
    await input(page).press("Enter");
    await heading(page, "Not quite");
    await assertPanel(page, "pisică", notes.wrong);
    await capture(page, "after-type-wrong", ".review-workspace");
    await next(page);

    // Flip shares the round, so it asks for nothing new.
    await heading(page, "a avea");
    await button(page, "Flip").click();
    await button(page, "Show meaning").waitFor();
    assert.equal(await panel(page).count(), 0, "no panel before the flip");
    await button(page, "Show meaning").click();
    await assertPanel(page, "a avea", notes.flip);
    // A summary or its contents is not a tap on the card: it stays flipped.
    await page.locator(".enrichment summary", { hasText: "Related words" }).click();
    await page.locator(".enrichment-body", { hasText: "Fixture: opposite" }).click();
    await button(page, "Hide meaning").waitFor();
    await capture(page, "after-flip", ".review-workspace");
    await page.locator(".enrichment summary", { hasText: "Related words" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await keyboardDisclosures(
      page,
      "#flip-answer > .spoken-example .speech-actions button >> nth=-1",
    );
    await button(page, "Hide meaning").waitFor();
    assert.deepEqual(hits, [pathFor(round)], "still one request after three cards");
    await page.getByRole("button", { name: /^Got it\W+Later$/ }).click();
    await heading(page, "frate");
    assert.equal(await panel(page).count(), 0, "the next card starts unflipped");

    // Sentence starts a new round, with one request of its own.
    await button(page, "Sentence").click();
    await page.locator(".sentence-recall").waitFor();
    assert.equal(await panel(page).count(), 0, "no panel before the answer");
    const sentence = await shownSentence(page);
    await input(page).fill(sentence.blank);
    await input(page).press("Enter");
    await page.locator(".sentence-recall .practice-feedback h3").waitFor();
    await assertPanel(page, sentence.key, notes.correct);
    assert.equal(hits.length, 2, "one request per round");
    await capture(page, "after-sentence", ".review-workspace");

    // Tap practice: one request for the choice cards' words.
    const vocabRound = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/vocab/round",
    );
    await page.goto(origin + "/#/vocab");
    const cards = (await (await vocabRound).json()).cards;
    const answerOf = (card) =>
      card.options.find((option) => option.id === card.wordId).text;
    async function answerRight(card) {
      assert.equal(card.kind, "choice", "the round opens with choice cards");
      await page.locator(".drill-card .drill-prompt").waitFor();
      assert.equal(await panel(page).count(), 0, "no panel before the answer");
      await page
        .locator(".drill-choice", {
          has: page.locator('span[lang="ro"]', {
            hasText: new RegExp(`^${answerOf(card)}$`, "u"),
          }),
        })
        .click();
      await button(page, "Check").click();
      await heading(page, "Correct");
    }
    // The server shuffles the round. A choice for astăzi, the one word
    // without a body, shows no panel; the next card is checked in full.
    let place = 0;
    while (!(wordEntryId(answerOf(cards[place])) in bodies)) {
      await answerRight(cards[place]);
      await page.waitForTimeout(200);
      assert.equal(await panel(page).count(), 0, "no panel without an entry");
      await page.locator(".drill-card .practice-feedback > .button-primary").click();
      place++;
    }
    const choice = cards[place];
    await answerRight(choice);
    await assertPanel(page, answerOf(choice), notes.correct);
    assert.equal(
      hits.at(-1),
      pathFor(cards.filter((card) => card.kind === "choice").map(answerOf)),
      "Tap practice asks once, for its choice cards only",
    );
    assert.equal(hits.length, 3);
    await capture(page, "after-vocab-choice", ".drill-card");
    await page.locator(".drill-card .practice-feedback > .button-primary").click();
    await page.locator(".drill-card .drill-prompt").waitFor();
    assert.equal(await panel(page).count(), 0, "the next card has no panel yet");
    assert.equal(hits.length, 3, "the next card asks for nothing");

    // A topic's word list: a disclosure on each enriched row only.
    await page.goto(origin + "/#/topics?pack=time");
    await page
      .getByRole("heading", { level: 1, name: topicSphere("time").he })
      .waitFor();
    await page.locator(".topic-word-more").first().waitFor();
    assert.equal(hits.at(-1), "/api/enrichment?topic=time");
    assert.deepEqual(
      await page
        .locator(".topic-words > li")
        .evaluateAll((rows) =>
          rows.map((row) => [
            row.querySelector(".topic-word-ro").textContent,
            row.querySelector(".topic-word-more > summary")?.textContent ?? null,
          ]),
        )
        .then((rows) => rows.sort()),
      [
        ["astăzi", null],
        ["luni", "More about luni"],
        ["uneori", "More about uneori"],
      ],
    );
    await assertRomanianLtr(page.locator(".topic-words"), "the word list");
    await page.locator("#main").focus();
    for (let step = 0; step < 80; step++) {
      if (
        await page.evaluate(() =>
          document.activeElement?.matches(".topic-word-more > summary"),
        )
      )
        break;
      await page.keyboard.press("Tab");
    }
    const row = await focused(page);
    assert.equal(row.tag, "summary");
    assert.equal(row.ring, true, "the row's summary shows the focus ring");
    await page.keyboard.press("Enter");
    const word = row.text.replace("More about ", "");
    await assertPanel(page, word, notes.all);
    const sheet = page.getByRole("region", {
      name: `More about ${word}`,
      exact: true,
    });
    await sheet.locator("summary", { hasText: "More examples" }).click();
    await sheet.locator("summary", { hasText: "Usage & grammar" }).click();
    await capture(page, "after-topics-sheet");
    // Back to a topic already loaded: no second request.
    const before = hits.length;
    await page.goto(origin + "/#/topics?pack=family");
    await page.locator(".topic-word-more").first().waitFor();
    await page.goto(origin + "/#/topics?pack=time");
    await page.locator(".topic-word-more").first().waitFor();
    assert.deepEqual(hits.slice(before), ["/api/enrichment?topic=family"]);
  });

  // 2. No entries: today's screens, unchanged, and the drill goes on.
  await scenario("empty", async ({ page, hits, state }) => {
    await page.goto(origin + "/#/practice");
    await heading(page, "mamă");
    await input(page).fill("אמא");
    await input(page).press("Enter");
    await heading(page, "Correct");
    await page.waitForFunction(() => document.readyState === "complete");
    assert.equal(hits.length, 1);
    assert.equal(await panel(page).count(), 0, "no panel without an entry");
    await capture(page, "before-type-feedback", ".review-workspace");
    await next(page);
    await heading(page, "pisică");
    await input(page).fill("dog");
    await input(page).press("Enter");
    await input(page).fill("puppy");
    await input(page).press("Enter");
    await heading(page, "Not quite");
    assert.equal(await panel(page).count(), 0);
    await next(page);
    await heading(page, "a avea");
    assert.deepEqual(hits, [pathFor(dueWords(state).map((word) => word.romanian))]);
    await page.goto(origin + "/#/topics?pack=time");
    await page.locator(".topic-words > li").first().waitFor();
    assert.equal(await page.locator(".topic-word-more").count(), 0);
  });

  // 3. A failing server: nothing shows, the drill goes on, and a failed load
  // is asked again later instead of being kept.
  await scenario("error", async ({ page, hits }) => {
    await page.goto(origin + "/#/practice");
    await heading(page, "mamă");
    await input(page).fill("אמא");
    await input(page).press("Enter");
    await heading(page, "Correct");
    await page.waitForTimeout(200);
    assert.equal(await panel(page).count(), 0, "no panel after a 500");
    await next(page);
    await heading(page, "pisică");
    await button(page, "Flip").click();
    await button(page, "Show meaning").click();
    await button(page, "Hide meaning").waitFor();
    assert.equal(await panel(page).count(), 0);
    await page.getByRole("button", { name: /^Got it\W+Later$/ }).click();
    await heading(page, "a avea");
    assert.equal(hits.length, 1, "a failure is not retried card by card");
    await page.goto(origin + "/#/topics?pack=time");
    await page.locator(".topic-words > li").first().waitFor();
    await page.goto(origin + "/#/topics?pack=family");
    await page.locator(".topic-words > li").first().waitFor();
    await page.goto(origin + "/#/topics?pack=time");
    await page.locator(".topic-words > li").first().waitFor();
    await page.waitForFunction(
      (count) =>
        performance
          .getEntriesByType("resource")
          .filter((entry) => entry.name.includes("/api/enrichment?topic=time"))
          .length >= count,
      2,
    );
    assert.deepEqual(hits.slice(1), [
      "/api/enrichment?topic=time",
      "/api/enrichment?topic=family",
      "/api/enrichment?topic=time",
    ]);
    assert.equal(await page.locator(".topic-word-more").count(), 0);
  });

  // 4. A failed load, then a new round of the same words: the one-word family
  // topic asks again and shows the panel once the server answers.
  await scenario("error-once", async ({ page, hits }) => {
    await page.goto(origin + "/#/practice?topic=family");
    await heading(page, "mamă");
    await input(page).fill("אמא");
    await input(page).press("Enter");
    await heading(page, "Correct");
    await page.waitForTimeout(200);
    assert.equal(await panel(page).count(), 0, "no panel after a 500");
    await next(page);
    await button(page, "Go over this topic again").click();
    await heading(page, "mamă");
    await input(page).fill("אמא");
    await input(page).press("Enter");
    await heading(page, "Correct");
    await assertPanel(page, "mamă", notes.correct);
    assert.deepEqual(hits, [pathFor(["mamă"]), pathFor(["mamă"])]);
  });

  // 5. Homework cards, on the real endpoint.
  await homeworkCards(390, 844);
  await homeworkCards(1280, 900);

  assert.deepEqual(blocked, [], "no external requests");
  console.log(["Touch targets at 390:", ...targetRows].join("\n"));
  axe.report();
  console.log(
    [
      "Verified word enrichment: Type feedback right (after_correct and always notes) and wrong after a retry (after_wrong and always), the Flip reveal (always only), Sentence feedback for the practised word, a Tap practice choice, and a topic's word list (every note) behind a 'More about' disclosure on enriched rows only. No panel before an answer, during a retry, before a flip, with no entries or after a 500, while the round goes on. One /api/enrichment request per round across Type and Flip cards, keys sorted and encoded; Tap practice asks for its choice cards only; a loaded topic is kept and a failed one is asked again, as is a failed round when a new round brings the same words. The panel is a named region outside every live region, with Hebrew right to left; Tab reaches each summary with the 3px ring, Enter opens and Space closes it; clicks on a summary or its contents do not flip the card. Summaries and Listen/Slower at least 44×44 at 390; no horizontal scroll at 320, 390 and 1280; no serious or critical axe violations. No external requests.",
      "Verified homework enrichment at 390 and 1280, from the real endpoint and the preview's own database: one /api/enrichment?plan request per opened page and none on reopening; no panel before an answer or beside a draft; correct, almost, marked, self-check and saved cards show it with their notes, under the form and as wide as the card; a wrong card shows it with Show answer only, and keeps it while Mark correct is in flight or fails; an item without an entry never shows it; a reload brings the panels back closed; the teacher sees the same panels and only Show answer; a 500 shows no panel and the cards still check. Tab goes field, actions, accent keys, panel; one press on a summary opens it, quick or held and with reduced motion, and focus in the panel neither shows nor hides the keys, so the panel does not move.",
      ...captured,
    ].join("\n"),
  );
} finally {
  axe.print();
  await browser.close();
}
