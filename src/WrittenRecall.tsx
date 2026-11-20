import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Lightbulb } from "lucide-react";
import { request } from "./api";
import {
  markDifferences,
  practiceResultSchema,
  type PracticeResult,
} from "./practice";
import type { Word, Rating } from "./model";
import { RomanianSpeech } from "./RomanianSpeech";
import { SwipeCard, usePracticeKeys } from "./practice-gestures";

type Miss = { text: string; result: PracticeResult };
type Done = {
  kind: "done";
  text: string;
  miss: Miss | null;
  result: PracticeResult | null;
  overridden: boolean;
};
type Attempt =
  | { kind: "answering"; text: string; miss: Miss | null; error: string }
  | { kind: "checking"; text: string; miss: Miss | null }
  | Done;

const accentLetters = ["ă", "â", "î", "ș", "ț"];

function isCorrect(done: Done) {
  return done.overridden || done.result?.verdict === "correct";
}

function ratingFor(done: Done, hintUsed: boolean): Rating {
  if (done.overridden) return hintUsed ? "difficult" : "easy";
  if (done.result?.verdict === "correct")
    return hintUsed || done.miss ? "difficult" : "easy";
  if (done.result?.verdict === "close") return "difficult";
  return "forgot";
}

function almost(result: PracticeResult) {
  return result.slip === "accents"
    ? "Almost. Check the accents."
    : "Almost. Check the spelling.";
}

function heading(done: Done) {
  if (done.overridden) return "Marked correct";
  if (!done.result) return "Let’s learn it";
  if (done.result.verdict === "correct")
    return done.miss ? "Correct on the second try" : "Correct";
  if (done.result.verdict === "close") return almost(done.result);
  return "Not quite";
}

function nextStep(
  done: Done,
  rating: Rating,
  hintUsed: boolean,
  again: boolean,
) {
  if (rating === "easy") return "Remembered. Your next review will be later.";
  if (rating === "difficult") {
    if (isCorrect(done) && hintUsed)
      return "Correct with a hint. Review again tomorrow.";
    if (isCorrect(done) && done.miss)
      return "Second try counts. Review again tomorrow.";
    return "A little more practice. Review again tomorrow.";
  }
  return again
    ? "This word will return for another try today."
    : "This word comes back once more before you finish.";
}

