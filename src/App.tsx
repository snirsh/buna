import { Wordmark } from "./Wordmark";
import { Credit } from "./Credit";
import {
  advancePracticeSession,
  ratingReschedules,
  startPracticeSession,
  scorePracticeSession,
  type PracticeSession,
} from "./practice";
import { ExamDrills } from "./ExamDrills";
import { VocabDrills } from "./VocabDrills";
import type { Graded } from "./vocab-drills";
import { WrittenRecall } from "./WrittenRecall";
import { FlashcardRecall } from "./FlashcardRecall";
import { SentenceRecall } from "./SentenceRecall";
import {
  flipRatings,
  gradeLabels,
  parsePracticeMode,
  practiceModeStorageKey,
  practiceModes,
  writePracticeMode,
  type FlipGrade,
  type PracticeMode,
} from "./practice-input";
import { roundScope, sentenceFor, type SentenceIndex } from "./sentences";
import { loadSentences, loadedSentences } from "./sentence-data";
import {
  nextTurns,
  parseSentenceTurns,
  sentenceTurnsKey,
  type SentenceTurns,
} from "./sentence-turns";
import {
  UNSORTED,
  bookletEnglish,
  optionName,
  sectionSuggestions,
  listSections,
  normalizeSection,
  sectionOf,
  wordsInSection,
  type SectionSummary,
} from "./sections";
import { RomanianSpeech } from "./RomanianSpeech";
import { answerFieldProps } from "./answer-field";
import { hebrewText } from "./hebrew";
import {
  englishGlossProblem,
  englishLine,
  glossProblemCopy,
  type GlossProblem,
} from "./english";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowDownUp,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  Download,
  GraduationCap,
  Headphones,
  Lightbulb,
  Layers,
  ListChecks,
  ListTodo,
  LockKeyhole,
  Menu,
  MessageCircle,
  Pencil,
  PenLine,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  addDays,
  createWord,
  dateLabel,
  TODAY,
  formatTime,
  groupLessons,
  rateWord,
  sameWordText,
  studyWeekDates,
  taskId,
  type AppState,
  type Homework,
  type Lesson,
  type Rating,
  type Word,
} from "./model";
import { useTeacherName } from "./teacher-name";
import { WritingMarks, WritingPractice } from "./WritingPractice";
import {
  confirmWritingSave,
  countWords,
  flushPendingDraft,
  rubricComplete,
  WritingSaveConflict,
  writingSaveResult,
  type WritingScores,
} from "./writing";

import {
  ApiError,
  request,
  workspaceSchema,
  type Session,
  type Workspace,
} from "./api";
import { CancelLesson, CancellationHistory } from "./CancellationControls";
import {
  ProposalComposer,
  ProposalInbox,
  readPendingBooking,
} from "./Rescheduling";
import { CalendarConnection } from "./CalendarConnection";
import {
  LessonPlanHomework,
  LessonPlanIndex,
  useLessonPlans,
} from "./LessonPlanHomework";
import { SharedSettings } from "./SharedSettings";

import {
  canOpenView,
  canonicalHash,
  lessonEventFromHash,
  packFromHash,
  resolveView,
  topicFromHash,
  type View,
} from "./navigation";
import { TopicPracticeBar, Topics, type TopicLoad } from "./Topics.tsx";
import { topicResponseSchema, wordsInTopic, type TopicId } from "./topics";
import { useEnrichment } from "./EnrichmentPanel";
import { wordEntryId } from "./enrichment";
type Role = Session["role"];
type Capture =
  { kind: "closed" } | { kind: "add" } | { kind: "edit"; word: Word };
type NavigationItem = { id: View; label: string; icon: LucideIcon };
const navigation: NavigationItem[] = [
  { id: "today", label: "Today", icon: Sun },
  { id: "lessons", label: "Lessons", icon: CalendarDays },
  { id: "homework", label: "Homework", icon: ListTodo },
  { id: "vocabulary", label: "Vocabulary", icon: BookOpen },
  { id: "topics", label: "Topics", icon: Layers },
  { id: "practice", label: "Practice", icon: Headphones },
  { id: "writing", label: "Writing", icon: PenLine },
  { id: "drills", label: "Drills", icon: ListChecks },
];
const weekDates = studyWeekDates(TODAY);

function Icon({
  icon: Component,
  size = 18,
}: {
  icon: LucideIcon;
  size?: number;
}) {
  return <Component size={size} strokeWidth={1.8} aria-hidden="true" />;
}

