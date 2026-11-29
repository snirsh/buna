import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { axeGate } from "./axe-gate.mjs";
import data from "../server/practice-sentences.fixture.json" with { type: "json" };

// Types answers into Type meaning, Type Romanian and Sentence on a fresh
// disposable preview for each mode, and checks what the forgiving matcher
// accepts and refuses. Needs a build (`npm run verify:forgiving` builds).
// Screenshots, the recording and results.json go to FORGIVING_OUTPUT,
// outside the repository by default.
const origin = "http://localhost:3188";
const output =
  process.env.FORGIVING_OUTPUT ?? join(tmpdir(), "buna-forgiving-verify");
await mkdir(output, { recursive: true });
// Recordings keep Playwright's own name when a run stops early, and axe opens
// a helper page per scan that the recording context records too.
async function removeStrayRecordings() {
  for (const file of await readdir(output))
    if (/^page@.+\.webm$/u.test(file)) await rm(join(output, file));
}
await removeStrayRecordings();
const preview = fileURLToPath(new URL("preview-teacher.mjs", import.meta.url));
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const axe = axeGate();
const results = [];
const blocked = [];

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

async function open({ video = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...(video
      ? { recordVideo: { dir: output, size: { width: 1280, height: 900 } } }
      : {}),
  });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (new URL(url).origin === origin) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  // A fixed shuffle; the checks read each card instead of relying on order.
  await context.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return { context, page };
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
const input = (page) => page.locator("#practice-answer");
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );

