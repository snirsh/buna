import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check, ChevronDown, ListChecks } from "lucide-react";
import { ApiError, request } from "./api";
import {
  examCheckSchema,
  examDrillSchema,
  examSkills,
  filterExamItems,
  formatPoints,
  grammarPointsFor,
  partBlurb,
  partsForSkill,
  skillLabel,
  type ExamCheck,
  type ExamPart,
  type ExamSkill,
  type PublicExamItem,
} from "./exam";
import { markDifferences } from "./practice";

const accentLetters = ["ă", "â", "î", "ș", "ț"];

type RoundMark = { id: string; result: ExamCheck };

export function ExamDrills({ onPractice }: { onPractice: () => void }) {
  const [loadId, setLoadId] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [items, setItems] = useState<PublicExamItem[]>([]);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [skill, setSkill] = useState<ExamSkill>("language");
  const [part, setPart] = useState<ExamPart | null>(null);
  const [grammarPoint, setGrammarPoint] = useState<string | null>(null);
  const [missedOnly, setMissedOnly] = useState(false);
  const [queue, setQueue] = useState<PublicExamItem[]>([]);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"answer" | "checking" | "feedback" | "summary">("answer");
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<ExamCheck | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState<RoundMark[]>([]);
  const started = useRef(Date.now());
  const roundToken = useRef(0);
  const itemOnScreen = useRef<string | undefined>(undefined);
  const submission = useRef(0);
  const latestMissed = useRef(new Map<string, number>());
  const input = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setStatus("loading");
    request("/api/exam/drills", examDrillSchema, undefined, "GET", controller.signal)
      .then((data) => {
        if (cancelled) return;
        setItems(data.items);
        setMissedIds(data.missedIds);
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

  useEffect(() => {
    if (status !== "ready" || items.some((item) => item.skill === skill)) return;
    const next = examSkills.find((name) => items.some((item) => item.skill === name));
    if (next) setSkill(next);
  }, [items, skill, status]);

  const points = grammarPointsFor(items, skill, part);
  useEffect(() => {
    if (grammarPoint && !points.includes(grammarPoint)) setGrammarPoint(null);
  }, [grammarPoint, points]);

  // The queue is fixed when the filters change. A new attempt updates the
  // missed list without reshuffling the item already on screen.
  useEffect(() => {
    setQueue(
      filterExamItems(items, {
        skill,
        part,
        grammarPoint,
        missedOnly,
        missedIds: new Set(missedIds),
      }),
    );
    setIndex(0);
    setPhase("answer");
    setAnswer("");
    setResult(null);
    setError("");
    setRound([]);
    roundToken.current += 1;
    started.current = Date.now();
    // missedIds is read when a filter changes, not when an attempt lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, skill, part, grammarPoint, missedOnly]);

  const current = queue[index];
  itemOnScreen.current = current?.id;
  useEffect(() => {
    started.current = Date.now();
  }, [current?.id]);
  useEffect(() => {
    if (phase === "answer" || phase === "feedback") title.current?.focus();
  }, [current?.id, phase]);

  const skills = useMemo(
    () => examSkills.filter((name) => items.some((item) => item.skill === name)),
    [items],
  );
  const missed = useMemo(() => new Set(missedIds), [missedIds]);
  const missedInSkill = items.filter(
    (item) =>
      item.skill === skill &&
      (!part || item.part === part) &&
      (!grammarPoint || item.grammarPoint === grammarPoint) &&
      missed.has(item.id),
  ).length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!current || phase !== "answer" || !answer.trim()) return;
    setPhase("checking");
    setError("");
    const seconds = Math.min(
      7200,
      Math.max(0, Math.round((Date.now() - started.current) / 1000)),
    );
    const serial = ++submission.current;
    const stamp = { token: roundToken.current, itemId: current.id, serial };
    const stillThisRound = () =>
      stamp.token === roundToken.current && stamp.itemId === itemOnScreen.current;
    try {
      const graded = await request("/api/exam/attempts", examCheckSchema, {
        itemId: current.id,
        answer: answer.trim(),
        seconds,
      });
      if ((latestMissed.current.get(stamp.itemId) ?? 0) > stamp.serial) return;
      latestMissed.current.set(stamp.itemId, stamp.serial);
      setMissedIds((ids) =>
        graded.missed
          ? ids.includes(stamp.itemId)
            ? ids
            : [...ids, stamp.itemId]
          : ids.filter((id) => id !== stamp.itemId),
      );
      if (!stillThisRound()) return;
      setResult(graded);
      setRound((list) => [...list, { id: stamp.itemId, result: graded }]);
      setPhase("feedback");
    } catch (caught) {
      if (!stillThisRound()) return;
      setPhase("answer");
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Check your connection and try again.",
      );
    }
  }

  function insert(letter: string) {
    const field = input.current;
    const start = field?.selectionStart ?? answer.length;
    const end = field?.selectionEnd ?? start;
    const next = answer.slice(0, start) + letter + answer.slice(end);
    setAnswer(next);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + letter.length, start + letter.length);
    });
  }

  function nextItem() {
    if (index + 1 >= queue.length) {
      setPhase("summary");
      return;
    }
    setIndex(index + 1);
    setPhase("answer");
    setAnswer("");
    setResult(null);
    setError("");
  }

  function again() {
    roundToken.current += 1;
    started.current = Date.now();
    setIndex(0);
    setPhase("answer");
    setAnswer("");
    setResult(null);
    setError("");
    setRound([]);
  }

  function retryMissed() {
    const ids = new Set(round.filter((mark) => mark.result.missed).map((mark) => mark.id));
    roundToken.current += 1;
    started.current = Date.now();
    setQueue(items.filter((item) => ids.has(item.id)));
    setIndex(0);
    setPhase("answer");
    setAnswer("");
    setResult(null);
    setError("");
    setRound([]);
  }

  if (status === "loading")
    return (
      <p className="quiet" role="status">
        Loading drills…
      </p>
    );
  if (status === "error")
    return (
      <section className="empty panel">
        <ListChecks size={28} aria-hidden="true" />
        <h2>Drills could not load</h2>
        <p>{message}</p>
        <button
          type="button"
          className="button button-primary"
          onClick={() => setLoadId((value) => value + 1)}
        >
          Try again
        </button>
      </section>
    );
  if (!items.length)
    return (
      <>
        <header className="page-heading">
          <div>
            <h1>Exam drills</h1>
            <p>Language elements first, then the same player for every item type.</p>
          </div>
        </header>
        <section className="empty panel">
          <ListChecks size={28} aria-hidden="true" />
          <h2>No drills yet</h2>
          <p>
            Language-element items show up here after they are imported. Until
            then, vocabulary practice is ready.
          </p>
          <button type="button" className="button button-primary" onClick={onPractice}>
            Go to practice
          </button>
        </section>
      </>
    );

  const earned = round.reduce((sum, mark) => sum + mark.result.score, 0);
  const correct = round.filter((mark) => mark.result.verdict === "correct").length;
  const close = round.filter((mark) => mark.result.verdict === "close").length;

  return (
    <>
      <header className="page-heading">
        <div>
          <h1>Exam drills</h1>
          <p>
            Language elements first. An accent or a small spelling slip is
            flagged, and missed items come back for another try.
          </p>
        </div>
      </header>
      <div className="drill-filters">
        {skills.length > 1 && (
          <div className="segmented" role="group" aria-label="Exam skill">
            {skills.map((name) => (
              <button
                type="button"
                key={name}
                className={skill === name ? "selected" : ""}
                aria-pressed={skill === name}
                onClick={() => {
                  setSkill(name);
                  setPart(null);
                }}
              >
                {skillLabel[name]}
              </button>
            ))}
          </div>
        )}
        <div className="segmented" role="group" aria-label="Part">
          <button
            type="button"
            className={part === null ? "selected" : ""}
            aria-pressed={part === null}
            onClick={() => setPart(null)}
          >
            All
            <span>
              {
                items.filter(
                  (item) =>
                    item.skill === skill &&
                    (!missedOnly || missed.has(item.id)) &&
                    (!grammarPoint || item.grammarPoint === grammarPoint),
                ).length
              }
            </span>
          </button>
          {partsForSkill(skill).map((letter) => (
            <button
              type="button"
              key={letter}
              className={part === letter ? "selected" : ""}
              aria-pressed={part === letter}
              title={partBlurb(skill, letter) ?? undefined}
              onClick={() => setPart(letter)}
            >
              {letter}
              <span>
                {
                  items.filter(
                    (item) =>
                      item.skill === skill &&
                      item.part === letter &&
                      (!missedOnly || missed.has(item.id)) &&
                      (!grammarPoint || item.grammarPoint === grammarPoint),
                  ).length
                }
              </span>
            </button>
          ))}
        </div>
        <div className="drill-filter-row">
          {points.length > 0 && (
            <span className="select-wrap">
              <select
                id="drill-grammar"
                aria-label="Grammar point"
                value={grammarPoint ?? ""}
                onChange={(event) => setGrammarPoint(event.target.value || null)}
              >
                <option value="">All grammar points</option>
                {points.map((name) => (
                  <option value={name} key={name}>
                    {name}
                  </option>
                ))}
              </select>
              <ChevronDown size={17} strokeWidth={1.8} aria-hidden="true" />
            </span>
          )}
          <button
            type="button"
            className={`button button-secondary ${missedOnly ? "selected" : ""}`}
            aria-pressed={missedOnly}
            onClick={() => setMissedOnly((value) => !value)}
          >
            Missed
            <span className="drill-count">{missedInSkill}</span>
          </button>
        </div>
        <p className="quiet">
          {part
            ? `${skillLabel[skill]}, part ${part}. ${partBlurb(skill, part) ?? ""}`
            : `${skillLabel[skill]}. Choose a part or a grammar point.`}
        </p>
      </div>
      {phase === "summary" ? (
        <section className="panel drill-card session-summary" aria-live="polite">
          <h2>Round finished</h2>
          <p>
            {correct} correct
            {close ? `, ${close} almost` : ""}, {round.length - correct - close}{" "}
            missed. {formatPoints(earned)} points on this round.
          </p>
          <div className="button-row">
            {round.some((mark) => mark.result.missed) && (
              <button type="button" className="button button-primary" onClick={retryMissed}>
                Retry missed
              </button>
            )}
            <button type="button" className="button button-secondary" onClick={again}>
              Start again
            </button>
          </div>
        </section>
      ) : !current ? (
        <section className="empty panel">
          <h2>{missedOnly ? "Nothing missed here" : "Nothing in this filter"}</h2>
          <p>
            {missedOnly
              ? "No missed items in this part. Try another part, or turn missed off."
              : "No items match this part and grammar point."}
          </p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setPart(null);
              setGrammarPoint(null);
              setMissedOnly(false);
              setSkill("language");
            }}
          >
            Show language elements
          </button>
        </section>
      ) : (
        <article className="panel drill-card">
          <p className="drill-meta">
            {skillLabel[current.skill]} · Part {current.part} ·{" "}
            {formatPoints(current.points)} {current.points === 1 ? "point" : "points"}
            {current.grammarPoint ? ` · ${current.grammarPoint}` : ""}
            {current.topic ? ` · ${current.topic}` : ""}
            {queue.length > 1 ? ` · ${index + 1} of ${queue.length}` : ""}
          </p>
          <h2 ref={title} tabIndex={-1} lang="ro">
            {current.payload.instruction}
          </h2>
          {current.payload.passage && (
            <div className="drill-passage" lang="ro">
              {current.payload.passage}
            </div>
          )}
          <Prompt item={current} />
          {phase === "feedback" && result ? (
            <div className={feedbackClass(result)} role="status">
              <h3>
                {result.verdict === "correct" && (
                  <span className="result-mark" aria-hidden="true">
                    <Check size={16} strokeWidth={2.4} />
                  </span>
                )}
                {heading(result)}
              </h3>
              <p className="submitted-answer">
                Your answer: <strong lang="ro">{answer.trim()}</strong>
              </p>
              {result.verdict === "close" && result.match && (
                <p className="slip-compare" lang="ro">
                  <span>{answer.trim()}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                  <span className="sr-only">
                    {result.slip === "form" ? "the form that fits" : "saved spelling"}
                  </span>
                  <span>
                    {markDifferences(answer, result.match).map((piece, pieceIndex) =>
                      piece.changed ? (
                        <mark key={pieceIndex}>{piece.text}</mark>
                      ) : (
                        <span key={pieceIndex}>{piece.text}</span>
                      ),
                    )}
                  </span>
                </p>
              )}
              {result.verdict !== "correct" && (
                <p>
                  Answer: <strong lang="ro">{reveal(current, result)}</strong>
                </p>
              )}
              {result.missed && (
                <p className="quiet">Counted as missed, so it comes back for another try.</p>
              )}
              <button type="button" className="button button-primary" onClick={nextItem}>
                {index + 1 >= queue.length ? "Finish" : "Next"}
              </button>
            </div>
          ) : (
            <form className="written-answer" onSubmit={(event) => void submit(event)}>
              {isChoice(current) ? (
                <div className="drill-choices" role="group" aria-label="Choices">
                  {choices(current).map((choice) => (
                    <button
                      type="button"
                      key={choice.letter}
                      className={`button button-secondary drill-choice ${answer === choice.letter ? "selected" : ""}`}
                      aria-pressed={answer === choice.letter}
                      disabled={phase === "checking"}
                      onClick={() => setAnswer(choice.letter)}
                    >
                      <span className="drill-letter">{choice.letter}</span>
                      <span lang="ro">{choice.text}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  {current.itemType === "word_bank" && (
                    <div className="drill-bank" role="group" aria-label="Word bank">
                      {current.payload.bank.map((word) => (
                        <button
                          type="button"
                          key={word}
                          className={`button button-secondary ${answer === word ? "selected" : ""}`}
                          lang="ro"
                          aria-pressed={answer === word}
                          disabled={phase === "checking"}
                          onClick={() => setAnswer(word)}
                        >
                          {word}
                        </button>
                      ))}
                    </div>
                  )}
                  <label htmlFor="drill-answer">Your answer</label>
                  <input
                    id="drill-answer"
                    ref={input}
                    autoFocus
                    lang="ro"
                    value={answer}
                    maxLength={200}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    disabled={phase === "checking"}
                    onChange={(event) => setAnswer(event.target.value)}
                  />
                  <div className="accent-keys" role="group" aria-label="Romanian letters">
                    {accentLetters.map((letter) => (
                      <button
                        key={letter}
                        type="button"
                        lang="ro"
                        aria-label={`Insert ${letter}`}
                        disabled={phase === "checking"}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insert(letter)}
                      >
                        {letter}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {error && (
                <p className="retry-message" role="status">
                  {error}
                </p>
              )}
              <div className="written-answer-actions">
                <button
                  className="button button-primary"
                  disabled={phase === "checking" || !answer.trim()}
                >
                  {phase === "checking" ? "Checking…" : "Check"}
                </button>
              </div>
            </form>
          )}
        </article>
      )}
    </>
  );
}

function Prompt({ item }: { item: PublicExamItem }) {
  if (item.itemType === "tf")
    return (
      <p className="drill-prompt" lang="ro">
        {item.payload.statement}
      </p>
    );
  if (item.itemType === "mc") return <GapText text={item.payload.stem} />;
  if (item.itemType === "segment_insert")
    return (
      <p className="quiet">
        Gap ({item.payload.gap}). Write the letter of the fragment that fits.
      </p>
    );
  const given =
    item.itemType === "bracket_form"
      ? item.payload.bracket
      : item.itemType === "word_formation"
        ? item.payload.base
        : null;
  return (
    <>
      {given && (
        <p className="drill-given">
          Given word: <strong lang="ro">{given}</strong>
        </p>
      )}
      <GapText text={item.payload.text} />
    </>
  );
}

function GapText({ text }: { text: string }) {
  const parts = text.split("___");
  if (parts.length === 1)
    return (
      <p className="drill-prompt" lang="ro">
        {text}
      </p>
    );
  return (
    <p className="drill-prompt" lang="ro">
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 && (
            <span className="drill-blank">
              <span className="sr-only">blank</span>
            </span>
          )}
        </Fragment>
      ))}
    </p>
  );
}

