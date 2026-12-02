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

// Shows word enrichment everywhere it appears, on a disposable preview, with
// /api/enrichment and /api/topics answered here from invented "Fixture:"
// content: Type feedback right and wrong, the Flip reveal, Sentence feedback,
// a Tap practice choice and a topic's word list. Then the same drill with an
// empty answer and with a 500, where nothing shows and the round goes on.
// Each scenario boots a fresh preview, so answers saved in one don't change
// the next round. Needs a build (`npm run verify:enrichment` builds).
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

async function boot() {
  const server = spawn(process.execPath, [preview], {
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
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (new URL(url).origin === origin) return route.continue();
      blocked.push(url);
      return route.abort();
    });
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
  const region = page.getByRole("region", {
    name: `More about ${word}`,
    exact: true,
  });
  await region.waitFor();
  assert.equal(
    await panel(page).filter({ visible: true }).count(),
    1,
    `one panel shows, for ${word}`,
  );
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
  await assertRomanianLtr(region, `the panel for ${word}`);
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

  assert.deepEqual(blocked, [], "no external requests");
  console.log(["Touch targets at 390:", ...targetRows].join("\n"));
  axe.report();
  console.log(
    [
      "Verified word enrichment: Type feedback right (after_correct and always notes) and wrong after a retry (after_wrong and always), the Flip reveal (always only), Sentence feedback for the practised word, a Tap practice choice, and a topic's word list (every note) behind a 'More about' disclosure on enriched rows only. No panel before an answer, during a retry, before a flip, with no entries or after a 500, while the round goes on. One /api/enrichment request per round across Type and Flip cards, keys sorted and encoded; Tap practice asks for its choice cards only; a loaded topic is kept and a failed one is asked again, as is a failed round when a new round brings the same words. The panel is a named region outside every live region, with Hebrew right to left; Tab reaches each summary with the 3px ring, Enter opens and Space closes it; clicks on a summary or its contents do not flip the card. Summaries and Listen/Slower at least 44×44 at 390; no horizontal scroll at 320, 390 and 1280; no serious or critical axe violations. No external requests.",
      ...captured,
    ].join("\n"),
  );
} finally {
  axe.print();
  await browser.close();
}
