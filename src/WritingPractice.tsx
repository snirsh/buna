import { useEffect, useRef, useState, type ReactNode } from "react";
import { PenLine } from "lucide-react";
import { answerFieldProps } from "./answer-field";
import { request } from "./api";
import { asHomework, TODAY, type Homework } from "./model";
import { hebrewText } from "./hebrew";
import { useTeacherName } from "./teacher-name";
import {
  buildWritingHomework,
  countWords,
  formatPoints,
  phraseKindLabels,
  phrasesForPrompt,
  registerLabel,
  rubricTotal,
  reuseWritingAttempt,
  submitBlockers,
  wordCountStatus,
  WRITING_CRITERION_POINTS,
  WRITING_TASK_POINTS,
  writingContentSchema,
  writingCriterionIds,
  writingCriterionLabels,
  writingPointValues,
  writingTaskRules,
  type Phrase,
  type WritingContent,
  type WritingPrompt,
  type WritingScores,
} from "./writing";

const officialPapers = [
  {
    href: "https://roexam.com/wp-content/uploads/2022/12/B1-model-site_nou.pdf",
    label: "Official model paper",
  },
  {
    href: "https://roexam.com/exemple-evaluare-scriere-b1/",
    label: "Marked writing samples",
  },
];

const drafts = new Map<string, { text: string; covered: boolean[] }>();

function lead(value: string): string {
  return value
    ? value.charAt(0).toLocaleUpperCase("ro") + value.slice(1)
    : value;
}

function PaperLinks() {
  return (
    <p className="writing-sources">
      Official papers stay on roexam.com:{" "}
      {officialPapers.map((paper, index) => (
        <span key={paper.href}>
          {index > 0 && " · "}
          <a href={paper.href} target="_blank" rel="noreferrer">
            {paper.label}
          </a>
        </span>
      ))}
    </p>
  );
}

export function WritingMarks({
  scores,
  editable,
  onScores,
}: {
  scores: WritingScores;
  editable: boolean;
  onScores?: (scores: WritingScores) => void;
}) {
  const total = rubricTotal(scores);
  return (
    <fieldset className="writing-rubric">
      <legend>
        Writing rubric · {WRITING_CRITERION_POINTS} points each ·{" "}
        {WRITING_TASK_POINTS} for the task
      </legend>
      {writingCriterionIds.map((id) => (
        <div className="rubric-row" key={id}>
          <span id={`rubric-${id}`}>{writingCriterionLabels[id]}</span>
          {editable ? (
            <div
              className="rubric-points"
              role="group"
              aria-labelledby={`rubric-${id}`}
            >
              {writingPointValues.map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={scores[id] === value}
                  onClick={() => onScores?.({ ...scores, [id]: value })}
                >
                  {formatPoints(value)}
                </button>
              ))}
            </div>
          ) : (
            <span className="rubric-score">
              {scores[id] === null ? "—" : formatPoints(scores[id])} /{" "}
              {formatPoints(WRITING_CRITERION_POINTS)}
            </span>
          )}
        </div>
      ))}
      <p className="rubric-total">
        {total === null
          ? editable
            ? "Choose a mark for each criterion."
            : "Not marked yet."
          : `${formatPoints(total)} / ${WRITING_TASK_POINTS}`}
      </p>
    </fieldset>
  );
}

