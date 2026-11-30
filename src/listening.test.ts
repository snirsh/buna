import { test } from "node:test";
import assert from "node:assert/strict";
import fixture from "../server/exam-items.fixture.json" with { type: "json" };
import {
  listeningGate,
  nextPlayback,
  parseListeningSpeed,
  playbackControls,
  playbackStatus,
  speakerPitch,
  speechChunks,
  speechRate,
  stepActionsShown,
  transcriptShown,
  type ListeningMode,
  type Playback,
  type PlaybackEvent,
} from "./listening.ts";
import { pickRomanianVoice } from "./romanian-voice.ts";
import { examItemSchema } from "./exam.ts";

const dialogue =
  examItemSchema
    .array()
    .parse(fixture)
    .find((item) => item.id === "fixture-listen-c-1")?.payload.passage ?? "";

function words(text: string): string[] {
  return text.split(/\s+/u).filter(Boolean);
}

function run(mode: ListeningMode, ...events: PlaybackEvent[]): Playback {
  return events.reduce<Playback>(
    (state, event) => nextPlayback(mode, state, event),
    { status: "ready" },
  );
}

test("a script is read one sentence at a time", () => {
  assert.deepEqual(
    speechChunks(
      "Ana merge la piață. Cumpără mere! Vine acasă? Da… „Bine.” Gata.",
    ),
    [
      { text: "Ana merge la piață.", speaker: null },
      { text: "Cumpără mere!", speaker: null },
      { text: "Vine acasă?", speaker: null },
      { text: "Da…", speaker: null },
      { text: "„Bine.”", speaker: null },
      { text: "Gata.", speaker: null },
    ],
  );
});

test("dialogue turns drop the speaker names and number speakers by first line", () => {
  assert.deepEqual(
    speechChunks(
      "Ana: Bună ziua!\nDomnul Popescu: Bună ziua, Ana. Ce faci?\nApoi pleacă.\nAna: Bine.",
    ),
    [
      { text: "Bună ziua!", speaker: 0 },
      { text: "Bună ziua, Ana.", speaker: 1 },
      { text: "Ce faci?", speaker: 1 },
      { text: "Apoi pleacă.", speaker: null },
      { text: "Bine.", speaker: 0 },
    ],
  );
  const chunks = speechChunks(dialogue);
  assert.deepEqual(
    chunks.filter((chunk) => chunk.speaker === 1).map((chunk) => chunk.text),
    ["Bună ziua, Testică!", "Un borcan costă trei lei de test."],
  );
  assert.deepEqual(
    new Set(chunks.map((chunk) => chunk.speaker)),
    new Set([0, 1]),
  );
  assert.equal(chunks[0]?.text, "Bună ziua!");
  assert.equal(chunks.at(-1)?.text, "Atunci vând zece borcane.");
  for (const chunk of chunks)
    assert.doesNotMatch(chunk.text, /Testică:|Ursuleț:/u);
});

test("a lone label in narration is still read aloud", () => {
  assert.deepEqual(speechChunks("Atenție: trenul pleacă.\nAna vine mâine."), [
    { text: "Atenție: trenul pleacă.", speaker: null },
    { text: "Ana vine mâine.", speaker: null },
  ]);
});

test("a long sentence breaks at commas, then at spaces, and never past the limit", () => {
  const chunks = speechChunks(dialogue);
  const start = chunks.findIndex((chunk) =>
    chunk.text.startsWith("Am inventat"),
  );
  const end = chunks.findIndex((chunk) => chunk.text.endsWith("strice totul."));
  const long = chunks.slice(start, end + 1);
  assert.ok(start > 0 && long.length > 1, "the 196-character sentence is cut");
  for (const chunk of long.slice(0, -1)) assert.match(chunk.text, /,$/u);
  for (const chunk of chunks) assert.ok(chunk.text.length <= 160, chunk.text);

  const tight = speechChunks(
    "Testică bea ceai albastru în fiecare zi de test.",
    12,
  );
  for (const chunk of tight) assert.ok(chunk.text.length <= 12, chunk.text);
  for (const chunk of tight)
    for (const word of words(chunk.text))
      assert.ok(
        words("Testică bea ceai albastru în fiecare zi de test.").includes(
          word,
        ),
        word,
      );
});