export function WrittenRecall({
  word,
  reverse,
  again,
  onComplete,
  autoFocus = true,
  formOpen = false,
}: {
  word: Word;
  reverse: boolean;
  again: boolean;
  onComplete: (rating: Rating) => void;
  /** Off when a round starts from the section picker, so focus stays there. */
  autoFocus?: boolean;
  /** The word form is open: Esc and → belong to it, not to practice. */
  formOpen?: boolean;
}) {
  const [attempt, setAttempt] = useState<Attempt>({
    kind: "answering",
    text: "",
    miss: null,
    error: "",
  });
  const [hintUsed, setHintUsed] = useState(false);
  const [hintShown, setHintShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const doneAt = useRef(0);
  const miss = attempt.kind === "done" ? null : attempt.miss;

  useEffect(() => {
    const field = input.current;
    if (!miss || !field) return;
    field.focus();
    if (miss.result.verdict === "incorrect") field.select();
    else field.setSelectionRange(field.value.length, field.value.length);
  }, [miss]);

  function finish(done: Omit<Done, "kind">) {
    doneAt.current = performance.now();
    setAttempt({ kind: "done", ...done });
  }

  async function check() {
    if (attempt.kind !== "answering" || !attempt.text.trim()) return;
    if (attempt.miss && attempt.text.trim() === attempt.miss.text.trim())
      return;
    const { text, miss } = attempt;
    setAttempt({ kind: "checking", text, miss });
    try {
      const result = await request(
        "/api/practice/check",
        practiceResultSchema,
        {
          wordId: word.id,
          direction: reverse ? "romanian" : "meaning",
          prompt: reverse ? word.meaning : word.romanian,
          answer: text,
        },
      );
      if (result.verdict === "correct" || miss)
        finish({ text, miss, result, overridden: false });
      else
        setAttempt({
          kind: "answering",
          text,
          miss: { text, result },
          error: "",
        });
    } catch (error) {
      setAttempt({
        kind: "answering",
        text,
        miss,
        error:
          error instanceof Error
            ? error.message
            : "Could not check your answer. Try again.",
      });
    }
  }

  function insert(letter: string) {
    const field = input.current;
    if (!field || attempt.kind !== "answering") return;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    setAttempt({
      kind: "answering",
      text: field.value.slice(0, start) + letter + field.value.slice(end),
      miss: attempt.miss,
      error: "",
    });
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(start + 1, start + 1);
    });
  }

  const done = attempt.kind === "done" ? attempt : null;
  const unchanged = !!miss && attempt.text.trim() === miss.text.trim();

  function giveUp() {
    if (attempt.kind !== "answering") return;
    finish({ text: attempt.text, miss, result: null, overridden: false });
  }
  function next() {
    // Ignore presses in the first 400ms, so a double Enter cannot skip a word.
    if (!done || performance.now() - doneAt.current < 400) return;
    onComplete(ratingFor(done, hintUsed));
  }

  usePracticeKeys(
    {
      mode: "type",
      phase: done ? "feedback" : "answering",
      formOpen,
    },
    (action) => {
      if (action.kind === "show-answer") giveUp();
      else if (action.kind === "next") next();
    },
  );

  return (
    <>
      <SwipeCard
        className="flashcard written-recall"
        labels={done ? { left: "Next word" } : {}}
        onSwipe={next}
      >
        <p className="quiet">
          {reverse
            ? "How would you say this in Romanian?"
            : "What does this mean?"}
        </p>
        <h2 lang={reverse ? "en" : "ro"} dir="auto">
          {reverse ? word.meaning : word.romanian}
        </h2>
        {!reverse && <RomanianSpeech text={word.romanian} />}
        {word.connection && !done && (
          <button
            className="text-link connection-hint-toggle"
            aria-expanded={hintShown}
            onClick={() => {
              setHintShown(!hintShown);
              setHintUsed(true);
            }}
          >
            <Lightbulb size={15} />
            {hintShown ? "Hide connection" : "Show connection"}
          </button>
        )}
        {word.connection && (hintShown || done) && (
          <div className="recall-connection">
            <span>Your connection</span>
            <p dir="auto">{word.connection}</p>
          </div>
        )}
        {!done ? (
          <form
            className={`written-answer${miss ? " written-answer-miss" : ""}`}
            onSubmit={(event) => {
              event.preventDefault();
              void check();
            }}
          >
            <label htmlFor="practice-answer">
              {reverse
                ? "Your answer in Romanian"
                : "Your answer in English or Hebrew"}
            </label>
            <input
              id="practice-answer"
              ref={input}
              autoFocus={autoFocus}
              dir="auto"
              lang={reverse ? "ro" : undefined}
              value={attempt.text}
              maxLength={500}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={miss ? "practice-retry" : undefined}
              disabled={attempt.kind === "checking"}
              onChange={(event) =>
                setAttempt({
                  kind: "answering",
                  text: event.target.value,
                  miss,
                  error: "",
                })
              }
            />
            {reverse && (
              <div
                className="accent-keys"
                role="group"
                aria-label="Romanian letters"
              >
                {accentLetters.map((letter) => (
                  <button
                    key={letter}
                    type="button"
                    lang="ro"
                    aria-label={`Insert ${letter}`}
                    disabled={attempt.kind === "checking"}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => insert(letter)}
                  >
                    {letter}
                  </button>
                ))}
              </div>
            )}
            {miss && (
              <p id="practice-retry" className="retry-message" role="status">
                {miss.result.verdict === "close"
                  ? almost(miss.result)
                  : "Not quite. Give it one more try."}
              </p>
            )}
            <div className="written-answer-actions">
              <button
                className="button button-primary"
                disabled={
                  attempt.kind === "checking" ||
                  !attempt.text.trim() ||
                  unchanged
                }
              >
                {attempt.kind === "checking" ? "Checking…" : "Check answer"}
              </button>
              <button
                className="text-link"
                type="button"
                aria-keyshortcuts="Escape"
                disabled={attempt.kind === "checking"}
                onClick={giveUp}
              >
                {miss ? "Show answer" : "I don’t know"}
              </button>
            </div>
            {attempt.kind === "answering" && attempt.error && (
              <p className="form-error" role="alert">
                {attempt.error}
              </p>
            )}
          </form>
        ) : (
          <Feedback
            done={done}
            word={word}
            reverse={reverse}
            onOverride={() => setAttempt({ ...done, overridden: true })}
          />
        )}
      </SwipeCard>
      {done ? (
        <div className="practice-next">
          <div>
            <p>{nextStep(done, ratingFor(done, hintUsed), hintUsed, again)}</p>
            <p className="shortcut-hint">
              <span className="hint-keys">
                <kbd>Enter</kbd> or <kbd>→</kbd> next word
              </span>
              <span className="hint-touch">
                Swipe the card left for the next word
              </span>
            </p>
          </div>
          <button
            className="button button-primary"
            autoFocus
            aria-keyshortcuts="ArrowRight"
            onClick={next}
          >
            Next word
          </button>
        </div>
      ) : (
        <div className="review-hint">
          <p>
            {miss
              ? "Edit your answer and check again, or show the answer."
              : "Type your answer, then press Enter or Check answer."}
          </p>
          <p className="shortcut-hint hint-keys">
            <kbd>Esc</kbd> {miss ? "shows the answer" : "if you don’t know"}
          </p>
        </div>
      )}
    </>
  );
}

