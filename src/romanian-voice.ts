import { useEffect, useState } from "react";

export type RomanianVoice =
  | { kind: "loading" }
  | { kind: "unavailable"; reason: "no-speech" | "no-voice" }
  | { kind: "ready"; voice: SpeechSynthesisVoice };

export function pickRomanianVoice<V extends { lang: string }>(
  voices: readonly V[],
): V | null {
  return voices.find((voice) => /^ro(?:[-_]|$)/i.test(voice.lang)) ?? null;
}

/**
 * The device's Romanian voice. Browsers fill the voice list late and some
 * never fire `voiceschanged`, so an empty list counts as "no voice" only
 * after a short wait.
 */
export function useRomanianVoice(): RomanianVoice {
  const [state, setState] = useState<RomanianVoice>({ kind: "loading" });
  useEffect(() => {
    if (
      !("speechSynthesis" in window) ||
      !("SpeechSynthesisUtterance" in window)
    ) {
      setState({ kind: "unavailable", reason: "no-speech" });
      return;
    }
    const synthesis = window.speechSynthesis;
    let settled = false;
    function loadVoices() {
      const voices = synthesis.getVoices();
      const voice = pickRomanianVoice(voices);
      if (voice) setState({ kind: "ready", voice });
      else if (settled || voices.length)
        setState({ kind: "unavailable", reason: "no-voice" });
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
  return state;
}