test("every word is spoken once, in order, and no chunk is empty", () => {
  const names = /^(Testică|Ursuleț): /gmu;
  for (const [script, limit] of [
    [dialogue, 160],
    [dialogue, 30],
    ["\n\n   Ana vine.   \n\n  Pleacă , apoi revine.\n", 160],
  ] as const) {
    const chunks = speechChunks(script, limit);
    for (const chunk of chunks) assert.notEqual(chunk.text.trim(), "");
    assert.deepEqual(
      chunks.flatMap((chunk) => words(chunk.text)),
      words(script.replace(names, "")),
    );
  }
  assert.deepEqual(speechChunks("\n  \n"), []);
});

test("speakers sound different and narration keeps the normal pitch", () => {
  assert.equal(speakerPitch(null), 1);
  assert.equal(new Set([0, 1, 2].map(speakerPitch)).size, 3);
  assert.equal(speakerPitch(3), speakerPitch(0));
});

test("the speed choice defaults to normal and slower is slower", () => {
  assert.equal(parseListeningSpeed("slower"), "slower");
  assert.equal(parseListeningSpeed("normal"), "normal");
  assert.equal(parseListeningSpeed(null), "normal");
  assert.equal(parseListeningSpeed("fast"), "normal");
  assert.equal(speechRate.normal, 1);
  assert.ok(speechRate.slower < speechRate.normal);
});

test("exam mode plays the recording once and cannot stop or replay it", () => {
  const started = run("exam", { type: "play", total: 2 });
  assert.deepEqual(started, { status: "playing", run: 1, chunk: 0, total: 2 });
  assert.deepEqual(
    run("exam", { type: "play", total: 2 }, { type: "stop" }),
    started,
  );
  const finished = run(
    "exam",
    { type: "play", total: 2 },
    { type: "spoke", run: 1 },
    { type: "spoke", run: 1 },
  );
  assert.deepEqual(finished, { status: "finished", run: 1 });
  assert.deepEqual(
    nextPlayback("exam", finished, { type: "play", total: 2 }),
    finished,
  );
  const failed = run(
    "exam",
    { type: "play", total: 2 },
    { type: "fail", run: 1 },
  );
  assert.deepEqual(failed, { status: "failed", run: 1 });
  assert.deepEqual(
    nextPlayback("exam", failed, { type: "play", total: 2 }),
    failed,
  );
});

test("study mode stops, and replays from the beginning", () => {
  const stopped = run(
    "study",
    { type: "play", total: 3 },
    { type: "spoke", run: 1 },
    { type: "stop" },
  );
  assert.deepEqual(stopped, { status: "stopped", run: 1 });
  assert.deepEqual(nextPlayback("study", stopped, { type: "play", total: 3 }), {
    status: "playing",
    run: 2,
    chunk: 0,
    total: 3,
  });
  const finished = run(
    "study",
    { type: "play", total: 1 },
    { type: "spoke", run: 1 },
  );
  assert.deepEqual(finished, { status: "finished", run: 1 });
  assert.deepEqual(
    nextPlayback("study", finished, { type: "play", total: 1 }),
    {
      status: "playing",
      run: 2,
      chunk: 0,
      total: 1,
    },
  );
  const failed = run(
    "study",
    { type: "play", total: 1 },
    { type: "fail", run: 1 },
  );
  assert.equal(
    nextPlayback("study", failed, { type: "play", total: 1 }).status,
    "playing",
  );
  const playing = run("study", { type: "play", total: 3 });
  assert.equal(
    nextPlayback("study", playing, { type: "play", total: 3 }),
    playing,
  );
});

test("a callback from a cancelled play is ignored", () => {
  const replayed = run(
    "study",
    { type: "play", total: 3 },
    { type: "stop" },
    { type: "play", total: 3 },
  );
  assert.deepEqual(
    nextPlayback("study", replayed, { type: "spoke", run: 1 }),
    replayed,
  );
  assert.deepEqual(
    nextPlayback("study", replayed, { type: "fail", run: 1 }),
    replayed,
  );
  assert.deepEqual(nextPlayback("study", replayed, { type: "spoke", run: 2 }), {
    status: "playing",
    run: 2,
    chunk: 1,
    total: 3,
  });
  const stopped = run("study", { type: "play", total: 3 }, { type: "stop" });
  assert.deepEqual(
    nextPlayback("study", stopped, { type: "fail", run: 1 }),
    stopped,
  );
});