function isChoice(item: PublicExamItem): boolean {
  return (
    item.itemType === "tf" ||
    item.itemType === "mc" ||
    item.itemType === "segment_insert"
  );
}

function choices(item: PublicExamItem): { letter: string; text: string }[] {
  if (item.itemType === "tf")
    return [
      { letter: "A", text: "adevărat" },
      { letter: "F", text: "fals" },
    ];
  if (item.itemType === "mc") return item.payload.options;
  if (item.itemType === "segment_insert") return item.payload.segments;
  return [];
}

function reveal(item: PublicExamItem, result: ExamCheck): string {
  if (item.itemType === "tf")
    return result.expected === "A" ? "A · adevărat" : "F · fals";
  if (item.itemType === "mc") {
    const option = item.payload.options.find((choice) => choice.letter === result.expected);
    return option ? `${option.letter}. ${option.text}` : result.expected;
  }
  if (item.itemType === "segment_insert") {
    const option = item.payload.segments.find((choice) => choice.letter === result.expected);
    return option ? `${option.letter}. ${option.text}` : result.expected;
  }
  return result.expected;
}

function heading(result: ExamCheck): string {
  if (result.verdict === "correct") return "Correct";
  if (result.verdict === "close") {
    if (result.slip === "accents") return "Almost. Check the accents.";
    if (result.slip === "form") return "Almost. Check the form.";
    return "Almost. Check the spelling.";
  }
  return "Not quite";
}

function feedbackClass(result: ExamCheck): string {
  const tone =
    result.verdict === "correct"
      ? "practice-correct"
      : result.verdict === "close"
        ? "practice-almost"
        : "practice-retry";
  return `answer-reveal practice-feedback ${tone}`;
}
