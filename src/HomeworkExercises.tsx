import {
  memo,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  X,
} from "lucide-react";
import { z } from "zod";
import { answerFieldProps } from "./answer-field";
import { ApiError, request } from "./api";
import type { EnrichmentBody, EnrichmentEntries } from "./enrichment";
import { EnrichmentPanel, useEnrichment } from "./EnrichmentPanel";
import {
  blankVerdicts,
  cardMode,
  cardStatus,
  decodeAnswer,
  emptyDraft,
  encodeDraft,
  enrichmentResult,
  isDirty,
  promptLabel,
  roundTrips,
  type BlankVerdict,
  type CardMode,
  type CardStatus,
  type Draft,
  type Write,
} from "./homework-answer";
import type { HomeworkGroupV2, HomeworkItemV2, Lang } from "./homework-v2";
import {
  homeworkAttemptBatchWriteSchema,
  homeworkAttemptsSchema,
  homeworkAttemptWriteSchema,
  homeworkItemLang,
  type CatalogPlan,
  type HomeworkAttempt,
  type HomeworkAttemptWrite,
} from "./lesson-homework";
import type { LessonPlans } from "./LessonPlanHomework";

/**
 * A plan's homework as exercises: each group with its read-only text, then a
 * card per item that Snir answers in the item's own shape. The teacher sees
 * the same cards, disabled, with Snir's answers.
 */

type PlanV2 = Extract<CatalogPlan, { format: "v2" }>;
type Item = HomeworkItemV2;
type ItemOf<T extends Item["type"]> = Extract<Item, { type: T }>;

/** One opened plan's cards: what Snir changed, each save in flight, and what each card last said. */
type State = {
  drafts: Readonly<Partial<Record<Item["id"], Draft>>>;
  writes: Readonly<Partial<Record<Item["id"], Write>>>;
  said: Readonly<Partial<Record<Item["id"], string>>>;
};
type Action =
  | { type: "edit"; id: Item["id"]; draft: Draft }
  | { type: "clear"; id: Item["id"] }
  | { type: "write"; ids: readonly Item["id"][]; write: Write }
  | { type: "say"; id: Item["id"]; text: string };

const idle: Write = { kind: "idle" };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "edit": {
      // A failure belongs to the answer that was sent, not to the new draft.
      const { [action.id]: write, ...writes } = state.writes;
      return {
        ...state,
        drafts: { ...state.drafts, [action.id]: action.draft },
        writes: write?.kind === "failed" ? writes : state.writes,
      };
    }
    case "write": {
      const writes = { ...state.writes };
      for (const id of action.ids)
        if (action.write.kind === "idle") delete writes[id];
        else writes[id] = action.write;
      return { ...state, writes };
    }
    case "clear": {
      const drafts = { ...state.drafts };
      delete drafts[action.id];
      return { ...state, drafts };
    }
    case "say":
      return { ...state, said: { ...state.said, [action.id]: action.text } };
    default: {
      const unhandled: never = action;
      return unhandled;
    }
  }
}

const langNames: Record<Lang, string> = { ro: "Romanian", he: "Hebrew" };
const langAttrs = (lang: Lang): { lang: Lang; dir: "rtl" | "ltr" } => ({
  lang,
  dir: lang === "he" ? "rtl" : "ltr",
});
const textLang = (text: string) => langAttrs(homeworkItemLang(text));

const transformLabels: Record<ItemOf<"transform">["kind"], string> = {
  gender: "Feminine",
  definite: "Definite",
  tense_future: "Future",
  tense_past: "Past",
  negation: "Negative",
  plural: "Plural",
  other: "Rewrite",
};

const bookLabel = (accepted: readonly string[]) =>
  accepted.length === 1 ? "Book answer:" : "Book answers:";

/** What a card's live region says when Snir's own action settles. */
function spoken(status: CardStatus): string {
  switch (status.kind) {
    case "correct":
      return "Correct.";
    case "marked":
      return "Marked correct.";
    case "almost":
      return `Almost. ${bookLabel(status.accepted)} ${status.accepted.join("; ")}.`;
    case "wrong":
      return "Not correct.";
    case "saved":
      return "Saved.";
    case "self-check":
      return "Saved. There is no book answer, so check it yourself.";
    case "failed":
      return status.message;
    default:
      return "";
  }
}

const failureMessage = (failure: unknown, fallback: string) =>
  failure instanceof ApiError && failure.status === 401
    ? "Sign in again to save your answer."
    : fallback;

type Entry = { item: Item; answer: string };