/** Screenshots at 1280 and 390, axe at both, and 44px targets at 390. */
async function capture(page, name) {
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      `${name} has no horizontal scroll at ${width}`,
    );
    await page.screenshot({
      path: join(output, `${name}-${width}.png`),
      fullPage: true,
      animations: "disabled",
    });
    await axe.scan(page, name, String(width));
    if (width === 390) {
      const small = await page
        .locator(
          ".written-answer input, .written-answer button, .practice-next button",
        )
        .evaluateAll((targets) =>
          targets
            .filter((target) => target.offsetParent !== null)
            .map((target) => {
              const box = target.getBoundingClientRect();
              return {
                name: target.textContent?.trim() || target.id,
                width: box.width,
                height: box.height,
              };
            })
            .filter(({ width, height }) => width < 44 || height < 44),
        );
      assert.deepEqual(small, [], `${name}: every target is 44px at 390`);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/**
 * Types one answer and returns what the card shows: the feedback heading, or
 * the retry message when the answer was refused.
 */
async function type(page, mode, prompt, text, expected, note) {
  const feedback = page.locator(".practice-feedback h3");
  const retry = page.locator("#practice-retry");
  // Read without waiting: the retry message exists only after a miss.
  const before = await page.evaluate(
    () => document.querySelector("#practice-retry")?.textContent ?? null,
  );
  await input(page).fill(text);
  await input(page).press("Enter");
  await page.waitForFunction(
    (before) =>
      document.querySelector(".practice-feedback h3") ||
      (document.querySelector("#practice-retry") &&
        document.querySelector("#practice-retry").textContent !== before),
    before,
  );
  await settle(page);
  const verdict = (await feedback.count())
    ? (await feedback.textContent()).trim()
    : (await retry.textContent()).trim();
  // The line ends with the changed letters for screen readers only.
  const [accepted = null, different = null] = (await page
    .locator(".slip-accepted")
    .count())
    ? (await page.locator(".slip-accepted").textContent())
        .split(". Different letters: ")
        .map((part) => part.trim())
    : [];
  if (accepted) assert.ok(different, `${text}: the changed letters are named`);
  results.push({
    mode,
    prompt,
    input: text,
    verdict,
    accepted,
    different,
    note,
  });
  assert.equal(verdict, expected, `${mode}: ${text} for ${prompt} (${note})`);
  return accepted;
}

async function next(page) {
  await page.waitForTimeout(450);
  await button(page, "Next word").click();
}

const correct = "Correct";
const second = "Correct on the second try";
const refused = "Not quite. Give it one more try.";
const nextSteps = {
  easy: "Remembered. Your next review will be later.",
  second: "Second try counts. Review again tomorrow.",
  accents: "Correct apart from the accents. Review again tomorrow.",
  spelling: "Correct with a typo. Review again tomorrow.",
};
const unmarked = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Reads the next step under a finished card and checks it against the rule:
 * a second try or an accepted slip is Difficult, an exact answer Easy.
 * Returns the rating Next word saves.
 */
async function checkNextStep(page, mode, text, verdict, accepted) {
  const match = accepted?.replace(/^Accepted\. Exact spelling: /u, "");
  const kind =
    verdict === second
      ? "second"
      : match === undefined
        ? "easy"
        : unmarked(text) === unmarked(match)
          ? "accents"
          : "spelling";
  const line = (
    await page.locator(".practice-next p").first().textContent()
  ).trim();
  results.at(-1).nextStep = line;
  assert.equal(line, nextSteps[kind], `${mode}: ${text} rates ${kind}`);
  return kind === "easy" ? "easy" : "difficult";
}

/**
 * Waits until `rated` reviews are saved, then checks each word's progress in
 * /api/state: Easy adds a success, Difficult resets them.
 */
async function checkSaved(context, mode, before, rated) {
  const find = (state, prompt) =>
    state.words.find((word) =>
      [word.romanian, word.meaning, word.english].includes(prompt),
    );
  const target = before.reviewCount + Object.keys(rated).length;
  let after = before;
  for (let tries = 0; after.reviewCount < target; tries++) {
    assert.ok(tries < 50, `${mode}: ${target} reviews saved`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    after = (await (await context.request.get(origin + "/api/state")).json())
      .state;
  }
  for (const [prompt, rating] of Object.entries(rated))
    assert.equal(
      find(after, prompt).successes,
      rating === "easy" ? find(before, prompt).successes + 1 : 0,
      `${mode}: ${prompt} is saved as ${rating}`,
    );
}

const savedState = async (context) =>
  (await (await context.request.get(origin + "/api/state")).json()).state;

/** Plays a round, answering each card by its prompt from `plan`. */
async function round(page, mode, plan, captures = {}) {
  const left = new Set(Object.keys(plan));
  const rated = {};
  while (left.size) {
    await input(page)
      .waitFor()
      .catch((error) => {
        throw new Error(`${mode}: no card for ${[...left].join(", ")}`, {
          cause: error,
        });
      });
    const prompt = (
      await page.locator(".written-recall h2").textContent()
    ).trim();
    const steps = plan[prompt];
    assert.ok(steps, `${mode}: a plan for ${prompt}`);
    left.delete(prompt);
    let line = null;
    for (const [text, expected, note, accepted] of steps) {
      line = await type(page, mode, prompt, text, expected, note);
      if (accepted !== undefined)
        assert.equal(
          line,
          accepted,
          `${mode}: ${text} shows the exact spelling`,
        );
    }
    const [text, verdict] = steps.at(-1);
    rated[prompt] = await checkNextStep(page, mode, text, verdict, line);
    if (captures[prompt]) await capture(page, captures[prompt]);
    await next(page);
  }
  return rated;
}

const servers = [];
try {
  // Type meaning: Romanian prompt, Hebrew or English answer.
  servers.push(await boot());
  {
    const { context, page } = await open({ video: true });
    await page.goto(origin + "/#/practice");
    await input(page).waitFor();
    const hint = page.locator("#practice-answer-hint");
    assert.match(await hint.textContent(), /^Answer in Hebrew or English/);
    assert.equal(await hint.locator("span[lang]").getAttribute("lang"), "he");
    assert.equal(await hint.locator("span[lang]").getAttribute("dir"), "rtl");
    assert.equal(await input(page).getAttribute("dir"), "auto");
    assert.match(
      await input(page).getAttribute("aria-describedby"),
      /practice-answer-hint/,
    );
    await capture(page, "type-meaning-before");
    const before = await savedState(context);
    const rated = await round(
      page,
      "Type meaning",
      {
        mamă: [
          ["mathir", refused, "a typo too far from mother"],
          ["אִמָּא", second, "Hebrew with niqqud"],
        ],
        pisică: [["the cat", correct, "an English article"]],
        "a avea": [["שֶׁיֵּשׁ", correct, "a Hebrew answer with niqqud"]],
        frate: [
          [
            "brohter",
            correct,
            "an English typo",
            "Accepted. Exact spelling: brother",
          ],
        ],
        fată: [["Daughter!", correct, "English, case and punctuation"]],
        tată: [
          ["אמא", refused, "another word's Hebrew answer"],
          ["אבא", second, "a Hebrew answer"],
        ],
        bunic: [["grandpa", correct, "a synonym"]],
      },
      { frate: "type-meaning-typo", tată: "type-meaning-hebrew" },
    );
    await checkSaved(context, "Type meaning", before, rated);
    const video = page.video();
    await context.close();
    await rename(
      await video.path(),
      join(output, "forgiving-type-meaning.webm"),
    );
  }
  await stop(servers.pop());

  // Type Romanian, with two more due words that need ș and ț.
  servers.push(await boot());
  {
    const { context, page } = await open();
    const shared = await (
      await context.request.get(origin + "/api/state")
    ).json();
    const due = shared.state.words[0].due;
    const added = (romanian, meaning, he) => ({
      id: randomUUID(),
      romanian,
      meaning,
      english: meaning,
      example: "",
      connection: "",
      source: "self",
      reviewedByTeacher: false,
      stage: "new",
      due,
      successes: 0,
      section: null,
      alsoAccepted: { he: [he], en: [] },
    });
    const saved = await context.request.put(origin + "/api/state", {
      headers: { origin },
      data: {
        revision: shared.revision,
        state: {
          ...shared.state,
          words: [
            ...shared.state.words,
            added("față", "face", "פנים"),
            added("a ști", "to know", "לדעת"),
          ],
        },
      },
    });
    assert.equal(saved.status(), 200);
    await page.goto(origin + "/#/practice");
    await page.reload();
    await input(page).waitFor();
    await button(page, "Romanian → meaning").click();
    await page
      .locator(".written-recall h2", { hasText: /^[a-z ]+$/ })
      .waitFor();
    await capture(page, "type-romanian-before");
    const before = await savedState(context);
    const rated = await round(
      page,
      "Type Romanian",
      {
        mother: [
          ["mama", correct, "no diacritics", "Accepted. Exact spelling: mamă"],
        ],
        cat: [
          [
            "pisca",
            correct,
            "a Romanian typo",
            "Accepted. Exact spelling: pisică",
          ],
        ],
        "to have": [["avea", correct, "without the infinitive a"]],
        brother: [["frate", correct, "exact"]],
        daughter: [
          ["față", refused, "another word's accented spelling"],
          ["fata", second, "no diacritics", "Accepted. Exact spelling: fată"],
        ],
        father: [
          ["fată", refused, "another word, one letter away"],
          ["tata", second, "no diacritics", "Accepted. Exact spelling: tată"],
        ],
        grandfather: [["bunik", correct, "a Romanian typo"]],
        face: [["faţă", correct, "cedilla ţ"]],
        "to know": [["a şti", correct, "cedilla ş"]],
      },
      { mother: "type-romanian-accents", cat: "type-romanian-typo" },
    );
    await checkSaved(context, "Type Romanian", before, rated);
    await context.close();
  }
  await stop(servers.pop());

  // Sentence: the blank typed without diacritics.
  servers.push(await boot());
  {
    const { context, page } = await open();
    await page.goto(origin + "/#/practice");
    await input(page).waitFor();
    await button(page, "Sentence").click();
    await page.locator(".sentence-recall").waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector("#sentence-gloss .sentence-hint")
          ?.textContent === "mother",
    );
    await capture(page, "sentence-before");
    const before = await savedState(context);
    const prompt = await page.locator("#sentence-prompt").textContent();
    const entry = data.find(
      ({ ro }) => ro.replace(/\{[^{}]+\}/u, "blank") === prompt,
    );
    assert.ok(entry, `a fixture sentence reads ${prompt}`);
    const blank = /\{([^{}]+)\}/u.exec(entry.ro)[1];
    const bare = blank.normalize("NFD").replace(/\p{M}/gu, "");
    assert.notEqual(bare, blank, "the blank has diacritics");
    const line = await type(
      page,
      "Sentence",
      prompt,
      bare,
      correct,
      "no diacritics",
    );
    assert.equal(line, `Accepted. Exact spelling: ${blank.toLowerCase()}`);
    const rating = await checkNextStep(page, "Sentence", bare, correct, line);
    await capture(page, "sentence-accents");
    await next(page);
    await checkSaved(context, "Sentence", before, { mother: rating });
    await context.close();
  }
  await stop(servers.pop());

  assert.deepEqual(blocked, [], "no external requests");
  axe.report();
  await writeFile(
    join(output, "results.json"),
    JSON.stringify({ origin, results }, null, 2),
  );
  console.table(
    results.map(({ mode, prompt, input, verdict, note, nextStep }) => ({
      mode,
      prompt,
      input,
      verdict,
      note,
      nextStep,
    })),
  );
  console.log(
    `Verified forgiving answers: ${results.length} typed answers across Type meaning, Type Romanian and Sentence, including ${results.filter(({ verdict }) => verdict === refused).length} refusals. Accepted slips rate Difficult and exact answers Easy, in the next step and in /api/state. axe at 1280 and 390 with no serious or critical violations; 44px targets at 390. Output: ${output}`,
  );
} finally {
  axe.print();
  await browser.close();
  for (const server of servers) await stop(server);
  await removeStrayRecordings();
}
