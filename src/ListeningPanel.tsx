import {
  Fragment,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { RotateCcw, Square, Volume2 } from "lucide-react";
import {
  chunkDeadline,
  listeningGate,
  listeningRules,
  listeningSpeedKey,
  nextPlayback,
  parseListeningSpeed,
  playbackActionLabel,
  playbackControls,
  playbackStatus,
  scriptLines,
  speechChunks,
  speechRate,
  stepActionsShown,
  transcriptShown,
  type ListeningMode,
  type ListeningSpeed,
  type Playback,
  type PlaybackAction,
  type PlaybackEvent,
} from "./listening";
import type { RomanianVoice } from "./romanian-voice";

const speeds: { value: ListeningSpeed; label: string }[] = [
  { value: "slower", label: "Slower" },
  { value: "normal", label: "Normal" },
];

const actionIcon: Record<PlaybackAction, ReactNode> = {
  play: <Volume2 size={16} aria-hidden="true" />,
  replay: <RotateCcw size={16} aria-hidden="true" />,
  stop: <Square size={13} aria-hidden="true" />,
};

const voiceHelp: Record<
  "no-speech" | "no-voice",
  { study: string; exam: string; fix: string }
> = {
  "no-voice": {
    study: "Listening needs a Romanian voice on this device.",
    exam: "Exam mode cannot run without a Romanian voice.",
    fix: "Add Romanian in your system's speech settings (on a Mac: System Settings › Accessibility › Spoken Content › System voice › Manage Voices), then reload this page.",
  },
  "no-speech": {
    study: "This browser cannot read text aloud.",
    exam: "Exam mode cannot run in a browser that cannot read text aloud.",
    fix: "Try a recent Chrome, Edge or Safari.",
  },
};

function readListeningSpeed(): ListeningSpeed {
  try {
    return parseListeningSpeed(window.localStorage.getItem(listeningSpeedKey));
  } catch {
    return "normal";
  }
}

export function ListeningPanel({
  script,
  mode,
  voice,
  answered,
  onStudyMode,
  children,
  actions,
}: {
  script: string;
  mode: ListeningMode;
  voice: RomanianVoice;
  answered: boolean;
  onStudyMode: () => void;
  children: ReactNode;
  actions: ReactNode;
}) {
  const chunks = useMemo(() => speechChunks(script), [script]);
  const [playback, dispatch] = useReducer(
    (state: Playback, event: PlaybackEvent) => nextPlayback(mode, state, event),
    { status: "ready" },
  );
  const [speed, setSpeed] = useState(readListeningSpeed);
  const [readInstead, setReadInstead] = useState(false);
  const actionButton = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  // Chrome can garbage-collect an utterance mid-sentence and never fire onend.
  const speaking = useRef<SpeechSynthesisUtterance | null>(null);

  const run = playback.status === "playing" ? playback.run : null;
  const chunk = playback.status === "playing" ? playback.chunk : null;
  useEffect(() => {
    if (run === null || chunk === null) return;
    // A voice removed mid-run cannot read this chunk, and exam mode would wait
    // for an end that never comes.
    if (voice.kind !== "ready") {
      dispatch({ type: "fail", run });
      return;
    }
    const current = chunks[chunk];
    if (!current) {
      dispatch({ type: "fail", run });
      return;
    }
    const { text, pitch } = current;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice.voice;
    utterance.lang = voice.voice.lang;
    utterance.rate = speechRate[speed];
    utterance.pitch = pitch;
    utterance.onend = () => dispatch({ type: "spoke", run });
    utterance.onerror = () => dispatch({ type: "fail", run });
    speaking.current = utterance;
    const watchdog = window.setTimeout(() => {
      window.speechSynthesis.cancel();
      dispatch({ type: "fail", run });
    }, chunkDeadline(text, speed));
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      dispatch({ type: "fail", run });
    }
    return () => window.clearTimeout(watchdog);
    // Only a new run or chunk speaks, so a late voiceschanged cannot repeat one.
  }, [run, chunk]);

  useEffect(
    () => () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    },
    [],
  );

  function press(pressed: PlaybackAction) {
    window.speechSynthesis.cancel();
    flushSync(() =>
      dispatch(
        pressed === "stop"
          ? { type: "stop" }
          : { type: "play", total: chunks.length },
      ),
    );
    // Exam mode removes the button once it plays; keep focus in the panel.
    if (!actionButton.current) status.current?.focus();
  }

  function chooseSpeed(next: ListeningSpeed) {
    setSpeed(next);
    try {
      window.localStorage.setItem(listeningSpeedKey, next);
    } catch {
      // Storage can be unavailable in private browsing; the choice still applies.
    }
  }

  function readTranscript() {
    flushSync(() => setReadInstead(true));
    transcript.current?.focus();
  }

  const gate = listeningGate(mode, voice.kind);
  const { action, speed: speedChangeable } = playbackControls(
    mode,
    playback,
    voice.kind,
  );
  // Without replays, a speed that can no longer change has nothing left to set.
  const showSpeed = speedChangeable || listeningRules[mode].replay;
  const shown = transcriptShown({ mode, answered, readInstead });

  return (
    <>
      <div className="listening-panel">
        {voice.kind === "ready" ? (
          <>
            {(action || showSpeed) && (
              <div
                className="speech-actions"
                role="group"
                aria-label="Recording"
              >
                {action && (
                  <button
                    ref={actionButton}
                    type="button"
                    className="button button-secondary"
                    onClick={() => press(action)}
                  >
                    {actionIcon[action]}
                    {playbackActionLabel[action]}
                  </button>
                )}
                {showSpeed && (
                  <div className="segmented" role="group" aria-label="Speed">
                    {speeds.map(({ value, label }) => (
                      <button
                        type="button"
                        key={value}
                        className={speed === value ? "selected" : ""}
                        aria-pressed={speed === value}
                        disabled={!speedChangeable}
                        onClick={() => chooseSpeed(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <p
              ref={status}
              className="speech-availability quiet"
              role="status"
              aria-live="polite"
              tabIndex={-1}
            >
              {playbackStatus(mode, playback)}
            </p>
          </>
        ) : (
          <>
            <p
              className="speech-availability quiet"
              role="status"
              aria-live="polite"
            >
              {voice.kind === "loading"
                ? "Checking Romanian audio…"
                : `${voiceHelp[voice.reason][gate === "blocked" ? "exam" : "study"]} ${voiceHelp[voice.reason].fix}`}
            </p>
            {gate === "blocked" && (
              <div className="speech-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={onStudyMode}
                >
                  Switch to study mode
                </button>
              </div>
            )}
            {gate === "open" &&
              voice.kind === "unavailable" &&
              !readInstead && (
                <div className="speech-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={readTranscript}
                  >
                    Read the transcript instead
                  </button>
                </div>
              )}
          </>
        )}
      </div>
      {readInstead && (
        <Transcript ref={transcript} heading="Transcript" script={script} />
      )}
      {gate === "open" && children}
      {shown && !readInstead && (
        <Transcript heading="Transcript" script={script} />
      )}
      {gate === "open" && stepActionsShown(mode, playback) && actions}
    </>
  );
}

/** Focusable because a long transcript scrolls inside its box. */
export function Transcript({
  heading,
  script,
  ref,
}: {
  heading: string;
  script: string;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div className="drill-transcript">
      <h3>{heading}</h3>
      <div
        ref={ref}
        className="drill-passage"
        lang="ro"
        role="region"
        aria-label={heading}
        tabIndex={0}
      >
        {scriptLines(script).map(({ speaker, text }, index) => (
          <Fragment key={index}>
            {index > 0 && "\n"}
            {speaker === null ? (
              text
            ) : (
              <>
                <strong>{speaker}</strong>: {text}
              </>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
