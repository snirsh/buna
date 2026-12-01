import { test } from "node:test";
import assert from "node:assert/strict";
import fixture from "../server/exam-items.fixture.json" with { type: "json" };
import {
  chunkDeadline,
  listeningGate,
  nextPlayback,
  parseListeningSpeed,
  playbackControls,
  playbackStatus,
  scriptLines,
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

function spoken(script: string, maxLength?: number): string[] {
  return speechChunks(script, maxLength).map((chunk) => chunk.text);
}

function run(mode: ListeningMode, ...events: PlaybackEvent[]): Playback {
  return events.reduce<Playback>(
    (state, event) => nextPlayback(mode, state, event),
    { status: "ready" },
  );
}

test("a script is read one sentence at a time", () => {
  assert.deepEqual(
    spoken(
      "Ana merge la piață. Cumpără mere! Vine acasă? Da… „Bine.” Gata.",
    ),
    ["Ana merge la piață.", "Cumpără mere!", "Vine acasă?", "Da…", "„Bine.”", "Gata."],
  );
});

test("an unmarked line is read in full, a narration label or a name included", () => {
  assert.deepEqual(
    speechChunks("Atenție: Trenul pleacă.\nNotă: Ușile se închid."),
    [
      { text: "Atenție: Trenul pleacă.", pitch: 1 },
      { text: "Notă: Ușile se închid.", pitch: 1 },
    ],
  );
  assert.deepEqual(
    speechChunks(
      "Ana: Bună ziua!\nDomnul Popescu: Bună ziua, Ana. Ce faci?\nApoi pleacă.\nAna: Bine.",
    ),
    [
      { text: "Ana: Bună ziua!", pitch: 1 },
      { text: "Domnul Popescu: Bună ziua, Ana.", pitch: 1 },
      { text: "Ce faci?", pitch: 1 },
      { text: "Apoi pleacă.", pitch: 1 },
      { text: "Ana: Bine.", pitch: 1 },
    ],
  );
});

test("a marked speaker's name shows in the transcript and is never read aloud", () => {
  const script = "[Ana] Bună ziua!\n  [ Domnul Popescu ]   Bună ziua, Ana. Ce faci?";
  assert.deepEqual(scriptLines(script), [
    { speaker: "Ana", text: "Bună ziua!" },
    { speaker: "Domnul Popescu", text: "Bună ziua, Ana. Ce faci?" },
  ]);
  assert.deepEqual(spoken(script), ["Bună ziua!", "Bună ziua, Ana.", "Ce faci?"]);

  assert.deepEqual(
    scriptLines(dialogue).map((line) => line.speaker),
    ["Testică", "Ursuleț", "Testică"],
  );
  const chunks = spoken(dialogue);
  assert.equal(chunks[0], "Bună ziua!");
  assert.ok(chunks.includes("Bună ziua, Testică!"));
  assert.equal(chunks.at(-1), "Atunci vând zece borcane.");
  for (const chunk of chunks)
    assert.doesNotMatch(chunk, /\[|^(?:Testică|Ursuleț):/u);
});

test("each marked speaker keeps one pitch, in order of first appearance, and unmarked lines stay at 1", () => {
  assert.deepEqual(
    speechChunks(
      "Notă: La gară.\n[Ana] Bună! Ce faci?\n[Bogdan] Bine.\nAtenție: Trenul pleacă.\n[Cristina] Salut.\n[Bogdan] Hai.\n[Dan] Gata.\n[Ana] Pa!",
    ),
    [
      { text: "Notă: La gară.", pitch: 1 },
      { text: "Bună!", pitch: 1 },
      { text: "Ce faci?", pitch: 1 },
      { text: "Bine.", pitch: 0.8 },
      { text: "Atenție: Trenul pleacă.", pitch: 1 },
      { text: "Salut.", pitch: 1.2 },
      { text: "Hai.", pitch: 0.8 },
      { text: "Gata.", pitch: 1 },
      { text: "Pa!", pitch: 1 },
    ],
  );
});

test("an unmarked script's transcript is the script, line for line", () => {
  const script =
    "  Ana: Bună ziua!  \n\nAtenție: Trenul pleacă.\n   \nNotă: [sic] Gata.\n";
  const lines = scriptLines(script);
  assert.equal(lines.map((line) => line.text).join("\n"), script);
  for (const line of lines) assert.equal(line.speaker, null);
});

test("a long sentence breaks at commas, then at spaces, and never past the limit", () => {
  const chunks = spoken(dialogue);
  const start = chunks.findIndex((chunk) => chunk.startsWith("Am inventat"));
  const end = chunks.findIndex((chunk) => chunk.endsWith("strice totul."));
  const long = chunks.slice(start, end + 1);
  assert.ok(start > 0 && long.length > 1, "the 196-character sentence is cut");
  for (const chunk of long.slice(0, -1)) assert.match(chunk, /,$/u);
  for (const chunk of chunks) assert.ok(chunk.length <= 160, chunk);

  const tight = spoken(
    "[Domnul Popescu] Testică bea ceai albastru în fiecare zi de test.",
    12,
  );
  for (const chunk of tight) assert.ok(chunk.length <= 12, chunk);
  for (const chunk of tight)
    for (const word of words(chunk))
      assert.ok(
        words("Testică bea ceai albastru în fiecare zi de test.").includes(
          word,
        ),
        word,
      );
});

test("a speaker's name never counts toward the length limit", () => {
  const turn = `${"ceai ".repeat(31)}ceai!`;
  assert.equal(turn.length, 160);
  assert.deepEqual(speechChunks(`[Domnul Popescu] ${turn}`), [
    { text: turn, pitch: 1 },
  ]);
});

test("every word is spoken once, in order, and no chunk is empty", () => {
  for (const [script, limit] of [
    [dialogue, 160],
    [dialogue, 30],
    ["\n\n   Ana vine.   \n\n  Pleacă , apoi revine.\n", 160],
  ] as const) {
    const chunks = spoken(script, limit);
    for (const chunk of chunks) assert.notEqual(chunk.trim(), "");
    assert.deepEqual(
      chunks.flatMap(words),
      words(script).filter((word) => !/^\[.*\]$/u.test(word)),
      "every word but the bracketed speaker names",
    );
  }
  assert.deepEqual(speechChunks("\n  \n"), []);
});

test("a chunk gives up only well after a slow reading of it would end", () => {
  const longest = "a".repeat(160);
  // A slow reader manages about ten characters a second.
  assert.ok(chunkDeadline(longest, "slower") >= (160 / 10 / speechRate.slower) * 1000 * 2);
  assert.ok(chunkDeadline("Da.", "normal") >= 10_000);
  assert.ok(chunkDeadline(longest, "slower") > chunkDeadline(longest, "normal"));
  assert.ok(chunkDeadline(longest, "normal") > chunkDeadline("Da.", "normal"));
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

test("a script with only speaker markers fails at once instead of playing", () => {
  assert.deepEqual(speechChunks("[Ana]\n[Radu]"), []);
  for (const mode of ["study", "exam"] as const)
    assert.deepEqual(
      nextPlayback(mode, { status: "ready" }, { type: "play", total: 0 }),
      { status: "failed", run: 1 },
    );
});
