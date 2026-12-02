import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowDown, ChevronDown } from "lucide-react";
import { answerFieldProps } from "./answer-field";
import { ApiError, request } from "./api";
import { hebrewText } from "./hebrew";
import { isDirty, type Draft } from "./homework-answer";
import { HomeworkExercises } from "./HomeworkExercises";
import {
  homeworkAttemptsSchema,
  homeworkAttemptWriteSchema,
  homeworkCatalogSchema,
  homeworkItemLang,
  normalizeAnswer,
  plansForLesson,
  savedAfter,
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
 * plan text is read-only; Snir answers each item, and the teacher sees those
 * answers. Each view's mount makes one catalog and one answers request.
 */

type CatalogLoad =
  | { kind: "loading" }
  | { kind: "error"; signedOut: boolean }
  | { kind: "ready"; plans: CatalogPlan[] };

type Answers = ReadonlyMap<CatalogItem["id"], HomeworkAttempt>;

function planItemCount(plan: CatalogPlan): number {
  return plan.format === "v2"
    ? plan.exercises.groups.reduce(
        (count, group) => count + group.items.length,
        0,
      )
    : plan.items.length;
}

export type LessonPlans = {
  load: CatalogLoad;
  retry: () => void;
  /** Scrolls to the index and moves focus to its heading. */
  browse: () => void;
  heading: RefObject<HTMLHeadingElement | null>;
  /** Snir answers; the teacher reads Snir's answers. */
  role: "student" | "teacher";
  /** Snir's latest answer per item. */
  answers: Answers;
  answersFailed: boolean;
  /** Keeps answers the server just saved or sent. Stable. */
  saved: (attempts: readonly HomeworkAttempt[]) => void;
  /** Each exercise plan's unsaved drafts, kept while its block is closed. */
  drafts: Map<
    CatalogPlan["planKey"],
    Partial<Record<CatalogItem["id"], Draft>>
  >;
};

/** `answers` with each attempt that is newer than the one it holds. */
function withNewer(
  answers: Answers,
  attempts: readonly HomeworkAttempt[],
): Answers {
  const next = new Map(answers);
  for (const attempt of attempts)
    if (savedAfter(attempt, next.get(attempt.itemId)))
      next.set(attempt.itemId, attempt);
  return next;
}

export function useLessonPlans(role: LessonPlans["role"]): LessonPlans {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<CatalogLoad>({ kind: "loading" });
  const [answers, setAnswers] = useState<Answers>(() => new Map());
  const [answersFailed, setAnswersFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const drafts = useRef<LessonPlans["drafts"]>(new Map());
  const live = useRef({ load, answers });
  live.current = { load, answers };
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const { load: currentLoad, answers: currentAnswers } = live.current;
      if (currentLoad.kind !== "ready") return;
      const dirty = [...drafts.current].some(([key, retained]) => {
        const plan = currentLoad.plans.find((entry) => entry.planKey === key);
        if (!plan || plan.format !== "v2") return false;
        return plan.exercises.groups
          .flatMap((group) => group.items)
          .some((item) => {
            const draft = retained[item.id];
            const latest = currentAnswers.get(item.id);
            return draft !== undefined && isDirty(item, draft, latest);
          });
      });
      if (dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const saved = useCallback((attempts: readonly HomeworkAttempt[]) => {
    setAnswers((current) => withNewer(current, attempts));
  }, []);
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
        if (!controller.signal.aborted) setLoad({ kind: "ready", plans });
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
        setAnswers((current) => withNewer(current, attempts));
        setAnswersFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswersFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);
  return {
    load,
    role,
    answers,
    answersFailed,
    saved,
    drafts: drafts.current,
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
            {plan.format === "v2" ? (
              <>
                <p className="quiet lesson-plan-source">
                  <PlanTitle title={plan.title} />
                </p>
                <HiddenLegacyRows plan={plan} role={plans.role} />
                <HomeworkExercises
                  plan={plan}
                  plans={plans}
                  headingLevel="h5"
                />
              </>
            ) : (
              <>
                <p className="quiet lesson-plan-source">
                  <PlanTitle title={plan.title} /> · Read-only
                </p>
                <PlanItems items={plan.items} labelLevel="h5" plans={plans} />
              </>
            )}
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
                      {planItemCount(plan) === 1
                        ? "1 item"
                        : `${planItemCount(plan)} items`}
                    </span>
                  </span>
                  <ChevronDown size={20} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </h3>
              {open && (
                <div className="assignment-body">
                  {plan.format === "v2" ? (
                    <>
                      <HiddenLegacyRows plan={plan} role={plans.role} />
                      <HomeworkExercises
                        plan={plan}
                        plans={plans}
                        headingLevel="h4"
                      />
                    </>
                  ) : (
                    <PlanItems
                      items={plan.items}
                      labelLevel="h4"
                      plans={plans}
                    />
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}

function HiddenLegacyRows({
  plan,
  role,
}: {
  plan: Extract<CatalogPlan, { format: "v2" }>;
  role: LessonPlans["role"];
}) {
  const hidden = plan.hiddenLegacyRows ?? 0;
  return role === "teacher" && hidden > 0 ? (
    <p className="quiet homework-hidden-legacy">
      {hidden} older homework row{hidden === 1 ? "" : "s"} hidden
    </p>
  ) : null;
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
type ItemRun = { style: HomeworkItemStyle; items: NonEmpty<CatalogItem> };
/** Consecutive items under one notebook subhead (or none). */
type ItemGroup = { label: string | null; runs: NonEmpty<ItemRun> };

function groupItems(items: readonly CatalogItem[]): ItemGroup[] {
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
 * A plan's items in notebook order. Lists keep the page's direction, so every
 * number and bullet sits on the same side; each text block takes its own.
 */
function PlanItems({
  items,
  labelLevel: Label,
  plans,
}: {
  items: readonly CatalogItem[];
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
    </div>
  );
}

function Run({ run, plans }: { run: ItemRun; plans: LessonPlans }) {
  switch (run.style) {
    case "numbered":
      return (
        <ol className="lesson-plan-list">
          {run.items.map((item, index) => (
            <li key={item.id}>
              <span className="lesson-plan-marker">{index + 1}.</span>
              <Item item={item} plans={plans} />
            </li>
          ))}
        </ol>
      );
    case "bullet":
      return (
        <ul className="lesson-plan-list">
          {run.items.map((item) => (
            <li key={item.id}>
              <span
                className="lesson-plan-marker lesson-plan-bullet"
                aria-hidden="true"
              />
              <Item item={item} plans={plans} />
            </li>
          ))}
        </ul>
      );
    case "plain":
      return (
        <div className="lesson-plan-plain">
          {run.items.map((item) => (
            <Item item={item} plans={plans} key={item.id} />
          ))}
        </div>
      );
    case "table":
      return (
        <ul className="lesson-plan-rows">
          {run.items.map((item) => (
            <li key={item.id}>
              <Item item={item} plans={plans} />
            </li>
          ))}
        </ul>
      );
    default: {
      const unhandled: never = run.style;
      return unhandled;
    }
  }
}

/** An item's text, then Snir's answer: a form for Snir, a line for the teacher. */
function Item({ item, plans }: { item: CatalogItem; plans: LessonPlans }) {
  const textId = useId();
  const latest = plans.answers.get(item.id);
  return (
    <div className="lesson-plan-item">
      <span
        className="lesson-plan-text"
        id={textId}
        dir="auto"
        lang={homeworkItemLang(item.body)}
      >
        {item.body}
      </span>
      {plans.role === "student" ? (
        <AnswerForm
          item={item}
          textId={textId}
          latest={latest}
          onSaved={plans.saved}
        />
      ) : (
        latest && (
          <div className="lesson-plan-answer">
            <AnswerResult attempt={latest} owner="Snir’s answer:" />
          </div>
        )
      )}
    </div>
  );
}

type Submit =
  { kind: "idle" } | { kind: "saving" } | { kind: "failed"; message: string };

const resultLabels: Record<HomeworkResult, { label: string; tone: string }> = {
  correct: { label: "Correct", tone: "status-green" },
  marked: { label: "Marked correct", tone: "status-green" },
  almost: { label: "Almost", tone: "status-yellow" },
  wrong: { label: "Not correct", tone: "status-yellow" },
  unchecked: { label: "Unchecked", tone: "" },
};

/** What a screen reader hears after Snir saves an answer. */
function announce(attempt: HomeworkAttempt): string {
  const { label } = resultLabels[attempt.result];
  if (attempt.result === "unchecked")
    return `Saved: ${attempt.answer}. ${label}, no book answer.`;
  return attempt.accepted
    ? `${label}: ${attempt.answer}. ${bookLabel(attempt.accepted)} ${attempt.accepted.join("; ")}.`
    : `${label}: ${attempt.answer}.`;
}

const bookLabel = (accepted: readonly string[]) =>
  accepted.length === 1 ? "Book answer:" : "Book answers:";

function AnswerForm({
  item,
  textId,
  latest,
  onSaved,
}: {
  item: CatalogItem;
  textId: string;
  latest: HomeworkAttempt | undefined;
  onSaved: LessonPlans["saved"];
}) {
  const labelId = useId();
  const [draft, setDraft] = useState("");
  const [submit, setSubmit] = useState<Submit>({ kind: "idle" });
  const [announcement, setAnnouncement] = useState("");
  const fail = (message: string) => {
    setSubmit({ kind: "failed", message });
    setAnnouncement(message);
  };
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submit.kind === "saving") return;
    const sent = draft;
    if (normalizeAnswer(sent) === "") return fail("Type an answer first.");
    setSubmit({ kind: "saving" });
    try {
      const write = await request(
        "/api/lesson-homework/attempts",
        homeworkAttemptWriteSchema,
        { itemId: item.id, answer: sent },
      );
      if (write.status !== "recorded")
        return fail("Only Snir’s answers are saved.");
      onSaved([write.attempt]);
      setDraft((current) => (current === sent ? "" : current));
      setSubmit({ kind: "idle" });
      setAnnouncement(announce(write.attempt));
    } catch (failure) {
      fail(
        failure instanceof ApiError && failure.status === 401
          ? "Sign in again to save your answer."
          : "Your answer was not saved. Try again.",
      );
    }
  }
  return (
    <div className="lesson-plan-answer">
      <form className="lesson-plan-answer-form" onSubmit={send}>
        <span className="sr-only" id={labelId}>
          Your answer to
        </span>
        <input
          aria-labelledby={`${labelId} ${textId}`}
          dir="auto"
          lang={homeworkItemLang(draft)}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (submit.kind === "failed") setSubmit({ kind: "idle" });
          }}
          placeholder={latest ? "Try again" : "Your answer"}
          maxLength={500}
          {...answerFieldProps}
        />
        <button
          className="button button-secondary"
          type="submit"
          aria-describedby={textId}
          disabled={submit.kind === "saving"}
        >
          {item.hasKey ? "Check" : "Save"}
        </button>
      </form>
      {submit.kind === "failed" ? (
        <p className="lesson-plan-result">{submit.message}</p>
      ) : (
        latest && <AnswerResult attempt={latest} owner="Your answer:" />
      )}
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}

/** A saved answer, its result, and for a checked answer the book's answers. */
function AnswerResult({
  attempt,
  owner,
}: {
  attempt: HomeworkAttempt;
  owner: string;
}) {
  const { label, tone } = resultLabels[attempt.result];
  return (
    <>
      <p className="lesson-plan-result">
        <span className={`status ${tone}`}>{label}</span>
        <span className="quiet">{owner}</span>
        <bdi dir="auto" lang={homeworkItemLang(attempt.answer)}>
          {attempt.answer}
        </bdi>
        {attempt.result === "unchecked" && (
          <span className="quiet">· No book answer</span>
        )}
      </p>
      {attempt.result !== "unchecked" && attempt.accepted && (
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