export function WritingPractice({
  onSubmit,
}: {
  onSubmit: (task: Homework) => Promise<boolean>;
}) {
  const teacherName = useTeacherName();
  const [catalog, setCatalog] = useState<WritingContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [task, setTask] = useState<"A" | "B">("A");
  const [sphere, setSphere] = useState<string | null>(null);
  const [register, setRegister] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [covered, setCovered] = useState<boolean[]>([]);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const pendingHomework = useRef<Homework | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    request(
      "/api/writing",
      writingContentSchema,
      undefined,
      "GET",
      controller.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted) setCatalog(data);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setCatalog(null);
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not load writing prompts.",
        );
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!selectedId) return;
    drafts.set(selectedId, { text, covered });
  }, [selectedId, text, covered]);

  const prompts = catalog?.prompts ?? [];
  const taskPrompts = prompts.filter((prompt) => prompt.task === task);
  const spheres = [...new Set(taskPrompts.map((prompt) => prompt.sphere))].sort(
    (a, b) => a.localeCompare(b, "ro"),
  );
  const registers = [
    ...new Set(
      taskPrompts
        .filter((prompt) => !sphere || prompt.sphere === sphere)
        .map((prompt) => prompt.register),
    ),
  ].sort();
  const visible = taskPrompts.filter(
    (prompt) =>
      (!sphere || prompt.sphere === sphere) &&
      (!register || prompt.register === register),
  );
  const selected =
    visible.find((prompt) => prompt.id === selectedId) ??
    prompts.find((prompt) => prompt.id === selectedId) ??
    null;
  const selectedVisible = selected
    ? visible.some((prompt) => prompt.id === selected.id)
    : false;

  function chooseTask(next: "A" | "B") {
    setTask(next);
    setSphere(null);
    setRegister(null);
  }
  function choose(prompt: WritingPrompt) {
    const saved = drafts.get(prompt.id);
    const sameLength =
      saved && saved.covered.length === prompt.supportPoints.length;
    setSelectedId(prompt.id);
    setText(saved?.text ?? "");
    setCovered(
      sameLength ? saved.covered : prompt.supportPoints.map(() => false),
    );
    setSent(false);
  }
  function submit() {
    if (
      !selected ||
      sent ||
      pending ||
      submitBlockers(text, selected, covered).length
    )
      return;
    const promptId = selected.id;
    const homework =
      reuseWritingAttempt(pendingHomework.current, selected, text) ??
      asHomework(
        buildWritingHomework({
          id: crypto.randomUUID(),
          prompt: selected,
          text,
          due: TODAY,
        }),
      );
    pendingHomework.current = homework;
    setPending(true);
    void onSubmit(homework).then((accepted) => {
      setPending(false);
      if (!accepted) return;
      pendingHomework.current = null;
      setSent(true);
      drafts.delete(promptId);
    });
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Writing practice.</h1>
          <p>
            Task A is an informal or semi-formal letter of 70 to 80 words. Task
            B is a presentation, narration or short essay of 90 to 100 words.
            Cover every point, then send the text to {teacherName} with the
            four-criteria rubric.
          </p>
        </div>
      </div>
      <PaperLinks />
      {error ? (
        <div className="empty" role="alert">
          <PenLine size={28} aria-hidden="true" />
          <h2>Writing prompts did not load.</h2>
          <p>{error}</p>
          <button
            type="button"
            className="button button-primary"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      ) : !catalog ? (
        <div className="empty" aria-busy="true">
          <PenLine size={28} aria-hidden="true" />
          <h2>Loading writing prompts.</h2>
          <p>The prompt list is on its way.</p>
        </div>
      ) : !prompts.length ? (
        <>
          <div className="empty">
            <PenLine size={28} aria-hidden="true" />
            <h2>No prompts yet.</h2>
            <p>
              Writing prompts and the phrase bank are imported separately.
              Nothing from the official papers is stored in the app.
            </p>
          </div>
          {catalog.phrases.length > 0 && (
            <div className="panel writing-editor">
              <PhraseBank phrases={catalog.phrases} />
            </div>
          )}
        </>
      ) : (
        <div className="writing-layout">
          <div
            className="segmented writing-tasks"
            role="group"
            aria-label="Writing task"
          >
            {(
              [
                ["A", "Task A", "70–80"],
                ["B", "Task B", "90–100"],
              ] as const
            ).map(([id, label, range]) => (
              <button
                type="button"
                key={id}
                className={task === id ? "selected" : ""}
                aria-pressed={task === id}
                onClick={() => chooseTask(id)}
              >
                {label}
                <span>{range}</span>
              </button>
            ))}
          </div>
          <div className="writing-filters">
            <label>
              Sphere
              <select
                value={sphere ?? ""}
                onChange={(event) => {
                  setSphere(event.target.value || null);
                  setRegister(null);
                }}
              >
                <option value="">All spheres</option>
                {spheres.map((item) => (
                  <option key={item} value={item}>
                    {lead(item)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Register
              <select
                value={register ?? ""}
                onChange={(event) => setRegister(event.target.value || null)}
              >
                <option value="">All registers</option>
                {registers.map((item) => (
                  <option key={item} value={item}>
                    {registerLabel(item as WritingPrompt["register"])}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {visible.length ? (
            <ul className="writing-prompts">
              {visible.map((prompt) => (
                <li key={prompt.id}>
                  <button
                    type="button"
                    className={selected?.id === prompt.id ? "selected" : ""}
                    aria-pressed={selected?.id === prompt.id}
                    onClick={() => choose(prompt)}
                  >
                    <span>
                      {registerLabel(prompt.register)} · {lead(prompt.sphere)}
                    </span>
                    <span lang="ro">{prompt.prompt}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="quiet">No prompts for this sphere and register.</p>
          )}
          {selected && selectedVisible && (
            <Editor
              prompt={selected}
              phrases={phrasesForPrompt(catalog.phrases, selected)}
              text={text}
              covered={covered}
              sent={sent || pending}
              teacherName={teacherName}
              onText={setText}
              onCovered={setCovered}
              onSubmit={submit}
            />
          )}
        </div>
      )}
    </>
  );
}

function PhraseBank({
  phrases,
  children,
}: {
  phrases: Phrase[];
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("all");
  const shown =
    kind === "all" ? phrases : phrases.filter((phrase) => phrase.kind === kind);
  const kinds = [...new Set(phrases.map((phrase) => phrase.kind))];
  return (
    <>
      <div className="form-actions writing-actions">
        <button
          type="button"
          className="button button-secondary"
          aria-expanded={open}
          aria-controls="phrase-bank"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide phrase bank" : "Phrase bank"}
        </button>
        {children}
      </div>
      {open && (
        <div id="phrase-bank" className="writing-bank">
          <h3>Letter formulas and connectors</h3>
          {phrases.length ? (
            <>
              <label>
                Kind
                <select
                  value={kind}
                  onChange={(event) => setKind(event.target.value)}
                >
                  <option value="all">All kinds</option>
                  {kinds.map((item) => (
                    <option key={item} value={item}>
                      {phraseKindLabels[item]}
                    </option>
                  ))}
                </select>
              </label>
              {shown.length ? (
                <ul className="phrase-list">
                  {shown.map((phrase) => (
                    <li key={phrase.id}>
                      <span className="quiet">
                        {phraseKindLabels[phrase.kind]} ·{" "}
                        {registerLabel(phrase.register)}
                      </span>
                      <p className="phrase-ro" lang="ro">
                        {phrase.romanian}
                      </p>
                      <p className="phrase-gloss">{phrase.gloss}</p>
                      {phrase.hebrew && (
                        <p
                          className="phrase-he"
                          lang="he"
                          dir={hebrewText.test(phrase.hebrew) ? "rtl" : "auto"}
                        >
                          {phrase.hebrew}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="quiet">No phrases of this kind.</p>
              )}
            </>
          ) : (
            <p>No letter formulas or connectors have been imported yet.</p>
          )}
        </div>
      )}
    </>
  );
}

function Editor({
  prompt,
  phrases,
  text,
  covered,
  sent,
  teacherName,
  onText,
  onCovered,
  onSubmit,
}: {
  prompt: WritingPrompt;
  phrases: Phrase[];
  text: string;
  covered: boolean[];
  sent: boolean;
  teacherName: string;
  onText: (text: string) => void;
  onCovered: (covered: boolean[]) => void;
  onSubmit: () => void;
}) {
  const count = countWords(text);
  const status = wordCountStatus(count, prompt.minWords, prompt.maxWords);
  const blockers = submitBlockers(text, prompt, covered);
  const ticked = prompt.supportPoints.filter(
    (_, index) => covered[index],
  ).length;
  return (
    <section className="panel writing-editor" aria-label="Writing answer">
      <h2>
        Task {prompt.task}: {writingTaskRules[prompt.task].label}
      </h2>
      <p className="writing-prompt" lang="ro">
        {prompt.prompt}
      </p>
      {!prompt.teacherChecked && (
        <p className="quiet">
          This prompt has not been checked by {teacherName} yet.
        </p>
      )}
      <fieldset className="writing-points" disabled={sent}>
        <legend>Points to cover</legend>
        {prompt.supportPoints.map((point, index) => (
          <label key={`${prompt.id}-${index}`}>
            <input
              type="checkbox"
              checked={covered[index] ?? false}
              onChange={(event) =>
                onCovered(
                  prompt.supportPoints.map((_, pointIndex) =>
                    pointIndex === index
                      ? event.target.checked
                      : (covered[pointIndex] ?? false),
                  ),
                )
              }
            />
            <span>{point}</span>
          </label>
        ))}
      </fieldset>
      <label htmlFor="writing-answer">Your text</label>
      <textarea
        id="writing-answer"
        rows={10}
        maxLength={4000}
        {...answerFieldProps({ lang: "ro", kind: "long", submit: onSubmit })}
        value={text}
        disabled={sent}
        aria-describedby="writing-count"
        placeholder={
          prompt.task === "A"
            ? "Write the letter here."
            : "Write the presentation, narration or essay here."
        }
        onChange={(event) => onText(event.target.value)}
      />
      <p
        id="writing-count"
        className={`word-count word-count-${status}`}
        aria-live="polite"
      >
        {count} {count === 1 ? "word" : "words"} · aim for {prompt.minWords}–
        {prompt.maxWords}
        {blockers.length ? ` · ${blockers.join(" ")}` : " · Ready to submit."}
      </p>
      <p className="quiet">
        {ticked} of {prompt.supportPoints.length} points ticked.
      </p>
      <PhraseBank key={prompt.id} phrases={phrases}>
        <button
          type="button"
          className="button button-primary"
          disabled={sent || blockers.length > 0}
          onClick={onSubmit}
        >
          Submit for review
        </button>
      </PhraseBank>
    </section>
  );
}