/** Every server call a card or group makes. Stable for a plan, so cards stay memoized. */
function planActions(
  dispatch: Dispatch<Action>,
  saved: LessonPlans["saved"],
  sayPlan: (text: string) => void,
  currentDraft: (id: Item["id"]) => Draft | undefined,
  updateKept: (id: Item["id"], draft?: Draft, expected?: Draft) => void,
) {
  const fail = (item: Item, message: string, submitted?: Draft) => {
    if (JSON.stringify(currentDraft(item.id)) !== JSON.stringify(submitted)) {
      dispatch({ type: "write", ids: [item.id], write: idle });
      return;
    }
    dispatch({
      type: "write",
      ids: [item.id],
      write: { kind: "failed", message },
    });
    dispatch({ type: "say", id: item.id, text: message });
  };
  async function write(
    item: Item,
    submitted: Draft,
    call: () => Promise<HomeworkAttemptWrite>,
    fallback: string,
  ) {
    dispatch({ type: "write", ids: [item.id], write: { kind: "saving" } });
    try {
      const result = await call();
      if (result.status !== "recorded")
        return fail(item, "Only Snir’s answers are saved.", submitted);
      saved([result.attempt]);
      if (JSON.stringify(currentDraft(item.id)) !== JSON.stringify(submitted)) {
        dispatch({ type: "write", ids: [item.id], write: idle });
        return;
      }
      updateKept(item.id, undefined, submitted);
      dispatch({ type: "clear", id: item.id });
      dispatch({ type: "write", ids: [item.id], write: idle });
      dispatch({
        type: "say",
        id: item.id,
        text: spoken(
          cardStatus({
            mode: cardMode(item),
            latest: result.attempt,
            dirty: false,
            write: idle,
          }),
        ),
      });
    } catch (failure) {
      fail(item, failureMessage(failure, fallback), submitted);
    }
  }
  return {
    edit: (id: Item["id"], draft: Draft) => {
      updateKept(id, draft);
      dispatch({ type: "edit", id, draft });
    },
    say: (id: Item["id"], text: string) => dispatch({ type: "say", id, text }),
    /** Checks or saves one answer; Undo sends the marked answer again, so the server grades it. */
    send: (item: Item, answer: string) =>
      write(
        item,
        currentDraft(item.id)!,
        () =>
          request("/api/lesson-homework/attempts", homeworkAttemptWriteSchema, {
            itemId: item.id,
            answer,
          }),
        "Your answer was not saved. Try again.",
      ),
    mark: (item: Item) =>
      write(
        item,
        currentDraft(item.id)!,
        () =>
          request(
            "/api/lesson-homework/attempts/mark-correct",
            homeworkAttemptWriteSchema,
            { itemId: item.id },
          ),
        "It was not marked correct. Try again.",
      ),
    /** Saves answers in batches of up to 200, then says once how it went. */
    async saveMany(entries: readonly Entry[]) {
      sayPlan("");
      dispatch({
        type: "write",
        ids: entries.map(({ item }) => item.id),
        write: { kind: "saving" },
      });
      let failed = 0;
      for (let at = 0; at < entries.length; at += 200) {
        const chunk = entries.slice(at, at + 200);
        const ids = chunk.map(({ item }) => item.id);
        try {
          const result = await request(
            "/api/lesson-homework/attempts/batch",
            homeworkAttemptBatchWriteSchema,
            {
              attempts: chunk.map(({ item, answer }) => ({
                itemId: item.id,
                answer,
              })),
            },
          );
          if (result.status !== "recorded")
            throw new Error("Only Snir’s answers are saved.");
          saved(result.attempts);
          for (const { item, answer } of chunk) {
            const draft = currentDraft(item.id);
            if (draft && encodeDraft(item, draft) === answer) {
              updateKept(item.id, undefined, draft);
              dispatch({ type: "clear", id: item.id });
            }
          }
          dispatch({ type: "write", ids, write: idle });
        } catch (failure) {
          failed += chunk.length;
          const current = chunk.filter(({ item, answer }) => {
            const draft = currentDraft(item.id);
            return draft !== undefined && encodeDraft(item, draft) === answer;
          });
          const changed = chunk.filter((entry) => !current.includes(entry));
          dispatch({
            type: "write",
            ids: changed.map(({ item }) => item.id),
            write: idle,
          });
          dispatch({
            type: "write",
            ids: current.map(({ item }) => item.id),
            write: {
              kind: "failed",
              message: failureMessage(failure, "Not saved. Try again."),
            },
          });
        }
      }
      const count = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);
      sayPlan(
        failed
          ? `${count(failed)} not saved. Try again.`
          : `Saved ${count(entries.length)}.`,
      );
    },
  };
}
type Actions = ReturnType<typeof planActions>;

