import assert from "node:assert/strict";
import { mkdir, rename } from "node:fs/promises";
import { axeGate } from "./axe-gate.mjs";
import { chromium } from "playwright";

// Run against a fresh `npm run preview:teacher` (it seeds the exam fixture).
// Speech is a stub, so the check needs no real voice: one context has a fake
// ro-RO voice, the other only an English one. Screenshots and a video go to
// LISTENING_OUTPUT (default .impeccable/review/); keep them out of Git.
const origin = process.env.ORIGIN ?? "http://localhost:3188";
const output = process.env.LISTENING_OUTPUT
  ? new URL(`file://${process.env.LISTENING_OUTPUT.replace(/\/?$/, "/")}`)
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
const axe = axeGate();
const captured = [];

/** Runs in the page. Utterances end on their own unless `held`. */
function fakeSpeech(voices) {
  const speech = { spoken: [], held: false, current: null };
  speech.end = () => {
    const utterance = speech.current;
    speech.current = null;
    utterance?.onend?.({});
  };
  speech.release = () => {
    speech.held = false;
    speech.end();
  };
  window.__speech = speech;
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      Object.assign(this, { text, rate: 1, pitch: 1, lang: "", voice: null });
    }
  };
  const synthesis = new EventTarget();
  synthesis.getVoices = () => voices;
  synthesis.speak = (utterance) => {
    speech.spoken.push({
      text: utterance.text,
      rate: utterance.rate,
      pitch: utterance.pitch,
      lang: utterance.lang,
    });
    speech.current = utterance;
    if (!speech.held)
      setTimeout(() => speech.current === utterance && speech.end(), 15);
  };
  synthesis.cancel = () => {
    const utterance = speech.current;
    speech.current = null;
    if (utterance) setTimeout(() => utterance.onerror?.({ error: "interrupted" }), 0);
  };
  Object.defineProperty(window, "speechSynthesis", {
    value: synthesis,
    configurable: true,
  });
}

async function open(voices, video) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ...(video ? { recordVideo: { dir: output.pathname, size: { width: 1280, height: 900 } } } : {}),
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await context.addInitScript(fakeSpeech, voices);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin + "/preview/student");
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  return { context, page };
}

const roVoice = [{ lang: "ro-RO", name: "Fake Ioana", voiceURI: "fake-ro", localService: true, default: false }];
const enVoice = [{ lang: "en-US", name: "Fake Sam", voiceURI: "fake-en", localService: true, default: true }];
const firstPassage = "Ea bea ceai albastru.";

function tools(page) {
  const card = page.locator(".drill-card");
  const status = page.locator(".listening-panel [role=status]");
  const button = (name) => card.getByRole("button", { name, exact: true });
  const spoken = () => page.evaluate(() => window.__speech.spoken);
  async function settle() {
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  }
  async function capture(name) {
    for (const [device, width, height] of devices) {
      await page.setViewportSize({ width, height });
      await page.mouse.move(0, 0);
      await settle();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        true,
        `${name} overflows at ${width}px`,
      );
      // Filters and round actions follow the app's rule: 44px on touch widths.
      const targets =
        width < 541
          ? ".drill-card button, .drill-filters button"
          : ".drill-card:not(.session-summary) button";
      const small = await page.evaluate((selector) =>
        [...document.querySelectorAll(selector)]
          .filter((element) => element.offsetParent && element.getBoundingClientRect().height < 44)
          .map((element) => element.textContent?.trim()),
        targets,
      );
      assert.deepEqual(small, [], `${name} ${device}: buttons under 44px`);
      const path = new URL(`listening-${name}-${device}.png`, output).pathname;
      await page.screenshot({ path, fullPage: true, animations: "disabled" });
      captured.push(path);
      await axe.scan(page, `listening-${name}`, device);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await settle();
  }
  async function openListening() {
    await page.goto(origin + "/#/drills");
    await page.getByRole("button", { name: "Listening", exact: true }).click();
    await card.locator("h2").waitFor();
  }
  async function choose(question, letter) {
    await card
      .getByRole("group", { name: `Choices for question ${question}` })
      .getByRole("button", { name: new RegExp(`^${letter}\\b`) })
      .click();
  }
  async function noPassage() {
    assert.equal(await page.getByText(firstPassage).count(), 0, "the script stays hidden");
  }
  return { card, status, button, spoken, capture, openListening, choose, noPassage };
}

