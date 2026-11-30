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

export type SpeechChunk = { text: string; speaker: number | null };

// Exam recordings do not announce who is speaking, so a "Name:" prefix is not
// read aloud and speakers are told apart by pitch. A script is a dialogue only
// when two different names open lines, so a lone label such as "Atenție:" in
// narration is still read.
const turnPattern =
  /^(\p{Lu}[\p{L}.'’-]*(?:[ \t]+\p{Lu}[\p{L}.'’-]*){0,2})[ \t]*:[ \t]*(\S.*)$/u;
const sentenceBreak = /(?<=[.!?…]["'”»)]*)\s+/u;
const finerBreaks = [/(?<=[,;:–—])\s+/u, /\s+/u];

/**
 * The script cut into utterances of at most `maxLength` characters, because
 * Chrome stops reading a long utterance partway through.
 */
export function speechChunks(script: string, maxLength = 160): SpeechChunk[] {
  const lines = script
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const turns = lines.map((line) => turnPattern.exec(line));
  const names = new Set(turns.flatMap((turn) => (turn?.[1] ? [turn[1]] : [])));
  const speakers = new Map<string, number>();
  const chunks: SpeechChunk[] = [];
  lines.forEach((line, index) => {
    const turn = names.size > 1 ? turns[index] : null;
    const name = turn?.[1];
    let speaker: number | null = null;
    if (name) {
      speaker = speakers.get(name) ?? speakers.size;
      speakers.set(name, speaker);
    }
    for (const sentence of (turn?.[2] ?? line).split(sentenceBreak))
      for (const text of fit(sentence, maxLength, 0))
        chunks.push({ text, speaker });
  });
  return chunks;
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

const pitches = [1, 0.8, 1.2];

export function speakerPitch(speaker: number | null): number {
  return speaker === null ? 1 : (pitches[speaker % pitches.length] ?? 1);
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
    case "play":
      if (state.status === "playing") return state;
      if (state.status !== "ready" && !rules.replay) return state;
      return {
        status: "playing",
        run: state.status === "ready" ? 1 : state.run + 1,
        chunk: 0,
        total: event.total,
      };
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
