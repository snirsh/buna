import { useState } from "react";
import { Check, Lightbulb } from "lucide-react";
import { request } from "./api";
import { practiceResultSchema, type PracticeResult } from "./practice";
import type { Word, Rating } from "./model";

type Attempt =
  | { kind: "answering"; text: string; error: string }
  | { kind: "checking"; text: string }
  | {
      kind: "checked";
      text: string;
      result: PracticeResult;
      overridden: boolean;
    }
  | { kind: "revealed"; text: string };

export function WrittenRecall({
  word,
  reverse,
  onComplete,
}: {
  word: Word;
  reverse: boolean;
  onComplete: (rating: Rating) => void;
}) {
  const [attempt, setAttempt] = useState<Attempt>({
    kind: "answering",
    text: "",
    error: "",
  });
  const [hintUsed, setHintUsed] = useState(false);
  const [hintShown, setHintShown] = useState(false);
  const answered = attempt.kind === "checked" || attempt.kind === "revealed";
  const correct =
    attempt.kind === "checked" &&
    (attempt.overridden || attempt.result.verdict === "correct");
  const rating: Rating = correct
    ? hintUsed
      ? "difficult"
      : "easy"
    : attempt.kind === "checked" && attempt.result.verdict === "close"
      ? "difficult"
      : "forgot";
  async function check() {
    if (attempt.kind !== "answering" || !attempt.text.trim()) return;
    const text = attempt.text;
    setAttempt({ kind: "checking", text });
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
      setAttempt({ kind: "checked", text, result, overridden: false });
    } catch (error) {
      setAttempt({
        kind: "answering",
        text,
        error:
          error instanceof Error
            ? error.message
            : "Could not check your answer. Try again.",
      });
    }
  }
  return (
    <>
      <div className="flashcard written-recall">
        <p className="quiet">
          {reverse
            ? "How would you say this in Romanian?"
            : "What does this mean?"}
        </p>
        <h2 lang={reverse ? "en" : "ro"} dir="auto">
          {reverse ? word.meaning : word.romanian}
        </h2>
        {word.connection && !answered && (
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
        {word.connection && (hintShown || answered) && (
          <div className="recall-connection">
            <span>Your connection</span>
            <p dir="auto">{word.connection}</p>
          </div>
        )}
        {!answered ? (
          <form
            className="written-answer"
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
              autoFocus
              dir="auto"
              value={attempt.text}
              maxLength={500}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={attempt.kind === "checking"}
              onChange={(event) =>
                setAttempt({
                  kind: "answering",
                  text: event.target.value,
                  error: "",
                })
              }
            />
            <div className="written-answer-actions">
              <button
                className="button button-primary"
                disabled={attempt.kind === "checking" || !attempt.text.trim()}
              >
                {attempt.kind === "checking" ? "Checking…" : "Check answer"}
              </button>
              <button
                className="text-link"
                type="button"
                disabled={attempt.kind === "checking"}
                onClick={() =>
                  setAttempt({ kind: "revealed", text: attempt.text })
                }
              >
                I don’t know
              </button>
            </div>
            {attempt.kind === "answering" && attempt.error && (
              <p className="form-error" role="alert">
                {attempt.error}
              </p>
            )}
          </form>
        ) : (
          <div
            role="status"
            className={`answer-reveal practice-feedback ${correct ? "practice-correct" : "practice-retry"}`}
          >
            <h3>
              {correct ? (
                <>
                  <Check size={20} />
                  {attempt.kind === "checked" && attempt.overridden
                    ? "Marked correct"
                    : "Correct"}
                </>
              ) : attempt.kind === "revealed" ? (
                "Let’s learn it"
              ) : attempt.result.verdict === "close" ? (
                "Almost. Check the spelling."
              ) : (
                "Not quite"
              )}
            </h3>
            {attempt.text && (
              <p className="submitted-answer" dir="auto">
                Your answer: <strong dir="auto">{attempt.text}</strong>
              </p>
            )}
            <span className="practice-answer-label">
              {reverse ? "Romanian" : "Saved meaning"}
            </span>
            <p
              className="revealed-meaning"
              dir="auto"
              lang={reverse ? "ro" : "en"}
            >
              {attempt.kind === "checked"
                ? attempt.result.expected
                : reverse
                  ? word.romanian
                  : word.meaning}
            </p>
            {word.example && (
              <p lang="ro" className="example-sentence">
                {word.example}
              </p>
            )}
            {attempt.kind === "checked" && !correct && (
              <button
                className="text-link answer-override"
                onClick={() => setAttempt({ ...attempt, overridden: true })}
              >
                My answer means the same
              </button>
            )}
          </div>
        )}
      </div>
      {answered ? (
        <div className="practice-next">
          <p>
            {rating === "easy"
              ? "Remembered. Your next review will be later."
              : rating === "difficult"
                ? hintUsed && correct
                  ? "Correct with a hint. Review again tomorrow."
                  : "A little more practice. Review again tomorrow."
                : "This word will return for another try today."}
          </p>
          <button
            className="button button-primary"
            autoFocus
            onClick={() => onComplete(rating)}
          >
            Next word
          </button>
        </div>
      ) : (
        <p className="review-hint">
          Type your answer, then press Enter or Check answer.
        </p>
      )}
    </>
  );
}
