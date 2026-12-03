import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import { answerFieldProps } from "./answer-field";
import { hebrewText } from "./hebrew";
import {
  isCorrect,
  markDifferences,
  ratingFor,
  type Done,
  type Miss,
  type PracticeResult,
} from "./practice";
import type { ReviewResult } from "./enrichment";
import type { Rating } from "./model";
import type { PracticeMode } from "./practice-input";
import { usePracticeKeys } from "./practice-gestures";

type Attempt =
  | { kind: "answering"; text: string; miss: Miss | null; error: string }
  | { kind: "checking"; text: string; miss: Miss | null }
  | Done;

const accentLetters = ["ă", "â", "î", "ș", "ț"];

const almostHeadings = {
  accents: "Almost. Check the accents.",
  spelling: "Almost. Check the spelling.",
  form: "Almost. Check the form.",
};

function almost(result: PracticeResult) {
  return almostHeadings[result.slip ?? "spelling"];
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
    if (done.result?.verdict === "correct" && done.result.slip === "accents")
      return "Correct apart from the accents. Review again tomorrow.";
    if (done.result?.verdict === "correct" && done.result.slip === "spelling")
      return "Correct with a typo. Review again tomorrow.";
    return "A little more practice. Review again tomorrow.";
  }
  return again
    ? "This word will return for another try today."
    : "This word comes back once more before you finish.";
}

/** How the answer went, which picks the feedback colour and the review notes. */
export function reviewResult(done: Done): ReviewResult {
  if (isCorrect(done)) return "correct";
  return done.result?.verdict === "close" ? "near_miss" : "wrong";
}

const tones = {
  correct: "practice-correct",
  near_miss: "practice-almost",
  wrong: "practice-retry",
} as const satisfies Record<ReviewResult, string>;

/** The feedback block's class: green, amber or red. */
export function feedbackClass(done: Done) {
  return `answer-reveal practice-feedback ${tones[reviewResult(done)]}`;
}

/**
 * One written answer: type, check, one more try after a miss, then feedback.
 * `submit` sends the answer to the server; the cards differ only in that body.
 */
export function useWrittenAttempt({
  submit,
  onComplete,
  formOpen,
  hintUsed,
  mode,
}: {
  submit: (answer: string) => Promise<PracticeResult>;
  onComplete: (rating: Rating) => void;
  formOpen: boolean;
  hintUsed: boolean;
  mode: PracticeMode;
}) {
  const [attempt, setAttempt] = useState<Attempt>({
    kind: "answering",
    text: "",
    miss: null,
    error: "",
  });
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
      const result = await submit(text);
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

  function edit(text: string) {
    setAttempt({ kind: "answering", text, miss, error: "" });
  }

  function insert(letter: string) {
    const field = input.current;
    if (!field || attempt.kind !== "answering") return;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    edit(field.value.slice(0, start) + letter + field.value.slice(end));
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
  function override() {
    if (done) setAttempt({ ...done, overridden: true });
  }

  usePracticeKeys(
    {
      mode,
      phase: done ? "feedback" : "answering",
      formOpen,
    },
    (action) => {
      if (action.kind === "show-answer") giveUp();
      else if (action.kind === "next") next();
    },
  );

  return {
    attempt,
    input,
    miss,
    done,
    unchanged,
    edit,
    check,
    insert,
    giveUp,
    next,
    override,
  };
}

export type WrittenAttempt = ReturnType<typeof useWrittenAttempt>;

export function AnswerForm({
  written: { attempt, input, miss, unchanged, edit, check, insert, giveUp },
  label,
  hint,
  romanian,
  autoFocus,
  describedBy,
}: {
  written: WrittenAttempt;
  label: string;
  /** A short line under the label, read with the field. */
  hint?: ReactNode;
  /** The answer is Romanian, else Hebrew or English. Romanian gets the accent keys. */
  romanian: boolean;
  autoFocus: boolean;
  /** Ids that describe the field, read before the retry message. */
  describedBy?: string;
}) {
  const description =
    [describedBy, hint && "practice-answer-hint", miss && "practice-retry"]
      .filter(Boolean)
      .join(" ") || undefined;
  return (
    <form
      className={`written-answer${miss ? " written-answer-miss" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        void check();
      }}
    >
      <label htmlFor="practice-answer">{label}</label>
      {hint && (
        <p id="practice-answer-hint" className="answer-hint">
          {hint}
        </p>
      )}
      <input
        id="practice-answer"
        ref={input}
        autoFocus={autoFocus}
        value={attempt.text}
        maxLength={500}
        {...answerFieldProps({ lang: romanian ? "ro" : null, kind: "line" })}
        aria-describedby={description}
        disabled={attempt.kind === "checking"}
        onChange={(event) => edit(event.target.value)}
      />
      {romanian && (
        <div className="accent-keys" role="group" aria-label="Romanian letters">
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
            attempt.kind === "checking" || !attempt.text.trim() || unchanged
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
  );
}

/** The verdict heading, the submitted answers and the slip comparison. */
export function Verdict({ done, romanian }: { done: Done; romanian: boolean }) {
  const correct = isCorrect(done);
  const answers = [
    done.miss?.text,
    done.result || !done.miss ? done.text : undefined,
  ].filter((text): text is string => !!text?.trim());
  const slip = done.result?.slip && done.result.match ? done.result : null;
  return (
    <>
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
        <p
          className={`slip-compare${correct ? " slip-accepted" : ""}`}
          lang={romanian ? "ro" : undefined}
        >
          {correct ? (
            <>
              <span className="slip-note">Accepted. Exact spelling:</span>{" "}
            </>
          ) : (
            <>
              <span dir="auto">{done.text.trim()}</span>
              <ArrowRight size={15} aria-hidden="true" />
              <span className="sr-only">
                {slip.slip === "form" ? "the form that fits" : "saved spelling"}
              </span>
            </>
          )}
          <span
            dir="auto"
            lang={
              !romanian && hebrewText.test(slip.match ?? "") ? "he" : undefined
            }
          >
            {markDifferences(done.text, slip.match ?? "").map((part, index) =>
              part.changed ? (
                <mark key={index}>{part.text}</mark>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          </span>
          {correct && (
            <span className="sr-only">
              . Different letters:{" "}
              {markDifferences(done.text, slip.match ?? "")
                .filter((part) => part.changed)
                .map((part) => part.text)
                .join(", ")}
            </span>
          )}
        </p>
      )}
    </>
  );
}

/** Under the card: the next step and Next word, or how to answer. */
export function RecallFooter({
  written: { done, miss, next },
  hintUsed,
  again,
  answering,
}: {
  written: WrittenAttempt;
  hintUsed: boolean;
  again: boolean;
  answering: ReactNode;
}) {
  return done ? (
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
          : answering}
      </p>
      <p className="shortcut-hint hint-keys">
        <kbd>Esc</kbd> {miss ? "shows the answer" : "if you don’t know"}
      </p>
    </div>
  );
}