/** Which read-answer passages are open, per plan. A passage starts open. */
const passagesSchema = z.record(z.string(), z.boolean());
const passagesKey = (planKey: string) => `buna.homework.passages.${planKey}`;
function readPassages(planKey: string): Record<string, boolean> {
  try {
    const parsed = passagesSchema.safeParse(
      JSON.parse(localStorage.getItem(passagesKey(planKey)) ?? "{}"),
    );
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

const loadCopy = {
  student: {
    loading: "Loading your answers…",
    failed: "Your saved answers could not load.",
    ready: "",
  },
  teacher: {
    loading: "Loading Snir’s answers…",
    failed: "Snir’s answers could not load.",
    ready: "Snir’s answers, read-only.",
  },
};

/** A v2 plan's groups and cards, with one answers request when it opens. */
export function HomeworkExercises({
  plan,
  plans,
  headingLevel,
}: {
  plan: PlanV2;
  plans: LessonPlans;
  headingLevel: "h4" | "h5";
}) {
  const { planKey, exercises } = plan;
  const { answers, role, saved, drafts: kept } = plans;
  const readOnly = role === "teacher";
  const [state, dispatch] = useReducer(reducer, planKey, (key): State => ({
    drafts: kept.get(key) ?? {},
    writes: {},
    said: {},
  }));
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [planSaid, setPlanSaid] = useState("");
  const [passages, setPassages] = useState(() => readPassages(planKey));
  const enrichment = useEnrichment({ plan: planKey });
  const draftsRef = useRef(state.drafts);
  draftsRef.current = state.drafts;
  const act = useMemo(
    () =>
      planActions(
        dispatch,
        saved,
        setPlanSaid,
        (id) => draftsRef.current[id],
        (id, draft, expected) => {
          const shared = { ...kept.get(planKey) };
          if (draft === undefined) {
            if (JSON.stringify(shared[id]) !== JSON.stringify(expected)) return;
            delete shared[id];
          } else shared[id] = draft;
          kept.set(planKey, shared);
        },
      ),
    [saved, kept, planKey],
  );

  useEffect(() => {
    const controller = new AbortController();
    request(
      `/api/lesson-homework/attempts?plan=${encodeURIComponent(planKey)}`,
      homeworkAttemptsSchema,
      undefined,
      "GET",
      controller.signal,
    )
      .then(({ attempts }) => {
        if (controller.signal.aborted) return;
        saved(attempts);
        setLoad("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad("failed");
      });
    return () => controller.abort();
  }, [planKey, saved]);

  const dirty = new Set<Item["id"]>();
  for (const group of exercises.groups)
    for (const item of group.items) {
      const draft = state.drafts[item.id];
      if (draft && isDirty(item, draft, answers.get(item.id)))
        dirty.add(item.id);
    }
  const unsaved = dirty.size > 0;
  /** The changed answers in `scope` that can be sent now. */
  const sendable = (scope: readonly Item[]): Entry[] =>
    scope.flatMap((item) => {
      const draft = state.drafts[item.id];
      if (!draft || !dirty.has(item.id)) return [];
      if (state.writes[item.id]?.kind === "saving") return [];
      const answer = encodeDraft(item, draft);
      return answer === null ? [] : [{ item, answer }];
    });
  const everything = sendable(exercises.groups.flatMap((group) => group.items));

  function togglePassage(id: string, open: boolean) {
    if ((passages[id] ?? true) === open) return;
    const next = { ...passages, [id]: open };
    setPassages(next);
    try {
      localStorage.setItem(passagesKey(planKey), JSON.stringify(next));
    } catch {
      // Storage can be full or blocked; the passage still opens and closes.
    }
  }

  return (
    <div className="hw-plan">
      <div className="hw-plan-bar">
        <p className="quiet" role="status">
          {readOnly ? loadCopy.teacher[load] : loadCopy.student[load]}
        </p>
        {!readOnly && (
          // aria-disabled, not disabled, so focus stays on it once it has saved everything.
          <button
            className="button button-secondary hw-save-all"
            type="button"
            aria-disabled={everything.length === 0}
            onClick={() => {
              if (everything.length > 0) void act.saveMany(everything);
            }}
          >
            {unsaved && (
              <span className="hw-dot hw-dot-warning" aria-hidden="true" />
            )}
            Save all
            {unsaved && <span className="sr-only">, unsaved changes</span>}
          </button>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {planSaid}
      </span>
      {exercises.groups.map((group) => (
        <Group
          key={group.id}
          group={group}
          Heading={headingLevel}
          state={state}
          answers={answers}
          enrichment={enrichment}
          readOnly={readOnly}
          act={act}
          unsaved={group.items.filter((item) => dirty.has(item.id)).length}
          sendable={sendable(group.items)}
          passageOpen={
            group.passage ? (passages[group.passage.id] ?? true) : true
          }
          onPassage={togglePassage}
        />
      ))}
    </div>
  );
}

function Group({
  group,
  Heading,
  state,
  answers,
  enrichment,
  readOnly,
  act,
  unsaved,
  sendable,
  passageOpen,
  onPassage,
}: {
  group: HomeworkGroupV2;
  Heading: "h4" | "h5";
  state: State;
  answers: LessonPlans["answers"];
  enrichment: EnrichmentEntries;
  readOnly: boolean;
  act: Actions;
  unsaved: number;
  sendable: Entry[];
  passageOpen: boolean;
  onPassage: (id: string, open: boolean) => void;
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const { passage, reference, notes, examples, instruction } = group;
  // Save group goes once nothing in the group is unsaved, and focus on it
  // falls to the page; it comes back to the group's title.
  const refocus = useRef(false);
  const busy = group.items.some(
    (item) => state.writes[item.id]?.kind === "saving",
  );
  useEffect(() => {
    if (busy || !refocus.current) return;
    refocus.current = false;
    if (document.activeElement && document.activeElement !== document.body)
      return;
    title.current?.focus();
  });
  return (
    <section
      className="hw-group"
      aria-labelledby={titleId}
      data-group={group.id}
    >
      <Heading
        className="hw-group-title"
        id={titleId}
        ref={title}
        tabIndex={-1}
        {...textLang(group.title)}
      >
        {group.title}
      </Heading>
      {instruction && (
        <p className="hw-instruction" {...textLang(instruction)}>
          {instruction}
        </p>
      )}
      {examples && (
        <details className="hw-details">
          <summary>
            Examples
            <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" />
          </summary>
          <Lines lines={examples} />
        </details>
      )}
      {reference && (
        <details className="hw-details">
          <summary>
            Table,{" "}
            {reference.rows.length === 1
              ? "1 row"
              : `${reference.rows.length} rows`}
            <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" />
          </summary>
          <div
            className="hw-table"
            role="region"
            aria-label={`${group.title}, table`}
            tabIndex={0}
          >
            <table>
              {reference.header && (
                <thead>
                  <tr>
                    {reference.header.map((cell, at) => (
                      <th key={at} scope="col" {...textLang(cell)}>
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {reference.rows.map((row, at) => (
                  <tr key={at}>
                    {row.map((cell, column) => (
                      <td key={column} {...textLang(cell)}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {notes && <Lines lines={notes} className="hw-notes" />}
      {passage &&
        (group.kind === "read_answer" ? (
          <details
            className="hw-details hw-passage"
            open={passageOpen}
            onToggle={(event) =>
              onPassage(passage.id, event.currentTarget.open)
            }
          >
            <summary>
              Text
              <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" />
            </summary>
            <Lines lines={passage.lines} />
          </details>
        ) : (
          <Lines lines={passage.lines} className="hw-options" label="Options" />
        ))}
      {group.items.length > 0 && (
        <ol className="hw-cards">
          {group.items.map((item, at) => (
            <li key={item.id}>
              <ExerciseCard
                item={item}
                number={at + 1}
                draft={state.drafts[item.id]}
                latest={answers.get(item.id)}
                enrichment={enrichment[item.id]}
                write={state.writes[item.id] ?? idle}
                said={state.said[item.id] ?? ""}
                readOnly={readOnly}
                act={act}
              />
            </li>
          ))}
        </ol>
      )}
      {!readOnly && group.items.length >= 2 && unsaved > 0 && (
        <div className="hw-group-footer">
          <span className="hw-unsaved">
            <span className="hw-dot" aria-hidden="true" />
            {unsaved === 1 ? "1 unsaved answer" : `${unsaved} unsaved answers`}
          </span>
          <button
            className="button button-primary"
            type="button"
            disabled={sendable.length === 0}
            onClick={() => {
              refocus.current = true;
              void act.saveMany(sendable);
            }}
          >
            Save group
          </button>
        </div>
      )}
    </section>
  );
}

/** Read-only lines, each in its own language. */
function Lines({
  lines,
  className = "",
  label,
}: {
  lines: readonly string[];
  className?: string;
  label?: string;
}) {
  return (
    <ul className={`hw-lines ${className}`} aria-label={label}>
      {lines.map((line, at) => (
        <li key={at} {...textLang(line)}>
          {line}
        </li>
      ))}
    </ul>
  );
}

type CardProps = {
  item: Item;
  number: number;
  /** What Snir changed on this card, if anything; otherwise it shows the saved answer. */
  draft: Draft | undefined;
  latest: HomeworkAttempt | undefined;
  enrichment: EnrichmentBody | undefined;
  write: Write;
  said: string;
  readOnly: boolean;
  act: Actions;
};

/** The parts of a card every answer area shares. */
type AreaProps = {
  item: Item;
  draft: Draft;
  edit: (draft: Draft) => void;
  say: (text: string) => void;
  cueId: string | undefined;
  onField: (field: HTMLInputElement | HTMLTextAreaElement) => void;
  marks: BlankVerdict[] | null;
};

const ExerciseCard = memo(function ExerciseCard({
  item,
  number,
  draft: changed,
  latest,
  enrichment,
  write,
  said,
  readOnly,
  act,
}: CardProps) {
  const cueId = useId();
  const bookId = useId();
  const card = useRef<HTMLDivElement>(null);
  const lastField = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [revealedFor, setRevealedFor] = useState<HomeworkAttempt | null>(null);
  // Set by focus in the form, cleared by focus that enters the card at its
  // panel. Moving on from the form to the panel leaves the accent keys in place.
  const [answering, setAnswering] = useState(false);
  const draft = useMemo(
    () =>
      changed ??
      (latest ? decodeAnswer(item, latest.answer) : emptyDraft(item)),
    [changed, latest, item],
  );
  const mode = cardMode(item);
  const answer = encodeDraft(item, draft);
  const dirty = isDirty(item, draft, latest);
  const status = cardStatus({ mode, latest, dirty, write });
  // The verdict under a save in flight or a failure, which picks the buttons.
  const settled = cardStatus({ mode, latest, dirty, write: idle });
  const saving = write.kind === "saving";
  const revealed = !!latest && revealedFor === latest;
  const result = enrichmentResult(settled, revealed);
  const marks =
    item.type === "fill_blank" &&
    draft.kind === "blanks" &&
    (status.kind === "almost" || status.kind === "wrong")
      ? blankVerdicts(item, draft.values, status.accepted)
      : null;
  const typed = typedLang(item);
  // A transform's label already names its change, so a cue that only repeats it is dropped.
  const cue =
    item.type === "transform" &&
    item.cue?.trim().toLowerCase() === transformLabels[item.kind].toLowerCase()
      ? undefined
      : item.cue;
  // Check, Save, Mark correct and Undo go away once their save lands, and
  // focus on them falls to the page. It comes back to the card's next action,
  // else its verdict, unless it has already moved on.
  const refocus = useRef(false);
  useEffect(() => {
    if (saving || !refocus.current) return;
    refocus.current = false;
    if (document.activeElement && document.activeElement !== document.body)
      return;
    (
      card.current?.querySelector<HTMLElement>(
        ".hw-actions button:not(:disabled)",
      ) ?? card.current?.querySelector<HTMLElement>(".hw-verdict")
    )?.focus();
  });
  function save(run: () => Promise<void>) {
    refocus.current = true;
    act.say(item.id, "");
    void run();
  }

  const edit = (next: Draft) => act.edit(item.id, next);
  function insert(letter: string) {
    const field = lastField.current?.isConnected
      ? lastField.current
      : card.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
          "input[data-typed], textarea[data-typed]",
        );
    if (!field) return;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    const value = field.value.slice(0, start) + letter + field.value.slice(end);
    if (field.maxLength > 0 && value.length > field.maxLength) return;
    const blank = field.dataset.blank;
    if (blank === undefined) edit({ kind: "text", text: value });
    else if (draft.kind === "blanks")
      edit({
        kind: "blanks",
        values: draft.values.map((old, at) =>
          at === Number(blank) ? value : old,
        ),
      });
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(start + letter.length, start + letter.length);
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || saving || answer === null || !dirty) return;
    save(() => act.send(item, answer));
  }

  const area: AreaProps = {
    item,
    draft,
    edit,
    say: (text) => act.say(item.id, text),
    cueId: cue ? cueId : undefined,
    onField: (field) => {
      lastField.current = field;
    },
    marks,
  };
  return (
    <div
      className="hw-card"
      ref={card}
      data-status={status.kind}
      data-type={item.type}
      data-item={item.id}
      onFocus={({ currentTarget, target, relatedTarget }) => {
        if (target.closest("form")) setAnswering(true);
        else if (!currentTarget.contains(relatedTarget)) setAnswering(false);
      }}
    >
      <span className="hw-number" aria-hidden="true">
        {number}.
      </span>
      <form className="hw-card-body" onSubmit={submit} noValidate>
        <fieldset className="hw-fields" disabled={readOnly}>
          {item.type !== "fill_blank" && <Prompt item={item} />}
          {(cue || (typed && item.type === "fill_blank")) && (
            <div className="hw-meta">
              {cue && (
                <span className="hw-cue" id={cueId} {...textLang(cue)}>
                  {cue}
                </span>
              )}
              {typed && item.type === "fill_blank" && <LangTag lang={typed} />}
            </div>
          )}
          <AnswerArea {...area} />
        </fieldset>
        <div className="hw-status">
          <div className="hw-verdict" tabIndex={-1}>
            <Verdict status={status} mode={mode} />
          </div>
          {(!readOnly || settled.kind === "wrong") && (
            <div className="hw-actions">
              {settled.kind === "wrong" && (
                <button
                  className="text-link"
                  type="button"
                  aria-expanded={revealed}
                  aria-controls={bookId}
                  onClick={() =>
                    setRevealedFor(revealed ? null : (latest ?? null))
                  }
                >
                  {revealed ? "Hide answer" : "Show answer"}
                </button>
              )}
              {!readOnly && settled.kind === "marked" && latest && (
                <button
                  className="text-link"
                  type="button"
                  disabled={saving}
                  onClick={() => save(() => act.send(item, latest.answer))}
                >
                  Undo
                </button>
              )}
              {!readOnly &&
                (settled.kind === "almost" ||
                  settled.kind === "wrong" ||
                  settled.kind === "self-check") && (
                  <button
                    className="text-link"
                    type="button"
                    disabled={saving}
                    onClick={() => save(() => act.mark(item))}
                  >
                    Mark correct
                  </button>
                )}
              {!readOnly && (dirty || saving || !latest) && (
                <button
                  className="button button-secondary"
                  type="submit"
                  disabled={saving || answer === null || !dirty}
                >
                  {mode === "check" ? "Check" : "Save"}
                </button>
              )}
            </div>
          )}
        </div>
        {(settled.kind === "almost" ||
          (settled.kind === "wrong" && revealed)) && (
          <Book id={bookId} accepted={settled.accepted} />
        )}
        {latest && !roundTrips(item, latest.answer) && (
          <p className="hw-earlier quiet">
            Saved answer:{" "}
            <bdi {...textLang(latest.answer)}>{latest.answer}</bdi>
          </p>
        )}
        {typed === "ro" && !readOnly && answering && (
          <AccentKeys onInsert={insert} />
        )}
      </form>
      {result !== "hidden" && (
        <EnrichmentPanel
          body={enrichment}
          result={result}
          word={promptLabel(item.prompt)}
          lang={item.promptLang}
        />
      )}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </div>
  );
});

/** The language Snir types in on this card, when it has a text field. */
function typedLang(item: Item): Lang | null {
  switch (item.type) {
    case "fill_blank":
      return item.choices ? null : item.answerLang;
    case "reorder_words":
    case "reorder_dialogue":
    case "match":
    case "task":
      return null;
    default:
      return item.answerLang;
  }
}

function Prompt({ item }: { item: Item }) {
  if (item.type === "transform" && item.prompt === item.source) return null;
  if (item.type === "error_correct" && item.prompt === item.given) return null;
  return (
    <p className="hw-prompt" {...langAttrs(item.promptLang)}>
      {item.prompt}
    </p>
  );
}

function Verdict({ status, mode }: { status: CardStatus; mode: CardMode }) {
  switch (status.kind) {
    case "empty":
      return null;
    case "unsaved":
      return (
        <span className="hw-unsaved">
          <span className="hw-dot" aria-hidden="true" />
          Not saved
        </span>
      );
    case "saving":
      return (
        <span className="quiet">
          {mode === "check" ? "Checking…" : "Saving…"}
        </span>
      );
    case "failed":
      return <span className="hw-error">{status.message}</span>;
    case "saved":
      return (
        <span className="hw-saved">
          <Check size={14} strokeWidth={2} aria-hidden="true" />
          Saved
        </span>
      );
    case "correct":
      return <span className="status status-green">Correct</span>;
    case "marked":
      return <span className="status status-green">Marked correct</span>;
    case "almost":
      return <span className="status status-yellow">Almost</span>;
    case "wrong":
      return <span className="status status-red">Not correct</span>;
    case "self-check":
      return <span className="status">Self-check</span>;
    default: {
      const unhandled: never = status;
      return unhandled;
    }
  }
}

function Book({ id, accepted }: { id: string; accepted: readonly string[] }) {
  return (
    <p className="hw-book" id={id}>
      <span className="quiet">{bookLabel(accepted)}</span>{" "}
      {accepted.map((answer, at) => (
        <span key={at}>
          {at > 0 && (
            <span className="quiet" aria-hidden="true">
              {" · "}
            </span>
          )}
          <bdi {...textLang(answer)}>{answer}</bdi>
        </span>
      ))}
    </p>
  );
}

const accentLetters = ["ă", "â", "î", "ș", "ț"];

/**
 * Romanian letters for the field last tapped or typed in, else the card's
 * first, so Tab can pass a later blank on the way here. Last in the card's
 * form and shown while the card has focus that came in through the form, so
 * showing or hiding them never moves a control of this card under the pointer.
 */
function AccentKeys({ onInsert }: { onInsert: (letter: string) => void }) {
  return (
    <div
      className="accent-keys hw-accents"
      role="group"
      aria-label="Romanian letters"
    >
      {accentLetters.map((letter) => (
        <button
          key={letter}
          type="button"
          lang="ro"
          aria-label={`Insert ${letter}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onInsert(letter)}
        >
          {letter}
        </button>
      ))}
    </div>
  );
}

function AnswerArea(props: AreaProps) {
  const { item } = props;
  switch (item.type) {
    case "fill_blank":
      return <FillAnswer {...props} item={item} />;
    case "transform":
      return <TransformAnswer {...props} item={item} />;
    case "error_correct":
      return <ErrorAnswer {...props} item={item} />;
    case "reorder_words":
      return <WordOrder {...props} item={item} />;
    case "reorder_dialogue":
      return <LineOrder {...props} item={item} />;
    case "match":
      return <MatchAnswer {...props} item={item} />;
    case "task":
      return <TaskAnswer {...props} item={item} />;
    case "translate":
      return (
        <TextField {...props} multiline={item.granularity === "sentence"} />
      );
    case "open":
    case "free_write":
      return <TextField {...props} multiline long />;
    case "short_answer":
    case "read_answer":
      return <TextField {...props} />;
    default: {
      const unhandled: never = item;
      return unhandled;
    }
  }
}

/**
 * Browsers without `field-sizing: content` grow a textarea here instead.
 * Checked once; the CSS does the work everywhere else.
 */
const sizesItself =
  typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
function grow(field: HTMLTextAreaElement) {
  if (sizesItself) return;
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight + 2}px`;
}

/** One field for a text answer, labelled with the item's prompt. */
function Field({
  item,
  value,
  onValue,
  label,
  cueId,
  onField,
  multiline = false,
  long = false,
  blank,
  mark,
}: {
  item: Item;
  value: string;
  onValue: (value: string) => void;
  label: string;
  cueId: string | undefined;
  onField: (field: HTMLInputElement | HTMLTextAreaElement) => void;
  multiline?: boolean;
  long?: boolean;
  blank?: number;
  mark?: BlankVerdict;
}) {
  const shared = {
    "aria-label": label,
    "aria-describedby": cueId,
    "data-typed": "",
    "data-blank": blank,
    "data-mark": mark,
    value,
    maxLength: 500,
  };
  const control = multiline ? (
    <textarea
      {...shared}
      {...answerFieldProps({
        lang: item.answerLang,
        kind: long ? "long" : "sentence",
      })}
      className={`hw-input hw-textarea${long ? " hw-textarea-long" : ""}`}
      rows={long ? 3 : 1}
      onPointerDown={(event) => onField(event.currentTarget)}
      onFocus={(event) => onField(event.currentTarget)}
      onChange={(event) => {
        grow(event.currentTarget);
        onField(event.currentTarget);
        onValue(event.target.value);
      }}
    />
  ) : (
    <input
      {...shared}
      {...answerFieldProps({ lang: item.answerLang, kind: "line" })}
      className={blank === undefined ? "hw-input" : "hw-input hw-blank"}
      style={
        blank === undefined
          ? undefined
          : { width: `calc(${Math.max(4, value.length + 1)}ch + 20px)` }
      }
      onPointerDown={(event) => onField(event.currentTarget)}
      onFocus={(event) => onField(event.currentTarget)}
      onChange={(event) => {
        onField(event.currentTarget);
        onValue(event.target.value);
      }}
    />
  );
  if (blank !== undefined) return control;
  return (
    <span className="hw-field" {...langAttrs(item.answerLang)}>
      {control}
      <LangTag lang={item.answerLang} />
    </span>
  );
}

/** The language a field takes, as a small tag named in words. */
function LangTag({ lang }: { lang: Lang }) {
  return (
    <span className="hw-lang" role="img" aria-label={langNames[lang]}>
      {lang.toUpperCase()}
    </span>
  );
}

const textOf = (draft: Draft) => (draft.kind === "text" ? draft.text : "");

function TextField({
  item,
  draft,
  edit,
  cueId,
  onField,
  multiline,
  long,
}: AreaProps & { multiline?: boolean; long?: boolean }) {
  return (
    <Field
      item={item}
      value={textOf(draft)}
      onValue={(text) => edit({ kind: "text", text })}
      label={`Your answer to ${item.prompt}`}
      cueId={cueId}
      onField={onField}
      multiline={multiline}
      long={long}
    />
  );
}

function FillAnswer({
  item,
  draft,
  edit,
  cueId,
  onField,
  marks,
}: AreaProps & { item: ItemOf<"fill_blank"> }) {
  const values =
    draft.kind === "blanks"
      ? draft.values
      : item.parts.flatMap((part) => ("blank" in part ? [""] : []));
  const radios = useId();
  const setBlank = (at: number, value: string) =>
    edit({
      kind: "blanks",
      values: values.map((old, index) => (index === at ? value : old)),
    });
  const name = (at: number) =>
    `Blank ${at + 1} of ${values.length} in ${item.prompt}`;
  const markText = (mark: BlankVerdict | undefined) =>
    mark && (
      <span className="sr-only">
        {mark === "correct" ? "correct" : "not correct"}
      </span>
    );
  return (
    <>
      <p className="hw-prompt hw-sentence" {...langAttrs(item.promptLang)}>
        {item.parts.map((part, at) =>
          "text" in part ? (
            <span key={at}>{part.text}</span>
          ) : item.choices ? (
            <span
              key={at}
              className="hw-slot"
              data-mark={marks?.[part.blank]}
              {...langAttrs(item.answerLang)}
            >
              {values[part.blank] || " "}
              {markText(marks?.[part.blank])}
            </span>
          ) : (
            <span key={at} className="hw-blank-wrap">
              <Field
                item={item}
                value={values[part.blank] ?? ""}
                onValue={(value) => setBlank(part.blank, value)}
                label={name(part.blank)}
                cueId={cueId}
                onField={onField}
                blank={part.blank}
                mark={marks?.[part.blank]}
              />
              {markText(marks?.[part.blank])}
            </span>
          ),
        )}
      </p>
      {item.choices &&
        values.map((value, at) => (
          <div
            key={at}
            className="hw-chips"
            role="radiogroup"
            aria-label={name(at)}
            aria-describedby={cueId}
          >
            {values.length > 1 && (
              <span className="hw-chips-label" aria-hidden="true">
                {at + 1}
              </span>
            )}
            {item.choices?.map((choice) => (
              <label className="hw-chip" key={choice}>
                <input
                  type="radio"
                  name={`${radios}-${at}`}
                  checked={value === choice}
                  onChange={() => setBlank(at, choice)}
                />
                <span {...langAttrs(item.answerLang)}>{choice}</span>
              </label>
            ))}
          </div>
        ))}
    </>
  );
}

function TransformAnswer({
  item,
  draft,
  edit,
  cueId,
  onField,
}: AreaProps & { item: ItemOf<"transform"> }) {
  const label = transformLabels[item.kind];
  return (
    <div className="hw-transform">
      <span className="hw-source" {...langAttrs(item.promptLang)}>
        {item.source}
      </span>
      <ArrowRight
        className="hw-transform-arrow"
        size={18}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      <span className="hw-target">
        <span className="hw-label" aria-hidden="true">
          {label}
        </span>
        <Field
          item={item}
          value={textOf(draft)}
          onValue={(text) => edit({ kind: "text", text })}
          label={`${label}: ${item.prompt}`}
          cueId={cueId}
          onField={onField}
        />
      </span>
    </div>
  );
}

function ErrorAnswer({
  item,
  draft,
  edit,
  cueId,
  onField,
}: AreaProps & { item: ItemOf<"error_correct"> }) {
  return (
    <>
      <blockquote className="hw-given" {...langAttrs(item.promptLang)}>
        {item.given}
      </blockquote>
      <span className="hw-label" aria-hidden="true">
        Write it correctly
      </span>
      <Field
        item={item}
        value={textOf(draft)}
        onValue={(text) => edit({ kind: "text", text })}
        label={`Write it correctly: ${item.prompt}`}
        cueId={cueId}
        onField={onField}
        multiline
      />
    </>
  );
}

const placedOf = (draft: Draft) => (draft.kind === "order" ? draft.placed : []);

/** Focuses the first element `selectors` find in `root`, after React commits. */
function focusFirst(root: HTMLElement | null, ...selectors: string[]) {
  requestAnimationFrame(() => {
    for (const selector of selectors) {
      const found = root?.querySelector<HTMLElement>(selector);
      if (found) return found.focus();
    }
  });
}

/** Words to tap into order. A placed word leaves its outline in the bank, so nothing below moves. */
function WordOrder({
  item,
  draft,
  edit,
  say,
}: AreaProps & { item: ItemOf<"reorder_words"> }) {
  const root = useRef<HTMLDivElement>(null);
  const placed = placedOf(draft);
  const { tokens } = item;
  const lang = langAttrs(item.answerLang);
  function place(index: number) {
    const next = [...placed, index];
    edit({ kind: "order", placed: next });
    say(`Placed ${tokens[index]}, ${next.length} of ${tokens.length}.`);
    const left = tokens.flatMap((_, at) => (next.includes(at) ? [] : [at]));
    const after = left.find((at) => at > index) ?? left.at(-1);
    focusFirst(
      root.current,
      `[data-token="${after}"]`,
      `[data-placed="${index}"]`,
    );
  }
  function remove(at: number) {
    const index = placed[at];
    const next = placed.filter((_, position) => position !== at);
    edit({ kind: "order", placed: next });
    say(`Removed ${tokens[index]}.`);
    focusFirst(
      root.current,
      `[data-placed="${next[at] ?? next[at - 1]}"]`,
      `[data-token="${index}"]`,
    );
  }
  return (
    <div className="hw-order" ref={root}>
      <ol className="hw-placed" aria-label="Your sentence" {...lang}>
        {placed.map((index, at) => (
          <li key={index}>
            <button
              className="hw-token"
              type="button"
              data-placed={index}
              aria-label={`Remove ${tokens[index]}`}
              onClick={() => remove(at)}
            >
              {tokens[index]}
            </button>
          </li>
        ))}
      </ol>
      {placed.length === 0 && (
        <p className="hw-hint quiet">Tap the words in order.</p>
      )}
      <div
        className="hw-bank"
        role="group"
        aria-label="Words to place"
        {...lang}
      >
        {tokens.map((token, index) =>
          placed.includes(index) ? (
            <span
              key={index}
              className="hw-token hw-token-gap"
              aria-hidden="true"
            >
              {token}
            </span>
          ) : (
            <button
              key={index}
              className="hw-token"
              type="button"
              data-token={index}
              onClick={() => place(index)}
            >
              {token}
            </button>
          ),
        )}
      </div>
      <ResetButton
        disabled={placed.length === 0}
        onReset={() => {
          edit({ kind: "order", placed: [] });
          say("Cleared. Every word is back.");
          focusFirst(root.current, "[data-token]");
        }}
      />
    </div>
  );
}

function ResetButton({
  disabled,
  onReset,
}: {
  disabled: boolean;
  onReset: () => void;
}) {
  return (
    <button
      className="text-link hw-reset"
      type="button"
      disabled={disabled}
      onClick={onReset}
    >
      Reset
    </button>
  );
}

/** Dialogue lines to tap into order, then nudge up or down. */
function LineOrder({
  item,
  draft,
  edit,
  say,
}: AreaProps & { item: ItemOf<"reorder_dialogue"> }) {
  const root = useRef<HTMLDivElement>(null);
  const placed = placedOf(draft);
  const { lines } = item;
  const lang = langAttrs(item.answerLang);
  function place(index: number) {
    const next = [...placed, index];
    edit({ kind: "order", placed: next });
    say(`Placed as line ${next.length} of ${lines.length}.`);
    const left = lines.flatMap((_, at) => (next.includes(at) ? [] : [at]));
    focusFirst(
      root.current,
      `[data-line-bank="${left.find((at) => at > index) ?? left.at(-1)}"]`,
      `[data-line="${index}"] button`,
    );
  }
  function move(at: number, by: -1 | 1) {
    const next = [...placed];
    [next[at], next[at + by]] = [next[at + by], next[at]];
    edit({ kind: "order", placed: next });
    say(`Moved to line ${at + by + 1} of ${next.length}.`);
    const way = by < 0 ? "up" : "down";
    focusFirst(
      root.current,
      `[data-line="${placed[at]}"] [data-move="${way}"]:not(:disabled)`,
      `[data-line="${placed[at]}"] [data-move]:not(:disabled)`,
    );
  }
  function remove(at: number) {
    const index = placed[at];
    const next = placed.filter((_, position) => position !== at);
    edit({ kind: "order", placed: next });
    say(`Removed line ${at + 1}.`);
    focusFirst(
      root.current,
      `[data-line="${next[at] ?? next[at - 1]}"] [data-remove]`,
      `[data-line-bank="${index}"]`,
    );
  }
  return (
    <div className="hw-order" ref={root}>
      <ol className="hw-dialogue" aria-label="Your dialogue">
        {placed.map((index, at) => (
          <li key={index} data-line={index}>
            <span className="hw-line-text" {...lang}>
              {lines[index]}
            </span>
            <span className="hw-line-tools">
              <button
                className="icon-button"
                type="button"
                data-move="up"
                aria-label={`Move line ${at + 1} up`}
                disabled={at === 0}
                onClick={() => move(at, -1)}
              >
                <ArrowUp size={18} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                type="button"
                data-move="down"
                aria-label={`Move line ${at + 1} down`}
                disabled={at === placed.length - 1}
                onClick={() => move(at, 1)}
              >
                <ArrowDown size={18} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                type="button"
                data-remove=""
                aria-label={`Remove line ${at + 1}`}
                onClick={() => remove(at)}
              >
                <X size={18} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
      </ol>
      {placed.length === 0 && (
        <p className="hw-hint quiet">Tap the lines in order.</p>
      )}
      {placed.length < lines.length && (
        <div
          className="hw-bank hw-bank-lines"
          role="group"
          aria-label="Lines to place"
        >
          {lines.map((line, index) =>
            placed.includes(index) ? null : (
              <button
                key={index}
                className="hw-line-button"
                type="button"
                data-line-bank={index}
                {...lang}
                onClick={() => place(index)}
              >
                {line}
              </button>
            ),
          )}
        </div>
      )}
      <ResetButton
        disabled={placed.length === 0}
        onReset={() => {
          edit({ kind: "order", placed: [] });
          say("Cleared. Every line is back.");
          focusFirst(root.current, "[data-line-bank]");
        }}
      />
    </div>
  );
}

function MatchAnswer({
  item,
  draft,
  edit,
  cueId,
}: AreaProps & { item: ItemOf<"match"> }) {
  const name = useId();
  const chosen = draft.kind === "letter" ? draft.letter : null;
  return (
    <div
      className="hw-chips"
      role="radiogroup"
      aria-label={`Your answer to ${item.prompt}`}
      aria-describedby={cueId}
    >
      {item.options.map((option) => (
        <label className="hw-chip" key={option}>
          <input
            type="radio"
            name={name}
            checked={chosen === option}
            onChange={() => edit({ kind: "letter", letter: option })}
          />
          <span>{option}</span>
        </label>
      ))}
    </div>
  );
}

function TaskAnswer({
  item,
  draft,
  edit,
}: AreaProps & { item: ItemOf<"task"> }) {
  const { done, note } =
    draft.kind === "task" ? draft : { done: false, note: "" };
  return (
    <>
      <label className="hw-done">
        <input
          type="checkbox"
          aria-label={`Done: ${item.prompt}`}
          checked={done}
          onChange={(event) =>
            edit({ kind: "task", done: event.target.checked, note })
          }
        />
        <span aria-hidden="true">Done</span>
      </label>
      <span className="hw-label" aria-hidden="true">
        Note (optional)
      </span>
      <textarea
        className="hw-input hw-textarea"
        aria-label={`Note (optional): ${item.prompt}`}
        rows={1}
        maxLength={480}
        {...answerFieldProps({ lang: item.answerLang, kind: "long" })}
        value={note}
        onChange={(event) => {
          grow(event.currentTarget);
          edit({ kind: "task", done, note: event.target.value });
        }}
      />
    </>
  );
}
