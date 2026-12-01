import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { addDays, rateWord, todayInIsrael } from "../src/model.ts";
import { ratingReschedules } from "../src/practice.ts";
import { axeGate } from "./axe-gate.mjs";

// Plays Tap practice on a disposable preview with invented words: the empty
// state, choice cards answered right and wrong, a match card with a deliberate
// miss, Hebrew and English prompts, the round summary, rescheduling as Type
// practice does it, a keyboard-only pass, and the teacher's refusal. Needs a
// build (`npm run verify:vocab` builds). Screenshots, the recording and
// results.json go to VOCAB_OUTPUT, outside the repository by default.
const origin = "http://localhost:3188";
const output = process.env.VOCAB_OUTPUT ?? join(tmpdir(), "buna-vocab-verify");
await mkdir(output, { recursive: true });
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
const blocked = [];
const results = [];

// Invented words only. Two sections, one verb with its infinitive marker, six
// English-only words (meaning and english both English, as the app saves
// them), and a definite-form pair (zalvă / zalva) that must never reach a
// card. Half the clean words are due and half come up in five days, so the
// round rates both kinds.
const today = todayInIsrael();
const seed = [
  ["brendu", "פלורט", "plorth", "Kelvo", 0],
  ["mișcot", "גמזוז", "gamzoo", "Kelvo", 5],
  ["trunel", "wimble", "wimble", "Kelvo", 0],
  ["pávoc", "דמבלוש", "dumblesh", "Kelvo", 5],
  ["ghizdu", "to frindle", "to frindle", "Kelvo", 5],
  ["olbăr", "זמלטון", "zimelton", "Kelvo", -2],
  ["fescu", "quorble", "quorble", "Kelvo", 0],
  ["a toflí", "לזמרפט", "to zimper", "Kelvo", 5],
  ["zalvă", "טרבולה", "trabola", "Kelvo", 0],
  ["zalva", "הטרבולה", "the trabola", "Kelvo", 0],
  ["crișnel", "glimmet", "glimmet", "Morsel", 5],
  ["lumbeț", "חנגול", "hangol", "Morsel", 0],
  ["dravo", "snarvel", "snarvel", "Morsel", 5],
  ["sânco", "גלנדור", "glandor", "Morsel", -1],
  ["vreșpu", "plenth", "plenth", "Morsel", 0],
  ["tulbig", "צפרגון", "tsafragon", "Morsel", 5],
];
const hebrewLetter = /[\u05d0-\u05ea]/u;
/** The prompt a word shows: its Hebrew meaning, or its English one. */
const promptOf = (meaning, english) =>
  hebrewLetter.test(meaning) ? meaning : english;
const roOf = new Map(
  seed.map(([ro, meaning, english]) => [promptOf(meaning, english), ro]),
);
const neverShown = ["zalvă", "zalva"];
const eligibleSeed = seed.length - neverShown.length;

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