function Button({
  children,
  onClick,
  variant = "primary",
  icon,
  disabled = false,
  type = "button",
  className = "",
  label,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "text" | "yellow";
  icon?: LucideIcon;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  label?: string;
}) {
  return (
    <button
      type={type}
      className={`button button-${variant} ${className}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {children}
      {icon && <Icon icon={icon} size={17} />}
    </button>
  );
}

function Heading({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{children}</p>
      </div>
      {action}
    </div>
  );
}

function Status({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "green" | "yellow" | "blue";
}) {
  return <span className={`status status-${tone}`}>{children}</span>;
}

function Empty({
  title,
  children,
  action,
  icon = BookOpen,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="empty">
      <Icon icon={icon} size={28} />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** `he` for Hebrew text, so it gets a Hebrew face and voice. */
const hebrewLang = (label: string) =>
  hebrewText.test(label) ? "he" : undefined;
/**
 * Direction for a block holding a section name. `dir="auto"` on a parent
 * ignores text inside a child `<bdi>`, so the block states it outright.
 */
const sectionDir = (label: string) => (hebrewText.test(label) ? "rtl" : "auto");
/** The quiet English line under a section name, if it has one. */
const sectionGloss = (label: string) =>
  label === UNSORTED ? "Words without a section" : bookletEnglish(label);

/** A section name that keeps its own direction inside the LTR page. */
function SectionName({ label }: { label: string }) {
  return (
    <bdi dir="auto" lang={hebrewLang(label)}>
      {label}
    </bdi>
  );
}

/**
 * The English label under a section name: the booklet's English for booklet
 * headings (`.section-en`), a short note for Unsorted, nothing otherwise.
 */
function SectionEnglish({ label }: { label: string }) {
  const gloss = sectionGloss(label);
  if (!gloss) return null;
  return (
    <span
      className={label === UNSORTED ? "section-note" : "section-en"}
      lang="en"
      dir="ltr"
    >
      {gloss}
    </span>
  );
}

/**
 * The section a search result belongs to: the name in its own direction
 * block, then the booklet's English label as a separate block, never one
 * mixed sentence.
 */
function SectionTag({ label }: { label: string }) {
  const english = bookletEnglish(label);
  return (
    <span className="word-section">
      <span
        className="word-section-name"
        dir={sectionDir(label)}
        lang={hebrewLang(label)}
      >
        {label}
      </span>
      {english && <span lang="en">{english}</span>}
    </span>
  );
}

const sectionStorageKey = "buna-section";
function readStoredSection(): string | null {
  try {
    const stored: unknown = JSON.parse(
      window.sessionStorage.getItem(sectionStorageKey) ?? "null",
    );
    return typeof stored === "string" ? stored : null;
  } catch {
    return null;
  }
}
const count = (value: number) => value.toLocaleString("en-US");
const plural = (value: number, one: string, many: string) =>
  `${count(value)} ${value === 1 ? one : many}`;

function SectionPicker({
  id,
  label,
  sections,
  value,
  allText,
  describe,
  onChange,
  action,
  summary,
  live = false,
}: {
  id: string;
  label: string;
  sections: SectionSummary[];
  value: string | null;
  allText: string;
  describe: (section: SectionSummary) => string;
  onChange: (section: string | null) => void;
  /** An optional button beside the select, e.g. Practice this section. */
  action?: ReactNode;
  /** One line under the select: counts, then the English label. */
  summary: ReactNode;
  /** Announce summary changes politely (Practice rounds). */
  live?: boolean;
}) {
  return (
    <div className="section-picker">
      <label htmlFor={id}>{label}</label>
      <div className="section-picker-row">
        <span className="select-wrap">
          <select
            id={id}
            dir="ltr"
            value={value ?? ""}
            // A live summary announces itself; describing the select with it
            // too would read it twice on every change.
            aria-describedby={live ? undefined : `${id}-summary`}
            onChange={(event) => onChange(event.target.value || null)}
          >
            <option value="" dir="ltr">
              {allText}
            </option>
            {sections.map((section) => (
              <option value={section.label} key={section.label} dir="ltr">
                {`${optionName(section.label)} (${describe(section)})`}
              </option>
            ))}
          </select>
          <ChevronDown size={17} strokeWidth={1.8} aria-hidden="true" />
        </span>
        {action}
      </div>
      <p
        className="section-summary"
        id={`${id}-summary`}
        role={live ? "status" : undefined}
      >
        {summary}
      </p>
    </div>
  );
}

/** "lead · detail · English label", the shared shape of a picker summary. */
function SummaryLine({
  lead,
  detail,
  label,
}: {
  lead: string;
  detail?: readonly string[];
  label: string | null;
}) {
  const gloss = label === null ? undefined : sectionGloss(label);
  return (
    <>
      <strong>{lead}</strong>
      {detail?.map((part) => (
        <Fragment key={part}>
          {" "}
          <span>· {part}</span>
        </Fragment>
      ))}
      {gloss && (
        <>
          {" · "}
          <span lang="en">{gloss}</span>
        </>
      )}
    </>
  );
}

export default function App({
  session,
  workspace,
  onLogout,
}: {
  session: Session;
  workspace: Workspace;
  onLogout: () => Promise<void>;
}) {
  const teacherName = useTeacherName();
  const [state, setState] = useState(workspace.state);
  const revision = useRef(workspace.revision);
  const saving = useRef(false);
  const writingSave = useRef(false);
  const writingGeneration = useRef(0);
  const saveFailed = useRef(false);
  const dirty = useRef(false);
  const draft = useRef(workspace.state);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveStatus, setSaveStatus] = useState("Shared space · Saved");
  const [saveError, setSaveError] = useState(false);
  const role = session.role;
  const [view, setView] = useState(() =>
    resolveView(role, window.location.hash),
  );
  const [topic, setTopic] = useState<TopicId | null>(() =>
    resolveView(role, window.location.hash) === "practice"
      ? topicFromHash(window.location.hash)
      : null,
  );
  const [pack, setPack] = useState<TopicId | null>(() =>
    resolveView(role, window.location.hash) === "topics"
      ? packFromHash(window.location.hash)
      : null,
  );
  const [topicLoad, setTopicLoad] = useState<TopicLoad>({ kind: "loading" });
  const navView = view === "vocab" ? "practice" : view;
  const [vocabReady, setVocabReady] = useState(false);
  const [vocabFlushFailed, setVocabFlushFailed] = useState(false);
  const [vocabFlushToken, setVocabFlushToken] = useState(0);
  const visibleNavigation = navigation.filter((item) =>
    canOpenView(role, item.id),
  );
  const [capture, setCapture] = useState<Capture>({ kind: "closed" });
  const [toast, setToast] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [lessonOpen, setLessonOpen] = useState<Lesson["id"] | null>(null);
  const [homeworkFocus, setHomeworkFocus] = useState<Homework["id"] | null>(
    null,
  );
  // One subject at a time, shared by Vocabulary and Practice for this tab.
  const [chosenSection, setChosenSection] = useState(readStoredSection);
  function chooseSection(next: string | null) {
    setChosenSection(next);
    try {
      window.sessionStorage.setItem(sectionStorageKey, JSON.stringify(next));
    } catch {
      // Private browsing may block storage; the choice still applies here.
    }
  }

  useEffect(() => {
    const change = () => {
      if (window.location.hash.startsWith("#/review/")) return;
      const next = resolveView(role, window.location.hash);
      const eventId = lessonEventFromHash(window.location.hash);
      if (next === "lessons" && eventId) {
        const lesson = draft.current.lessons.find(
          (item) =>
            item.origin.kind === "google" && item.origin.eventId === eventId,
        );
        setLessonOpen(lesson?.id ?? null);
      }
      const canonical = canonicalHash(role, window.location.hash);
      if (window.location.hash !== canonical)
        window.history.replaceState(null, "", canonical);
      setView(next);
      setTopic(next === "practice" ? topicFromHash(canonical) : null);
      setPack(next === "topics" ? packFromHash(canonical) : null);
      setMenuOpen(false);
    };
    change();
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [role]);
  useEffect(() => {
    if (
      view === "lessons" &&
      lessonOpen &&
      lessonEventFromHash(window.location.hash)
    ) {
      document
        .getElementById(`lesson-${lessonOpen}`)
        ?.scrollIntoView({ block: "start" });
    }
  }, [view, lessonOpen]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (view !== "vocab" || role !== "student") {
      setVocabReady(false);
      setVocabFlushFailed(false);
      return;
    }
    let cancelled = false;
    setVocabReady(false);
    setVocabFlushFailed(false);
    void (async () => {
      const settled = await flushPendingDraft({
        isDirty: () => dirty.current,
        isSaving: () => saving.current,
        hasTimer: () => saveTimer.current !== null,
        clearTimer: () => {
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = null;
        },
        hasFailed: () => saveFailed.current,
        persist: () => persist(draft.current),
        wait: () => new Promise((resolve) => setTimeout(resolve, 25)),
      });
      if (cancelled) return;
      setVocabReady(settled);
      setVocabFlushFailed(!settled);
    })();
    return () => {
      cancelled = true;
    };
  }, [view, role, vocabFlushToken]);

  async function persist(next: AppState): Promise<boolean> {
    if (saving.current) return false;
    saving.current = true;
    dirty.current = true;
    saveFailed.current = false;
    setSaveStatus("Saving…");
    setSaveError(false);
    try {
      const saved = await request(
        "/api/state",
        workspaceSchema,
        { state: next, revision: revision.current },
        "PUT",
      );
      revision.current = saved.revision;
      if (draft.current === next) {
        setState(saved.state);
        draft.current = saved.state;
        dirty.current = false;
        setSaveStatus("Shared space · Saved");
        return true;
      }
      saveTimer.current = setTimeout(() => void persist(draft.current), 50);
      return false;
    } catch (error) {
      saveFailed.current = true;
      setSaveStatus(
        error instanceof Error
          ? error.message
          : "Your edit has not been saved.",
      );
      setSaveError(true);
      return false;
    } finally {
      saving.current = false;
    }
  }
  function commit(next: AppState): boolean {
    if (writingSave.current) {
      setToast("The letter is still being saved. That edit was not applied.");
      return false;
    }
    draft.current = next;
    setState(next);
    dirty.current = true;
    setSaveStatus("Unsaved changes…");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void persist(draft.current), 600);
    return true;
  }
  async function submitWriting(task: Homework): Promise<boolean> {
    if (writingSave.current) return false;
    writingGeneration.current += 1;
    writingSave.current = true;
    setSaveError(false);
    saveFailed.current = false;
    try {
      const settled = await flushPendingDraft({
        isDirty: () => dirty.current,
        isSaving: () => saving.current,
        hasTimer: () => saveTimer.current !== null,
        clearTimer: () => {
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = null;
        },
        hasFailed: () => saveFailed.current,
        persist: () => persist(draft.current),
        wait: () => new Promise((resolve) => setTimeout(resolve, 25)),
      });
      if (!settled) {
        setSaveStatus(
          "This letter is still in the editor. The other edit has not been saved.",
        );
        setSaveError(true);
        return false;
      }
      saving.current = true;
      setSaveStatus("Saving…");
      const baseline = draft.current;
      try {
        const saved = await confirmWritingSave({
          task,
          state: baseline,
          revision: revision.current,
          put: (next, nextRevision) =>
            request(
              "/api/state",
              workspaceSchema,
              { state: next, revision: nextRevision },
              "PUT",
            ),
          load: () => request("/api/state", workspaceSchema),
        });
        revision.current = saved.revision;
        const applied = writingSaveResult({
          baseline,
          current: draft.current,
          saved: saved.state,
          task,
        });
        draft.current = applied.state;
        setState(applied.state);
        dirty.current = applied.pending;
        if (applied.pending) {
          setSaveStatus("Unsaved changes…");
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = setTimeout(() => void persist(draft.current), 50);
        } else setSaveStatus("Shared space · Saved");
        return true;
      } catch (error) {
        setSaveStatus(
          error instanceof WritingSaveConflict
            ? error.message
            : error instanceof Error
              ? error.message
              : "Your letter has not been saved.",
        );
        setSaveError(dirty.current);
        return false;
      } finally {
        saving.current = false;
      }
    } finally {
      writingSave.current = false;
    }
  }
  function receiveWorkspace(next: Workspace) {
    if (dirty.current || saving.current || writingSave.current) {
      setToast("Save or discard your pending learning edit first.");
      return;
    }
    if (next.revision < revision.current) return;
    revision.current = next.revision;
    draft.current = next.state;
    setState(next.state);
  }
  async function discardEdit() {
    if (writingSave.current) {
      setToast("The letter is still being saved.");
      return;
    }
    const generation = writingGeneration.current;
    try {
      const next = await request("/api/state", workspaceSchema);
      if (writingGeneration.current !== generation) {
        setToast(
          writingSave.current
            ? "The letter is still being saved."
            : "The letter was saved while this reload was in flight, so the reload was not applied.",
        );
        return;
      }
      revision.current = next.revision;
      draft.current = next.state;
      setState(next.state);
      dirty.current = false;
      setSaveError(false);
      setSaveStatus("Shared space · Saved");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not reload.");
    }
  }
  function exportPending() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "buna-unsaved-data.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (
        dirty.current ||
        saving.current ||
        writingSave.current ||
        document.hidden
      )
        return;
      void request("/api/state", workspaceSchema)
        .then((next) => {
          if (
            !dirty.current &&
            !saving.current &&
            !writingSave.current &&
            next.revision > revision.current
          ) {
            revision.current = next.revision;
            draft.current = next.state;
            setState(next.state);
          }
        })
        .catch(() =>
          setSaveStatus("Connection interrupted. Your next save will retry."),
        );
    }, 10000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const protectDraft = (event: BeforeUnloadEvent) => {
      if (dirty.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", protectDraft);
    return () => window.removeEventListener("beforeunload", protectDraft);
  }, []);
  function go(next: View) {
    if (!canOpenView(role, next)) return;
    if (next !== "homework") setHomeworkFocus(null);
    window.location.hash = `/${next}`;
    setView(next);
    setTopic(null);
    if (next !== "topics") setPack(null);
    setCapture({ kind: "closed" });
    window.scrollTo({ top: 0 });
  }
  /** One commit for every rating, so a finished match card keeps all four. */
  function rateWords(marks: readonly Graded[]) {
    if (!marks.length) return;
    const ratings = new Map(
      marks.map(({ wordId, rating }) => [wordId, rating]),
    );
    commit({
      ...state,
      reviewCount: state.reviewCount + marks.length,
      words: state.words.map((item) => {
        const rating = ratings.get(item.id);
        return rating ? rateWord(item, rating) : item;
      }),
    });
  }
  function goTypePractice() {
    writePracticeMode("type");
    go("practice");
  }
  function showTopics(next: TopicId | null) {
    if (!canOpenView(role, "topics")) return;
    window.location.hash = next ? `/topics?pack=${next}` : "/topics";
    setView("topics");
    setPack(next);
    setTopic(null);
    setCapture({ kind: "closed" });
    window.scrollTo({ top: 0 });
  }
  function studyTopic(id: TopicId) {
    if (!canOpenView(role, "practice")) return;
    window.location.hash = `/practice?topic=${id}`;
    setView("practice");
    setTopic(id);
    setPack(null);
    setCapture({ kind: "closed" });
    window.scrollTo({ top: 0 });
  }
  const loadTopics = useCallback(() => {
    if (role !== "student") return;
    setTopicLoad({ kind: "loading" });
    void request("/api/topics", topicResponseSchema).then(
      (data) => setTopicLoad({ kind: "ready", assignments: data.assignments }),
      (error: unknown) =>
        setTopicLoad({
          kind: "failed",
          message:
            error instanceof Error
              ? error.message
              : "Check your connection and try again.",
        }),
    );
  }, [role]);
  useEffect(() => {
    loadTopics();
  }, [loadTopics]);
  function openHomework(task: Homework) {
    setHomeworkFocus(task.id);
    go("homework");
  }
  function addWord() {
    setCapture({ kind: "add" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openLesson(id: Lesson["id"]) {
    setLessonOpen(id);
    go("lessons");
  }
  const dueWords = state.words.filter((word) => word.due <= TODAY);
  const sections = useMemo(
    () => listSections(state.words, TODAY),
    [state.words],
  );
  const section = sections.some((item) => item.label === chosenSection)
    ? chosenSection
    : null;
  // A chosen section that has emptied is forgotten, in storage too, so it
  // can't come back by itself when a word is later filed under that name.
  const staleSection = chosenSection !== null && section === null;
  useEffect(() => {
    if (staleSection) chooseSection(null);
  }, [staleSection]);
  const pending = state.homework.filter((task) => task.work.kind === "todo");
  const submitted = state.homework.filter(
    (task) => task.work.kind === "submitted",
  );
  const nextLesson = state.lessons
    .filter((lesson) => lesson.status === "booked" && lesson.date >= TODAY)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)[0];
  const agendaDates =
    state.lessons.some((lesson) => weekDates.includes(lesson.date)) ||
    !nextLesson
      ? weekDates
      : studyWeekDates(nextLesson.date);

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="app-header">
        <div className="header-inner">
          <a href="#/today" className="wordmark" aria-label="Bună home">
            <Wordmark />
          </a>
          <nav className="desktop-nav" aria-label="Main navigation">
            {visibleNavigation.map((item) => (
              <a
                href={`#/${item.id}`}
                className={navView === item.id ? "nav-link active" : "nav-link"}
                aria-current={navView === item.id ? "page" : undefined}
                key={item.id}
              >
                <Icon icon={item.icon} />
                {item.label}
              </a>
            ))}
          </nav>
          <div className="profile">
            <span className="account-name">{session.name}</span>
            <button
              className="text-button"
              onClick={async () => {
                if (dirty.current) {
                  setToast(
                    "Save or export your pending edit before signing out.",
                  );
                  return;
                }
                try {
                  await onLogout();
                } catch (error) {
                  setToast(
                    error instanceof Error
                      ? error.message
                      : "Could not sign out. Try again.",
                  );
                }
              }}
            >
              Sign out
            </button>
            <div className="avatar" aria-hidden="true">
              {role === "student" ? "S" : "D"}
            </div>
            <button
              className="icon-button menu-button"
              aria-label="Toggle navigation"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <Icon icon={menuOpen ? X : Menu} size={22} />
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav className="mobile-nav" aria-label="Mobile navigation">
            {visibleNavigation.map((item) => (
              <a
                href={`#/${item.id}`}
                onClick={() => setMenuOpen(false)}
                aria-current={navView === item.id ? "page" : undefined}
                key={item.id}
              >
                <Icon icon={item.icon} />
                {item.label}
              </a>
            ))}
          </nav>
        )}
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <div className="workspace-toolbar">
          <span className="date-label">
            <Icon icon={Sun} size={17} />
            {dateLabel(TODAY, "long")}{" "}
            <span className="date-year">{TODAY.slice(0, 4)}</span>
          </span>
          <div className="toolbar-actions">
            {role === "student" && (
              <button
                className="icon-button settings-button"
                aria-label="Open settings"
                onClick={() => go("settings")}
              >
                <Icon icon={Settings2} />
              </button>
            )}
            {role === "student" && (
              <Button onClick={addWord} icon={Plus}>
                Add a word
              </Button>
            )}
          </div>
        </div>
        <div
          className={`notice sync-status ${saveError ? "save-error" : ""}`}
          role="status"
        >
          <span>{saveStatus}</span>
          {saveError && (
            <>
              <button onClick={() => void persist(state)}>Retry save</button>
              <button onClick={exportPending}>Export pending edit</button>
              <button onClick={() => void discardEdit()}>
                Discard and reload
              </button>
            </>
          )}
        </div>
        {role === "teacher" && (
          <div className="notice teacher-notice">
            <Icon icon={ShieldCheck} />
            <span>
              {teacherName}’s teaching space. Plan lessons, set homework, and
              review Snir’s work.
            </span>
          </div>
        )}
        {capture.kind !== "closed" && (
          <CaptureForm
            key={capture.kind === "edit" ? capture.word.id : "new"}
            editing={capture.kind === "edit" ? capture.word : null}
            words={state.words}
            sections={sectionSuggestions(
              sections
                .filter((item) => item.section !== null)
                .map((item) => item.label),
            )}
            // Only a word added while browsing a section is filed under it.
            defaultSection={
              (view === "vocabulary" || view === "practice") &&
              section !== UNSORTED
                ? section
                : null
            }
            role={role}
            onClose={() => setCapture({ kind: "closed" })}
            onSave={(word) => {
              const accepted = commit({
                ...state,
                words: state.words.some((existing) => existing.id === word.id)
                  ? state.words.map((existing) =>
                      existing.id === word.id ? word : existing,
                    )
                  : [word, ...state.words],
              });
              if (!accepted) return;
              setToast(`“${word.romanian}” saved to your vocabulary.`);
              setCapture({ kind: "closed" });
            }}
          />
        )}
        {view === "today" && (
          <>
            <Heading
              title={
                role === "teacher"
                  ? "Your lessons with Snir."
                  : "Your next step is clear."
              }
            >
              {role === "teacher"
                ? "Prepare the next lesson, review submitted work, and keep the week on track."
                : "Review what’s due, then you’re ready for your next conversation."}
            </Heading>
            <div className="today-grid">
              <div className="today-left">
                {role === "teacher" ? (
                  <section
                    className="teacher-review panel"
                    aria-labelledby="teacher-review-title"
                  >
                    <h2 id="teacher-review-title">Ready for your review</h2>
                    <p>
                      {submitted.length
                        ? `${submitted.length} ${submitted.length === 1 ? "assignment is" : "assignments are"} waiting for your feedback.`
                        : "No submissions are waiting. You can prepare Snir’s next assignment."}
                    </p>
                    {submitted.slice(0, 3).map((task) => (
                      <button
                        className="homework-row"
                        key={task.id}
                        onClick={() => openHomework(task)}
                      >
                        <Icon icon={MessageCircle} size={20} />
                        <span className="row-main">
                          <strong>{task.title}</strong>
                          <span>Submitted by Snir</span>
                        </span>
                        <Icon icon={ChevronRight} size={17} />
                      </button>
                    ))}
                    <Button onClick={() => go("homework")} icon={ArrowRight}>
                      {submitted.length ? "Review homework" : "Open homework"}
                    </Button>
                  </section>
                ) : (
                  <section
                    className="practice-feature"
                    aria-labelledby="daily-practice-title"
                  >
                    <h2 id="daily-practice-title">
                      A little practice.
                      <br />A lot more familiar.
                    </h2>
                    <p>
                      {dueWords.length
                        ? `${dueWords.length} words you’ve collected are ready for another look.`
                        : "You’ve reviewed your words. Add a new one or revisit your collection."}
                    </p>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => go("drills")}
                    >
                      Exam drills
                      <ArrowRight size={15} />
                    </button>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => go("vocab")}
                    >
                      Tap practice
                      <ArrowRight size={15} />
                    </button>
                    <div className="bilingual-preview">
                      <span lang="ro">împreună</span>
                      <ArrowRight
                        aria-hidden="true"
                        size={23}
                        strokeWidth={1.5}
                      />
                      <span>together</span>
                    </div>
                    <div className="feature-bottom">
                      {/* Today counts every due word, so its review starts
                          with all sections, not a section picked earlier. */}
                      <Button
                        onClick={() => {
                          chooseSection(null);
                          go("practice");
                        }}
                        icon={ArrowRight}
                      >
                        Start your review
                      </Button>
                      {dueWords.length > 0 && (
                        <span>
                          <Icon icon={Clock3} size={14} />
                          {/* About 20 seconds a word. */}
                          About {Math.ceil(dueWords.length / 3)} min
                        </span>
                      )}
                    </div>
                  </section>
                )}
                <section
                  className="homework-section"
                  aria-labelledby="homework-title"
                >
                  <div className="section-title">
                    <h2 id="homework-title">
                      {role === "teacher"
                        ? "Snir’s work in progress"
                        : "Before your next lesson"}
                    </h2>
                    <button
                      className="text-link"
                      onClick={() => go("homework")}
                    >
                      All homework
                      <ArrowRight size={15} />
                    </button>
                  </div>
                  {pending.length ? (
                    pending.slice(0, 3).map((task) => (
                      <button
                        className="homework-row"
                        key={task.id}
                        onClick={() => openHomework(task)}
                      >
                        <span className="check-outline" />
                        <span className="row-main">
                          <strong>{task.title}</strong>
                          <span>Due {dateLabel(task.due)}</span>
                        </span>
                        <span className="task-time">{task.minutes} min</span>
                        <Icon icon={ChevronRight} size={17} />
                      </button>
                    ))
                  ) : (
                    <p className="quiet">
                      {role === "teacher"
                        ? "No assignments are in progress. Add homework for the next lesson."
                        : `Your homework is up to date. ${teacherName} can add the next assignment.`}
                    </p>
                  )}
                </section>
              </div>
              <div className="today-right">
                <section className="next-lesson panel">
                  <div className="section-title">
                    <h2>Next lesson</h2>
                    <Status tone="green">
                      {nextLesson ? "Booked" : "Choose a time"}
                    </Status>
                  </div>
                  {nextLesson ? (
                    <>
                      <h3>{nextLesson.title}</h3>
                      <p className="lesson-date">
                        <Icon icon={CalendarDays} size={17} />
                        {dateLabel(nextLesson.date, "long")}
                      </p>
                      <p className="lesson-time">
                        {formatTime(nextLesson.start)}–
                        {formatTime(nextLesson.start + nextLesson.duration)}
                        <span>{nextLesson.duration} minutes · Israel time</span>
                      </p>
                      <div className="lesson-person">
                        <span className="teacher-avatar">
                          <GraduationCap size={18} />
                        </span>
                        <span>
                          {role === "teacher" ? "Snir" : teacherName}
                          <small>
                            {nextLesson.origin.kind === "google"
                              ? "Imported from Google Calendar"
                              : "Private lesson"}
                          </small>
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() => openLesson(nextLesson.id)}
                        icon={ArrowRight}
                      >
                        {role === "teacher"
                          ? "Open lesson notes"
                          : "Prepare for your lesson"}
                      </Button>
                    </>
                  ) : (
                    <Button onClick={() => go("lessons")} icon={ArrowRight}>
                      Find a lesson time
                    </Button>
                  )}
                </section>
                <section className="week-panel panel">
                  <div className="section-title">
                    <h2>
                      {agendaDates[0] === weekDates[0]
                        ? "Your week"
                        : "Next lesson week"}
                    </h2>
                    <button className="text-link" onClick={() => go("lessons")}>
                      Plan
                      <ArrowRight size={15} />
                    </button>
                  </div>
                  <p className="quiet">
                    {
                      state.lessons.filter((lesson) =>
                        agendaDates.includes(lesson.date),
                      ).length
                    }{" "}
                    lessons planned · {dateLabel(agendaDates[0] ?? TODAY)}–
                    {dateLabel(agendaDates[4] ?? TODAY)}
                  </p>
                  <div className="week-strip">
                    {agendaDates.map((date, index) => {
                      const lesson = state.lessons.find(
                        (item) => item.date === date,
                      );
                      return (
                        <button
                          className={`week-day ${date === TODAY ? "current" : ""} ${lesson?.status === "completed" ? "completed" : ""}`}
                          key={date}
                          onClick={() =>
                            lesson ? openLesson(lesson.id) : go("lessons")
                          }
                        >
                          <span>
                            {["Sun", "Mon", "Tue", "Wed", "Thu"][index]}
                          </span>
                          <strong>{Number(date.slice(-2))}</strong>
                          <span className="week-day-foot">
                            {lesson?.status === "completed" ? (
                              <>
                                <Icon icon={Check} size={17} />
                                <span className="sr-only">
                                  {formatTime(lesson.start)}, completed
                                </span>
                              </>
                            ) : lesson ? (
                              formatTime(lesson.start)
                            ) : (
                              <>
                                <Icon icon={Plus} size={16} />
                                <span className="sr-only">choose a lesson</span>
                              </>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="week-caption">
                    <span className="small-dot" />
                    Usual hours: Sun–Thu · 08:00–15:30
                  </div>
                </section>
              </div>
            </div>
            {role === "student" && (
              <section className="recent-vocabulary">
                <div className="section-title">
                  <div>
                    <h2>Words you’re making your own</h2>
                    <p className="quiet">
                      Keep the words you meet. Come back to them here.
                    </p>
                  </div>
                  <button
                    className="text-link"
                    onClick={() => go("vocabulary")}
                  >
                    Your vocabulary
                    <ArrowRight size={15} />
                  </button>
                </div>
                <div className="word-preview-list">
                  {state.words.slice(0, 3).map((word) => (
                    <button
                      className="word-preview"
                      key={word.id}
                      onClick={() => go("vocabulary")}
                    >
                      <span lang="ro">{word.romanian}</span>
                      <span>{word.meaning}</span>
                      <Icon icon={ArrowRight} size={17} />
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
        {view === "vocabulary" && (
          <Vocabulary
            words={state.words}
            sections={sections}
            section={section}
            onSection={chooseSection}
            role={role}
            onAdd={addWord}
            onPractice={() => go("practice")}
            onEdit={(word) => {
              setCapture({ kind: "edit", word });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onConfirm={(word) => {
              const accepted = commit({
                ...state,
                words: state.words.map((item) =>
                  item.id === word.id
                    ? { ...item, reviewedByTeacher: true }
                    : item,
                ),
              });
              if (!accepted) return;
              setToast(`Meaning marked as checked by ${teacherName}.`);
            }}
          />
        )}
        {view === "drills" && role === "student" && (
          <ExamDrills onPractice={() => go("practice")} />
        )}
        {view === "vocab" &&
          role === "student" &&
          !vocabReady &&
          !vocabFlushFailed && (
            <p className="quiet" role="status">
              Loading tap practice…
            </p>
          )}
        {view === "vocab" && role === "student" && vocabFlushFailed && (
          <section className="empty panel vocab-empty">
            <h2>Tap practice could not load</h2>
            <p>Your latest words have not been saved yet.</p>
            <div className="button-row">
              <button
                type="button"
                className="button button-primary"
                onClick={() => setVocabFlushToken((token) => token + 1)}
              >
                Try again
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={goTypePractice}
              >
                Back to Type practice
              </button>
            </div>
          </section>
        )}
        {view === "vocab" && role === "student" && vocabReady && (
          <VocabDrills
            words={state.words}
            onRate={rateWords}
            onPractice={goTypePractice}
          />
        )}
        {view === "topics" && (
          <Topics
            words={state.words}
            load={topicLoad}
            pack={pack}
            onPack={showTopics}
            onCoverage={() => showTopics(null)}
            onStudy={studyTopic}
            onRetry={loadTopics}
          />
        )}
        {view === "practice" && topic && topicLoad.kind !== "ready" && (
          <Topics
            words={state.words}
            load={topicLoad}
            pack={null}
            onPack={showTopics}
            onCoverage={() => showTopics(null)}
            onStudy={studyTopic}
            onRetry={loadTopics}
          />
        )}
        {view === "practice" && (!topic || topicLoad.kind === "ready") && (
          <Practice
            key={topic ?? "all"}
            words={
              topic && topicLoad.kind === "ready"
                ? wordsInTopic(state.words, topicLoad.assignments, topic)
                : state.words
            }
            topic={topic}
            sections={sections}
            section={section}
            onSection={chooseSection}
            onTopicCoverage={() => topic && showTopics(topic)}
            onAllWords={() => {
              chooseSection(null);
              go("practice");
            }}
            onRate={(word, rating) => rateWords([{ wordId: word.id, rating }])}
            onVocabulary={() => go("vocabulary")}
            onTapPractice={() => go("vocab")}
            onAdd={addWord}
            formOpen={capture.kind !== "closed"}
          />
        )}
        {view === "writing" && (
          <WritingPractice
            onSubmit={async (task) => {
              const accepted = await submitWriting(task);
              if (!accepted) {
                setToast(
                  "This letter is still in the editor. It has not been submitted.",
                );
                return false;
              }
              openHomework(task);
              setToast(`Submitted. ${teacherName} can mark the four criteria.`);
              return true;
            }}
          />
        )}
        {view === "homework" && (
          <HomeworkView
            initialTaskId={homeworkFocus}
            tasks={state.homework}
            role={role}
            onChange={(tasks) => commit({ ...state, homework: tasks })}
            notify={setToast}
            onAddWord={addWord}
          />
        )}
        {view === "lessons" && (
          <Lessons
            lessons={state.lessons}
            role={role}
            opened={lessonOpen}
            onOpen={setLessonOpen}
            onChange={(lessons) => commit({ ...state, lessons })}
            notify={setToast}
            onHomework={() => go("homework")}
            onWorkspace={receiveWorkspace}
            canChange={() =>
              !dirty.current && !saving.current && !writingSave.current
            }
          />
        )}
        {view === "settings" && (
          <>
            <SharedSettings
              state={state}
              role={role}
              revision={() => revision.current}
              onWorkspace={receiveWorkspace}
              canChange={() =>
                !dirty.current && !saving.current && !writingSave.current
              }
            />
            <Settings state={state} role={role} />
          </>
        )}
        <footer className="app-footer">
          <span>
            <span className="small-dot" />
            Romanian, together.
          </span>
          <span>
            Shared learning space <span aria-hidden="true">·</span> Israel time{" "}
            <span aria-hidden="true">·</span> <Credit />
          </span>
          <a href="/privacy.html">Privacy and your data</a>
        </footer>
      </main>
      {toast && (
        <div className="toast" role="status">
          <Icon icon={CircleCheck} size={19} />
          <span>{toast}</span>
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <Icon icon={X} size={16} />
          </button>
        </div>
      )}
    </>
  );
}

type FormError =
  | { field: "english"; problem: GlossProblem }
  | { field: "form"; message: string };

function CaptureForm({
  editing,
  words,
  sections,
  defaultSection,
  role,
  onClose,
  onSave,
}: {
  editing: Word | null;
  words: Word[];
  sections: string[];
  defaultSection: string | null;
  role: Role;
  onClose: () => void;
  onSave: (word: Word) => void;
}) {
  const [romanian, setRomanian] = useState(editing?.romanian ?? "");
  const [meaning, setMeaning] = useState(editing?.meaning ?? "");
  const [example, setExample] = useState(editing?.example ?? "");
  const [connection, setConnection] = useState(editing?.connection ?? "");
  // null until typed: the field mirrors a meaning that is already English,
  // including a stored gloss that is only a copy of the meaning.
  const [englishDraft, setEnglishDraft] = useState<string | null>(
    editing?.english && editing.english !== editing.meaning
      ? editing.english
      : null,
  );
  const english = englishDraft ?? (englishGlossProblem(meaning) ? "" : meaning);
  const [sectionText, setSectionText] = useState(
    (editing ? editing.section : defaultSection) ?? "",
  );
  const [error, setError] = useState<FormError | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const englishInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const englishProblem = englishGlossProblem(english);
  const englishInvalid = error?.field === "english";
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!romanian.trim() || !meaning.trim()) {
      setError({
        field: "form",
        message: "Add both the Romanian word and its meaning.",
      });
      return;
    }
    const duplicate = words.find(
      (word) =>
        word.id !== editing?.id &&
        word.romanian.normalize("NFC").toLocaleLowerCase("ro") ===
          romanian.trim().normalize("NFC").toLocaleLowerCase("ro"),
    );
    if (duplicate) {
      setError({
        field: "form",
        message: `“${duplicate.romanian}” is already in your vocabulary. Open that entry to edit its meaning.`,
      });
      return;
    }
    if (englishProblem) {
      setError({ field: "english", problem: englishProblem });
      englishInput.current?.focus();
      return;
    }
    const fields = {
      romanian: romanian.trim(),
      meaning: meaning.trim(),
      english: english.trim(),
      example: example.trim(),
      connection: connection.trim(),
      section: normalizeSection(sectionText),
    };
    onSave(
      editing
        ? {
            ...editing,
            ...fields,
            reviewedByTeacher:
              role === "teacher" ||
              (editing.reviewedByTeacher && sameWordText(editing, fields)),
          }
        : { ...createWord(fields), reviewedByTeacher: role === "teacher" },
    );
  }
  // Confirms what the typed name will file the word under.
  const typedSection = normalizeSection(sectionText);
  const typedEnglish = bookletEnglish(typedSection);
  const sectionHint =
    typedSection === null
      ? `Optional. The subject to study this word with. Words without one appear under ${UNSORTED}.`
      : typedEnglish
        ? `Booklet section · ${typedEnglish}`
        : sections.includes(typedSection)
          ? "One of your sections"
          : "A new section, listed after the booklet ones";
  return (
    <section className="capture-panel" aria-labelledby="capture-heading">
      <div className="section-title">
        <div>
          <h2 id="capture-heading">
            {editing ? "Edit your word" : "Keep a new word"}
          </h2>
          <p className="quiet">
            A word or a phrase. A meaning that makes sense to you.
          </p>
        </div>
        <button
          className="icon-button"
          aria-label="Close word form"
          onClick={onClose}
        >
          <Icon icon={X} />
        </button>
      </div>
      <form onSubmit={submit}>
        <div className="capture-fields">
          <label>
            Romanian word or phrase
            <input
              ref={input}
              lang="ro"
              value={romanian}
              onChange={(event) => {
                setRomanian(event.target.value);
                setError(null);
              }}
              placeholder="e.g. împreună"
              required
              maxLength={160}
            />
          </label>
          <label>
            Meaning
            <input
              value={meaning}
              onChange={(event) => {
                setMeaning(event.target.value);
                setError(null);
              }}
              placeholder="e.g. together"
              required
              maxLength={300}
            />
          </label>
        </div>
        <div className="connection-field">
          <label htmlFor="word-english">English meaning</label>
          <input
            ref={englishInput}
            id="word-english"
            lang="en"
            dir="ltr"
            value={english}
            onChange={(event) => {
              setEnglishDraft(event.target.value);
              setError(null);
            }}
            placeholder="e.g. together"
            autoCapitalize="none"
            aria-required="true"
            aria-invalid={englishInvalid || undefined}
            aria-describedby={
              englishInvalid ? "english-help word-form-error" : "english-help"
            }
            maxLength={300}
          />
          {/* The gloss error sits by its field: on a phone the form's own
              error line is below the fold once focus moves up here. */}
          {error?.field === "english" && (
            <p id="word-form-error" className="form-error" role="alert">
              {glossProblemCopy[error.problem]}
            </p>
          )}
          <p id="english-help" className="field-hint">
            Required. Filled in from the meaning when the meaning is already in
            English.
          </p>
        </div>
        <div className="connection-field">
          <label htmlFor="word-connection">Connection</label>
          <input
            id="word-connection"
            value={connection}
            onChange={(event) => setConnection(event.target.value)}
            placeholder="A familiar word, image, person, or memory…"
            aria-describedby="connection-help"
            dir="auto"
            maxLength={500}
          />
          <p id="connection-help" className="field-hint">
            Optional. What’s the first thing that comes to mind when you see
            this word?
          </p>
        </div>
        <div className="connection-field">
          <label htmlFor="word-section">Section</label>
          <span className="select-wrap combo-wrap">
            <input
              id="word-section"
              list="word-section-options"
              value={sectionText}
              onChange={(event) => setSectionText(event.target.value)}
              dir="auto"
              lang={hebrewLang(sectionText)}
              placeholder="Choose a booklet section or type one"
              aria-describedby="section-help"
              autoComplete="off"
              maxLength={40}
            />
            <ChevronDown size={17} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <datalist id="word-section-options">
            {sections.map((label) => (
              <option value={label} label={bookletEnglish(label)} key={label} />
            ))}
          </datalist>
          {/* Read with the field (aria-describedby), not live: a live hint
              would speak on every keystroke. */}
          <p id="section-help" className="field-hint">
            {sectionHint}
          </p>
        </div>
        <details className="example-details" open={!!editing?.example}>
          <summary>
            Add an example or a note <span>Optional</span>
          </summary>
          <label className="sr-only" htmlFor="example">
            Example sentence or note
          </label>
          <input
            id="example"
            value={example}
            onChange={(event) => setExample(event.target.value)}
            placeholder="A sentence using the word, or where you heard it…"
            maxLength={500}
          />
        </details>
        {error?.field === "form" && (
          <p id="word-form-error" className="form-error" role="alert">
            {error.message}
          </p>
        )}
        <div className="form-actions">
          <span className="quiet">
            <Icon icon={BookOpen} size={15} />
            New words join your review queue.
          </span>
          <Button variant="text" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" icon={Check}>
            {editing ? "Save changes" : "Save word"}
          </Button>
        </div>
      </form>
    </section>
  );
}

function Vocabulary({
  words: allWords,
  sections,
  section,
  onSection,
  role,
  onAdd,
  onPractice,
  onEdit,
  onConfirm,
}: {
  words: Word[];
  sections: SectionSummary[];
  section: string | null;
  onSection: (section: string | null) => void;
  role: Role;
  onAdd: () => void;
  onPractice: () => void;
  onEdit: (word: Word) => void;
  onConfirm: (word: Word) => void;
}) {
  const teacherName = useTeacherName();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "due" | "unchecked">("all");
  const [expanded, setExpanded] = useState<Word["id"] | null>(null);
  const words = wordsInSection(allWords, section);
  const current = sections.find((item) => item.label === section);
  const search = query.trim().toLocaleLowerCase();
  const grouped = section === null && !search;
  const filtered = words.filter(
    (word) =>
      `${word.romanian} ${word.meaning} ${word.english} ${word.connection}`
        .toLocaleLowerCase()
        .includes(search) &&
      (filter === "due"
        ? word.due <= TODAY
        : filter === "unchecked"
          ? !word.reviewedByTeacher
          : true),
  );
  // One pass over the filtered words, then each heading looks its rows up.
  const groups = new Map<string, Word[]>();
  if (grouped)
    for (const word of filtered) {
      const rows = groups.get(sectionOf(word));
      if (rows) rows.push(word);
      else groups.set(sectionOf(word), [word]);
    }
  const row = (word: Word) => {
    const english = englishLine(word);
    return (
      <div className="vocab-entry" key={word.id}>
        <div className="vocab-row">
          <button
            className="word-title"
            lang="ro"
            aria-expanded={expanded === word.id}
            onClick={() => setExpanded(expanded === word.id ? null : word.id)}
          >
            {word.romanian}
            <span>
              <Icon
                icon={word.source === "lesson" ? GraduationCap : Pencil}
                size={13}
              />
              {word.source === "lesson" ? "From a lesson" : "Added by you"}
            </span>
          </button>
          <span className="word-meaning">
            <bdi dir="auto" lang={hebrewLang(word.meaning)}>
              {word.meaning}
            </bdi>
            {english && (
              <span className="word-english" lang="en" dir="ltr">
                {english}
              </span>
            )}
            {!grouped && section === null && (
              <SectionTag label={sectionOf(word)} />
            )}
          </span>
          <span className="vocab-stage">
            <Status
              tone={
                word.stage === "familiar"
                  ? "green"
                  : word.stage === "new"
                    ? "yellow"
                    : "blue"
              }
            >
              {word.stage === "familiar"
                ? "Familiar"
                : word.stage === "new"
                  ? "New word"
                  : "Learning"}
            </Status>
            <small>
              {word.due <= TODAY
                ? "Review today"
                : `Review ${dateLabel(word.due)}`}
            </small>
          </span>
          <button
            className="icon-button"
            aria-label={`Edit ${word.romanian}`}
            onClick={() => onEdit(word)}
          >
            <Icon icon={Pencil} size={17} />
          </button>
        </div>
        {expanded === word.id && (
          <div className="word-detail">
            <div>
              <RomanianSpeech text={word.romanian} />
              {word.connection && (
                <div className="word-connection">
                  <span className="quiet">Your connection</span>
                  <p dir="auto">{word.connection}</p>
                </div>
              )}
              <span className="quiet">Example or note</span>
              <p lang="ro">
                {word.example ||
                  "Add a sentence from your next lesson to remember this word in context."}
              </p>
            </div>
            <div>
              {word.reviewedByTeacher ? (
                <span className="teacher-checked">
                  <Icon icon={CheckCheck} size={16} />
                  Meaning checked by {teacherName}
                </span>
              ) : role === "teacher" ? (
                <Button
                  variant="secondary"
                  onClick={() => onConfirm(word)}
                  icon={Check}
                >
                  Confirm meaning
                </Button>
              ) : (
                <span className="quiet">
                  Meaning awaits {teacherName}’s review.
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };
  return (
    <>
      <Heading
        title="Words worth keeping."
        action={
          // With a section chosen, the picker's own action practises it.
          section === null && (
            <Button variant="secondary" onClick={onPractice} icon={ArrowRight}>
              Review your words
            </Button>
          )
        }
      >
        {`${count(allWords.length)} words and phrases, collected one conversation at a time.`}
      </Heading>
      <div className="section-tools">
        <SectionPicker
          id="vocabulary-section"
          label="Section"
          sections={sections}
          value={section}
          allText={`All sections (${count(allWords.length)})`}
          describe={(item) => count(item.count)}
          onChange={(next) => {
            onSection(next);
            setExpanded(null);
          }}
          action={
            current && (
              <Button
                variant="secondary"
                icon={Headphones}
                // The name starts with the visible text (WCAG 2.5.3).
                label={`Practice this section: ${current.label}, ${plural(current.due, "word", "words")} due`}
                onClick={onPractice}
              >
                Practice this section
              </Button>
            )
          }
          summary={
            current ? (
              <SummaryLine
                lead={plural(current.count, "word", "words")}
                detail={[`${count(current.due)} due today`]}
                label={current.label}
              />
            ) : (
              <SummaryLine
                lead={plural(allWords.length, "word", "words")}
                detail={[
                  `${count(sections.reduce((sum, item) => sum + item.due, 0))} due today`,
                  plural(sections.length, "section", "sections"),
                ]}
                label={null}
              />
            )
          }
        />
      </div>
      <div className="vocabulary-tools">
        <div className="segmented" aria-label="Vocabulary filters">
          {(
            [
              { id: "all", text: "All words", count: words.length },
              {
                id: "due",
                text: "Due today",
                count: words.filter((word) => word.due <= TODAY).length,
              },
              {
                id: "unchecked",
                text: `Awaiting ${teacherName}`,
                count: words.filter((word) => !word.reviewedByTeacher).length,
              },
            ] as const
          ).map((item) => (
            <button
              aria-pressed={filter === item.id}
              className={filter === item.id ? "selected" : ""}
              onClick={() => setFilter(item.id)}
              key={item.id}
            >
              {item.text}
              <span>{item.count}</span>
            </button>
          ))}
        </div>
        <label className="search-field">
          <Icon icon={Search} size={18} />
          <span className="sr-only">Search vocabulary</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a word or meaning"
          />
        </label>
      </div>
      <div className="vocabulary-table">
        <div className="vocab-table-heading">
          <span>Romanian</span>
          <span>Meaning</span>
          <span>Practice</span>
          <span />
        </div>
        {grouped
          ? sections.map((group, index) => {
              const rows = groups.get(group.label);
              if (!rows) return null;
              return (
                <section
                  className="vocab-group"
                  aria-labelledby={`vocab-group-${index}`}
                  key={group.label}
                >
                  <div className="vocab-group-heading">
                    <div className="section-identity">
                      <h2
                        id={`vocab-group-${index}`}
                        className="section-name"
                        dir={sectionDir(group.label)}
                        lang={hebrewLang(group.label)}
                      >
                        <SectionName label={group.label} />
                      </h2>
                      <SectionEnglish label={group.label} />
                    </div>
                    <span className="section-count">
                      {plural(rows.length, "word", "words")}
                    </span>
                  </div>
                  {rows.map(row)}
                </section>
              );
            })
          : filtered.map(row)}
        {!filtered.length &&
          (search ? (
            <Empty
              title="No matching words yet"
              action={
                <Button onClick={() => setQuery("")} icon={X}>
                  Clear search
                </Button>
              }
            >
              Try another spelling or search by meaning.
            </Empty>
          ) : words.length ? (
            // Words exist here; only the filter hides them.
            <Empty
              title={
                filter === "due"
                  ? "Nothing due here today."
                  : "Every word here is checked."
              }
              action={
                <Button onClick={() => setFilter("all")} icon={ArrowRight}>
                  Show all words
                </Button>
              }
            >
              {`${plural(words.length, "word", "words")} ${words.length === 1 ? "is" : "are"} under All words.`}
            </Empty>
          ) : (
            <Empty
              title="A little space for new words"
              action={
                <Button onClick={onAdd} icon={Plus}>
                  Add your first word
                </Button>
              }
            >
              Add a word and its meaning. It will be ready to practice here.
            </Empty>
          ))}
      </div>
      <div className="inline-tip">
        <Icon icon={Lightbulb} size={18} />
        <p>
          Keep whole phrases too. A useful expression can be easier to bring
          into a conversation than an isolated word.
        </p>
      </div>
    </>
  );
}

const sessionOutcomes = {
  easy: {
    label: "Remembered",
    tone: "status-green",
    one: "remembered",
    many: "remembered",
  },
  difficult: {
    label: "Tomorrow",
    tone: "status-yellow",
    one: "returns tomorrow",
    many: "return tomorrow",
  },
  forgot: {
    label: "Again today",
    tone: "",
    one: "comes back later today",
    many: "come back later today",
  },
} satisfies Record<
  Rating,
  { label: string; tone: string; one: string; many: string }
>;

function sessionSentence(outcomes: PracticeSession["outcomes"]) {
  const ratings = [...outcomes.values()];
  const parts = (["easy", "difficult", "forgot"] as const).flatMap((rating) => {
    const count = ratings.filter((value) => value === rating).length;
    const { one, many } = sessionOutcomes[rating];
    return count ? [`${count} ${count === 1 ? one : many}`] : [];
  });
  const list =
    parts.length > 1
      ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
      : (parts[0] ?? "");
  const total = outcomes.size;
  return `You practiced ${total} ${total === 1 ? "word" : "words"}. ${list.charAt(0).toUpperCase()}${list.slice(1)}.`;
}

function readPracticeMode(): PracticeMode {
  try {
    return parsePracticeMode(
      window.localStorage.getItem(practiceModeStorageKey),
    );
  } catch {
    return "type";
  }
}

function readSentenceTurns(): SentenceTurns {
  try {
    return parseSentenceTurns(window.localStorage.getItem(sentenceTurnsKey));
  } catch {
    return {};
  }
}

type SentenceData =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; index: SentenceIndex }
  | { kind: "failed"; message: string };

function Practice({
  words: allWords,
  topic,
  sections,
  section,
  onSection,
  onTopicCoverage,
  onAllWords,
  onRate,
  onVocabulary,
  onTapPractice,
  onAdd,
  formOpen,
}: {
  words: Word[];
  topic: TopicId | null;
  sections: SectionSummary[];
  section: string | null;
  onSection: (section: string | null) => void;
  onTopicCoverage: () => void;
  onAllWords: () => void;
  onRate: (word: Word, rating: Rating) => void;
  onVocabulary: () => void;
  onTapPractice: () => void;
  onAdd: () => void;
  /** The word form is open: practice shortcuts stay off. */
  formOpen: boolean;
}) {
  const topicMode = topic !== null;
  const words = topicMode ? allWords : wordsInSection(allWords, section);
  const scopeLabel = topicMode
    ? "this topic"
    : section === null
      ? "all sections"
      : "this section";
  const namedScope = topicMode || section !== null;
  const dueIn = (scope: readonly Word[]) =>
    scope.filter((word) => word.due <= TODAY).length;
  const [mode, setMode] = useState<PracticeMode>(readPracticeMode);
  const [sentences, setSentences] = useState<SentenceData>(() => {
    const index = loadedSentences();
    return index ? { kind: "ready", index } : { kind: "idle" };
  });
  const sentenceIndex = sentences.kind === "ready" ? sentences.index : null;
  /** Each word's finished Sentence cards, so its next card shows another sentence. */
  const [turns, setTurns] = useState(readSentenceTurns);
  /** The words a round can use; Sentence mode keeps those with a sentence. */
  const inScope = (
    list: readonly Word[],
    inMode = mode,
    index = sentenceIndex,
  ): readonly Word[] => roundScope(list, inMode, index);
  const scope = inScope(words);
  /** Picker counts follow the round, but don't drop to 0 while sentences load. */
  const countScope = (list: readonly Word[]) =>
    sentenceIndex || mode !== "sentence" ? inScope(list) : list;
  const [session, setSession] = useState(() =>
    startPracticeSession(scope, Math.random, { today: TODAY }),
  );
  const [reverse, setReverse] = useState(false);
  // One polite status line for flips and grades. The counter makes a repeated
  // message ("Flip the card first") a new text, so it is read again.
  const [announcement, setAnnouncement] = useState({ text: "", count: 0 });
  function announce(text: string) {
    setAnnouncement(({ count }) => ({ text, count: count + 1 }));
  }
  function chooseMode(next: PracticeMode) {
    setMode(next);
    writePracticeMode(next);
    // Type and Flip share a round; Sentence has its own scope, so crossing
    // into or out of it starts a new round. Answers given so far are saved.
    if ((next === "sentence") === (mode === "sentence")) return;
    if (next !== "sentence") startRound(words);
    else if (sentenceIndex) startRound(inScope(words, next));
    else openSentences();
  }
  // The load resolves after renders that may have changed the section, so it
  // reads the latest words and mode, as `usePracticeKeys` reads its handler.
  const latest = useRef({ words, mode });
  useLayoutEffect(() => {
    latest.current = { words, mode };
  });
  function openSentences() {
    setSentences({ kind: "loading" });
    loadSentences().then(
      (index) => {
        setSentences({ kind: "ready", index });
        const { words, mode } = latest.current;
        if (mode === "sentence") startRound(inScope(words, mode, index));
      },
      (error: unknown) =>
        setSentences({
          kind: "failed",
          message:
            error instanceof ApiError
              ? error.message
              : "Check your connection and try again.",
        }),
    );
  }
  // A Sentence mode saved from an earlier visit loads its sentences on mount.
  useEffect(() => {
    if (latest.current.mode === "sentence" && !loadedSentences())
      openSentences();
  }, []);
  // Each new round remounts the card; `fromPicker` keeps focus on the select.
  // `due` is the scope's due count when the round began, because ratings move
  // words to later dates while the round runs.
  const [round, setRound] = useState(() => ({
    id: 0,
    includeNotDue: false,
    fromPicker: false,
    due: dueIn(scope),
  }));
  function startRound(
    scope: readonly Word[],
    includeNotDue = false,
    fromPicker = false,
  ) {
    setSession(
      startPracticeSession(scope, Math.random, { includeNotDue, today: TODAY }),
    );
    setRound((current) => ({
      id: current.id + 1,
      includeNotDue,
      fromPicker,
      due: dueIn(scope),
    }));
  }
  const dueCount = dueIn(scope);
  const nextDue = scope.reduce<string | null>(
    (earliest, word) =>
      earliest === null || word.due < earliest ? word.due : earliest,
    null,
  );
  const { items, index, outcomes } = session;
  const item = items[index];
  // One request per round; every card reads its word from the result.
  const enrichment = useEnrichment(
    { keys: items.map((entry) => wordEntryId(entry.word.romanian)) },
    round.id,
  );
  const cardEnrichment = item && enrichment[wordEntryId(item.word.romanian)];
  const score = scorePracticeSession(session);
  const roundSize = items.filter((entry) => !entry.again).length;
  const reviewed = session.attempts.filter((entry) => !entry.again).length;
  function rate(rating: Rating) {
    if (!item) return;
    if (ratingReschedules(item.word, rating, TODAY)) onRate(item.word, rating);
    if (mode === "sentence") {
      const taken = nextTurns(turns, item.word.id);
      setTurns(taken);
      try {
        window.localStorage.setItem(sentenceTurnsKey, JSON.stringify(taken));
      } catch {
        // Storage can be unavailable in private browsing; turns still rotate this visit.
      }
    }
    const next = advancePracticeSession(session, rating);
    setSession(next);
    if (round.fromPicker) setRound({ ...round, fromPicker: false });
    return next;
  }
  function grade(choice: FlipGrade) {
    const next = rate(flipRatings[choice]);
    if (!next) return;
    const upcoming = next.items[next.index];
    announce(
      upcoming
        ? `${gradeLabels[choice]}. Next: ${reverse ? upcoming.word.meaning : upcoming.word.romanian}, word ${next.index + 1} of ${next.items.length}`
        : `${gradeLabels[choice]}. Round complete.`,
    );
  }
  const finished = !item && index > 0;
  const sentence =
    item && mode === "sentence" && sentenceIndex
      ? sentenceFor(sentenceIndex, item.word, turns[item.word.id])
      : null;
  const nextReview =
    nextDue && nextDue > TODAY ? [`next review ${dateLabel(nextDue)}`] : [];
  const waitingSentences = mode === "sentence" && sentences.kind !== "ready";
  const withoutSentence = dueIn(words) - dueCount;
  const sentenceCount =
    mode === "sentence" && sentenceIndex && scope.length < words.length
      ? [
          `sentences for ${count(scope.length)} of ${plural(words.length, "word", "words")}`,
        ]
      : [];
  const roundStatus: { lead: string; detail?: readonly string[] } =
    waitingSentences
      ? {
          lead:
            sentences.kind === "failed"
              ? "Sentences could not load"
              : "Loading sentences",
        }
      : finished
        ? {
            lead: "Round finished",
            detail: [
              dueCount
                ? `${plural(dueCount, "due word", "due words")} still waiting in ${scopeLabel}`
                : "nothing left due today",
            ],
          }
        : !items.length
          ? scope.length
            ? {
                lead: "No words due today",
                detail: [...nextReview, ...sentenceCount],
              }
            : words.length && mode === "sentence"
              ? { lead: "No sentences yet" }
              : { lead: "No words yet" }
          : round.includeNotDue
            ? {
                lead: `Going over ${plural(roundSize, "word", "words")}`,
                detail: ["earliest due first", ...sentenceCount],
              }
            : {
                lead: plural(round.due, "due word", "due words"),
                detail: sentenceCount,
              };
  const goOver = (label: string) => (
    <Button onClick={() => startRound(scope, true)} icon={ArrowRight}>
      {label}
    </Button>
  );
  const practiced = [
    ...new Map(items.map((entry) => [entry.word.id, entry.word])).values(),
  ].filter((word) => outcomes.has(word.id));
  const actions = (
    <div className="button-row">
      <Button variant="secondary" onClick={onVocabulary}>
        Your vocabulary
      </Button>
      {dueCount ? (
        <Button onClick={() => startRound(scope)} icon={ArrowRight}>
          Review remaining words
        </Button>
      ) : namedScope && scope.length ? (
        // Only reached after a finished round: nothing is left due here.
        goOver(
          topicMode ? "Go over this topic again" : "Go over this section again",
        )
      ) : (
        <Button onClick={onAdd} icon={Plus}>
          Add a word
        </Button>
      )}
    </div>
  );
  const typeInstead = mode === "sentence" && (
    <button
      className="text-link practice-type-instead"
      onClick={() => chooseMode("type")}
    >
      Practise in Type mode
      <Icon icon={ArrowRight} size={15} />
    </button>
  );
  return (
    <>
      <Heading
        title="Make the words familiar."
        action={
          <button type="button" className="text-link" onClick={onTapPractice}>
            Tap practice
            <Icon icon={ArrowRight} size={15} />
          </button>
        }
      >
        Every due word here, in one round. Recall, listen, and try the tricky
        ones again.
      </Heading>
      <div className="practice-layout">
        <section className="review-workspace" aria-label="Practice round">
          {/* The section is the round's scope, so it heads the card. It sits
              outside the remounted recall card, so focus stays on the select
              when a new round starts. */}
          {topic ? (
            <TopicPracticeBar
              id={topic}
              onCoverage={onTopicCoverage}
              onAllWords={onAllWords}
              summary={<SummaryLine {...roundStatus} label={null} />}
            />
          ) : (
            <SectionPicker
              id="practice-section"
              label="Practising"
              sections={sections}
              value={section}
              allText={`All sections (${count(dueIn(countScope(allWords)))} due)`}
              describe={(item) =>
                `${count(dueIn(countScope(wordsInSection(allWords, item.label))))} due`
              }
              onChange={(next) => {
                onSection(next);
                startRound(
                  inScope(wordsInSection(allWords, next)),
                  false,
                  true,
                );
              }}
              summary={<SummaryLine {...roundStatus} label={section} />}
              live
            />
          )}
          {waitingSentences ? (
            sentences.kind === "failed" ? (
              <Empty
                title="Sentences could not load."
                action={
                  <div className="button-row">
                    <Button variant="secondary" onClick={openSentences}>
                      Try again
                    </Button>
                    <Button
                      onClick={() => chooseMode("type")}
                      icon={ArrowRight}
                    >
                      Practise in Type mode
                    </Button>
                  </div>
                }
              >
                {sentences.message}
              </Empty>
            ) : (
              <div className="flashcard sentence-loading">
                <p className="quiet" role="status">
                  Loading sentences…
                </p>
                {typeInstead}
              </div>
            )
          ) : mode === "sentence" && !scope.length && words.length ? (
            <Empty
              title="No sentences here yet."
              action={
                <div className="button-row">
                  <Button variant="secondary" onClick={onVocabulary}>
                    Your vocabulary
                  </Button>
                  <Button onClick={() => chooseMode("type")} icon={ArrowRight}>
                    Practise in Type mode
                  </Button>
                </div>
              }
            >
              {!namedScope
                ? `None of your ${plural(words.length, "word", "words")} has a practice sentence yet. They stay due in Type and Flip.`
                : words.length === 1
                  ? `The word in ${scopeLabel} has no practice sentence yet. It stays due in Type and Flip.`
                  : `None of the ${count(words.length)} words in ${scopeLabel} has a practice sentence yet. They stay due in Type and Flip.`}
            </Empty>
          ) : !item && index === 0 && namedScope && scope.length ? (
            <Empty
              icon={CalendarDays}
              title={
                topicMode
                  ? "Nothing due in this topic today."
                  : "Nothing due in this section today."
              }
              action={
                <>
                  <div className="button-row">
                    <Button variant="secondary" onClick={onVocabulary}>
                      Your vocabulary
                    </Button>
                    {goOver(
                      topicMode
                        ? "Go over this topic anyway"
                        : "Go over this section anyway",
                    )}
                  </div>
                  {typeInstead}
                </>
              }
            >
              {`${scope.length === 1 ? "Its word waits" : `All ${count(scope.length)} words wait`} for a later review date. You can still go over ${scope.length === 1 ? "it" : "them"} now, earliest review date first.`}
            </Empty>
          ) : !item && index === 0 ? (
            <Empty
              title="You’re up to date."
              action={
                <>
                  {actions}
                  {typeInstead}
                </>
              }
            >
              New words appear here when you add them, and familiar words return
              on their review date.
            </Empty>
          ) : !item ? (
            <div className="session-summary">
              <span className="result-mark" aria-hidden="true">
                <Icon icon={Check} size={18} />
              </span>
              <h2>A little more familiar.</h2>
              <p>{sessionSentence(outcomes)}</p>
              <div className="session-rewards" aria-label="Round rewards">
                <span>
                  <strong>{score.xp} XP</strong> earned this round
                </span>
                <span>
                  Best recall streak <strong>{score.bestStreak}</strong>
                </span>
                {score.recovered > 0 && (
                  <span>
                    <strong>{score.recovered}</strong>{" "}
                    {score.recovered === 1
                      ? "word brought back"
                      : "words brought back"}
                  </span>
                )}
              </div>
              <ul className="session-words" aria-label="Words in this session">
                {practiced.map((word, position) => {
                  const outcome = sessionOutcomes[outcomes.get(word.id)!];
                  return (
                    <li
                      key={word.id}
                      style={{ "--position": position } as CSSProperties}
                    >
                      <span lang="ro">{word.romanian}</span>
                      <span className={`status ${outcome.tone}`}>
                        {outcome.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {mode === "sentence" && withoutSentence > 0 && (
                <p className="quiet">
                  {plural(withoutSentence, "due word has", "due words have")} no
                  sentence yet.
                </p>
              )}
              {actions}
              {typeInstead}
            </div>
          ) : (
            <>
              <div className="review-toolbar">
                <div className="round-status">
                  <span className="review-count">
                    <span>
                      Word {index + 1} of {items.length}
                    </span>
                    {item.again && (
                      <span className="status status-yellow">
                        One more look
                      </span>
                    )}
                  </span>
                  <div
                    className="round-score"
                    // Type mode: quiet while a round starts from the picker,
                    // whose status already announces it. Flip mode announces
                    // each grade in its own status line.
                    aria-live={
                      mode !== "flip"
                        ? round.fromPicker
                          ? "off"
                          : "polite"
                        : undefined
                    }
                    aria-atomic={mode !== "flip" ? true : undefined}
                  >
                    <span className="round-goal">
                      {item.again
                        ? "Bring the tricky words back"
                        : `Practice ${roundSize} ${roundSize === 1 ? "word" : "words"}`}
                    </span>
                    <span>{score.xp} session XP</span>
                    <span
                      className={
                        score.streak >= 3
                          ? "recall-streak streak-active"
                          : "recall-streak"
                      }
                    >
                      {score.streak} in a row
                    </span>
                  </div>
                </div>
                <div className="review-toolbar-actions">
                  <div
                    className="segmented practice-mode"
                    role="group"
                    aria-label="Practice mode"
                  >
                    {practiceModes.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        className={mode === value ? "selected" : undefined}
                        aria-pressed={mode === value}
                        onClick={() => chooseMode(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {mode === "sentence" ? (
                    <span className="quiet practice-direction-note">
                      Answer in Romanian
                    </span>
                  ) : (
                    <button
                      className="text-link"
                      onClick={() => {
                        setReverse(!reverse);
                      }}
                    >
                      <Icon icon={ArrowDownUp} size={15} />
                      {reverse ? "Meaning → Romanian" : "Romanian → meaning"}
                    </button>
                  )}
                </div>
              </div>
              <div
                className="review-progress"
                role="progressbar"
                aria-label="Words reviewed"
                aria-valuemin={0}
                aria-valuemax={roundSize}
                aria-valuenow={reviewed}
                aria-valuetext={`${reviewed} of ${roundSize} words reviewed${item.again ? ". Retry pass" : ""}`}
              >
                <span
                  style={{ transform: `scaleX(${reviewed / roundSize})` }}
                />
              </div>
              {mode === "sentence" && sentence ? (
                <SentenceRecall
                  key={`${round.id}-${index}-sentence`}
                  word={item.word}
                  sentence={sentence}
                  again={item.again}
                  onComplete={rate}
                  autoFocus={!round.fromPicker && !formOpen}
                  formOpen={formOpen}
                  enrichment={cardEnrichment}
                />
              ) : mode === "flip" ? (
                <>
                  <FlashcardRecall
                    key={`${round.id}-${index}-${reverse}-flip`}
                    word={item.word}
                    reverse={reverse}
                    formOpen={formOpen}
                    autoFocus={!round.fromPicker}
                    onGrade={grade}
                    announce={announce}
                    enrichment={cardEnrichment}
                  />
                </>
              ) : (
                <WrittenRecall
                  key={`${round.id}-${index}-${reverse}`}
                  word={item.word}
                  reverse={reverse}
                  again={item.again}
                  onComplete={rate}
                  autoFocus={!round.fromPicker}
                  formOpen={formOpen}
                  enrichment={cardEnrichment}
                />
              )}
            </>
          )}
          <p className="sr-only" role="status" data-practice-status>
            {announcement.text}
            {announcement.count % 2 ? "" : "\u00a0"}
          </p>
        </section>
        <aside className="practice-aside">
          <span className="inset-icon">
            <Icon icon={Lightbulb} size={23} />
          </span>
          <h2>Bring it into a sentence.</h2>
          <p>
            Listen to the Romanian, then say a sentence about your own day.
            Audio appears after you answer when practicing Romanian spelling.
          </p>
          <p>
            Earn 10 session XP for recall, 5 with help, and build a streak with
            consecutive recalls. Missed words return once for another try. XP
            resets each round.
          </p>
          {mode === "sentence" ? (
            <p>
              Type the missing Romanian word. Missing accents or a small typo
              still count, and the feedback shows the exact spelling. Another
              form of the word counts as Almost, and you get one more try before
              the sentence is shown. If your answer also fits, you can mark it
              correct.
            </p>
          ) : (
            <p>
              Answers are checked against the saved meaning, the English meaning
              and accepted alternatives, in Hebrew or English. Missing accents
              and small typos still count, and you get one more try before the
              answer shows. If a valid phrasing is missed, you can mark it
              correct.
            </p>
          )}
          <button className="text-link" onClick={onVocabulary}>
            Open your vocabulary
            <ArrowRight size={16} />
          </button>
        </aside>
      </div>
    </>
  );
}

function WritingBrief({ task }: { task: Homework }) {
  if (!task.writing) return null;
  return (
    <div className="writing-brief">
      <p className="quiet">
        Cover every point · {task.writing.minWords}–{task.writing.maxWords}{" "}
        words · 10 points
      </p>
      <ul>
        {task.writing.supportPoints.map((point, index) => (
          <li key={`${task.id}-${index}`}>{point}</li>
        ))}
      </ul>
    </div>
  );
}

function StudentDraft({
  task,
  teacherName,
  onPatch,
  onAddWord,
  onFilter,
  notify,
}: {
  task: Homework;
  teacherName: string;
  onPatch: (task: Homework) => boolean;
  onAddWord: () => void;
  onFilter: (filter: Homework["work"]["kind"]) => void;
  notify: (message: string) => void;
}) {
  if (task.work.kind !== "todo") return null;
  const draft = task.work.draft;
  function submit() {
    const text = draft.trim();
    if (!text) return;
    if (!onPatch({ ...task, work: { kind: "submitted", text } })) return;
    onFilter("submitted");
    notify(`Submitted. ${teacherName} can now review your homework.`);
  }
  return (
    <>
      <label>
        Your draft
        <textarea
          rows={6}
          {...answerFieldProps({
            lang: task.writing ? "ro" : null,
            kind: "long",
            submit,
          })}
          value={draft}
          onChange={(event) =>
            onPatch({
              ...task,
              work: { kind: "todo", draft: event.target.value },
            })
          }
          placeholder="Write your answer here. Your draft saves as you type."
        />
      </label>
      <div className="form-actions">
        <button className="text-link" onClick={onAddWord}>
          <Icon icon={Plus} size={15} />
          Keep an unfamiliar word
        </button>
        <Button disabled={!draft.trim()} onClick={submit} icon={ArrowRight}>
          Submit for review
        </Button>
      </div>
    </>
  );
}

function ReviewFeedback({
  task,
  role,
  teacherName,
  feedback,
  scores,
  onFeedback,
  onPatch,
  onFilter,
  notify,
}: {
  task: Homework;
  role: Role;
  teacherName: string;
  feedback: string;
  scores: WritingScores | null;
  onFeedback: (feedback: string) => void;
  onPatch: (task: Homework) => boolean;
  onFilter: (filter: Homework["work"]["kind"]) => void;
  notify: (message: string) => void;
}) {
  if (task.work.kind === "reviewed") {
    return (
      <div className="teacher-feedback">
        <span>
          <Icon icon={MessageCircle} size={17} />
          {role === "teacher" ? "Your feedback" : `${teacherName}’s feedback`}
        </span>
        <p>{task.work.feedback}</p>
      </div>
    );
  }
  if (role !== "teacher" || task.work.kind !== "submitted") {
    return (
      <p className="quiet">
        Ready for {teacherName}’s review. No email is sent by this shared space.
      </p>
    );
  }
  const text = task.work.text;
  const marked = !task.writing || rubricComplete(scores);
  const canSave = feedback.trim().length > 0 && marked;
  return (
    <>
      <label>
        Your feedback
        <textarea
          rows={3}
          value={feedback}
          onChange={(event) => onFeedback(event.target.value)}
          placeholder="What went well? What should Snir practice next?"
        />
      </label>
      <div className="form-actions">
        <Button
          disabled={!canSave}
          onClick={() => {
            if (!canSave) return;
            if (
              !onPatch({
                ...task,
                ...(task.writing && scores
                  ? { writing: { ...task.writing, scores } }
                  : {}),
                work: { kind: "reviewed", text, feedback: feedback.trim() },
              })
            )
              return;
            onFilter("reviewed");
            notify(
              task.writing
                ? "Marks and feedback saved for Snir."
                : "Feedback saved for Snir.",
            );
          }}
          icon={Check}
        >
          Save feedback
        </Button>
      </div>
    </>
  );
}

function AssignmentBody({
  task,
  role,
  teacherName,
  feedback,
  scores,
  onFeedback,
  onScores,
  onPatch,
  onAddWord,
  onFilter,
  notify,
}: {
  task: Homework;
  role: Role;
  teacherName: string;
  feedback: string;
  scores: WritingScores | null;
  onFeedback: (feedback: string) => void;
  onScores: (scores: WritingScores | null) => void;
  onPatch: (task: Homework) => boolean;
  onAddWord: () => void;
  onFilter: (filter: Homework["work"]["kind"]) => void;
  notify: (message: string) => void;
}) {
  const marking = task.work.kind === "submitted" && role === "teacher";
  const shownScores =
    marking && scores && task.writing ? scores : task.writing?.scores;
  return (
    <div className="assignment-body">
      <p>{task.instructions}</p>
      <WritingBrief task={task} />
      {task.work.kind === "todo" && role === "teacher" && (
        <p className="quiet">
          Waiting for Snir to submit this assignment. His draft controls are in
          his learning space.
        </p>
      )}
      {task.work.kind === "todo" && role === "student" && (
        <StudentDraft
          task={task}
          teacherName={teacherName}
          onPatch={onPatch}
          onAddWord={onAddWord}
          onFilter={onFilter}
          notify={notify}
        />
      )}
      {task.work.kind !== "todo" && (
        <>
          <div className="submitted-answer">
            <span className="quiet">
              {role === "teacher" ? "Snir’s submission" : "Your submission"}
              {task.writing ? ` · ${countWords(task.work.text)} words` : ""}
            </span>
            <p>{task.work.text}</p>
          </div>
          {task.writing && shownScores && (
            <WritingMarks
              scores={shownScores}
              editable={marking}
              onScores={onScores}
            />
          )}
          <ReviewFeedback
            task={task}
            role={role}
            teacherName={teacherName}
            feedback={feedback}
            scores={scores}
            onFeedback={onFeedback}
            onPatch={onPatch}
            onFilter={onFilter}
            notify={notify}
          />
        </>
      )}
    </div>
  );
}

function HomeworkView({
  initialTaskId,
  tasks,
  role,
  onChange,
  notify,
  onAddWord,
}: {
  initialTaskId: Homework["id"] | null;
  tasks: Homework[];
  role: Role;
  onChange: (tasks: Homework[]) => boolean;
  notify: (message: string) => void;
  onAddWord: () => void;
}) {
  const teacherName = useTeacherName();
  const lessonPlans = useLessonPlans(role);
  const focusedTask = tasks.find((task) => task.id === initialTaskId);
  const [filter, setFilter] = useState(
    focusedTask?.work.kind ?? (role === "teacher" ? "submitted" : "todo"),
  );
  const [opened, setOpened] = useState<Homework["id"] | null>(
    focusedTask?.id ??
      tasks.find(
        (task) =>
          task.work.kind === (role === "teacher" ? "submitted" : "todo"),
      )?.id ??
      null,
  );
  const [feedback, setFeedback] = useState("");
  const [scores, setScores] = useState<WritingScores | null>(
    focusedTask?.writing?.scores ?? null,
  );
  const [adding, setAdding] = useState(false);
  function patch(task: Homework): boolean {
    return onChange(tasks.map((item) => (item.id === task.id ? task : item)));
  }
  const filtered = tasks.filter((task) => task.work.kind === filter);
  return (
    <>
      <Heading
        title="Keep the lesson going."
        action={
          role === "teacher" ? (
            <Button onClick={() => setAdding(!adding)} icon={Plus}>
              Add homework
            </Button>
          ) : undefined
        }
      >
        {role === "teacher"
          ? "Set assignments for Snir, review his submissions, and leave feedback."
          : `Your assignments, your drafts, and ${teacherName}’s feedback in one place.`}
      </Heading>
      {adding && (
        <form
          className="panel assignment-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const title = String(data.get("title") ?? "").trim();
            const instructions = String(data.get("instructions") ?? "").trim();
            if (!title || !instructions) return;
            if (
              !onChange([
                {
                  id: taskId.parse(crypto.randomUUID()),
                  title,
                  instructions,
                  minutes: 15,
                  due: addDays(TODAY, 1),
                  lessonTitle: "Romanian practice",
                  work: { kind: "todo", draft: "" },
                },
                ...tasks,
              ])
            )
              return;
            setAdding(false);
            setFilter("todo");
            notify("Homework added to your shared workspace.");
          }}
        >
          <h2>New assignment</h2>
          <label>
            Assignment title
            <input name="title" required maxLength={160} />
          </label>
          <label>
            Instructions
            <textarea name="instructions" rows={3} required />
          </label>
          <div className="form-actions">
            <Button variant="text" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button type="submit" icon={Check}>
              Add assignment
            </Button>
          </div>
        </form>
      )}
      <div className="segmented homework-tabs" aria-label="Homework filters">
        {(
          [
            { id: "todo", label: "To do" },
            { id: "submitted", label: "Submitted" },
            { id: "reviewed", label: "Reviewed" },
          ] satisfies { id: Homework["work"]["kind"]; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            className={filter === tab.id ? "selected" : ""}
            aria-pressed={filter === tab.id}
            onClick={() => {
              setFilter(tab.id);
              setOpened(null);
              setScores(null);
            }}
          >
            {tab.label}
            <span>
              {tasks.filter((task) => task.work.kind === tab.id).length}
            </span>
          </button>
        ))}
      </div>
      <div className="homework-list">
        {filtered.map((task) => (
          <section
            className={`assignment ${opened === task.id ? "assignment-open" : ""}`}
            key={task.id}
          >
            <button
              className="assignment-heading"
              onClick={() => {
                const next = opened === task.id ? null : task.id;
                setOpened(next);
                setFeedback("");
                setScores(task.writing ? { ...task.writing.scores } : null);
              }}
              aria-expanded={opened === task.id}
            >
              <span className="assignment-icon">
                <Icon
                  icon={task.work.kind === "reviewed" ? CheckCheck : ListTodo}
                  size={21}
                />
              </span>
              <span>
                <h2>{task.title}</h2>
                <span>
                  {task.lessonTitle} · {task.minutes} min · Due{" "}
                  {dateLabel(task.due)}
                </span>
              </span>
              <Icon icon={ChevronDown} size={20} />
            </button>
            {opened === task.id && (
              <AssignmentBody
                task={task}
                role={role}
                teacherName={teacherName}
                feedback={feedback}
                scores={scores}
                onFeedback={setFeedback}
                onScores={setScores}
                onPatch={patch}
                onAddWord={onAddWord}
                onFilter={setFilter}
                notify={notify}
              />
            )}
          </section>
        ))}
        {!filtered.length && (
          <Empty
            title={
              filter === "todo"
                ? "All caught up."
                : filter === "submitted"
                  ? "Ready when you are."
                  : "Feedback will live here."
            }
          >
            {role === "teacher"
              ? filter === "submitted"
                ? "Snir’s submitted assignments will appear here for your feedback."
                : filter === "todo"
                  ? "Add an assignment for Snir to work on before the next lesson."
                  : "Your feedback will appear here after you review a submission."
              : filter === "todo"
                ? `${teacherName} can add your next assignment from her account.`
                : filter === "submitted"
                  ? "Submit a completed assignment and it will appear here for review."
                  : `Once ${teacherName} reviews an assignment, you can return to their feedback here.`}
          </Empty>
        )}
        <LessonPlanIndex plans={lessonPlans} />
      </div>
    </>
  );
}

function Lessons({
  lessons,
  role,
  opened,
  onOpen,
  onChange,
  notify,
  onHomework,
  onWorkspace,
  canChange,
}: {
  lessons: Lesson[];
  role: Role;
  opened: Lesson["id"] | null;
  onOpen: (id: Lesson["id"] | null) => void;
  onChange: (lessons: Lesson[]) => void;
  notify: (message: string) => void;
  onHomework: () => void;
  onWorkspace: (workspace: Workspace) => void;
  canChange: () => boolean;
}) {
  const [proposing, setProposing] = useState<string | null>(null);
  const [proposalRefresh, setProposalRefresh] = useState(0);
  const [booking, setBooking] = useState(() => readPendingBooking() !== null);
  const lessonPlans = useLessonPlans(role);
  const bookingRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (booking) {
      bookingRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      bookingRef.current?.focus({ preventScroll: true });
    }
  }, [booking]);
  function startBooking() {
    if (!canChange()) {
      notify(
        "Wait for your learning edits to save before requesting a lesson.",
      );
      return;
    }
    setBooking(true);
  }
  return (
    <>
      <Heading
        title="Make time for Romanian."
        action={
          <Button onClick={() => startBooking()} icon={Plus}>
            Book a lesson
          </Button>
        }
      >
        {role === "teacher"
          ? "Plan four to five lessons a week when you and Snir are both free."
          : "Four to five lessons a week, with room for everything you practice between them."}
      </Heading>
      <div className="notice calendar-import-notice">
        <Icon icon={CalendarDays} />
        <span>
          Your shared lesson schedule. Times are shown in Israel time. Existing
          bookings keep their original calendar times.
        </span>
      </div>
      <CalendarConnection role={role} />
      <ProposalInbox
        refresh={proposalRefresh}
        canNavigate={() => {
          if (canChange()) return true;
          notify("Wait for your edits to save before reviewing a suggestion.");
          return false;
        }}
      />
      <div className="lessons-layout">
        <div>
          <section className="lesson-list" aria-label="Your lessons">
            {lessons.length === 0 && (
              <p className="quiet">
                Your lesson list is empty. Book a lesson when you’re ready.
              </p>
            )}
            {groupLessons(lessons, TODAY).map((group) => (
              <section
                key={group.id}
                className={`lesson-group lesson-group-${group.id}`}
                aria-labelledby={`lesson-group-${group.id}`}
              >
                <h2
                  className="lesson-group-title"
                  id={`lesson-group-${group.id}`}
                >
                  {group.label}
                  <span className="lesson-group-count">
                    {group.lessons.length}
                  </span>
                </h2>
                {group.lessons.map((lesson) => (
                  <article
                    id={`lesson-${lesson.id}`}
                    className={`lesson-list-item ${opened === lesson.id ? "lesson-expanded" : ""}`}
                    key={lesson.id}
                  >
                    <button
                      className="lesson-row"
                      aria-expanded={opened === lesson.id}
                      onClick={() =>
                        onOpen(opened === lesson.id ? null : lesson.id)
                      }
                    >
                      <span className="date-block">
                        <span>
                          {new Intl.DateTimeFormat("en", {
                            month: "short",
                            timeZone: "UTC",
                          }).format(new Date(`${lesson.date}T12:00:00Z`))}
                        </span>
                        <strong>{Number(lesson.date.slice(-2))}</strong>
                      </span>
                      <span className="lesson-row-copy">
                        <h3>{lesson.title}</h3>
                        <span>
                          {new Intl.DateTimeFormat("en-GB", {
                            weekday: "short",
                            timeZone: "UTC",
                          }).format(new Date(`${lesson.date}T12:00:00Z`))}{" "}
                          · {formatTime(lesson.start)}–
                          {formatTime(lesson.start + lesson.duration)} ·{" "}
                          {lesson.duration} min
                        </span>
                        {lesson.origin.kind === "google" && (
                          <small className="imported-source">
                            From Google Calendar
                          </small>
                        )}
                      </span>
                      <Status
                        tone={
                          lesson.status === "completed"
                            ? "green"
                            : group.id === "past"
                              ? "neutral"
                              : "blue"
                        }
                      >
                        {lesson.status === "completed"
                          ? lesson.origin.kind === "google"
                            ? "Past"
                            : "Completed"
                          : group.id === "past"
                            ? "Past"
                            : "Booked"}
                      </Status>
                      <Icon icon={ChevronDown} size={18} />
                    </button>
                    {opened === lesson.id && (
                      <div className="lesson-details">
                        {lesson.origin.kind === "google" && (
                          <p className="imported-detail">
                            Date and time are imported from Google Calendar.
                            Suggest another time below, or change the event in
                            Google Calendar and sync.
                          </p>
                        )}
                        <label>
                          Lesson notes
                          <textarea
                            rows={4}
                            value={lesson.notes}
                            onChange={(event) =>
                              onChange(
                                lessons.map((item) =>
                                  item.id === lesson.id
                                    ? { ...item, notes: event.target.value }
                                    : item,
                                ),
                              )
                            }
                            placeholder="What did you cover? What comes next?"
                          />
                        </label>
                        <LessonPlanHomework
                          lesson={lesson}
                          plans={lessonPlans}
                        />
                        {lesson.origin.kind === "google" &&
                          lesson.status === "booked" && (
                            <>
                              <div className="lesson-booking-actions">
                                <button
                                  className="button button-secondary"
                                  aria-expanded={proposing === lesson.id}
                                  onClick={() =>
                                    setProposing(
                                      proposing === lesson.id
                                        ? null
                                        : lesson.id,
                                    )
                                  }
                                >
                                  {proposing === lesson.id
                                    ? "Close suggestion"
                                    : "Suggest another time"}
                                </button>
                                <CancelLesson
                                  notify={notify}
                                  onRefresh={() =>
                                    setProposalRefresh((value) => value + 1)
                                  }
                                  lesson={lesson}
                                  canChange={canChange}
                                  onComplete={(saved) => {
                                    onWorkspace(saved);
                                    setProposalRefresh((value) => value + 1);
                                  }}
                                />
                              </div>
                              {proposing === lesson.id && (
                                <ProposalComposer
                                  role={role}
                                  lesson={lesson}
                                  canChange={canChange}
                                  onCreated={() =>
                                    setProposalRefresh((value) => value + 1)
                                  }
                                />
                              )}
                            </>
                          )}
                        <div className="lesson-detail-actions">
                          <button className="text-link" onClick={onHomework}>
                            Lesson homework
                            <ArrowRight size={15} />
                          </button>
                          {lesson.origin.kind === "google" &&
                            role === "student" && (
                              <a
                                className="text-link"
                                href={lesson.origin.url}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Open in Google Calendar
                                <ArrowRight size={15} />
                              </a>
                            )}
                        </div>
                      </div>
                    )}
                  </article>
                ))}
              </section>
            ))}
          </section>
          <LessonPlanIndex plans={lessonPlans} />
        </div>
        <aside className="scheduling-aside">
          <Icon icon={CalendarDays} size={25} />
          <h2>A rhythm that fits.</h2>
          <p>
            Sunday–Thursday
            <br />
            Usual hours: 08:00–15:30, Israel time
          </p>
          <p>
            Choose 45, 60, or 90 minutes at any time. Both people must approve.
          </p>
          <div className="schedule-rule">
            <Icon icon={Check} size={17} />
            {role === "teacher"
              ? "Snir’s OOO can stay available."
              : "Your OOO can stay available."}
          </div>
          <div className="schedule-rule">
            <Icon icon={LockKeyhole} size={17} />
            Work event details stay private.
          </div>
          <p className="sample-caption">
            Availability warnings help you choose. Requests outside usual hours
            or during conflicts are allowed with confirmation.
          </p>
        </aside>
      </div>
      <CancellationHistory
        refresh={proposalRefresh}
        canChange={canChange}
        onComplete={(saved) => {
          onWorkspace(saved);
          setProposalRefresh((value) => value + 1);
        }}
      />
      {booking && (
        <section
          ref={bookingRef}
          tabIndex={-1}
          className="booking-panel"
          aria-labelledby="booking-title"
        >
          <div className="section-title">
            <h2 id="booking-title">Request your next lesson</h2>
            <button
              className="icon-button"
              aria-label="Close booking"
              onClick={() => setBooking(false)}
            >
              <Icon icon={X} />
            </button>
          </div>
          <ProposalComposer
            role={role}
            canChange={canChange}
            onCreated={() => setProposalRefresh((value) => value + 1)}
          />
        </section>
      )}
    </>
  );
}

function Settings({ state }: { state: AppState; role: Role }) {
  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "buna-learning-data.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <Heading title="Your learning space.">
        The rules behind the plan, and a copy of what you’ve collected.
      </Heading>
      <div className="settings-layout">
        <section className="settings-section">
          <h2>Lesson availability</h2>
          <dl>
            <div>
              <dt>Days</dt>
              <dd>Sunday–Thursday</dd>
            </div>
            <div>
              <dt>Hours</dt>
              <dd>08:00–15:30</dd>
            </div>
            <div>
              <dt>Lesson lengths</dt>
              <dd>45, 60, or 90 minutes</dd>
            </div>
            <div>
              <dt>Timezone</dt>
              <dd>
                Asia/Jerusalem<span>Working assumption for this design</span>
              </dd>
            </div>
            <div>
              <dt>Your OOO</dt>
              <dd>Available for lessons</dd>
            </div>
            <div>
              <dt>Weekly rhythm</dt>
              <dd>4–5 lessons</dd>
            </div>
          </dl>
        </section>
        <section className="settings-section">
          <h2>Your data</h2>
          <p>
            Words, drafts, feedback, and lesson notes save in your shared
            workspace. Export a copy for your own backup.
          </p>
          <Button variant="secondary" onClick={exportData} icon={Download}>
            Export learning data
          </Button>
        </section>
      </div>
    </>
  );
}
