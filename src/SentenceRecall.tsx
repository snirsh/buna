import { request } from "./api";
import { practiceResultSchema } from "./practice";
import type { Word, Rating } from "./model";
import type { Sentence } from "./sentences";
import { hebrewText } from "./hebrew";
import { wordKey } from "./word-key";
import { RomanianSpeech } from "./RomanianSpeech";
import { SwipeCard } from "./practice-gestures";
import {
  AnswerForm,
  RecallFooter,
  Verdict,
  feedbackClass,
  isCorrect,
  useWrittenAttempt,
  type Done,
} from "./written-answer";

const glossLang = (meaning: string) => (hebrewText.test(meaning) ? "he" : "en");

export function SentenceRecall({
  word,
  sentence,
  again,
  onComplete,
  autoFocus = true,
  formOpen = false,
}: {
  word: Word;
  sentence: Sentence;
  again: boolean;
  onComplete: (rating: Rating) => void;
  /** Off when a round starts from the section picker, so focus stays there. */
  autoFocus?: boolean;
  /** The word form is open: Esc and → belong to it, not to practice. */
  formOpen?: boolean;
}) {
  const written = useWrittenAttempt({
    submit: (answer) =>
      request("/api/practice/check", practiceResultSchema, {
        wordId: word.id,
        direction: "sentence",
        prompt: sentence.ro,
        answer,
      }),
    onComplete,
    formOpen,
    hintUsed: false,
    mode: "sentence",
  });
  const { done } = written;

  return (
    <>
      <SwipeCard
        className="flashcard written-recall sentence-recall"
        labels={done ? { left: "Next word" } : {}}
        onSwipe={written.next}
      >
        <p className="quiet">Fill in the blank.</p>
        <h2 id="sentence-prompt" lang="ro">
          {sentence.before}
          <span className="sentence-blank">
            <span className="sr-only" lang="en">
              blank
            </span>
          </span>
          {sentence.after}
        </h2>
        <p id="sentence-gloss" className="sentence-gloss">
          <span className="practice-answer-label">Meaning</span>
          <span dir="auto" lang={glossLang(word.meaning)}>
            {word.meaning}
          </span>
        </p>
        {!done ? (
          <AnswerForm
            written={written}
            label="Your answer in Romanian"
            romanian
            autoFocus={autoFocus}
            describedBy="sentence-prompt sentence-gloss"
          />
        ) : (
          <SentenceFeedback
            done={done}
            word={word}
            sentence={sentence}
            onOverride={written.override}
          />
        )}
      </SwipeCard>
      <RecallFooter
        written={written}
        hintUsed={false}
        again={again}
        answering="Type the missing word, then press Enter or Check answer."
      />
    </>
  );
}

function SentenceFeedback({
  done,
  word,
  sentence: { before, blank, after, en },
  onOverride,
}: {
  done: Done;
  word: Word;
  sentence: Sentence;
  onOverride: () => void;
}) {
  return (
    <div role="status" className={feedbackClass(done)}>
      <Verdict done={done} romanian />
      <span className="practice-answer-label">Sentence</span>
      <p className="revealed-meaning sentence-filled" lang="ro">
        {before}
        <mark>
          <span className="sr-only" lang="en">
            answer:{" "}
          </span>
          {blank}
        </mark>
        {after}
      </p>
      <p className="example-sentence" lang="en">
        {en}
      </p>
      <RomanianSpeech text={before + blank + after} subject="sentence" />
      {wordKey(blank) !== wordKey(word.romanian) && (
        <>
          <span className="practice-answer-label">Word</span>
          <p className="sentence-word" lang="ro">
            {word.romanian}
          </p>
        </>
      )}
      {done.result && !isCorrect(done) && (
        <button className="text-link answer-override" onClick={onOverride}>
          My answer means the same
        </button>
      )}
    </div>
  );
}