async function open({ video = false, as = "student" } = {}) {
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
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + (as === "student" ? "/preview/student" : "/preview/start"));
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return { context, page };
}

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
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
        .locator(".drill-card button, .empty button")
        .evaluateAll((targets) =>
          targets
            .filter((target) => target.offsetParent !== null)
            .map((target) => {
              const box = target.getBoundingClientRect();
              return {
                name: target.textContent?.trim(),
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

const card = (page) => page.locator(".drill-card");
const cardKind = async (page) => {
  await page
    .locator(".drill-card .drill-meta, .session-summary")
    .first()
    .waitFor();
  if (await page.locator(".session-summary").count()) return "summary";
  const meta = await page.locator(".drill-card > .drill-meta").textContent();
  return meta.startsWith("Pick the Romanian") ? "choice" : "match";
};
const shared = async (context) =>
  (await context.request.get(origin + "/api/state")).json();
async function saveWords(context, list) {
  const current = await shared(context);
  const saved = await context.request.put(origin + "/api/state", {
    headers: { origin },
    data: { revision: current.revision, state: { ...current.state, words: list } },
  });
  assert.equal(saved.status(), 200, "the invented words are saved");
}
const seeded = seed.map(([romanian, meaning, english, section, days]) => ({
  id: randomUUID(),
  romanian,
  meaning,
  english,
  example: "",
  connection: "",
  source: "self",
  reviewedByTeacher: false,
  stage: days > 0 ? "learning" : "new",
  due: addDays(today, days),
  successes: days > 0 ? 1 : 0,
  section,
  alsoAccepted: { he: [], en: [] },
}));
const idOf = new Map(seeded.map(({ id, romanian }) => [romanian, id]));

async function assertNoDuplicates(page) {
  const text = await card(page).innerText();
  for (const spelling of neverShown)
    assert.ok(
      !new RegExp(`(^|[^\\p{L}])${spelling}($|[^\\p{L}])`, "u").test(text),
      `${spelling} never appears on a card`,
    );
}

async function answerChoice(page, decide) {
  const prompt = page.locator(".drill-card .drill-prompt");
  const hebrew = (await prompt.textContent()).trim();
  const answer = roOf.get(hebrew);
  assert.ok(answer, `a seeded word means ${hebrew}`);
  const lang = await prompt.getAttribute("lang");
  const dir = await prompt.getAttribute("dir");
  assert.deepEqual(
    { lang, dir },
    hebrewLetter.test(hebrew) ? { lang: "he", dir: "auto" } : { lang: "en", dir: null },
    `${hebrew} is marked as its own language`,
  );
  const right = decide(answer);
  const options = page.locator(".drill-choices .drill-choice");
  const texts = (await options.locator('span[lang="ro"]').allTextContents()).map((t) => t.trim());
  assert.equal(new Set(texts).size, 4, "four different options");
  assert.ok(texts.includes(answer), `${answer} is an option`);
  const pick = right ? answer : texts.find((text) => text !== answer);
  await options.filter({ has: page.locator(`span[lang="ro"]`, { hasText: new RegExp(`^${pick}$`, "u") }) }).click();
  return { hebrew, lang, answer, pick, right };
}

async function check(page) {
  await button(page, "Check").click();
  await page.locator(".drill-card .practice-feedback h3").waitFor();
  return (await page.locator(".drill-card .practice-feedback h3").textContent()).trim();
}

async function tap(page, side, text) {
  const column = page.getByRole("group", { name: side === "he" ? "Meaning" : "Romanian" });
  await column.locator(".drill-choice", { hasText: new RegExp(`^${text}`, "u") }).click();
}

const servers = [];
try {
  servers.push(await boot());

  // 1. Three usable words, one of them English-only: the empty state.
  const { context: seedContext, page: seedPage } = await open();
  await saveWords(seedContext, seeded.slice(0, 3));
  await seedPage.goto(origin + "/#/vocab");
  await seedPage.reload();
  await seedPage.getByRole("heading", { name: "Not enough words yet" }).waitFor();
  const emptyCopy = (await seedPage.locator(".empty p").textContent()).trim();
  assert.equal(
    emptyCopy.replace(/\s+/gu, " "),
    "Tap practice needs at least four words with a Hebrew or English meaning and a one-word Romanian spelling. 3 of your words qualify.",
  );
  results.push({ step: "empty", copy: emptyCopy });
  await capture(seedPage, "vocab-empty");

  // Today and Practice each link here.
  await seedPage.goto(origin + "/#/today");
  await button(seedPage.locator(".practice-feature"), "Tap practice").click();
  await seedPage.waitForFunction(() => location.hash === "#/vocab");
  await seedPage.goto(origin + "/#/practice");
  await button(seedPage.locator(".page-heading"), "Tap practice").click();
  await seedPage.waitForFunction(() => location.hash === "#/vocab");
  assert.equal(
    await seedPage.locator('.desktop-nav [aria-current="page"]').textContent(),
    "Practice",
    "the nav shows Practice as active on Tap practice",
  );

  // Returning from Tap practice opens Type, even if Flip was the saved mode.
  await seedPage.evaluate(() =>
    localStorage.setItem("buna-practice-mode", "flip"),
  );
  await seedPage.getByRole("button", { name: "Go to Type practice" }).click();
  await seedPage.waitForFunction(() => location.hash === "#/practice");
  await seedPage.locator(".practice-mode").waitFor();
  assert.equal(
    await seedPage
      .locator(".practice-mode button", { hasText: /^Type$/ })
      .getAttribute("aria-pressed"),
    "true",
    "Go to Type practice selects Type mode",
  );
  // Ordinary Practice navigation still keeps the student's saved mode.
  await seedPage.locator(".practice-mode button", { hasText: /^Flip$/ }).click();
  assert.equal(
    await seedPage
      .locator(".practice-mode button", { hasText: /^Flip$/ })
      .getAttribute("aria-pressed"),
    "true",
  );
  await seedPage.goto(origin + "/#/today");
  await seedPage.locator('.desktop-nav a[href="#/practice"]').click();
  await seedPage.waitForFunction(() => location.hash === "#/practice");
  await seedPage.locator(".practice-mode").waitFor();
  assert.equal(
    await seedPage
      .locator(".practice-mode button", { hasText: /^Flip$/ })
      .getAttribute("aria-pressed"),
    "true",
    "the Practice nav keeps Flip selected",
  );
  await seedPage.goto(origin + "/#/vocab");
  await seedPage.getByRole("heading", { name: "Not enough words yet" }).waitFor();

  // 2. Replace the word list with every invented word through the student session.
  await saveWords(seedContext, seeded);
  const before = await shared(seedContext);
  await seedContext.close();

  // 3. A recorded round: choices right and wrong, matches with a miss.
  {
    const { context, page } = await open({ video: true });
    const events = [];
    page.on("response", async (response) => {
      if (new URL(response.url()).pathname !== "/api/study/events") return;
      events.push({
        body: response.request().postDataJSON(),
        status: (await response.json()).status,
      });
    });
    await page.goto(origin + "/#/vocab");
    let choices = 0;
    let matches = 0;
    let expectedFirstTry = 0;
    let expectedWords = 0;
    /** Rating per word id, as the student earned it. */
    const ratings = new Map();
    const langs = new Set();
    const early = (ro) => seeded.find(({ romanian }) => romanian === ro).due > today;
    let slipped = false;
    for (let kind = await cardKind(page); kind !== "summary"; kind = await cardKind(page)) {
      await assertNoDuplicates(page);
      if (kind === "choice") {
        choices++;
        // Miss the first word that isn't due yet, so a slip on an early word
        // is checked to bring it back; the last choice is missed otherwise.
        const picked = await answerChoice(page, (answer) => {
          const miss = !slipped && (early(answer) || choices === 6);
          slipped ||= miss;
          return !miss;
        });
        const { right } = picked;
        langs.add(`choice:${picked.lang}`);
        ratings.set(idOf.get(picked.answer), right ? "easy" : "forgot");
        if (choices === 1) await capture(page, "vocab-choice");
        const heading = await check(page);
        assert.equal(heading, right ? "Correct" : "Not quite");
        const feedback = page.locator(".drill-card .practice-feedback");
        assert.equal(
          (await feedback.locator(".submitted-answer strong").textContent()).trim(),
          picked.pick,
        );
        if (!right) {
          assert.match(await feedback.innerText(), new RegExp(`Answer: ${picked.answer}`, "u"));
          await capture(page, "vocab-choice-feedback");
        }
        assert.ok(
          await page.evaluate(() =>
            document.activeElement?.matches(".practice-feedback h3"),
          ),
          "focus moves to the feedback heading",
        );
        results.push({ step: "choice", ...picked, heading });
        expectedWords++;
        if (right) expectedFirstTry++;
      } else {
        matches++;
        const meanings = page.getByRole("group", { name: "Meaning" });
        const hebrew = (await meanings.locator(".drill-choice").allTextContents()).map(
          (text) => text.trim(),
        );
        for (const tile of await meanings.locator(".drill-choice > span[lang]").all()) {
          const text = (await tile.textContent()).trim();
          const lang = await tile.getAttribute("lang");
          assert.deepEqual(
            { lang, dir: await tile.getAttribute("dir") },
            hebrewLetter.test(text) ? { lang: "he", dir: "auto" } : { lang: "en", dir: null },
            `the ${text} tile is marked as its own language`,
          );
          langs.add(`match:${lang}`);
        }
        const romanian = (
          await page.getByRole("group", { name: "Romanian" }).locator(".drill-choice").allTextContents()
        ).map((text) => text.trim());
        assert.equal(hebrew.length, 4);
        assert.deepEqual(
          [...romanian].sort(),
          hebrew.map((he) => roOf.get(he)).sort(),
          "the Romanian tiles are the meaning tiles' words",
        );
        const status = page.locator(".vocab-match-status");
        const miss = matches === 1;
        // The miss goes on a word that isn't due yet when the card has one.
        const first = Math.max(0, hebrew.findIndex((he) => early(roOf.get(he))));
        const order = [hebrew[first], ...hebrew.filter((_, place) => place !== first)];
        if (miss) {
          const wrong = romanian.find((ro) => ro !== roOf.get(order[0]));
          await tap(page, "he", order[0]);
          await tap(page, "ro", wrong);
          assert.equal(
            (await status.textContent()).trim(),
            `‘${order[0]}’ and ‘${wrong}’ are not a pair. Try again.`,
          );
          assert.equal(await page.locator(".drill-choice.selected").count(), 0, "a miss clears the pick");
        }
        await tap(page, "ro", roOf.get(order[1]));
        await tap(page, "he", order[1]);
        assert.equal((await status.textContent()).trim(), "Pair found.");
        const matchedTile = page.locator(".drill-choice.matched").first();
        assert.equal(await matchedTile.getAttribute("aria-disabled"), "true");
        assert.equal(await matchedTile.evaluate((tile) => tile.disabled), false, "a matched tile stays focusable");
        if (miss) await capture(page, "vocab-match-progress");
        for (const he of [order[0], order[2], order[3]]) {
          await tap(page, "he", he);
          await tap(page, "ro", roOf.get(he));
        }
        const heading = (
          await page.locator(".drill-card .practice-feedback h3").textContent()
        ).trim();
        assert.equal(
          heading,
          miss ? "1 pair took more than one try" : "All four on the first try",
        );
        assert.equal(await page.locator(".vocab-pairs li").count(), 4);
        if (miss) await capture(page, "vocab-match-done");
        order.forEach((he, place) =>
          ratings.set(idOf.get(roOf.get(he)), miss && place === 0 ? "difficult" : "easy"),
        );
        results.push({ step: "match", hebrew, miss, heading });
        expectedWords += 4;
        expectedFirstTry += miss ? 3 : 4;
      }
      const next = page.locator(".drill-card .practice-feedback > .button-primary");
      await next.click();
    }
    assert.ok(choices >= 2 && matches >= 1, `played ${choices} choices and ${matches} matches`);
    const summary = (await page.locator(".session-summary p").textContent()).trim();
    assert.equal(summary, `${expectedFirstTry} of ${expectedWords} words right on the first try.`);
    await capture(page, "vocab-summary");
    results.push({ step: "summary", choices, matches, summary });

    // Every graded word posted one study event, and nothing was rescheduled.
    for (let tries = 0; events.length < expectedWords; tries++) {
      assert.ok(tries < 50, `${expectedWords} study events arrive`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(events.length, expectedWords, "one study event per graded word");
    assert.ok(events.every(({ status }) => status === "recorded"), "the student's events are recorded");
    assert.deepEqual(
      [...new Set(events.map(({ body }) => body.exerciseType))].sort(),
      matches ? ["choice", "match"] : ["choice"],
    );
    assert.equal(
      events.filter(({ body }) => body.correct).length,
      expectedFirstTry,
      "correct is true only for first-try words",
    );
    results.push({ step: "events", recorded: events.length });

    // English-only words were prompts, marked lang="en", beside Hebrew ones.
    assert.ok(langs.has("choice:en") || langs.has("match:en"), "an English prompt is shown");
    assert.ok(langs.has("choice:he") || langs.has("match:he"), "a Hebrew prompt is shown");
    results.push({ step: "languages", seen: [...langs].sort() });

    // Every graded word moved exactly as Type practice would move it.
    assert.equal(ratings.size, eligibleSeed, "every clean word was graded once");
    const schedule = ({ id, due, stage, successes }) => ({ id, due, stage, successes });
    const moved = before.state.words.filter((word) =>
      ratings.has(word.id) && ratingReschedules(word, ratings.get(word.id), today),
    );
    const expected = before.state.words.map((word) =>
      schedule(moved.includes(word) ? rateWord(word, ratings.get(word.id), today) : word),
    );
    let after = await shared(context);
    for (let tries = 0; JSON.stringify(after.state.words.map(schedule)) !== JSON.stringify(expected); tries++) {
      if (tries >= 50) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
      after = await shared(context);
    }
    assert.deepEqual(after.state.words.map(schedule), expected, "words reschedule as rateWord says");
    assert.equal(
      after.state.reviewCount - before.state.reviewCount,
      moved.length,
      "each rescheduled word counts one review",
    );
    const cases = { easyDue: [], easyEarly: [], slip: [] };
    for (const word of before.state.words) {
      const rating = ratings.get(word.id);
      if (!rating) continue;
      const now = after.state.words.find(({ id }) => id === word.id);
      const row = { romanian: word.romanian, rating, before: schedule(word), after: schedule(now) };
      if (rating !== "easy") {
        assert.ok(now.due <= addDays(today, 1), `${word.romanian} comes back by tomorrow`);
        assert.equal(now.successes, 0, `${word.romanian} restarts its run`);
        cases.slip.push(row);
      } else if (word.due <= today) {
        assert.ok(now.due > today, `${word.romanian} moves out`);
        assert.equal(now.successes, word.successes + 1);
        assert.equal(now.stage, "learning");
        cases.easyDue.push(row);
      } else {
        assert.deepEqual(schedule(now), schedule(word), `${word.romanian} keeps its date`);
        cases.easyEarly.push(row);
      }
    }
    for (const [name, rows] of Object.entries(cases))
      assert.ok(rows.length > 0, `the round covers ${name}`);
    assert.ok(
      cases.slip.some(({ before: { due } }) => due > today),
      "a slip on a word not yet due still brings it back",
    );
    results.push({
      step: "reschedule",
      moved: moved.length,
      easyDue: cases.easyDue.length,
      easyEarly: cases.easyEarly.length,
      slip: cases.slip.length,
      rows: Object.values(cases).flat(),
    });

    const video = page.video();
    await context.close();
    await rename(await video.path(), join(output, "vocab-flow.webm"));
  }

  // 4. Keyboard only: Tab to a choice, Space, Tab to Check, Enter.
  {
    const { context, page } = await open();
    await page.goto(origin + "/#/vocab");
    assert.equal(await cardKind(page), "choice", "a round opens on a choice card");
    await page.keyboard.press("Tab");
    const focus = () =>
      page.evaluate(() => {
        const element = document.activeElement;
        const style = getComputedStyle(element);
        return {
          text: element.textContent.trim(),
          choice: element.classList.contains("drill-choice"),
          pressed: element.getAttribute("aria-pressed"),
          visible: style.outlineStyle !== "none" || style.boxShadow !== "none",
        };
      });
    const first = await focus();
    assert.ok(first.choice, "Tab reaches the first choice");
    assert.ok(first.visible, "the focused choice shows a focus ring");
    await page.keyboard.press("Space");
    assert.equal((await focus()).pressed, "true", "Space selects the choice");
    let current = await focus();
    for (let tabs = 0; current.text !== "Check"; tabs++) {
      assert.ok(tabs < 6, "Tab reaches Check");
      await page.keyboard.press("Tab");
      current = await focus();
    }
    assert.ok(current.visible, "Check shows a focus ring");
    await page.keyboard.press("Enter");
    await page.locator(".drill-card .practice-feedback h3").waitFor();
    results.push({ step: "keyboard", chose: first.text });
    await context.close();
  }

  // 5. The teacher lands on Today and the round is refused.
  {
    const { context, page } = await open({ as: "teacher" });
    await page.goto(origin + "/#/vocab");
    await page.waitForFunction(() => location.hash === "#/today");
    const refused = await context.request.get(origin + "/api/vocab/round");
    assert.equal(refused.status(), 403);
    results.push({ step: "teacher", hash: "#/today", status: refused.status() });
    await context.close();
  }

  // 6. The exam drill card, for a side-by-side look at the shared chrome.
  {
    const { context, page } = await open();
    await page.goto(origin + "/#/drills");
    await page.locator(".drill-card, .empty").first().waitFor();
    if (await page.locator(".drill-card").count()) await capture(page, "drills-reference");
    else console.log("drills-reference skipped: the preview has no exam drill items.");
    await context.close();
  }

  assert.deepEqual(blocked, [], "no external requests");
  axe.report();
  await writeFile(join(output, "results.json"), JSON.stringify({ origin, results }, null, 2));
  console.table(results.map(({ step, ...rest }) => ({ step, detail: JSON.stringify(rest) })));
  console.log(
    `Verified Tap practice: empty state, a round of ${results.find((r) => r.step === "summary").choices} choice and ${results.find((r) => r.step === "summary").matches} match cards with one wrong choice and one match miss, Hebrew and English prompts with their lang, study events recorded, words rescheduled as rateWord and ratingReschedules say, a keyboard-only check, and the teacher refused. axe at 1280 and 390 with no serious or critical violations; 44px targets at 390. Output: ${output}`,
  );
} finally {
  axe.print();
  await browser.close();
  for (const server of servers) await stop(server);
  await removeStrayRecordings();
}
