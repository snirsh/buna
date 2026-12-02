import { useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight } from "lucide-react";
import type { Word } from "./model";
import { gradeLabels, type FlipGrade } from "./practice-input";
import { SwipeCard, usePracticeKeys } from "./practice-gestures";
import { RomanianSpeech } from "./RomanianSpeech";
import type { EnrichmentBody } from "./enrichment";
import { EnrichmentPanel } from "./EnrichmentPanel";

const swipeGrades = { left: "again", right: "gotIt" } as const satisfies Record<
  "left" | "right",
  FlipGrade
>;

/** Each grade's keys and when the word comes back, in button order. */
const grades: readonly {
  grade: FlipGrade;
  digit: "1" | "2" | "3";
  arrow: typeof ArrowLeft;
  arrowKey: "ArrowLeft" | "ArrowDown" | "ArrowRight";
  when: string;
}[] = [
  {
    grade: "again",
    digit: "1",
    arrow: ArrowLeft,
    arrowKey: "ArrowLeft",
    when: "Later today",
  },
  {
    grade: "almost",
    digit: "2",
    arrow: ArrowDown,
    arrowKey: "ArrowDown",
    when: "Tomorrow",
  },
  {
    grade: "gotIt",
    digit: "3",
    arrow: ArrowRight,
    arrowKey: "ArrowRight",
    when: "Later",
  },
];

/**
 * Self-graded recall: flip the card, then choose Again, Almost or Got it.
 * Buttons are the complete path; keys and swipes are shortcuts to them.
 */
export function FlashcardRecall({
  word,
  reverse,
  formOpen,
  autoFocus = true,
  onGrade,
  announce,
  enrichment,
}: {
  word: Word;
  reverse: boolean;
  formOpen: boolean;
  /** Off when a round starts from the section picker, so focus stays there. */
  autoFocus?: boolean;
  onGrade: (grade: FlipGrade) => void;
  announce: (message: string) => void;
  enrichment?: EnrichmentBody;
}) {
  const [revealed, setRevealed] = useState(false);
  // Set once per card, by a grade button or key or by a committed swipe. A
  // swipe saves only after its exit, so this also stops a tap, Space or a
  // second grade from changing the card while it slides out.
  const chosen = useRef<FlipGrade | null>(null);
  const back = reverse ? word.romanian : word.meaning;

  function flip() {
    if (chosen.current) return;
    setRevealed(!revealed);
    if (!revealed) announce(`${reverse ? "Romanian" : "Meaning"}: ${back}`);
  }
  function grade(choice: FlipGrade) {
    if (!revealed) {
      announce("Flip the card first");
      return;
    }
    if (chosen.current) return;
    chosen.current = choice;
    onGrade(choice);
  }

  usePracticeKeys(
    { mode: "flip", phase: revealed ? "back" : "front", formOpen },
    (action) => {
      if (action.kind === "flip") flip();
      else if (action.kind === "grade") grade(action.grade);
      else if (action.kind === "blocked") announce("Flip the card first");
    },
  );

  return (
    <>
      <SwipeCard
        className={`flashcard flip-card${revealed ? " flip-card-revealed" : ""}`}
        labels={
          revealed ? { left: gradeLabels.again, right: gradeLabels.gotIt } : {}
        }
        onCommit={(direction) => {
          chosen.current ??= swipeGrades[direction];
        }}
        onSwipe={(direction) => {
          if (chosen.current === swipeGrades[direction])
            onGrade(chosen.current);
        }}
        onTap={flip}
      >
        <p className="quiet">
          {reverse
            ? "Do you know it in Romanian?"
            : "Do you know what it means?"}
        </p>
        <h2 lang={reverse ? "en" : "ro"} dir="auto">
          {reverse ? word.meaning : word.romanian}
        </h2>
        {!reverse && <RomanianSpeech text={word.romanian} />}
        {revealed && (
          <div className="answer-reveal flip-answer" id="flip-answer">
            <div className="answer-divider" aria-hidden="true" />
            <span className="practice-answer-label">
              {reverse ? "Romanian" : "Saved meaning"}
            </span>
            <p
              className="revealed-meaning"
              dir="auto"
              lang={reverse ? "ro" : "en"}
            >
              {back}
            </p>
            {reverse && <RomanianSpeech text={word.romanian} />}
            {word.connection && (
              <div className="recall-connection">
                <span>Your connection</span>
                <p dir="auto">{word.connection}</p>
              </div>
            )}
            {word.example && (
              <div className="spoken-example">
                <p lang="ro" className="example-sentence">
                  {word.example}
                </p>
                <RomanianSpeech text={word.example} subject="example" />
              </div>
            )}
            <EnrichmentPanel
              body={enrichment}
              result={null}
              word={word.romanian}
            />
          </div>
        )}
        <button
          type="button"
          className="button button-secondary flip-toggle"
          aria-expanded={revealed}
          aria-controls={revealed ? "flip-answer" : undefined}
          aria-keyshortcuts="Space"
          autoFocus={autoFocus}
          onClick={flip}
        >
          {revealed ? "Hide meaning" : "Show meaning"}
        </button>
      </SwipeCard>
      <div className="rating-area flip-grades">
        <p id="flip-grades-label">How well did you know it?</p>
        <div
          className="rating-buttons"
          role="group"
          aria-labelledby="flip-grades-label"
        >
          {grades.map(
            ({ grade: choice, digit, arrow: Arrow, arrowKey, when }) => (
              // Named by its visible words ("Again, Later today"); the digit
              // is announced through aria-keyshortcuts instead.
              <button
                key={choice}
                type="button"
                className={`grade-${choice}`}
                aria-keyshortcuts={`${digit} ${arrowKey}`}
                disabled={!revealed}
                onClick={() => grade(choice)}
              >
                <span>
                  <kbd className="grade-key" aria-hidden="true">
                    {digit}
                  </kbd>
                  {gradeLabels[choice]}
                  <span className="sr-only">,</span>
                </span>
                <small>
                  <Arrow size={13} aria-hidden="true" />
                  {when}
                </small>
              </button>
            ),
          )}
        </div>
        <p className="review-hint shortcut-hint">
          <span className="hint-keys">
            <kbd>Space</kbd> flip · <kbd>1</kbd> Again · <kbd>2</kbd> Almost ·{" "}
            <kbd>3</kbd> Got it
          </span>
          <span className="hint-touch">
            Tap to flip · swipe right Got it · swipe left Again
          </span>
        </p>
      </div>
    </>
  );
}
