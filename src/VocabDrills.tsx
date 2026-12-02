import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { Check, Shuffle } from "lucide-react";
import { ApiError, request, successSchema } from "./api";
import {
  wordEntryId,
  type EnrichmentEntries,
  type ReviewResult,
} from "./enrichment";
import { EnrichmentPanel, useEnrichment } from "./EnrichmentPanel";
import { todayInIsrael, type Rating, type Word } from "./model";
import { RomanianSpeech } from "./RomanianSpeech";
import {
  choiceRating,
  matchDone,
  matchRatings,
  reschedulable,
  startMatch,
  tapTile,
  vocabRoundSchema,
  worstRating,
  type ChoiceCard,
  type Graded,
  type MatchCard,
  type MatchState,
  type MeaningLang,
  type MeaningTile,
  type Side,
  type VocabCard,
  type VocabRound,
  type VocabTile,
} from "./vocab-drills";

const letters = ["A", "B", "C", "D"];
const tones: Record<Rating, string> = {
  easy: "practice-correct",
  difficult: "practice-almost",
  forgot: "practice-retry",
};
const results: Record<Rating, ReviewResult> = {
  easy: "correct",
  difficult: "near_miss",
  forgot: "wrong",
};

/** A choice card's answer: the Romanian of the word its prompt means. */
const answerOf = (card: ChoiceCard) =>
  card.options.find((option) => option.id === card.wordId)?.text ?? "";

/** Hebrew can mix directions, so it takes `dir="auto"`. English and Romanian don't. */
const meaningText = (lang: MeaningLang) =>
  lang === "he" ? ({ lang, dir: "auto" } as const) : { lang };

/** Fire-and-forget: a lost event never holds up the round. */
function record(graded: Graded[], exerciseType: VocabCard["kind"]) {
  for (const { wordId, rating } of graded)
    request("/api/study/events", successSchema, {
      kind: "attempt",
      id: crypto.randomUUID(),
      wordId,
      exerciseType,
      correct: rating === "easy",
      rating,
      slip: "none",
    }).catch(() => undefined);
}

