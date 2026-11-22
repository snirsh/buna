import { useEffect, useRef, useState } from "react";
import { Square, Volume2 } from "lucide-react";

type VoiceState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; voice: SpeechSynthesisVoice };
type Playback = "idle" | "playing" | "error";
let activePlayback: {
  utterance: SpeechSynthesisUtterance;
  stop: () => void;
} | null = null;

export function RomanianSpeech({
  text,
  subject = "word",
}: {
  text: string;
  subject?: "word" | "example" | "sentence";
}) {
  const [voiceState, setVoiceState] = useState<VoiceState>({ kind: "loading" });
  const [playback, setPlayback] = useState<Playback>("idle");
  const current = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (
      !("speechSynthesis" in window) ||
      !("SpeechSynthesisUtterance" in window)
    ) {
      setVoiceState({ kind: "unavailable" });
      return;
    }
    const synthesis = window.speechSynthesis;
    let settled = false;
    function loadVoices() {
      const voices = synthesis.getVoices();
      const voice = voices.find((candidate) =>
        /^ro(?:[-_]|$)/i.test(candidate.lang),
      );
      if (voice) setVoiceState({ kind: "ready", voice });
      else if (settled || voices.length) setVoiceState({ kind: "unavailable" });
    }
    loadVoices();
    synthesis.addEventListener("voiceschanged", loadVoices);
    const timeout = window.setTimeout(() => {
      settled = true;
      loadVoices();
    }, 1500);
    return () => {
      window.clearTimeout(timeout);
      synthesis.removeEventListener("voiceschanged", loadVoices);
    };
  }, []);

  useEffect(() => {
    setPlayback("idle");
    return () => {
      if (current.current && activePlayback?.utterance === current.current) {
        activePlayback = null;
        current.current = null;
        window.speechSynthesis.cancel();
      }
    };
  }, [text]);

  function speak(rate: number) {
    if (voiceState.kind !== "ready") return;
    activePlayback?.stop();
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voiceState.voice;
    utterance.lang = voiceState.voice.lang;
    utterance.rate = rate;
    current.current = utterance;
    const stop = () => {
      current.current = null;
      activePlayback = null;
      synthesis.cancel();
      setPlayback("idle");
    };
    activePlayback = { utterance, stop };
    utterance.onend = () => {
      if (current.current !== utterance) return;
      current.current = null;
      activePlayback = null;
      setPlayback("idle");
    };
    utterance.onerror = () => {
      if (current.current !== utterance) return;
      current.current = null;
      activePlayback = null;
      setPlayback("error");
    };
    setPlayback("playing");
    try {
      synthesis.speak(utterance);
    } catch {
      current.current = null;
      activePlayback = null;
      setPlayback("error");
    }
  }

  if (voiceState.kind !== "ready")
    return (
      <p className="speech-availability quiet" role="status">
        {voiceState.kind === "loading"
          ? "Checking Romanian audio…"
          : "Romanian audio needs a Romanian voice on this device. Check your device's speech settings or try another browser."}
      </p>
    );

  return (
    <div className="romanian-speech">
      <div
        className="speech-actions"
        role="group"
        aria-label={`Romanian ${subject} audio`}
      >
        <button
          type="button"
          className="text-link"
          aria-label={`Listen to ${subject} in Romanian`}
          onClick={() => speak(1)}
        >
          <Volume2 size={16} aria-hidden="true" /> Listen
        </button>
        <button
          type="button"
          className="text-link"
          // The name starts with the visible "Slower" (WCAG 2.5.3).
          aria-label={`Slower: listen to ${subject} in Romanian`}
          onClick={() => speak(0.65)}
        >
          Slower
        </button>
        {playback === "playing" && (
          <button
            type="button"
            className="text-link"
            aria-label={`Stop ${subject} audio`}
            onClick={() => {
              if (activePlayback?.utterance === current.current)
                activePlayback.stop();
            }}
          >
            <Square size={13} aria-hidden="true" /> Stop
          </button>
        )}
      </div>
      {playback === "error" && (
        <p className="speech-availability" role="status">
          Audio could not play. Try Listen again.
        </p>
      )}
    </div>
  );
}
