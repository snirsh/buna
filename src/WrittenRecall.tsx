import { useState } from "react";
import { Lightbulb } from "lucide-react";
import { request } from "./api";
import { isCorrect, practiceResultSchema, type Done } from "./practice";
import type { Word, Rating } from "./model";
import { RomanianSpeech } from "./RomanianSpeech";
import { SwipeCard } from "./practice-gestures";
import type { EnrichmentBody } from "./enrichment";
import { EnrichmentPanel } from "./EnrichmentPanel";
import {
  AnswerForm,
  RecallFooter,
  Verdict,
  feedbackClass,
  reviewResult,
  useWrittenAttempt,
} from "./written-answer";

export function WrittenRecall({
  word,
  reverse,
  again,
  onComplete,
  autoFocus = true,
  formOpen = false,
  enrichment,
}: {
  word: Word;
  reverse: boolean;
  again: boolean;
  onComplete: (rating: Rating) => void;
  /** Off when a round starts from the section picker, so focus stays there. */
  autoFocus?: boolean;
  /** The word form is open: Esc and → belong to it, not to practice. */
  formOpen?: boolean;
  enrichment?: EnrichmentBody;
}) {
  const [hintUsed, setHintUsed] = useState(false);
  const [hintShown, setHintShown] = useState(false);
  const written = useWrittenAttempt({
    submit: (answer) =>
      request("/api/practice/check", practiceResultSchema, {
        wordId: word.id,
        direction: reverse ? "romanian" : "meaning",
        prompt: reverse ? word.meaning : word.romanian,
        answer,
      }),
    onComplete,
    formOpen,
    hintUsed,
    mode: "type",
  });
  const { done } = written;

  return (
    <>
      <SwipeCard
        className="flashcard written-recall"
        labels={done ? { left: "Next word" } : {}}
        onSwipe={written.next}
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
          <AnswerForm
            written={written}
            label={reverse ? "Your answer in Romanian" : "Your answer"}
            hint={
              reverse ? undefined : (
                <>
                  Answer in Hebrew or English
                  <span aria-hidden="true">·</span>
                  <span className="answer-hint-he" lang="he" dir="rtl">
                    בעברית או באנגלית
                  </span>
                </>
              )
            }
            romanian={reverse}
            autoFocus={autoFocus}
          />
        ) : (
          <>
            <Feedback
              done={done}
              word={word}
              reverse={reverse}
              onOverride={written.override}
            />
            <EnrichmentPanel
              body={enrichment}
              result={reviewResult(done)}
              word={word.romanian}
            />
          </>
        )}
      </SwipeCard>
      <RecallFooter
        written={written}
        hintUsed={hintUsed}
        again={again}
        answering="Type your answer, then press Enter or Check answer."
      />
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
  return (
    <div role="status" className={feedbackClass(done)}>
      <Verdict done={done} romanian={reverse} />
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
      {done.result && !isCorrect(done) && (
        <button className="text-link answer-override" onClick={onOverride}>
          My answer means the same
        </button>
      )}
    </div>
  );
}