export function VocabDrills({
  words,
  onRate,
  onPractice,
}: {
  words: readonly Word[];
  /** Reschedules every graded word at once, as Type practice does one at a time. */
  onRate: (marks: readonly Graded[]) => void;
  onPractice: () => void;
}) {
  const [loadId, setLoadId] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [round, setRound] = useState<VocabRound>({ eligible: 0, cards: [] });
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"answer" | "feedback" | "summary">("answer");
  const [choice, setChoice] = useState<string | null>(null);
  const [match, setMatch] = useState<MatchState>(startMatch);
  const [graded, setGraded] = useState<Graded[]>([]);
  const title = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  // Match cards have four words and no single one to explain, so only choice
  // cards ask.
  const enrichment = useEnrichment(
    {
      keys: round.cards.flatMap((card) =>
        card.kind === "choice" ? [wordEntryId(answerOf(card))] : [],
      ),
    },
    round,
  );

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setStatus("loading");
    request("/api/vocab/round", vocabRoundSchema, undefined, "GET", controller.signal)
      .then((data) => {
        if (cancelled) return;
        setRound(data);
        setIndex(0);
        setPhase("answer");
        setChoice(null);
        setMatch(startMatch);
        setGraded([]);
        setStatus("ready");
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setStatus("error");
        setMessage(
          caught instanceof ApiError
            ? caught.message
            : "Check your connection and try again.",
        );
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [loadId]);

  const card = round.cards[index];
  useEffect(() => {
    if (status !== "ready") return;
    if (phase === "answer") title.current?.focus();
    if (phase === "feedback") result.current?.focus();
  }, [status, index, phase]);

  function grade(card: VocabCard, marks: Graded[]) {
    record(marks, card.kind);
    onRate(reschedulable(marks, words, todayInIsrael()));
    setGraded((list) => [...list, ...marks]);
    setPhase("feedback");
  }

  function check(event: FormEvent) {
    event.preventDefault();
    if (card?.kind !== "choice" || phase !== "answer" || !choice) return;
    grade(card, [{ wordId: card.wordId, rating: choiceRating(card, choice) }]);
  }

  function tap(card: MatchCard, side: Side, id: string) {
    if (phase !== "answer") return;
    const next = tapTile(match, side, id);
    setMatch(next);
    if (next !== match && matchDone(card, next)) grade(card, matchRatings(card, next));
  }

  function next() {
    if (index + 1 >= round.cards.length) {
      setPhase("summary");
      return;
    }
    setIndex(index + 1);
    setPhase("answer");
    setChoice(null);
    setMatch(startMatch);
  }

  const heading = (
    <header className="page-heading">
      <div>
        <h1>Tap practice</h1>
        <p>
          Pick the Romanian for each meaning, then match pairs. Built from
          your own words.
        </p>
      </div>
    </header>
  );

  if (status === "loading")
    return (
      <p className="quiet" role="status">
        Loading tap practice…
      </p>
    );
  if (status === "error")
    return (
      <>
        {heading}
        <section className="empty panel vocab-empty">
          <Shuffle size={28} aria-hidden="true" />
          <h2>Tap practice could not load</h2>
          <p>{message}</p>
          <div className="button-row">
            <button
              type="button"
              className="button button-primary"
              onClick={() => setLoadId((value) => value + 1)}
            >
              Try again
            </button>
            <button type="button" className="button button-secondary" onClick={onPractice}>
              Back to Type practice
            </button>
          </div>
        </section>
      </>
    );
  if (!round.cards.length)
    return (
      <>
        {heading}
        <section className="empty panel vocab-empty">
          <Shuffle size={28} aria-hidden="true" />
          <h2>Not enough words yet</h2>
          <p>
            Tap practice needs at least four words with a Hebrew or English
            meaning and a one-word Romanian spelling. {round.eligible} of your
            words qualify.
          </p>
          <button type="button" className="button button-primary" onClick={onPractice}>
            Go to Type practice
          </button>
        </section>
      </>
    );

  const firstTry = graded.filter((mark) => mark.rating === "easy").length;
  const position = `${index + 1} of ${round.cards.length}`;

  return (
    <>
      {heading}
      {phase === "summary" || !card ? (
        <section className="panel drill-card session-summary" aria-live="polite">
          <h2>Round finished</h2>
          <p>
            {firstTry} of {graded.length} words right on the first try.
          </p>
          <div className="button-row">
            <button
              type="button"
              className="button button-primary"
              onClick={() => setLoadId((value) => value + 1)}
            >
              New round
            </button>
            <button type="button" className="button button-secondary" onClick={onPractice}>
              Back to Type practice
            </button>
          </div>
        </section>
      ) : card.kind === "choice" ? (
        <article className="panel drill-card" key={index}>
          <p className="drill-meta">Pick the Romanian · {position}</p>
          <h2 ref={title} tabIndex={-1}>
            Which Romanian word means this?
          </h2>
          <p className="drill-prompt" {...meaningText(card.lang)}>
            {card.hebrew}
          </p>
          {phase === "feedback" && choice ? (
            <ChoiceFeedback
              card={card}
              choice={choice}
              heading={result}
              last={index + 1 >= round.cards.length}
              onNext={next}
              enrichment={enrichment}
            />
          ) : (
            <form className="written-answer" onSubmit={check}>
              <div className="drill-choices" role="group" aria-label="Choices">
                {card.options.map((option, place) => (
                  <button
                    type="button"
                    key={option.id}
                    className={`button button-secondary drill-choice ${choice === option.id ? "selected" : ""}`}
                    aria-pressed={choice === option.id}
                    onClick={() => setChoice(option.id)}
                  >
                    <span className="drill-letter">{letters[place]}</span>
                    <span lang="ro">{option.text}</span>
                  </button>
                ))}
              </div>
              <div className="written-answer-actions">
                <button className="button button-primary" disabled={!choice}>
                  Check
                </button>
              </div>
            </form>
          )}
        </article>
      ) : (
        <article className="panel drill-card" key={index}>
          <p className="drill-meta">Match the pairs · {position}</p>
          <h2 ref={title} tabIndex={-1}>
            Tap a meaning, then its Romanian word.
          </h2>
          <div className="vocab-match">
            <MatchColumn side="he" tiles={card.hebrew} state={match} onTap={(id) => tap(card, "he", id)} />
            <MatchColumn side="ro" tiles={card.romanian} state={match} onTap={(id) => tap(card, "ro", id)} />
          </div>
          <p className="vocab-match-status" role="status">
            <MatchStatus card={card} state={match} />
          </p>
          {phase === "feedback" && (
            <MatchFeedback
              card={card}
              state={match}
              heading={result}
              last={index + 1 >= round.cards.length}
              onNext={next}
            />
          )}
        </article>
      )}
    </>
  );
}

function ChoiceFeedback({
  card,
  choice,
  heading,
  last,
  onNext,
  enrichment,
}: {
  card: ChoiceCard;
  choice: string;
  heading: RefObject<HTMLHeadingElement | null>;
  last: boolean;
  onNext: () => void;
  enrichment: EnrichmentEntries;
}) {
  const rating = choiceRating(card, choice);
  const text = (id: string) => card.options.find((option) => option.id === id)?.text ?? "";
  const answer = answerOf(card);
  return (
    <>
      <div className={`answer-reveal practice-feedback ${tones[rating]}`} role="status">
        <h3 ref={heading} tabIndex={-1}>
          {rating === "easy" && (
            <span className="result-mark" aria-hidden="true">
              <Check size={16} strokeWidth={2.4} />
            </span>
          )}
          {rating === "easy" ? "Correct" : "Not quite"}
        </h3>
        <p className="submitted-answer">
          Your answer: <strong lang="ro">{text(choice)}</strong>
        </p>
        {rating !== "easy" && (
          <p>
            Answer: <strong lang="ro">{answer}</strong>
          </p>
        )}
        <RomanianSpeech text={answer} />
        <button type="button" className="button button-primary" onClick={onNext}>
          {last ? "Finish" : "Next"}
        </button>
      </div>
      <EnrichmentPanel
        body={enrichment[wordEntryId(answer)]}
        result={results[rating]}
        word={answer}
      />
    </>
  );
}

function MatchColumn({
  side,
  tiles,
  state,
  onTap,
}: {
  side: Side;
  tiles: readonly (MeaningTile | VocabTile)[];
  state: MatchState;
  onTap: (id: string) => void;
}) {
  const label = side === "he" ? "Meaning" : "Romanian";
  return (
    <div role="group" aria-labelledby={`vocab-${side}`}>
      <p className="drill-meta" id={`vocab-${side}`}>
        {label}
      </p>
      {tiles.map((tile) => {
        const matched = state.matched.has(tile.id);
        const picked = state.picked?.side === side && state.picked.id === tile.id;
        return (
          <button
            type="button"
            key={tile.id}
            className={`button button-secondary drill-choice ${matched ? "matched" : picked ? "selected" : ""}`}
            aria-pressed={matched ? undefined : picked}
            aria-disabled={matched || undefined}
            onClick={() => onTap(tile.id)}
          >
            <span {..."lang" in tile ? meaningText(tile.lang) : { lang: "ro" }}>
              {tile.text}
            </span>
            {matched && (
              <>
                <Check size={18} strokeWidth={2.4} aria-hidden="true" />
                <span className="sr-only">matched</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

function MatchStatus({ card, state }: { card: MatchCard; state: MatchState }) {
  const { last } = state;
  if (!last) return null;
  if (last.kind === "pair") return "Pair found.";
  const he = card.hebrew.find((tile) => tile.id === last.he);
  const ro = card.romanian.find((tile) => tile.id === last.ro)?.text;
  return (
    <>
      ‘<span {...meaningText(he?.lang ?? "he")}>{he?.text}</span>’ and ‘
      <span lang="ro">{ro}</span>’
      are not a pair. Try again.
    </>
  );
}

function MatchFeedback({
  card,
  state,
  heading,
  last,
  onNext,
}: {
  card: MatchCard;
  state: MatchState;
  heading: RefObject<HTMLHeadingElement | null>;
  last: boolean;
  onNext: () => void;
}) {
  const marks = matchRatings(card, state);
  const rating = worstRating(marks.map((mark) => mark.rating));
  const retried = marks.filter((mark) => mark.rating !== "easy").length;
  return (
    <div className={`answer-reveal practice-feedback ${tones[rating]}`} role="status">
      <h3 ref={heading} tabIndex={-1}>
        {rating === "easy" && (
          <span className="result-mark" aria-hidden="true">
            <Check size={16} strokeWidth={2.4} />
          </span>
        )}
        {rating === "easy"
          ? "All four on the first try"
          : `${retried} ${retried === 1 ? "pair" : "pairs"} took more than one try`}
      </h3>
      <ul className="vocab-pairs">
        {card.hebrew.map((tile) => {
          const romanian = card.romanian.find((ro) => ro.id === tile.id)?.text ?? "";
          return (
            <li key={tile.id}>
              <span {...meaningText(tile.lang)}>{tile.text}</span>{" "}
              → <strong lang="ro">{romanian}</strong>
              <RomanianSpeech text={romanian} />
            </li>
          );
        })}
      </ul>
      <button type="button" className="button button-primary" onClick={onNext}>
        {last ? "Finish" : "Next"}
      </button>
    </div>
  );
}
