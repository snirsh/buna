import type { RomanianVoice } from "./romanian-voice.ts";

export type ListeningMode = "study" | "exam";
export type ListeningSpeed = "slower" | "normal";
type VoiceKind = RomanianVoice["kind"];

export const listeningRules: Record<
  ListeningMode,
  { replay: boolean; stop: boolean; transcript: "after-step" | "after-round" }
> = {
  study: { replay: true, stop: true, transcript: "after-step" },
  exam: { replay: false, stop: false, transcript: "after-round" },
};

export const listeningModeLabel: Record<ListeningMode, string> = {
  study: "Study",
  exam: "Exam",
};

export const listeningModeBlurb: Record<ListeningMode, string> = {
  study:
    "Study mode: replay the recording as often as you like. The transcript appears after you check.",
  exam: "Exam mode: the recording plays once, without pausing, as in the exam. Transcripts appear when the round ends.",
};

export const speechRate: Record<ListeningSpeed, number> = {
  slower: 0.8,
  normal: 1,
};
export const listeningSpeedKey = "buna-listening-speed";

export function parseListeningSpeed(stored: string | null): ListeningSpeed {
  return stored === "slower" ? "slower" : "normal";
}

// A line that opens with a speaker marker, as in "[Ana] Bună ziua!", is that
// speaker's turn. Transcripts show the name and speech skips it. Speakers take
// the pitches below in order of first appearance, and a fourth starts over.
// Unmarked lines, such as "Atenție: Trenul pleacă.", are read as written, at
// pitch 1.
const speakerMarker = /^\s*\[([^[\]]*)\]\s*/u;
const speakerPitch = [1, 0.8, 1.2];
const sentenceBreak = /(?<=[.!?…]["'”»)]*)\s+/u;
const finerBreaks = [/(?<=[,;:–—])\s+/u, /\s+/u];

export type ScriptLine = { speaker: string | null; text: string };
export type SpeechChunk = { text: string; pitch: number };

export function scriptLines(script: string): ScriptLine[] {
  return script.split(/\r?\n/u).map((line) => {
    const marker = speakerMarker.exec(line);
    return marker
      ? { speaker: marker[1].trim(), text: line.slice(marker[0].length) }
      : { speaker: null, text: line };
  });
}

/**
 * The script cut into utterances of at most `maxLength` characters, because
 * Chrome stops reading a long utterance partway through.
 */
export function speechChunks(
  script: string,
  maxLength = 160,
): SpeechChunk[] {
  const lines = scriptLines(script);
  const speakers = [
    ...new Set(
      lines.flatMap(({ speaker }) => (speaker === null ? [] : [speaker])),
    ),
  ];
  return lines.flatMap(({ speaker, text }) => {
    const pitch =
      speaker === null
        ? 1
        : speakerPitch[speakers.indexOf(speaker) % speakerPitch.length];
    return text
      .trim()
      .split(sentenceBreak)
      .filter(Boolean)
      .flatMap((sentence) => fit(sentence, maxLength, 0))
      .map((chunk) => ({ text: chunk, pitch }));
  });
}

export function speakerMarkerProblems(script: string): string[] {
  return scriptLines(script).flatMap(({ speaker, text }, index) => {
    const line = `Line ${index + 1}`;
    if (speaker === null)
      return text.trimStart().startsWith("[")
        ? [
            `${line} starts with "[" but is not a speaker marker such as "[Ana] Bună ziua!".`,
          ]
        : [];
    if (!speaker)
      return [
        `${line} has a speaker marker with no name. Write the name inside the brackets, as in "[Ana] Bună ziua!".`,
      ];
    if (!text.trim())
      return [
        `${line} has the speaker marker "[${speaker}]" but nothing after it to read aloud.`,
      ];
    return [];
  });
}

function fit(text: string, max: number, level: number): string[] {
  if (text.length <= max) return [text];
  const pattern = finerBreaks[level];
  if (!pattern) {
    const slices: string[] = [];
    for (let start = 0; start < text.length; start += max)
      slices.push(text.slice(start, start + max));
    return slices;
  }
  const chunks: string[] = [];
  for (const piece of text
    .split(pattern)
    .flatMap((part) => fit(part, max, level + 1))) {
    const last = chunks.at(-1);
    if (last !== undefined && last.length + 1 + piece.length <= max)
      chunks[chunks.length - 1] = `${last} ${piece}`;
    else chunks.push(piece);
  }
  return chunks;
}

/**
 * How long one chunk may take before its run counts as failed. Some browsers
 * drop `onend` and `onerror`, and exam mode waits for the recording to end.
 * Generous: twice a slow reading pace plus ten seconds.
 */
export function chunkDeadline(text: string, speed: ListeningSpeed): number {
  return 10_000 + (text.length * 150) / speechRate[speed];
}

/** `run` counts plays, so a callback from a cancelled play is ignored. */
export type Playback =
  | { status: "ready" }
  | { status: "playing"; run: number; chunk: number; total: number }
  | { status: "stopped" | "finished" | "failed"; run: number };

export type PlaybackEvent =
  | { type: "play"; total: number }
  | { type: "spoke"; run: number }
  | { type: "stop" }
  | { type: "fail"; run: number };

export function nextPlayback(
  mode: ListeningMode,
  state: Playback,
  event: PlaybackEvent,
): Playback {
  const rules = listeningRules[mode];
  switch (event.type) {
    case "play": {
      if (state.status === "playing") return state;
      if (state.status !== "ready" && !rules.replay) return state;
      const run = state.status === "ready" ? 1 : state.run + 1;
      // A script with nothing to say (only speaker markers) fails at once
      // instead of playing a chunk that does not exist.
      if (event.total < 1) return { status: "failed", run };
      return { status: "playing", run, chunk: 0, total: event.total };
    }
    case "spoke":
      if (state.status !== "playing" || state.run !== event.run) return state;
      return state.chunk + 1 < state.total
        ? { ...state, chunk: state.chunk + 1 }
        : { status: "finished", run: state.run };
    case "stop":
      return state.status === "playing" && rules.stop
        ? { status: "stopped", run: state.run }
        : state;
    case "fail":
      return state.status === "playing" && state.run === event.run
        ? { status: "failed", run: state.run }
        : state;
  }
}

export type PlaybackAction = "play" | "replay" | "stop";

export const playbackActionLabel: Record<PlaybackAction, string> = {
  play: "Play recording",
  replay: "Replay",
  stop: "Stop",
};

/**
 * The one recording button and whether the speed can change. Play, Stop and
 * Replay never show together, so they share one button and keep its focus.
 */
export function playbackControls(
  mode: ListeningMode,
  playback: Playback,
  voice: VoiceKind,
): { action: PlaybackAction | null; speed: boolean } {
  const rules = listeningRules[mode];
  if (voice !== "ready") return { action: null, speed: false };
  if (playback.status === "ready") return { action: "play", speed: true };
  if (playback.status === "playing")
    return { action: rules.stop ? "stop" : null, speed: false };
  return rules.replay
    ? { action: "replay", speed: true }
    : { action: null, speed: false };
}

/** Leaving a step unmounts its recording, so a mode that cannot stop waits for the end. */
export function stepActionsShown(
  mode: ListeningMode,
  playback: Playback,
): boolean {
  return listeningRules[mode].stop || playback.status !== "playing";
}

const statusCopy: Record<ListeningMode, Record<Playback["status"], string>> = {
  exam: {
    ready:
      "Plays once, without pausing. Read the questions, then press Play recording.",
    playing: "Playing…",
    stopped:
      "The recording stopped early. Exam mode plays once, so switch to study mode to hear it again.",
    finished: "Finished. In exam mode the recording plays once.",
    failed:
      "The recording stopped early. Exam mode plays once, so switch to study mode to hear it again.",
  },
  study: {
    ready: "Play the recording as often as you like.",
    playing: "Playing…",
    stopped: "Stopped. Replay starts from the beginning.",
    finished: "Finished. Replay it or check your answers.",
    failed: "Audio could not play. Try Replay.",
  },
};

/** One sentence per state change; never per chunk, so it does not talk over the recording. */
export function playbackStatus(
  mode: ListeningMode,
  playback: Playback,
): string {
  return statusCopy[mode][playback.status];
}

/** Exam mode cannot fall back to reading, so it waits for, or needs, a voice. */
export function listeningGate(
  mode: ListeningMode,
  voice: VoiceKind,
): "checking" | "blocked" | "open" {
  if (mode === "study" || voice === "ready") return "open";
  return voice === "loading" ? "checking" : "blocked";
}

export function transcriptShown({
  mode,
  answered,
  readInstead,
}: {
  mode: ListeningMode;
  answered: boolean;
  readInstead: boolean;
}): boolean {
  return (
    listeningRules[mode].transcript === "after-step" &&
    (answered || readInstead)
  );
}
