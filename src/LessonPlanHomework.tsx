import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowDown, ChevronDown } from "lucide-react";
import { ApiError, request } from "./api";
import { hebrewText } from "./hebrew";
import {
  homeworkCatalogSchema,
  homeworkItemLang,
  plansForLesson,
  type CatalogItem,
  type CatalogPlan,
  type HomeworkItemStyle,
  type MatchableLesson,
} from "./lesson-homework";

/**
 * Read-only homework from the teacher's lesson-plan notebook on the Lessons
 * screen: under an opened lesson that a plan matches, and in an index
 * under the lesson list. One request per Lessons mount serves both.
 */

type CatalogLoad =
  | { kind: "loading" }
  | { kind: "error"; signedOut: boolean }
  | { kind: "ready"; plans: CatalogPlan[] };

export type LessonPlans = {
  load: CatalogLoad;
  retry: () => void;
  /** Scrolls to the index and moves focus to its heading. */
  browse: () => void;
  heading: RefObject<HTMLHeadingElement | null>;
};

export function useLessonPlans(): LessonPlans {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<CatalogLoad>({ kind: "loading" });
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
        if (!controller.signal.aborted) setLoad({ kind: "ready", plans });
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({
          kind: "error",
          signedOut: failure instanceof ApiError && failure.status === 401,
        });
      });
    return () => controller.abort();
  }, [attempt]);
  return {
    load,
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
            <PlanItems items={plan.items} labelLevel="h5" />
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

/** Every plan with homework, under the lesson list. One opens at a time. */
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
                  <PlanItems items={plan.items} labelLevel="h4" />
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
}: {
  items: readonly CatalogItem[];
  labelLevel: "h4" | "h5";
}) {
  return (
    <div className="lesson-plan-items">
      {groupItems(items).map((group) => (
        <div className="lesson-plan-group" key={group.runs[0].items[0].id}>
          {group.label !== null && (
            <Label dir="auto" lang={homeworkItemLang(group.label)}>
              {group.label}
            </Label>
          )}
          {group.runs.map((run) => (
            <Run run={run} key={run.items[0].id} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Run({ run }: { run: ItemRun }) {
  switch (run.style) {
    case "numbered":
      return (
        <ol className="lesson-plan-list">
          {run.items.map((item, index) => (
            <li key={item.id}>
              <span className="lesson-plan-marker">{index + 1}.</span>
              <ItemText body={item.body} />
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
              <ItemText body={item.body} />
            </li>
          ))}
        </ul>
      );
    case "plain":
      return (
        <div className="lesson-plan-plain">
          {run.items.map((item) => (
            <p key={item.id} dir="auto" lang={homeworkItemLang(item.body)}>
              {item.body}
            </p>
          ))}
        </div>
      );
    case "table":
      return (
        <ul className="lesson-plan-rows">
          {run.items.map((item) => (
            <li key={item.id}>
              <ItemText body={item.body} />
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

function ItemText({ body }: { body: string }) {
  return (
    <span className="lesson-plan-text" dir="auto" lang={homeworkItemLang(body)}>
      {body}
    </span>
  );
}
