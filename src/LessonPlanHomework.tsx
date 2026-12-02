import {
  Fragment,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowDown, ChevronDown } from "lucide-react";
import { ApiError, request } from "./api";
import { hebrewText } from "./hebrew";
import {
  classifyHomeworkItem,
  displayAnswer,
  fillSeparator,
  initialAnswer,
  markedCorrect,
  type HomeworkInputShape,
} from "./homework-input";
import {
  cardAnswer,
  cardChange,
  emptySheet,
  hasUnsavedChange,
  sheetReducer,
  unsavedEntries,
  type CardChange,
  type HomeworkSheet,
} from "./homework-sheet";
import {
  homeworkAttemptBatchWriteSchema,
  homeworkAttemptsSchema,
  homeworkAttemptWriteSchema,
  homeworkCatalogSchema,
  homeworkItemLang,
  homeworkResults,
  plansForLesson,
  type CatalogItem,
  type CatalogPlan,
  type HomeworkAttempt,
  type HomeworkItemStyle,
  type HomeworkResult,
  type MatchableLesson,
} from "./lesson-homework";

/**
 * Homework from the teacher's lesson-plan notebook: under an opened lesson
 * that a plan matches, and in an index on the Lessons and Homework views. The
 * plan text is read-only. Each item is a card Snir answers in the shape it
 * asks for, and the teacher reads those answers. Each view's mount makes one
 * catalog and one answers request; saving sends one request for any number
 * of cards.
 */

type ItemId = CatalogItem["id"];
/** A catalog item and how Snir answers it, read once per catalog load. */
type PlanItem = CatalogItem & { shape: HomeworkInputShape };
type Plan = Omit<CatalogPlan, "items"> & { items: PlanItem[] };

type CatalogLoad =
  | { kind: "loading" }
  | { kind: "error"; signedOut: boolean }
  | { kind: "ready"; plans: Plan[] };

type SaveOutcome =
  | { kind: "nothing" }
  | { kind: "saved"; attempts: HomeworkAttempt[] }
  | { kind: "failed"; message: string };

export type LessonPlans = {
  load: CatalogLoad;
  retry: () => void;
  /** Scrolls to the index and moves focus to its heading. */
  browse: () => void;
  heading: RefObject<HTMLHeadingElement | null>;
  /** Snir answers; the teacher reads Snir's answers. */
  role: "student" | "teacher";
  sheet: HomeworkSheet;
  answersFailed: boolean;
  edit: (itemId: ItemId, answer: string) => void;
  /** Shows why a card's answer was not sent, until its next edit. */
  refuse: (itemId: ItemId, message: string) => void;
  /** Sends every unsaved answer among `items` in one request. */
  save: (items: readonly PlanItem[]) => Promise<SaveOutcome>;
  /**
   * Counts Snir's latest answer to the item as correct. It saves the item, so
   * no Check of it goes out until the mark lands.
   */
  markCorrect: (itemId: ItemId) => Promise<SaveOutcome>;
};

const withShapes = (plans: CatalogPlan[]): Plan[] =>
  plans.map((plan) => ({
    ...plan,
    items: plan.items.map((item) => ({
      ...item,
      shape: classifyHomeworkItem(item),
    })),
  }));