let videoPath = null;
try {
  // Study mode with a Romanian voice.
  const study = await open(roVoice, true);
  const s = tools(study.page);
  await s.openListening();
  assert.equal(
    await study.page.getByRole("button", { name: "Study", exact: true }).getAttribute("aria-pressed"),
    "true",
    "study mode is the default",
  );
  await s.noPassage();
  assert.equal(await s.status.getAttribute("aria-live"), "polite");
  await s.status.filter({ hasText: "Play the recording as often as you like." }).waitFor();
  await s.capture("study-ready");

  await study.page.evaluate(() => (window.__speech.held = true));
  await s.button("Slower").click();
  await s.button("Play recording").click();
  await s.status.filter({ hasText: "Playing…" }).waitFor();
  await s.button("Stop").waitFor();
  assert.equal(await s.button("Slower").isDisabled(), true, "speed is fixed while playing");
  assert.deepEqual(await s.spoken(), [
    { text: "Testică este o pisică inventată pentru teste.", rate: 0.8, pitch: 1, lang: "ro-RO" },
  ]);
  await s.capture("study-playing");
  await s.button("Stop").click();
  await s.status.filter({ hasText: "Stopped. Replay starts from the beginning." }).waitFor();
  await study.page.evaluate(() => window.__speech.release());
  await s.button("Replay").click();
  await s.status.filter({ hasText: "Finished. Replay it or check your answers." }).waitFor();
  assert.deepEqual(
    (await s.spoken()).map((entry) => entry.text),
    [
      "Testică este o pisică inventată pentru teste.",
      "Testică este o pisică inventată pentru teste.",
      firstPassage,
    ],
    "replay starts from the beginning and reads every sentence",
  );
  await s.noPassage();

  const check = s.button("Check answers");
  await s.choose(1, "F");
  assert.equal(await check.isDisabled(), true, "every question needs an answer");
  await s.choose(2, "A");
  await check.click();
  await s.card.getByText("2 of 2 correct.").waitFor();
  const transcript = s.card.getByRole("region", { name: "Transcript" });
  await transcript.getByText(firstPassage).waitFor();
  assert.equal(await transcript.getAttribute("tabindex"), "0");
  await s.capture("study-feedback");
  await s.button("Next").click();

  // Keyboard: the play button is the next stop after the focused title.
  await study.page.waitForFunction(() => document.activeElement?.tagName === "H2");
  const before = (await s.spoken()).length;
  await study.page.keyboard.press("Tab");
  assert.equal(
    await study.page.evaluate(() => document.activeElement?.textContent?.trim()),
    "Play recording",
  );
  await study.page.keyboard.press("Enter");
  await s.status.filter({ hasText: "Finished." }).waitFor();
  assert.ok((await s.spoken()).length > before, "Enter plays the recording");
  await study.page.getByLabel("Answer 1").fill("ceai albastru");
  await s.button("Check").click();
  await s.card.getByRole("region", { name: "Transcript" }).waitFor();
  await s.button("Next").click();

  const dialogueStart = (await s.spoken()).length;
  await s.button("Play recording").click();
  await s.status.filter({ hasText: "Finished." }).waitFor();
  const dialogue = (await s.spoken()).slice(dialogueStart);
  assert.ok(dialogue.length >= 4, "the long turn is read in pieces");
  for (const line of dialogue) {
    assert.ok(line.text.length <= 160, `chunk under the limit: ${line.text}`);
    assert.doesNotMatch(line.text, /^(Testică|Ursuleț):/u, "speaker names are not read");
  }
  assert.notEqual(
    dialogue.find((line) => line.text.startsWith("Bună ziua, Testică"))?.pitch,
    dialogue[0].pitch,
    "the second speaker sounds different",
  );
  await s.choose(1, "A");
  await s.choose(2, "C");
  await s.button("Check answers").click();
  await s.card.getByText("1 of 2 correct. Missed questions come back for another try.").waitFor();
  await s.button("Finish").click();
  await study.page.getByRole("heading", { name: "Round finished" }).waitFor();
  assert.equal(
    await study.page.locator(".session-summary").getByRole("region").count(),
    0,
    "study mode already showed each transcript",
  );

  await study.page.reload();
  await s.openListening();
  assert.equal(
    await s.button("Slower").getAttribute("aria-pressed"),
    "true",
    "the speed choice is remembered",
  );

  // Language elements keep their one-item card with the passage on show.
  await study.page.getByRole("button", { name: "Language elements", exact: true }).click();
  await study.page.locator(".drill-card .drill-passage").waitFor();
  assert.equal(await study.page.locator(".listening-panel").count(), 0);
  await s.button("Check").waitFor();

  // Exam mode: one play, no stop or replay, transcripts only in the summary.
  await s.openListening();
  await study.page.getByRole("button", { name: "Exam", exact: true }).click();
  await s.status
    .filter({ hasText: "Plays once, without pausing. Read the questions, then press Play recording." })
    .waitFor();
  await s.card.getByRole("group", { name: "Choices for question 2" }).waitFor();
  await s.noPassage();
  await s.capture("exam-ready");
  await study.page.evaluate(() => (window.__speech.held = true));
  await s.button("Play recording").click();
  await s.status.filter({ hasText: "Playing…" }).waitFor();
  assert.equal(
    await study.page.evaluate(() => document.activeElement?.getAttribute("role")),
    "status",
    "focus stays in the panel when the button goes",
  );
  for (const name of ["Play recording", "Stop", "Replay"])
    assert.equal(await s.button(name).count(), 0, `no ${name} while an exam recording plays`);
  await s.choose(1, "F");
  await s.capture("exam-playing");
  await study.page.evaluate(() => window.__speech.release());
  await s.status.filter({ hasText: "Finished. In exam mode the recording plays once." }).waitFor();
  for (const name of ["Play recording", "Stop", "Replay"])
    assert.equal(await s.button(name).count(), 0, `no ${name} after an exam recording`);
  assert.equal(await s.button("Slower").count(), 0, "a spent exam recording has no speed to set");
  await s.choose(2, "A");
  await s.button("Check answers").click();
  await s.card.getByText("2 of 2 correct.").waitFor();
  assert.equal(await s.card.getByRole("region").count(), 0, "no transcript during the exam");
  await s.noPassage();
  await s.button("Next").click();
  await study.page.getByLabel("Answer 1").fill("ceai verde");
  await s.button("Check").click();
  await s.button("Next").click();
  await s.choose(1, "A");
  await s.choose(2, "B");
  await s.button("Check answers").click();
  await s.button("Finish").click();
  const summary = study.page.locator(".session-summary");
  await summary.getByRole("heading", { name: "Round finished" }).waitFor();
  assert.deepEqual(
    await summary.getByRole("region").evaluateAll((regions) =>
      regions.map((region) => region.getAttribute("aria-label")),
    ),
    ["Transcript 1", "Transcript 2", "Transcript 3"],
  );
  await summary.getByText(firstPassage).waitFor();
  await s.capture("exam-summary");
  videoPath = await study.page.video()?.path();
  await study.context.close();

  // No Romanian voice: study reads the transcript, exam explains and steps aside.
  const quiet = await open(enVoice, false);
  const q = tools(quiet.page);
  await q.openListening();
  await quiet.page
    .locator(".listening-panel [role=status]", { hasText: "Listening needs a Romanian voice on this device." })
    .waitFor();
  await q.noPassage();
  await q.card.getByRole("group", { name: "Choices for question 1" }).waitFor();
  await q.capture("novoice-study");
  await q.button("Read the transcript instead").click();
  const read = q.card.getByRole("region", { name: "Transcript" });
  await read.getByText(firstPassage).waitFor();
  assert.equal(
    await quiet.page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "Transcript",
    "focus moves to the transcript",
  );
  await q.capture("novoice-transcript");
  await quiet.page.getByRole("button", { name: "Exam", exact: true }).click();
  await quiet.page
    .getByText("Exam mode cannot run without a Romanian voice.", { exact: false })
    .waitFor();
  assert.equal(await q.card.getByRole("group", { name: /Choices for question/ }).count(), 0);
  assert.equal(await q.button("Check answers").count(), 0);
  await q.capture("novoice-exam");
  await q.button("Switch to study mode").click();
  assert.equal(
    await quiet.page.getByRole("button", { name: "Study", exact: true }).getAttribute("aria-pressed"),
    "true",
  );
  await quiet.context.close();

  if (videoPath) {
    const target = new URL("listening-flow.webm", output).pathname;
    await rename(videoPath, target);
    captured.push(target);
  }
  axe.report();
  console.log(`Listening UI verified. Captures:\n${captured.join("\n")}`);
} finally {
  axe.print();
  await browser.close();
}
