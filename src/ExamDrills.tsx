import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ArrowRight, Check, ChevronDown, ListChecks } from "lucide-react";
import { answerFieldProps } from "./answer-field";
import { ApiError, request } from "./api";
import {
  drillSteps,
  examCheckSchema,
  examDrillSchema,
  examSkills,
  filterExamItems,
  formatPoints,
  grammarPointsFor,
  ownInstruction,
  partBlurb,
  partsForSkill,
  skillLabel,
  type ExamCheck,
  type ExamPart,
  type ExamSkill,
  type PublicExamItem,
} from "./exam";
import { ruleCardFor, ruleText, type RuleCard } from "./grammar-rules";
import { ListeningPanel, Transcript } from "./ListeningPanel";
import {
  listeningModeBlurb,
  listeningModeLabel,
  type ListeningMode,
} from "./listening";
import { markDifferences } from "./practice";
import { useRomanianVoice } from "./romanian-voice";

const accentLetters = ["ă", "â", "î", "ș", "ț"];
const listeningModes: ListeningMode[] = ["study", "exam"];

type RoundMark = { id: string; result: ExamCheck };

export function ExamDrills({ onPractice }: { onPractice: () => void }) {
  const [loadId, setLoadId] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [message, setMessage] = useState("");
  const [items, setItems] = useState<PublicExamItem[]>([]);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [skill, setSkill] = useState<ExamSkill>("language");
  const [part, setPart] = useState<ExamPart | null>(null);
  const [grammarPoint, setGrammarPoint] = useState<string | null>(null);
  const [missedOnly, setMissedOnly] = useState(false);
  const [mode, setMode] = useState<ListeningMode>("study");
  const [queue, setQueue] = useState<PublicExamItem[]>([]);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<
    "answer" | "checking" | "feedback" | "summary"
  >("answer");
  // Maps, because an item id such as "constructor" is also an Object key.
  const [answers, setAnswers] = useState(() => new Map<string, string>());
  const [results, setResults] = useState(() => new Map<string, ExamCheck>());
  const [error, setError] = useState("");
  const [round, setRound] = useState<RoundMark[]>([]);
  // A new attempt remounts the listening panel, so its recording can play again.
  const [attempt, setAttempt] = useState(0);
  const voice = useRomanianVoice();
  const started = useRef(Date.now());
  const roundToken = useRef(0);
  const stepOnScreen = useRef<string | undefined>(undefined);
  // The attempt each item has in flight. A restart can leave one running.
  const sending = useRef(new Map<string, Promise<unknown>>());
  const fields = useRef(new Map<string, HTMLInputElement>());
  const lastField = useRef<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setStatus("loading");
    request(
      "/api/exam/drills",
      examDrillSchema,
      undefined,
      "GET",
      controller.signal,
    )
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
    if (status !== "ready" || items.some((item) => item.skill === skill))
      return;
    const next = examSkills.find((name) =>
      items.some((item) => item.skill === name),
    );
    if (next) setSkill(next);
  }, [items, skill, status]);

  const points = grammarPointsFor(items, skill, part);
  useEffect(() => {
    if (grammarPoint && !points.includes(grammarPoint)) setGrammarPoint(null);
  }, [grammarPoint, points]);

  // The queue is fixed when the filters change. A new attempt updates the
  // missed list without reshuffling the step already on screen. Switching the
  // listening mode starts over, so exam rules cannot be dodged mid-recording.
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
    restart();
    // missedIds is read when a filter changes, not when an attempt lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, skill, part, grammarPoint, missedOnly, mode]);

  const steps = useMemo(() => drillSteps(queue), [queue]);
  const step = steps[index];
  stepOnScreen.current = step?.key;
  useEffect(() => {
    started.current = Date.now();
    lastField.current = null;
  }, [step?.key]);
  useEffect(() => {
    if (phase === "answer" || phase === "feedback") title.current?.focus();
  }, [step?.key, phase]);

  const skills = useMemo(
    () =>
      examSkills.filter((name) => items.some((item) => item.skill === name)),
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

  const answerOf = (id: string) => (answers.get(id) ?? "").trim();
  const complete = step?.items.every((item) => answerOf(item.id)) ?? false;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!step || phase !== "answer" || !complete) return;
    setPhase("checking");
    setError("");
    const seconds = Math.min(
      7200,
      Math.max(0, Math.round((Date.now() - started.current) / 1000)),
    );
    const stamp = { token: roundToken.current, stepKey: step.key };
    const stillThisRound = () =>
      stamp.token === roundToken.current &&
      stamp.stepKey === stepOnScreen.current;
    // Grades kept from a partly failed Check are not sent again. An item's
    // attempt waits for the one a restart left in flight, so the server stores
    // them in order and its latest attempt is the grade shown here.
    const settled = await Promise.allSettled(
      step.items
        .filter((item) => !results.has(item.id))
        .map(async (item): Promise<RoundMark> => {
          const answer = answerOf(item.id);
          const send = (sending.current.get(item.id) ?? Promise.resolve())
            .catch(() => undefined)
            .then(() =>
              request("/api/exam/attempts", examCheckSchema, {
                itemId: item.id,
                answer,
                seconds,
              }),
            );
          sending.current.set(item.id, send);
          const graded = await send.finally(() => {
            if (sending.current.get(item.id) === send)
              sending.current.delete(item.id);
          });
          setMissedIds((ids) =>
            graded.missed
              ? ids.includes(item.id)
                ? ids
                : [...ids, item.id]
              : ids.filter((id) => id !== item.id),
          );
          return { id: item.id, result: graded };
        }),
    );
    if (!stillThisRound()) return;
    const graded = new Map(results);
    for (const outcome of settled)
      if (outcome.status === "fulfilled")
        graded.set(outcome.value.id, outcome.value.result);
    setResults(graded);
    const failure = settled.find(
      (outcome): outcome is PromiseRejectedResult =>
        outcome.status === "rejected",
    );
    if (failure) {
      setPhase("answer");
      setError(
        failure.reason instanceof ApiError
          ? failure.reason.message
          : "Check your connection and try again.",
      );
      return;
    }
    setRound((list) => [
      ...list,
      ...step.items.flatMap((item) => {
        const result = graded.get(item.id);
        return result ? [{ id: item.id, result }] : [];
      }),
    ]);
    setPhase("feedback");
  }

  /** A changed answer drops any grade kept for it, so it is checked again. */
  function setAnswer(id: string, value: string) {
    const changed = answerOf(id) !== value.trim();
    setAnswers((current) => new Map(current).set(id, value));
    if (!changed) return;
    setResults((current) => {
      if (!current.has(id)) return current;
      const rest = new Map(current);
      rest.delete(id);
      return rest;
    });
  }

  function insert(letter: string) {
    const typed = step?.items.filter((item) => !isChoice(item)) ?? [];
    const id =
      typed.find((item) => item.id === lastField.current)?.id ?? typed[0]?.id;
    if (!id) return;
    const field = fields.current.get(id);
    const value = answers.get(id) ?? "";
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? start;
    setAnswer(id, value.slice(0, start) + letter + value.slice(end));
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + letter.length, start + letter.length);
    });
  }

  function clearStep() {
    setPhase("answer");
    setAnswers(new Map());
    setResults(new Map());
    setError("");
  }

  function restart() {
    roundToken.current += 1;
    setAttempt(roundToken.current);
    started.current = Date.now();
    setIndex(0);
    clearStep();
    setRound([]);
  }

  function nextStep() {
    if (index + 1 >= steps.length) {
      setPhase("summary");
      return;
    }
    setIndex(index + 1);
    clearStep();
  }

  function retryMissed() {
    const ids = new Set(
      round.filter((mark) => mark.result.missed).map((mark) => mark.id),
    );
    setQueue(items.filter((item) => ids.has(item.id)));
    restart();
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
            <p>
              Language elements first, then the same player for every item type.
            </p>
          </div>
        </header>
        <section className="empty panel">
          <ListChecks size={28} aria-hidden="true" />
          <h2>No drills yet</h2>
          <p>
            Language-element items show up here after they are imported. Until
            then, vocabulary practice is ready.
          </p>
          <button
            type="button"
            className="button button-primary"
            onClick={onPractice}
          >
            Go to practice
          </button>
        </section>
      </>
    );

  const earned = round.reduce((sum, mark) => sum + mark.result.score, 0);
  const correct = round.filter(
    (mark) => mark.result.verdict === "correct",
  ).length;
  const close = round.filter((mark) => mark.result.verdict === "close").length;
  const answeredIds = new Set(round.map((mark) => mark.id));
  const roundScripts =
    mode === "exam"
      ? steps.filter(
          (entry) =>
            entry.script &&
            entry.items.some((item) => answeredIds.has(item.id)),
        )
      : [];
  const listeningSteps = steps.filter((entry) => entry.script).length;
  const ruleCard = ruleCardFor(grammarPoint);

  function stepBody(): ReactNode {
    if (!step) return null;
    const [first] = step.items;
    const checking = phase === "checking";
    const typed = step.items.some((item) => !isChoice(item));
    const accentKeys = typed && (
      <div className="accent-keys" role="group" aria-label="Romanian letters">
        {accentLetters.map((letter) => (
          <button
            key={letter}
            type="button"
            lang="ro"
            aria-label={`Insert ${letter}`}
            disabled={checking}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(letter)}
          >
            {letter}
          </button>
        ))}
      </div>
    );
    const errorLine = error && (
      <p className="retry-message" role="status">
        {error}
      </p>
    );
    const checkButton = (
      <div className="written-answer-actions">
        <button
          className="button button-primary"
          disabled={checking || !complete}
        >
          {checking
            ? "Checking…"
            : step.items.length > 1
              ? "Check answers"
              : "Check"}
        </button>
      </div>
    );
    const nextButton = (
      <button
        type="button"
        className="button button-primary"
        onClick={nextStep}
      >
        {index + 1 >= steps.length ? "Finish" : "Next"}
      </button>
    );
    const fieldRef = (id: string) => (field: HTMLInputElement | null) => {
      if (field) fields.current.set(id, field);
      else fields.current.delete(id);
    };

    if (!step.script) {
      const result = results.get(first.id);
      return (
        <>
          {first.payload.passage && (
            <div className="drill-passage" lang="ro">
              {first.payload.passage}
            </div>
          )}
          <Prompt item={first} />
          {phase === "feedback" && result ? (
            <ItemFeedback
              item={first}
              answer={answerOf(first.id)}
              result={result}
              live
            >
              {nextButton}
            </ItemFeedback>
          ) : (
            <form
              className="written-answer"
              onSubmit={(event) => void submit(event)}
            >
              <AnswerControl
                item={first}
                id="drill-answer"
                label="Your answer"
                choicesLabel="Choices"
                value={answers.get(first.id) ?? ""}
                disabled={checking}
                autoFocus
                fieldRef={fieldRef(first.id)}
                onFocus={() => (lastField.current = first.id)}
                onChange={(value) => setAnswer(first.id, value)}
              />
              {accentKeys}
              {errorLine}
              {checkButton}
            </form>
          )}
        </>
      );
    }

    const feedback = phase === "feedback";
    const right = step.items.filter(
      (item) => results.get(item.id)?.verdict === "correct",
    ).length;
    const questions = (
      <ol className="drill-questions">
        {step.items.map((item, position) => {
          const number = position + 1;
          const result = results.get(item.id);
          const instruction = ownInstruction(step, item);
          return (
            <li key={item.id}>
              <span className="drill-letter" aria-hidden="true">
                {number}.
              </span>
              <div>
                <span className="sr-only">Question {number}. </span>
                {instruction && (
                  <p className="quiet" lang="ro">
                    {instruction}
                  </p>
                )}
                <Prompt item={item} />
                {feedback && result ? (
                  <ItemFeedback
                    item={item}
                    answer={answerOf(item.id)}
                    result={result}
                  />
                ) : (
                  <AnswerControl
                    item={item}
                    id={`drill-answer-${number}`}
                    label={`Answer ${number}`}
                    choicesLabel={`Choices for question ${number}`}
                    value={answers.get(item.id) ?? ""}
                    disabled={checking}
                    fieldRef={fieldRef(item.id)}
                    onFocus={() => (lastField.current = item.id)}
                    onChange={(value) => setAnswer(item.id, value)}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>
    );
    return (
      <ListeningPanel
        key={`${mode}:${attempt}:${step.key}`}
        script={step.script}
        mode={mode}
        voice={voice}
        answered={feedback}
        onStudyMode={() => setMode("study")}
        actions={
          feedback ? (
            <div className="written-answer-actions">{nextButton}</div>
          ) : null
        }
      >
        {feedback ? (
          <>
            <p className="drill-step-score" role="status">
              {right} of {step.items.length} correct.
              {step.items.some((item) => results.get(item.id)?.missed)
                ? " Missed questions come back for another try."
                : ""}
            </p>
            {questions}
          </>
        ) : (
          <form
            className="written-answer drill-step-form"
            onSubmit={(event) => void submit(event)}
          >
            {questions}
            {accentKeys}
            {errorLine}
            {!complete && step.items.length > 1 && (
              <p className="quiet">
                Answer all {step.items.length} questions to check.
              </p>
            )}
            {checkButton}
          </form>
        )}
      </ListeningPanel>
    );
  }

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
        {skill === "listening" && (
          <div className="segmented" role="group" aria-label="Listening mode">
            {listeningModes.map((name) => (
              <button
                type="button"
                key={name}
                className={mode === name ? "selected" : ""}
                aria-pressed={mode === name}
                onClick={() => setMode(name)}
              >
                {listeningModeLabel[name]}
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
                onChange={(event) =>
                  setGrammarPoint(event.target.value || null)
                }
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
        {skill === "listening" && (
          <p className="quiet">{listeningModeBlurb[mode]}</p>
        )}
      </div>
      {ruleCard && <RuleCardDetails key={grammarPoint} card={ruleCard} />}
      {phase === "summary" ? (
        <section
          className="panel drill-card session-summary"
          aria-live="polite"
        >
          <h2>Round finished</h2>
          <p>
            {correct} correct
            {close ? `, ${close} almost` : ""}, {round.length - correct - close}{" "}
            missed. {formatPoints(earned)} points on this round.
          </p>
          {roundScripts.map((entry, position) => (
            <Transcript
              key={entry.key}
              heading={`Transcript ${position + 1}`}
              script={entry.script ?? ""}
            />
          ))}
          <div className="button-row">
            {round.some((mark) => mark.result.missed) && (
              <button
                type="button"
                className="button button-primary"
                onClick={retryMissed}
              >
                Retry missed
              </button>
            )}
            <button
              type="button"
              className="button button-secondary"
              onClick={restart}
            >
              Start again
            </button>
          </div>
        </section>
      ) : !step ? (
        <section className="empty panel">
          <h2>
            {missedOnly ? "Nothing missed here" : "Nothing in this filter"}
          </h2>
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
            {stepMeta(step.items[0], step.items.length)}
            {step.script
              ? listeningSteps > 1
                ? ` · Recording ${steps.slice(0, index + 1).filter((entry) => entry.script).length} of ${listeningSteps}`
                : ""
              : steps.length > 1
                ? ` · ${index + 1} of ${steps.length}`
                : ""}
          </p>
          <h2 ref={title} tabIndex={-1} lang="ro">
            {step.items[0].payload.instruction}
          </h2>
          {stepBody()}
        </article>
      )}
    </>
  );
}

function stepMeta(item: PublicExamItem, count: number): string {
  const each = count > 1 ? " each" : "";
  return [
    skillLabel[item.skill],
    `Part ${item.part}`,
    `${formatPoints(item.points)} ${item.points === 1 ? "point" : "points"}${each}`,
    item.grammarPoint,
    item.topic,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Keyed by grammar point, so it starts closed for each new point. */
function RuleCardDetails({ card }: { card: RuleCard }) {
  return (
    <details className="rule-card">
      <summary>
        Rule card
        <ChevronDown size={17} strokeWidth={1.8} aria-hidden="true" />
      </summary>
      <dl>
        <dt>Form</dt>
        <dd className="rule-card-form" lang="ro">
          {card.form}
        </dd>
        <dt>Use</dt>
        <dd>
          <RuleText text={card.use} />
        </dd>
        <dt>Examples</dt>
        <dd>
          <ul>
            {card.examples
              .filter((example) => example !== undefined)
              .map((example) => (
                <li key={example.ro}>
                  <span lang="ro">{example.ro}</span>
                  <span className="rule-card-en">{example.en}</span>
                </li>
              ))}
          </ul>
        </dd>
        <dt>Traps</dt>
        <dd>
          <ul>
            {card.traps
              .filter((trap) => trap !== undefined)
              .map((trap) => (
                <li key={trap.wrong} className="rule-card-trap">
                  <span className="rule-card-wrong">Wrong</span>
                  <s lang="ro">{trap.wrong}</s>
                  <span className="rule-card-right">Right</span>
                  <span lang="ro">{trap.right}</span>
                  <span className="rule-card-en">
                    <RuleText text={trap.why} />
                  </span>
                </li>
              ))}
          </ul>
        </dd>
      </dl>
    </details>
  );
}

/** English with its marked Romanian runs set in `lang="ro"`. */
function RuleText({ text }: { text: string }) {
  return ruleText(text).map((part, index) =>
    part.ro ? (
      <span lang="ro" key={index}>
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
}

function AnswerControl({
  item,
  id,
  label,
  choicesLabel,
  value,
  disabled,
  autoFocus = false,
  fieldRef,
  onFocus,
  onChange,
}: {
  item: PublicExamItem;
  id: string;
  label: string;
  choicesLabel: string;
  value: string;
  disabled: boolean;
  autoFocus?: boolean;
  fieldRef: (field: HTMLInputElement | null) => void;
  onFocus: () => void;
  onChange: (value: string) => void;
}) {
  if (isChoice(item))
    return (
      <div className="drill-choices" role="group" aria-label={choicesLabel}>
        {choices(item).map((choice) => (
          <button
            type="button"
            key={choice.letter}
            className={`button button-secondary drill-choice ${value === choice.letter ? "selected" : ""}`}
            aria-pressed={value === choice.letter}
            disabled={disabled}
            onClick={() => onChange(choice.letter)}
          >
            <span className="drill-letter">{choice.letter}</span>
            <span lang="ro">{choice.text}</span>
          </button>
        ))}
      </div>
    );
  return (
    <>
      {item.itemType === "word_bank" && (
        <div className="drill-bank" role="group" aria-label="Word bank">
          {item.payload.bank.map((word) => (
            <button
              type="button"
              key={word}
              className={`button button-secondary ${value === word ? "selected" : ""}`}
              lang="ro"
              aria-pressed={value === word}
              disabled={disabled}
              onClick={() => onChange(word)}
            >
              {word}
            </button>
          ))}
        </div>
      )}
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={fieldRef}
        autoFocus={autoFocus}
        value={value}
        maxLength={200}
        {...answerFieldProps({ lang: "ro", kind: "line" })}
        disabled={disabled}
        onFocus={onFocus}
        onChange={(event) => onChange(event.target.value)}
      />
    </>
  );
}

function ItemFeedback({
  item,
  answer,
  result,
  live = false,
  children,
}: {
  item: PublicExamItem;
  answer: string;
  result: ExamCheck;
  live?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={feedbackClass(result)} role={live ? "status" : undefined}>
      <h3>
        {result.verdict === "correct" && (
          <span className="result-mark" aria-hidden="true">
            <Check size={16} strokeWidth={2.4} />
          </span>
        )}
        {heading(result)}
      </h3>
      <p className="submitted-answer">
        Your answer: <strong lang="ro">{answer}</strong>
      </p>
      {result.verdict === "close" && result.match && (
        <p className="slip-compare" lang="ro">
          <span>{answer}</span>
          <ArrowRight size={15} aria-hidden="true" />
          <span className="sr-only">
            {result.slip === "form" ? "the form that fits" : "saved spelling"}
          </span>
          <span>
            {markDifferences(answer, result.match, true).map((piece, pieceIndex) =>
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
          Answer: <strong lang="ro">{reveal(item, result)}</strong>
        </p>
      )}
      {live && result.missed && (
        <p className="quiet">
          Counted as missed, so it comes back for another try.
        </p>
      )}
      {children}
    </div>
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
      {item.payload.english && (
        <p className="quiet drill-english" lang="en">
          {item.payload.english}
        </p>
      )}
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
    const option = item.payload.options.find(
      (choice) => choice.letter === result.expected,
    );
    return option ? `${option.letter}. ${option.text}` : result.expected;
  }
  if (item.itemType === "segment_insert") {
    const option = item.payload.segments.find(
      (choice) => choice.letter === result.expected,
    );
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