export function useLessonPlans(role: LessonPlans["role"]): LessonPlans {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<CatalogLoad>({ kind: "loading" });
  const [sheet, dispatch] = useReducer(sheetReducer, emptySheet);
  const [answersFailed, setAnswersFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    request(
      "/api/lesson-homework",
      homeworkCatalogSchema,
      undefined,
      "GET",
      controller.signal,
    )
      .then(({ plans }) => {
        if (!controller.signal.aborted)
          setLoad({ kind: "ready", plans: withShapes(plans) });
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({
          kind: "error",
          signedOut: failure instanceof ApiError && failure.status === 401,
        });
      });
    request(
      "/api/lesson-homework/attempts",
      homeworkAttemptsSchema,
      undefined,
      "GET",
      controller.signal,
    )
      .then(({ attempts }) => {
        if (controller.signal.aborted) return;
        dispatch({ type: "loaded", attempts });
        setAnswersFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswersFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);
  const unsaved =
    load.kind === "ready" &&
    load.plans.some((plan) => hasUnsavedChange(sheet, plan.items));
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  return {
    load,
    role,
    sheet,
    answersFailed,
    edit(itemId, answer) {
      dispatch({ type: "edited", itemId, answer });
    },
    refuse(itemId, message) {
      dispatch({ type: "failed", itemIds: [itemId], message });
    },
    async save(items) {
      const entries = unsavedEntries(sheet, items);
      if (entries.length === 0) return { kind: "nothing" };
      dispatch({ type: "saving", entries });
      const failed = (message: string): SaveOutcome => {
        dispatch({
          type: "failed",
          itemIds: entries.map((entry) => entry.itemId),
          message,
        });
        return { kind: "failed", message };
      };
      try {
        const write = await request(
          "/api/lesson-homework/attempts/batch",
          homeworkAttemptBatchWriteSchema,
          { attempts: entries },
        );
        if (write.status !== "recorded")
          return failed("Only Snir’s answers are saved.");
        dispatch({ type: "saved", attempts: write.attempts });
        return { kind: "saved", attempts: write.attempts };
      } catch (failure) {
        return failed(
          failure instanceof ApiError && failure.status === 401
            ? "Sign in again to save your answers."
            : entries.length === 1
              ? "Your answer was not saved, but your text is kept. Try again."
              : "Your answers were not saved, but your text is kept. Try again.",
        );
      }
    },
    async markCorrect(itemId) {
      const answer = sheet.answers.get(itemId)?.answer ?? "";
      dispatch({ type: "saving", entries: [{ itemId, answer }] });
      const failed = (message: string): SaveOutcome => {
        dispatch({ type: "failed", itemIds: [itemId], message });
        return { kind: "failed", message };
      };
      try {
        const write = await request(
          "/api/lesson-homework/attempts/mark-correct",
          homeworkAttemptWriteSchema,
          { itemId },
        );
        if (write.status !== "recorded")
          return failed("Only Snir’s answers are saved.");
        dispatch({ type: "saved", attempts: [write.attempt] });
        return { kind: "saved", attempts: [write.attempt] };
      } catch (failure) {
        return failed(
          failure instanceof ApiError && failure.status === 401
            ? "Sign in again to mark your answer."
            : "Your answer was not marked correct. Try again.",
        );
      }
    },
    retry() {
      setLoad({ kind: "loading" });
      setAttempt((value) => value + 1);
    },
    browse() {
      heading.current?.scrollIntoView({ block: "start" });
      heading.current?.focus({ preventScroll: true });
    },
    heading,
  };
}

/** The plan homework block inside an opened lesson. */
export function LessonPlanHomework({
  lesson,
  plans,
}: {
  lesson: MatchableLesson;
  plans: LessonPlans;
}) {
  const id = useId();
  const { load } = plans;
  const matched =
    load.kind === "ready" ? plansForLesson(lesson, load.plans) : [];
  return (
    <section className="lesson-plan-homework" aria-labelledby={id}>
      <h4 id={id}>Homework from the lesson plan</h4>
      {matched.length > 0 ? (
        matched.map((plan) => (
          <div className="lesson-plan" key={plan.planKey}>
            <p className="quiet lesson-plan-source">
              <PlanTitle title={plan.title} /> · Read-only
            </p>
            <PlanItems items={plan.items} labelLevel="h5" plans={plans} />
          </div>
        ))
      ) : load.kind === "ready" ? (
        load.plans.length === 0 ? (
          <CatalogState message="No lesson plan homework has been added yet." />
        ) : (
          <CatalogState message="No lesson plan matches this lesson.">
            <button
              className="text-link lesson-plan-action"
              onClick={plans.browse}
            >
              Browse lesson plans
              <ArrowDown size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </CatalogState>
        )
      ) : (
        <PendingState
          load={load}
          retry={plans.retry}
          copy={{
            loading: "Loading the lesson plan…",
            failed: "The lesson plan could not load.",
            signedOut: "Sign in again to see the lesson plan.",
          }}
        />
      )}
    </section>
  );
}

/** Every plan with homework, on the Lessons and Homework views. One opens at a time. */
export function LessonPlanIndex({ plans }: { plans: LessonPlans }) {
  const id = useId();
  const [opened, setOpened] = useState<CatalogPlan["planKey"] | null>(null);
  const { load } = plans;
  return (
    <section className="lesson-plans" aria-labelledby={id}>
      <h2
        className="lesson-group-title"
        id={id}
        ref={plans.heading}
        tabIndex={-1}
      >
        Lesson plans with homework
        {load.kind === "ready" && load.plans.length > 0 && (
          <span className="lesson-group-count">{load.plans.length}</span>
        )}
      </h2>
      {load.kind !== "ready" ? (
        <PendingState
          load={load}
          retry={plans.retry}
          copy={{
            loading: "Loading lesson plans…",
            failed: "The lesson plans could not load.",
            signedOut: "Sign in again to see the lesson plans.",
          }}
        />
      ) : load.plans.length === 0 ? (
        <CatalogState message="No lesson plans list homework yet." />
      ) : (
        load.plans.map((plan) => {
          const open = opened === plan.planKey;
          return (
            <div
              className={`assignment lesson-plan-entry ${open ? "assignment-open" : ""}`}
              key={plan.planKey}
            >
              <h3>
                <button
                  className="lesson-plan-toggle"
                  aria-expanded={open}
                  onClick={() => setOpened(open ? null : plan.planKey)}
                >
                  <span className="lesson-plan-toggle-copy">
                    <PlanTitle title={plan.title} />
                    <span className="lesson-plan-meta">
                      {plan.items.length === 1
                        ? "1 item"
                        : `${plan.items.length} items`}
                    </span>
                  </span>
                  <ChevronDown size={20} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </h3>
              {open && (
                <div className="assignment-body">
                  <PlanItems items={plan.items} labelLevel="h4" plans={plans} />
                </div>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}

/** A plan title keeps its own direction; English titles keep the page's language. */
function PlanTitle({ title }: { title: string }) {
  return (
    <bdi
      className="lesson-plan-title"
      dir="auto"
      lang={hebrewText.test(title) ? "he" : undefined}
    >
      {title}
    </bdi>
  );
}

function PendingState({
  load,
  retry,
  copy,
}: {
  load: Exclude<CatalogLoad, { kind: "ready" }>;
  retry: () => void;
  copy: { loading: string; failed: string; signedOut: string };
}) {
  if (load.kind === "loading") return <CatalogState message={copy.loading} />;
  if (load.signedOut) return <CatalogState message={copy.signedOut} />;
  return (
    <CatalogState message={copy.failed}>
      <button
        className="button button-secondary lesson-plan-action"
        onClick={retry}
      >
        Try again
      </button>
    </CatalogState>
  );
}

/**
 * One quiet line, kept in place from loading to its outcome so the change is
 * announced and nothing below it jumps.
 */
function CatalogState({
  message,
  children,
}: {
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="lesson-plan-state">
      <p className="quiet" role="status">
        {message}
      </p>
      {children}
    </div>
  );
}

type NonEmpty<T> = [T, ...T[]];
/** Consecutive items of one style, drawn as one list. */
type ItemRun = { style: HomeworkItemStyle; items: NonEmpty<PlanItem> };
/** Consecutive items under one notebook subhead (or none). */
type ItemGroup = { label: string | null; runs: NonEmpty<ItemRun> };

function groupItems(items: readonly PlanItem[]): ItemGroup[] {
  const groups: ItemGroup[] = [];
  for (const item of items) {
    const group = groups.at(-1);
    if (!group || group.label !== item.groupLabel) {
      groups.push({
        label: item.groupLabel,
        runs: [{ style: item.style, items: [item] }],
      });
      continue;
    }
    const run = group.runs[group.runs.length - 1];
    if (run.style === item.style) run.items.push(item);
    else group.runs.push({ style: item.style, items: [item] });
  }
  return groups;
}

/**
 * A plan's items in notebook order, one card each, then Snir's Save homework.
 * Lists keep the page's direction, so every number and bullet sits on the
 * same side; each text block takes its own.
 */
function PlanItems({
  items,
  labelLevel: Label,
  plans,
}: {
  items: readonly PlanItem[];
  labelLevel: "h4" | "h5";
  plans: LessonPlans;
}) {
  return (
    <div className="lesson-plan-items">
      {plans.answersFailed && (
        <p className="quiet" role="status">
          {plans.role === "student"
            ? "Your saved answers could not load."
            : "Snir’s answers could not load."}
        </p>
      )}
      {groupItems(items).map((group) => (
        <div className="lesson-plan-group" key={group.runs[0].items[0].id}>
          {group.label !== null && (
            <Label dir="auto" lang={homeworkItemLang(group.label)}>
              {group.label}
            </Label>
          )}
          {group.runs.map((run) => (
            <Run run={run} plans={plans} key={run.items[0].id} />
          ))}
        </div>
      ))}
      {plans.role === "student" && <PlanSave items={items} plans={plans} />}
    </div>
  );
}

function Run({ run, plans }: { run: ItemRun; plans: LessonPlans }) {
  const card = (item: PlanItem, marker: ReactNode) =>
    plans.role === "student" ? (
      <StudentCard item={item} marker={marker} plans={plans} />
    ) : (
      <TeacherCard item={item} marker={marker} answers={plans.sheet.answers} />
    );
  switch (run.style) {
    case "numbered":
      return (
        <ol className="lesson-plan-list">
          {run.items.map((item, index) => (
            <li key={item.id}>
              {card(
                item,
                <span className="lesson-plan-marker">{index + 1}.</span>,
              )}
            </li>
          ))}
        </ol>
      );
    case "bullet":
      return (
        <ul className="lesson-plan-list">
          {run.items.map((item) => (
            <li key={item.id}>
              {card(
                item,
                <span
                  className="lesson-plan-marker lesson-plan-bullet"
                  aria-hidden="true"
                />,
              )}
            </li>
          ))}
        </ul>
      );
    case "plain":
      return (
        <div className="lesson-plan-list">
          {run.items.map((item) => (
            <Fragment key={item.id}>{card(item, null)}</Fragment>
          ))}
        </div>
      );
    case "table":
      return (
        <ul className="lesson-plan-list">
          {run.items.map((item) => (
            <li key={item.id}>{card(item, null)}</li>
          ))}
        </ul>
      );
    default: {
      const unhandled: never = run.style;
      return unhandled;
    }
  }
}

type CardProps = { item: PlanItem; marker: ReactNode };

function ItemText({ item, id }: { item: PlanItem; id: string }) {
  return (
    <span
      className="lesson-plan-text"
      id={id}
      dir="auto"
      lang={homeworkItemLang(item.body)}
    >
      {item.body}
    </span>
  );
}

/** The item's text and Snir's latest answer, read-only. */
function TeacherCard({
  item,
  marker,
  answers,
}: CardProps & { answers: HomeworkSheet["answers"] }) {
  const textId = useId();
  const latest = answers.get(item.id);
  return (
    <div className="lesson-plan-item">
      {marker}
      <div className="lesson-plan-item-body">
        <ItemText item={item} id={textId} />
        {latest && (
          <div className="lesson-plan-answer">
            <AnswerResult
              attempt={latest}
              shape={item.shape}
              owner="Snir’s answer:"
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** A field's language: its own text's, or the item's while it has no letters. */
const fieldLang = (value: string, body: string) =>
  homeworkItemLang(/\p{L}/u.test(value) ? value : body);

/** Typed or pasted text with the separator and the marker, which no key types, as spaces. */
const typed = (value: string) =>
  value.replaceAll(fillSeparator, " ").replaceAll(markedCorrect, " ");

/**
 * The item as Snir answers it: blanks inside its text, a given sentence to
 * change, or free text. A fill answer saved as plain text before the blanks
 * existed stays in a text field, so nothing is lost.
 */
function StudentCard({
  item,
  marker,
  plans,
}: CardProps & { plans: LessonPlans }) {
  const textId = useId();
  const [announcement, setAnnouncement] = useState("");
  const { sheet, edit } = plans;
  const { shape } = item;
  const answer = cardAnswer(sheet, item);
  const change = cardChange(sheet, item);
  const save = sheet.saves.get(item.id);
  const latest = sheet.answers.get(item.id);
  const split = answer.split(fillSeparator);
  const values =
    shape.kind === "fill" && split.length === shape.blankCount ? split : null;
  const shownCorrect =
    (latest?.result === "correct" || latest?.result === "marked") &&
    change.kind === "unchanged";
  const markable =
    (latest?.result === "almost" || latest?.result === "wrong") &&
    change.kind === "unchanged";
  const check = useRef<HTMLButtonElement>(null);
  const setAnswer = (next: string) => edit(item.id, next);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (change.kind === "saving") return;
    if (change.kind !== "unsaved") {
      const message = refusal(shape, change);
      plans.refuse(item.id, message);
      setAnnouncement(message);
      return;
    }
    tell(await plans.save([item]));
  }
  async function markCorrect() {
    const outcome = await plans.markCorrect(item.id);
    if (outcome.kind === "saved") check.current?.focus();
    tell(outcome);
  }
  function tell(outcome: SaveOutcome) {
    const saved =
      outcome.kind === "saved"
        ? outcome.attempts.find((attempt) => attempt.itemId === item.id)
        : undefined;
    setAnnouncement(
      saved
        ? announce(saved)
        : outcome.kind === "failed"
          ? outcome.message
          : "",
    );
  }
  return (
    <form
      className={`lesson-plan-item ${shownCorrect ? "lesson-plan-correct" : ""}`}
      onSubmit={submit}
      noValidate
    >
      {marker}
      <div className="lesson-plan-item-body">
        {shape.kind === "fill" && values ? (
          <p
            className="lesson-plan-text lesson-plan-fill"
            id={textId}
            dir="auto"
            lang={homeworkItemLang(item.body)}
          >
            {shape.parts.map((part, at) =>
              "text" in part ? (
                <Fragment key={at}>{part.text}</Fragment>
              ) : (
                <input
                  key={at}
                  className="lesson-plan-blank"
                  aria-label={`Blank ${part.blank + 1} of ${shape.blankCount}`}
                  aria-describedby={textId}
                  dir="auto"
                  lang={fieldLang(values[part.blank] ?? "", item.body)}
                  value={values[part.blank] ?? ""}
                  onChange={(event) =>
                    setAnswer(
                      values
                        .map((value, blank) =>
                          blank === part.blank
                            ? typed(event.target.value)
                            : value,
                        )
                        .join(fillSeparator),
                    )
                  }
                  maxLength={100}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
              ),
            )}
          </p>
        ) : (
          <>
            <ItemText item={item} id={textId} />
            <label className="lesson-plan-field">
              {shape.kind === "change"
                ? "Your changed sentence"
                : "Your answer"}
              <textarea
                className={shape.kind === "free" ? "lesson-plan-free" : ""}
                aria-describedby={textId}
                dir="auto"
                lang={fieldLang(answer, item.body)}
                value={displayAnswer(shape, answer)}
                onChange={(event) => setAnswer(typed(event.target.value))}
                rows={shape.kind === "free" ? 2 : 1}
                maxLength={500}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          </>
        )}
        <div className="lesson-plan-actions">
          <button
            className="button button-secondary"
            ref={check}
            type="submit"
            aria-describedby={textId}
            aria-disabled={change.kind === "saving"}
          >
            {item.hasKey ? "Check" : "Save"}
          </button>
          {shape.kind === "change" && (
            <button
              className="text-link lesson-plan-action"
              type="button"
              onClick={() => setAnswer(shape.given)}
            >
              Reset to the original
            </button>
          )}
          {shape.kind === "fill" && !values && (
            <button
              className="text-link lesson-plan-action"
              type="button"
              onClick={() => setAnswer(initialAnswer(shape))}
            >
              Fill in the blanks instead
            </button>
          )}
          {save?.kind === "failed" ? (
            <span className="form-error lesson-plan-note">{save.message}</span>
          ) : change.kind === "saving" ? (
            <span className="quiet lesson-plan-note">Saving…</span>
          ) : (
            change.kind === "unsaved" && (
              <span className="quiet lesson-plan-note">Not saved yet</span>
            )
          )}
        </div>
        {latest && (
          <div className="lesson-plan-answer">
            <AnswerResult attempt={latest} shape={shape} owner="Your answer:" />
            {latest.result === "almost" && (
              <p className="quiet lesson-plan-result">
                Close. Check the spelling or form against the book answer.
              </p>
            )}
            {markable && (
              <button
                className="text-link lesson-plan-action"
                type="button"
                onClick={markCorrect}
              >
                Mark as correct
              </button>
            )}
          </div>
        )}
        <span className="sr-only" aria-live="polite">
          {announcement}
        </span>
      </div>
    </form>
  );
}

/** Why a card's Save sent nothing. */
function refusal(
  shape: HomeworkInputShape,
  change: Exclude<CardChange, { kind: "saving" | "unsaved" }>,
): string {
  if (change.kind === "unchanged" && change.saved)
    return "This answer is already saved.";
  if (change.kind === "refused" && change.tooLong)
    return "This answer is too long to save.";
  switch (shape.kind) {
    case "fill":
      return "Fill in a blank first.";
    case "change":
      return change.kind === "unchanged"
        ? "Change the sentence first."
        : "Type an answer first.";
    case "free":
      return "Type an answer first.";
  }
}

const answerCount = (count: number) =>
  count === 1 ? "1 answer" : `${count} answers`;

/** "Saved 4 answers: 1 correct, 1 almost, 2 unchecked." */
function savedSummary(attempts: readonly HomeworkAttempt[]): string {
  const results = homeworkResults.flatMap((result) => {
    const count = attempts.filter(
      (attempt) => attempt.result === result,
    ).length;
    return count > 0
      ? [`${count} ${resultLabels[result].label.toLowerCase()}`]
      : [];
  });
  return `Saved ${answerCount(attempts.length)}: ${results.join(", ")}.`;
}

/**
 * Saves every changed card of a plan at once. Focus stays on the button. The
 * summary goes once a card it counts is saved again.
 */
function PlanSave({
  items,
  plans,
}: {
  items: readonly PlanItem[];
  plans: LessonPlans;
}) {
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
  const { sheet } = plans;
  const saving = items.filter(
    (item) => sheet.saves.get(item.id)?.kind === "saving",
  ).length;
  const unsaved = unsavedEntries(sheet, items).length;
  const failed = saving === 0 && outcome?.kind === "failed" && unsaved > 0;
  const status =
    saving > 0
      ? `Saving ${answerCount(saving)}…`
      : failed
        ? outcome.message
        : unsaved > 0
          ? `${answerCount(unsaved)} not saved yet.`
          : outcome?.kind === "saved" &&
              outcome.attempts.every(
                (attempt) => sheet.answers.get(attempt.itemId) === attempt,
              )
            ? savedSummary(outcome.attempts)
            : outcome?.kind === "nothing"
              ? "Nothing new to save."
              : "";
  return (
    <div className="lesson-plan-save">
      <button
        className="button button-primary"
        type="button"
        onClick={async () => setOutcome(await plans.save(items))}
      >
        Save homework
      </button>
      <p className={failed ? "form-error" : "quiet"} role="status">
        {status}
      </p>
    </div>
  );
}

const resultLabels: Record<HomeworkResult, { label: string; tone: string }> = {
  correct: { label: "Correct", tone: "status-green" },
  marked: { label: "Marked correct", tone: "status-green" },
  almost: { label: "Almost", tone: "status-yellow" },
  wrong: { label: "Not correct", tone: "" },
  unchecked: { label: "Unchecked", tone: "" },
};

/** `text` ending in one full stop, or in its own end punctuation. */
const sentence = (text: string) => (/[.!?…]$/u.test(text) ? text : `${text}.`);

/** What a screen reader hears after Snir saves one card. */
function announce(attempt: HomeworkAttempt): string {
  if (attempt.result === "unchecked") return "Saved, no book answer.";
  const said = `${resultLabels[attempt.result].label}.`;
  return attempt.result === "correct" || attempt.result === "marked"
    ? said
    : `${said} The book has: ${sentence(attempt.accepted.join("; "))}`;
}

const bookLabel = (accepted: readonly string[]) =>
  accepted.length === 1 ? "Book answer:" : "Book answers:";

/** A saved answer, its result, and for a checked answer the book's answers. */
function AnswerResult({
  attempt,
  shape,
  owner,
}: {
  attempt: HomeworkAttempt;
  shape: HomeworkInputShape;
  owner: string;
}) {
  const { label, tone } = resultLabels[attempt.result];
  const answer = displayAnswer(shape, attempt.answer);
  return (
    <>
      <p className="lesson-plan-result">
        <span className={`status ${tone}`}>{label}</span>
        <span className="quiet">{owner}</span>
        <bdi dir="auto" lang={homeworkItemLang(answer)}>
          {answer}
        </bdi>
        {attempt.result === "unchecked" && (
          <span className="quiet">· No book answer</span>
        )}
      </p>
      {attempt.result !== "unchecked" && (
        <p className="lesson-plan-result">
          <span className="quiet">{bookLabel(attempt.accepted)}</span>
          {attempt.accepted.map((accepted, at) => (
            <Fragment key={at}>
              {at > 0 && (
                <span className="quiet" aria-hidden="true">
                  ·
                </span>
              )}
              <bdi dir="auto" lang={homeworkItemLang(accepted)}>
                {accepted}
              </bdi>
            </Fragment>
          ))}
        </p>
      )}
    </>
  );
}