test("the status line names each state in the mode's words", () => {
  const ready: Playback = { status: "ready" };
  const playing: Playback = { status: "playing", run: 1, chunk: 0, total: 2 };
  assert.deepEqual(
    (["exam", "study"] as const).map((mode) => [
      playbackStatus(mode, ready),
      playbackStatus(mode, playing),
      playbackStatus(mode, { status: "finished", run: 1 }),
      playbackStatus(mode, { status: "failed", run: 1 }),
    ]),
    [
      [
        "Plays once, without pausing. Read the questions, then press Play recording.",
        "Playing…",
        "Finished. In exam mode the recording plays once.",
        "The recording stopped early. Exam mode plays once, so switch to study mode to hear it again.",
      ],
      [
        "Play the recording as often as you like.",
        "Playing…",
        "Finished. Replay it or check your answers.",
        "Audio could not play. Try Replay.",
      ],
    ],
  );
  assert.equal(
    playbackStatus("study", { status: "stopped", run: 1 }),
    "Stopped. Replay starts from the beginning.",
  );
  assert.equal(
    playbackStatus("study", { status: "playing", run: 1, chunk: 1, total: 2 }),
    playbackStatus("study", playing),
    "a new chunk is not a new announcement",
  );
});

test("each mode offers its own recording button", () => {
  const states: Playback[] = [
    { status: "ready" },
    { status: "playing", run: 1, chunk: 0, total: 2 },
    { status: "stopped", run: 1 },
    { status: "finished", run: 1 },
    { status: "failed", run: 1 },
  ];
  assert.deepEqual(
    states.map((state) => playbackControls("exam", state, "ready")),
    [
      { action: "play", speed: true },
      { action: null, speed: false },
      { action: null, speed: false },
      { action: null, speed: false },
      { action: null, speed: false },
    ],
  );
  assert.deepEqual(
    states.map((state) => playbackControls("study", state, "ready")),
    [
      { action: "play", speed: true },
      { action: "stop", speed: false },
      { action: "replay", speed: true },
      { action: "replay", speed: true },
      { action: "replay", speed: true },
    ],
  );
  for (const mode of ["exam", "study"] as const)
    for (const voice of ["loading", "unavailable"] as const)
      assert.deepEqual(playbackControls(mode, { status: "ready" }, voice), {
        action: null,
        speed: false,
      });
});

test("an exam recording plays to the end before the step can move on", () => {
  const states: Playback[] = [
    { status: "ready" },
    { status: "playing", run: 1, chunk: 0, total: 2 },
    { status: "stopped", run: 1 },
    { status: "finished", run: 1 },
    { status: "failed", run: 1 },
  ];
  assert.deepEqual(
    states.map((state) => stepActionsShown("exam", state)),
    [true, false, true, true, true],
  );
  assert.deepEqual(
    states.map((state) => stepActionsShown("study", state)),
    [true, true, true, true, true],
  );
});

test("exam mode waits for a voice and is blocked without one; study mode never is", () => {
  assert.deepEqual(
    (["exam", "study"] as const).map((mode) =>
      (["loading", "unavailable", "ready"] as const).map((voice) =>
        listeningGate(mode, voice),
      ),
    ),
    [
      ["checking", "blocked", "open"],
      ["open", "open", "open"],
    ],
  );
});

test("the transcript shows after a study step, or on request, and never during an exam", () => {
  const cases = [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ] as const;
  assert.deepEqual(
    cases.map(([answered, readInstead]) =>
      transcriptShown({ mode: "study", answered, readInstead }),
    ),
    [false, true, true, true],
  );
  assert.deepEqual(
    cases.map(([answered, readInstead]) =>
      transcriptShown({ mode: "exam", answered, readInstead }),
    ),
    [false, false, false, false],
  );
});

test("a Romanian voice is found by its language tag", () => {
  for (const lang of ["ro", "ro-RO", "ro_RO", "RO-ro"])
    assert.deepEqual(pickRomanianVoice([{ lang: "en-US" }, { lang }]), {
      lang,
    });
  for (const lang of ["ru-RU", "rm", "en", "rom", ""])
    assert.equal(pickRomanianVoice([{ lang }]), null, lang);
  assert.equal(pickRomanianVoice([]), null);
});

test("a Romanian voice on the device wins over a network one", () => {
  const network = { lang: "ro-RO", localService: false, name: "Online" };
  const local = { lang: "ro-RO", localService: true, name: "Device" };
  assert.equal(pickRomanianVoice([network, local]), local);
  assert.equal(
    pickRomanianVoice([network]),
    network,
    "a network voice still plays when it is the only one",
  );
  assert.equal(
    pickRomanianVoice([{ lang: "en-US", localService: true }, network]),
    network,
  );
});