function Feedback({
  done,
  word,
  reverse,
  onOverride,
}: {
  done: Done;
  word: Word;
  reverse: boolean;
  onOverride: () => void;
}) {
  const correct = isCorrect(done);
  const answers = [
    done.miss?.text,
    done.result || !done.miss ? done.text : undefined,
  ].filter((text): text is string => !!text?.trim());
  const slip = done.result?.slip && done.result.match ? done.result : null;
  return (
    <div
      role="status"
      className={`answer-reveal practice-feedback ${correct ? "practice-correct" : done.result?.verdict === "close" ? "practice-almost" : "practice-retry"}`}
    >
      <h3>
        {correct && (
          <span className="result-mark" aria-hidden="true">
            <Check size={16} strokeWidth={2.4} />
          </span>
        )}
        {heading(done)}
      </h3>
      {answers.length > 0 && (
        <p className="submitted-answer" dir="auto">
          {answers.length > 1 ? "Your answers: " : "Your answer: "}
          {answers.map((text, index) => (
            <span key={index}>
              {index > 0 && <span className="answer-separator"> · </span>}
              <strong dir="auto">{text}</strong>
            </span>
          ))}
        </p>
      )}
      {slip && (
        <p className="slip-compare" lang={reverse ? "ro" : undefined}>
          <span dir="auto">{done.text.trim()}</span>
          <ArrowRight size={15} aria-hidden="true" />
          <span className="sr-only">saved spelling</span>
          <span dir="auto">
            {markDifferences(done.text, slip.match ?? "").map((part, index) =>
              part.changed ? (
                <mark key={index}>{part.text}</mark>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          </span>
          {!reverse && correct && (
            <span className="slip-note">Small typo, counted.</span>
          )}
        </p>
      )}
      <span className="practice-answer-label">
        {reverse ? "Romanian" : "Saved meaning"}
      </span>
      <p className="revealed-meaning" dir="auto" lang={reverse ? "ro" : "en"}>
        {done.result
          ? done.result.expected
          : reverse
            ? word.romanian
            : word.meaning}
      </p>
      {reverse && <RomanianSpeech text={word.romanian} />}
      {word.example && (
        <div className="spoken-example">
          <p lang="ro" className="example-sentence">
            {word.example}
          </p>
          <RomanianSpeech text={word.example} subject="example" />
        </div>
      )}
      {done.result && !correct && (
        <button className="text-link answer-override" onClick={onOverride}>
          My answer means the same
        </button>
      )}
    </div>
  );
}
