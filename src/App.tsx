import {
  useEffect,
  useRef,
  useState,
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
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  Download,
  GraduationCap,
  Headphones,
  Lightbulb,
  ListTodo,
  LockKeyhole,
  Menu,
  MessageCircle,
  Pencil,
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
  availableSlots,
  createLesson,
  createWord,
  calendarLessons,
  calendarSnapshot,
  dateLabel,
  DEMO_TODAY,
  durationSchema,
  formatTime,
  rateWord,
  readState,
  studyWeekDates,
  taskId,
  writeState,
  type AppState,
  type Duration,
  type Homework,
  type Lesson,
  type Rating,
  type Word,
} from "./model";

type View =
  "today" | "lessons" | "homework" | "vocabulary" | "practice" | "settings";
type Role = "student" | "teacher";
type Capture =
  { kind: "closed" } | { kind: "add" } | { kind: "edit"; word: Word };
type NavigationItem = { id: View; label: string; icon: LucideIcon };
const navigation: NavigationItem[] = [
  { id: "today", label: "Today", icon: Sun },
  { id: "lessons", label: "Lessons", icon: CalendarDays },
  { id: "homework", label: "Homework", icon: ListTodo },
  { id: "vocabulary", label: "Vocabulary", icon: BookOpen },
  { id: "practice", label: "Practice", icon: Headphones },
];
const weekDates = studyWeekDates(DEMO_TODAY);

function currentView(): View {
  const name = window.location.hash.replace("#/", "");
  return (
    navigation.find((item) => item.id === name)?.id ??
    (name === "settings" ? "settings" : "today")
  );
}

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
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "text" | "yellow";
  icon?: LucideIcon;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  return (
    <button
      type={type}
      className={`button button-${variant} ${className}`}
      onClick={onClick}
      disabled={disabled}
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
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon icon={BookOpen} size={28} />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export default function App() {
  const [loaded] = useState(readState);
  const [state, setState] = useState(loaded.state);
  const [view, setView] = useState(currentView);
  const [role, setRole] = useState<Role>("student");
  const [capture, setCapture] = useState<Capture>({ kind: "closed" });
  const [toast, setToast] = useState<string | null>(loaded.message);
  const [menuOpen, setMenuOpen] = useState(false);
  const [lessonOpen, setLessonOpen] = useState<Lesson["id"] | null>(null);

  useEffect(() => {
    const change = () => {
      setView(currentView());
      setMenuOpen(false);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function commit(next: AppState) {
    setState(next);
    if (!writeState(next))
      setToast(
        "Your changes are visible, but browser storage is full or unavailable. Export a copy from settings.",
      );
  }
  function go(next: View) {
    window.location.hash = `/${next}`;
    setView(next);
    setCapture({ kind: "closed" });
    window.scrollTo({ top: 0 });
  }
  function addWord() {
    setCapture({ kind: "add" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openLesson(id: Lesson["id"]) {
    setLessonOpen(id);
    go("lessons");
  }
  const dueWords = state.words.filter((word) => word.due <= DEMO_TODAY);
  const pending = state.homework.filter((task) => task.work.kind === "todo");
  const nextLesson = state.lessons
    .filter((lesson) => lesson.status === "booked" && lesson.date >= DEMO_TODAY)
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
            bună<span>.</span>
          </a>
          <nav className="desktop-nav" aria-label="Main navigation">
            {navigation.map((item) => (
              <a
                href={`#/${item.id}`}
                className={view === item.id ? "nav-link active" : "nav-link"}
                aria-current={view === item.id ? "page" : undefined}
                key={item.id}
              >
                <Icon icon={item.icon} />
                {item.label}
              </a>
            ))}
          </nav>
          <div className="profile">
            <span className="prototype-badge">Prototype</span>
            <label className="role-select">
              <span className="sr-only">Preview perspective</span>
              <select
                value={role}
                onChange={(event) => {
                  setRole(
                    event.target.value === "teacher" ? "teacher" : "student",
                  );
                  setToast(
                    "Preview changed. Both views use the same sample data on this device.",
                  );
                }}
              >
                <option value="student">Snir’s view</option>
                <option value="teacher">Teacher’s preview</option>
              </select>
              <Icon icon={ChevronDown} size={14} />
            </label>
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
            {navigation.map((item) => (
              <a
                href={`#/${item.id}`}
                onClick={() => setMenuOpen(false)}
                aria-current={view === item.id ? "page" : undefined}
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
            Sunday, 1 November <span className="date-year">2026</span>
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
            <Button onClick={addWord} icon={Plus}>
              Add a word
            </Button>
          </div>
        </div>
        {role === "teacher" && (
          <div className="notice teacher-notice">
            <Icon icon={ShieldCheck} />
            <span>
              Teacher’s preview. Shared learning and sample slots are visible
              here. This switch demonstrates the design; it is not sign-in.
            </span>
          </div>
        )}
        {capture.kind !== "closed" && (
          <CaptureForm
            key={capture.kind === "edit" ? capture.word.id : "new"}
            editing={capture.kind === "edit" ? capture.word : null}
            words={state.words}
            role={role}
            onClose={() => setCapture({ kind: "closed" })}
            onSave={(word) => {
              commit({
                ...state,
                words: state.words.some((existing) => existing.id === word.id)
                  ? state.words.map((existing) =>
                      existing.id === word.id ? word : existing,
                    )
                  : [word, ...state.words],
              });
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
                  ? "A clear plan for your lessons."
                  : "Your next step is clear."
              }
            >
              A short review, then ready for your next conversation.
            </Heading>
            <div className="today-grid">
              <div className="today-left">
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
                    <Button onClick={() => go("practice")} icon={ArrowRight}>
                      Start a short review
                    </Button>
                    <span>
                      <Icon icon={Clock3} size={14} />
                      About 5 min
                    </span>
                  </div>
                </section>
                <section
                  className="homework-section"
                  aria-labelledby="homework-title"
                >
                  <div className="section-title">
                    <h2 id="homework-title">Before your next lesson</h2>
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
                        onClick={() => go("homework")}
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
                      Your homework is up to date. Teacher can add the next
                      assignment.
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
                          Teacher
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
                        Prepare for your lesson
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
                    lessons planned · {dateLabel(agendaDates[0] ?? DEMO_TODAY)}–
                    {dateLabel(agendaDates[4] ?? DEMO_TODAY)}
                  </p>
                  <div className="week-strip">
                    {agendaDates.map((date, index) => {
                      const lesson = state.lessons.find(
                        (item) => item.date === date,
                      );
                      return (
                        <button
                          className={`week-day ${date === DEMO_TODAY ? "current" : ""} ${lesson?.status === "completed" ? "completed" : ""}`}
                          key={date}
                          onClick={() =>
                            lesson ? openLesson(lesson.id) : go("lessons")
                          }
                          aria-label={`${dateLabel(date)}, ${lesson ? formatTime(lesson.start) : "choose a lesson"}`}
                        >
                          <span>
                            {["Sun", "Mon", "Tue", "Wed", "Thu"][index]}
                          </span>
                          <strong>{Number(date.slice(-2))}</strong>
                          <span className="week-day-foot">
                            {lesson?.status === "completed" ? (
                              <Icon icon={Check} size={17} />
                            ) : lesson ? (
                              formatTime(lesson.start)
                            ) : (
                              <Icon icon={Plus} size={16} />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="week-caption">
                    <span className="small-dot" />
                    New bookings: Sun–Thu · 08:00–14:30
                  </div>
                </section>
              </div>
            </div>
            <section className="recent-vocabulary">
              <div className="section-title">
                <div>
                  <h2>Words you’re making your own</h2>
                  <p className="quiet">
                    Keep the words you meet. Come back to them here.
                  </p>
                </div>
                <button className="text-link" onClick={() => go("vocabulary")}>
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
          </>
        )}
        {view === "vocabulary" && (
          <Vocabulary
            words={state.words}
            role={role}
            onAdd={addWord}
            onPractice={() => go("practice")}
            onEdit={(word) => {
              setCapture({ kind: "edit", word });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onConfirm={(word) => {
              commit({
                ...state,
                words: state.words.map((item) =>
                  item.id === word.id
                    ? { ...item, reviewedByTeacher: true }
                    : item,
                ),
              });
              setToast(
                "Meaning marked as checked by Teacher in this preview.",
              );
            }}
          />
        )}
        {view === "practice" && (
          <Practice
            words={state.words}
            onRate={(word, rating) => {
              commit({
                ...state,
                reviewCount: state.reviewCount + 1,
                words: state.words.map((item) =>
                  item.id === word.id ? rateWord(item, rating) : item,
                ),
              });
            }}
            onVocabulary={() => go("vocabulary")}
            onAdd={addWord}
          />
        )}
        {view === "homework" && (
          <HomeworkView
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
          />
        )}
        {view === "settings" && <Settings state={state} role={role} />}
        <footer className="app-footer">
          <span>
            <span className="small-dot" />
            Calendar lessons imported · Sample practice content
          </span>
          <span>
            Saved on this device <span aria-hidden="true">·</span> Calendar
            snapshot, no live sync
          </span>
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

function CaptureForm({
  editing,
  words,
  role,
  onClose,
  onSave,
}: {
  editing: Word | null;
  words: Word[];
  role: Role;
  onClose: () => void;
  onSave: (word: Word) => void;
}) {
  const [romanian, setRomanian] = useState(editing?.romanian ?? "");
  const [meaning, setMeaning] = useState(editing?.meaning ?? "");
  const [example, setExample] = useState(editing?.example ?? "");
  const [connection, setConnection] = useState(editing?.connection ?? "");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!romanian.trim() || !meaning.trim()) {
      setError("Add both the Romanian word and its meaning.");
      return;
    }
    const duplicate = words.find(
      (word) =>
        word.id !== editing?.id &&
        word.romanian.normalize("NFC").toLocaleLowerCase("ro") ===
          romanian.trim().normalize("NFC").toLocaleLowerCase("ro"),
    );
    if (duplicate) {
      setError(
        `“${duplicate.romanian}” is already in your vocabulary. Open that entry to edit its meaning.`,
      );
      return;
    }
    const fields = {
      romanian: romanian.trim(),
      meaning: meaning.trim(),
      example: example.trim(),
      connection: connection.trim(),
    };
    onSave(
      editing
        ? {
            ...editing,
            ...fields,
            reviewedByTeacher:
              role === "teacher" ||
              (editing.reviewedByTeacher &&
                editing.romanian === fields.romanian &&
                editing.meaning === fields.meaning),
          }
        : { ...createWord(fields), reviewedByTeacher: role === "teacher" },
    );
  }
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
                setError("");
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
                setError("");
              }}
              placeholder="e.g. together"
              required
              maxLength={300}
            />
          </label>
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
        {error && (
          <p className="form-error" role="alert">
            {error}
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
  words,
  role,
  onAdd,
  onPractice,
  onEdit,
  onConfirm,
}: {
  words: Word[];
  role: Role;
  onAdd: () => void;
  onPractice: () => void;
  onEdit: (word: Word) => void;
  onConfirm: (word: Word) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState<Word["id"] | null>(null);
  const filtered = words.filter(
    (word) =>
      `${word.romanian} ${word.meaning} ${word.connection}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()) &&
      (filter === "due"
        ? word.due <= DEMO_TODAY
        : filter === "unchecked"
          ? !word.reviewedByTeacher
          : true),
  );
  return (
    <>
      <Heading
        title="Words worth keeping."
        action={
          <Button variant="secondary" onClick={onPractice} icon={ArrowRight}>
            Review your words
          </Button>
        }
      >
        {words.length} words and phrases, collected one conversation at a time.
      </Heading>
      <div className="vocabulary-tools">
        <div className="segmented" aria-label="Vocabulary filters">
          {[
            { id: "all", text: "All words", count: words.length },
            {
              id: "due",
              text: "Due today",
              count: words.filter((word) => word.due <= DEMO_TODAY).length,
            },
            {
              id: "unchecked",
              text: "Awaiting Teacher",
              count: words.filter((word) => !word.reviewedByTeacher).length,
            },
          ].map((item) => (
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
        {filtered.map((word) => (
          <div className="vocab-entry" key={word.id}>
            <div className="vocab-row">
              <button
                className="word-title"
                lang="ro"
                aria-expanded={expanded === word.id}
                onClick={() =>
                  setExpanded(expanded === word.id ? null : word.id)
                }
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
              <span className="word-meaning">{word.meaning}</span>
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
                  {word.due <= DEMO_TODAY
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
                      Meaning checked by Teacher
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
                      Meaning awaits Teacher’s review.
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
        {!filtered.length && (
          <Empty
            title={
              query ? "No matching words yet" : "A little space for new words"
            }
            action={
              <Button
                onClick={query ? () => setQuery("") : onAdd}
                icon={query ? X : Plus}
              >
                {query ? "Clear search" : "Add your first word"}
              </Button>
            }
          >
            {query
              ? "Try another spelling or search by meaning."
              : "Add a word and its meaning. It will be ready to practice here."}
          </Empty>
        )}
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

function Practice({
  words,
  onRate,
  onVocabulary,
  onAdd,
}: {
  words: Word[];
  onRate: (word: Word, rating: Rating) => void;
  onVocabulary: () => void;
  onAdd: () => void;
}) {
  const [queue, setQueue] = useState(() =>
    words.filter((word) => word.due <= DEMO_TODAY),
  );
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [connectionShown, setConnectionShown] = useState(false);
  const [reverse, setReverse] = useState(false);
  const [missed, setMissed] = useState(0);
  const word = queue[index];
  function rate(rating: Rating) {
    if (!word) return;
    onRate(word, rating);
    if (rating !== "easy") setMissed(missed + 1);
    setIndex(index + 1);
    setRevealed(false);
    setConnectionShown(false);
  }
  function restart() {
    setQueue(words.filter((item) => item.due <= DEMO_TODAY));
    setIndex(0);
    setRevealed(false);
    setMissed(0);
    setConnectionShown(false);
  }
  return (
    <>
      <Heading title="Make the words familiar.">
        A few minutes of recall, using the vocabulary you’ve collected.
      </Heading>
      <div className="practice-layout">
        <section className="review-workspace">
          {!word ? (
            <Empty
              title={
                index > 0 ? "A little more familiar." : "You’re up to date."
              }
              action={
                <div className="button-row">
                  <Button variant="secondary" onClick={onVocabulary}>
                    Your vocabulary
                  </Button>
                  {words.some((item) => item.due <= DEMO_TODAY) ? (
                    <Button onClick={restart} icon={ArrowRight}>
                      Review remaining words
                    </Button>
                  ) : (
                    <Button onClick={onAdd} icon={Plus}>
                      Add a word
                    </Button>
                  )}
                </div>
              }
            >
              {index > 0
                ? `You practiced ${index} words. ${missed ? `${missed} could use another look. They will return to your review queue.` : "Your next reviews are scheduled."}`
                : "New words appear here when you add them, and familiar words return on their review date."}
            </Empty>
          ) : (
            <>
              <div className="review-toolbar">
                <span>
                  Word {index + 1} of {queue.length}
                </span>
                <button
                  className="text-link"
                  onClick={() => {
                    setReverse(!reverse);
                    setRevealed(false);
                    setConnectionShown(false);
                  }}
                >
                  <Icon icon={ArrowDownUp} size={15} />
                  {reverse ? "Meaning → Romanian" : "Romanian → meaning"}
                </button>
              </div>
              <div
                className="review-progress"
                aria-label={`${index} of ${queue.length} words reviewed`}
              >
                <span style={{ width: `${(index / queue.length) * 100}%` }} />
              </div>
              <div className="flashcard">
                <p className="quiet">
                  {reverse
                    ? "How would you say this in Romanian?"
                    : "What does this mean?"}
                </p>
                <h2 lang={reverse ? "en" : "ro"}>
                  {reverse ? word.meaning : word.romanian}
                </h2>
                {word.connection && !revealed && (
                  <button
                    className="text-link connection-hint-toggle"
                    aria-expanded={connectionShown}
                    onClick={() => setConnectionShown(!connectionShown)}
                  >
                    <Icon icon={Lightbulb} size={15} />
                    {connectionShown ? "Hide connection" : "Show connection"}
                  </button>
                )}
                {word.connection && (connectionShown || revealed) && (
                  <div className="recall-connection">
                    <span>Your connection</span>
                    <p dir="auto">{word.connection}</p>
                  </div>
                )}
                {revealed ? (
                  <div className="answer-reveal">
                    <div className="answer-divider" />
                    <p
                      className="revealed-meaning"
                      lang={reverse ? "ro" : "en"}
                    >
                      {reverse ? word.romanian : word.meaning}
                    </p>
                    {word.example && (
                      <p lang="ro" className="example-sentence">
                        {word.example}
                      </p>
                    )}
                  </div>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => setRevealed(true)}
                    icon={ArrowRight}
                  >
                    Show {reverse ? "Romanian" : "meaning"}
                  </Button>
                )}
              </div>
              {revealed ? (
                <div className="rating-area">
                  <p>How well did you remember it?</p>
                  <div className="rating-buttons">
                    <button onClick={() => rate("forgot")}>
                      <span>Forgot</span>
                      <small>Again today</small>
                    </button>
                    <button onClick={() => rate("difficult")}>
                      <span>Difficult</span>
                      <small>Tomorrow</small>
                    </button>
                    <button
                      className="easy-rating"
                      onClick={() => rate("easy")}
                    >
                      <span>
                        Easy
                        <Check size={16} />
                      </span>
                      <small>A little later</small>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="review-hint">
                  Try to recall it before you reveal the answer.
                </p>
              )}
            </>
          )}
        </section>
        <aside className="practice-aside">
          <span className="inset-icon">
            <Icon icon={Lightbulb} size={23} />
          </span>
          <h2>Bring it into a sentence.</h2>
          <p>
            Say a sentence out loud using the word. Make it about your own day.
          </p>
          <p>If the meaning feels uncertain, keep it for Teacher to check.</p>
          <button className="text-link" onClick={onVocabulary}>
            Open your vocabulary
            <ArrowRight size={16} />
          </button>
        </aside>
      </div>
    </>
  );
}

function HomeworkView({
  tasks,
  role,
  onChange,
  notify,
  onAddWord,
}: {
  tasks: Homework[];
  role: Role;
  onChange: (tasks: Homework[]) => void;
  notify: (message: string) => void;
  onAddWord: () => void;
}) {
  const [filter, setFilter] = useState("todo");
  const [opened, setOpened] = useState<Homework["id"] | null>(
    tasks.find((task) => task.work.kind === "todo")?.id ?? null,
  );
  const [feedback, setFeedback] = useState("");
  const [adding, setAdding] = useState(false);
  function patch(task: Homework) {
    onChange(tasks.map((item) => (item.id === task.id ? task : item)));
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
        Your assignments, your drafts, and Teacher’s feedback in one place.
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
            onChange([
              {
                id: taskId.parse(crypto.randomUUID()),
                title,
                instructions,
                minutes: 15,
                due: "2026-11-05",
                lessonTitle: "Romanian practice",
                work: { kind: "todo", draft: "" },
              },
              ...tasks,
            ]);
            setAdding(false);
            setFilter("todo");
            notify("Homework added to the shared sample workspace.");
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
        {[
          { id: "todo", label: "To do" },
          { id: "submitted", label: "Submitted" },
          { id: "reviewed", label: "Reviewed" },
        ].map((tab) => (
          <button
            key={tab.id}
            className={filter === tab.id ? "selected" : ""}
            aria-pressed={filter === tab.id}
            onClick={() => {
              setFilter(tab.id);
              setOpened(null);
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
                setOpened(opened === task.id ? null : task.id);
                setFeedback("");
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
              <div className="assignment-body">
                <p>{task.instructions}</p>
                {task.work.kind === "todo" ? (
                  <>
                    <label>
                      Your draft
                      <textarea
                        rows={6}
                        value={task.work.draft}
                        onChange={(event) =>
                          patch({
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
                      <Button
                        disabled={!task.work.draft.trim()}
                        onClick={() => {
                          if (
                            task.work.kind !== "todo" ||
                            !task.work.draft.trim()
                          )
                            return;
                          patch({
                            ...task,
                            work: {
                              kind: "submitted",
                              text: task.work.draft.trim(),
                            },
                          });
                          setFilter("submitted");
                          notify(
                            "Submitted in this prototype. Teacher can review it in Teacher’s preview.",
                          );
                        }}
                        icon={ArrowRight}
                      >
                        Submit for review
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="submitted-answer">
                      <span className="quiet">Your submission</span>
                      <p>{task.work.text}</p>
                    </div>
                    {task.work.kind === "reviewed" ? (
                      <div className="teacher-feedback">
                        <span>
                          <Icon icon={MessageCircle} size={17} />
                          Teacher’s feedback
                        </span>
                        <p>{task.work.feedback}</p>
                      </div>
                    ) : role === "teacher" ? (
                      <>
                        <label>
                          Your feedback
                          <textarea
                            rows={3}
                            value={feedback}
                            onChange={(event) =>
                              setFeedback(event.target.value)
                            }
                            placeholder="What went well? What should Snir practice next?"
                          />
                        </label>
                        <div className="form-actions">
                          <Button
                            disabled={!feedback.trim()}
                            onClick={() => {
                              if (task.work.kind !== "submitted") return;
                              patch({
                                ...task,
                                work: {
                                  kind: "reviewed",
                                  text: task.work.text,
                                  feedback: feedback.trim(),
                                },
                              });
                              setFilter("reviewed");
                              notify(
                                "Feedback saved in the shared sample workspace.",
                              );
                            }}
                            icon={Check}
                          >
                            Save feedback
                          </Button>
                        </div>
                      </>
                    ) : (
                      <p className="quiet">
                        Ready for Teacher’s review. No email is sent by this
                        prototype.
                      </p>
                    )}
                  </>
                )}
              </div>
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
            {filter === "todo"
              ? "Teacher can add your next assignment from Teacher’s preview."
              : filter === "submitted"
                ? "Submit a completed assignment and it will appear here for review."
                : "Once Teacher reviews an assignment, you can return to their feedback here."}
          </Empty>
        )}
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
}: {
  lessons: Lesson[];
  role: Role;
  opened: Lesson["id"] | null;
  onOpen: (id: Lesson["id"] | null) => void;
  onChange: (lessons: Lesson[]) => void;
  notify: (message: string) => void;
  onHomework: () => void;
}) {
  const [booking, setBooking] = useState(false);
  const [rescheduling, setRescheduling] = useState<Lesson["id"] | null>(null);
  const [cancelId, setCancelId] = useState<Lesson["id"] | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [date, setDate] = useState("2026-11-05");
  const [duration, setDuration] = useState<Duration>(45);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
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
  const dates = weekDates.map((value) => addDays(value, weekOffset * 7));
  const available = availableSlots({
    date,
    duration,
    lessons: lessons.filter((lesson) => lesson.id !== rescheduling),
  });
  function chooseDate(value: string) {
    setDate(value);
    setSelected(null);
    setError("");
  }
  function startBooking(id: Lesson["id"] | null = null) {
    setRescheduling(id);
    setBooking(true);
    setSelected(null);
    setError("");
  }
  function confirm() {
    if (selected === null) return;
    if (
      !availableSlots({
        date,
        duration,
        lessons: lessons.filter((lesson) => lesson.id !== rescheduling),
      }).includes(selected)
    ) {
      setError("That time is no longer available. Choose another slot.");
      return;
    }
    const existing = lessons.find((lesson) => lesson.id === rescheduling);
    const next = existing
      ? { ...existing, date, start: selected, duration }
      : createLesson({ date, start: selected, duration });
    onChange(
      existing
        ? lessons.map((lesson) => (lesson.id === existing.id ? next : lesson))
        : [...lessons, next],
    );
    setBooking(false);
    setRescheduling(null);
    onOpen(next.id);
    notify(
      `${existing ? "Rescheduled" : "Booked"} in this prototype for ${dateLabel(date)} at ${formatTime(selected)}. No calendar event or invitation was created.`,
    );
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
        Four to five lessons a week, with room for everything you practice
        between them.
      </Heading>
      <div className="notice calendar-import-notice">
        <Icon icon={CalendarDays} />
        <span>
          {calendarLessons.length} lessons imported from Google Calendar on{" "}
          {dateLabel(calendarSnapshot.importedOn, "long")},{" "}
          {calendarSnapshot.importedOn.slice(0, 4)}. Times are shown in Israel
          time. Existing bookings retain their calendar times.
        </span>
      </div>
      <div className="lessons-layout">
        <section className="lesson-list" aria-label="Your lessons">
          {[...lessons]
            .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)
            .map((lesson) => (
              <article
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
                    <h2>{lesson.title}</h2>
                    <span>
                      {formatTime(lesson.start)}–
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
                    tone={lesson.status === "completed" ? "green" : "blue"}
                  >
                    {lesson.status === "completed"
                      ? lesson.origin.kind === "google"
                        ? "Past"
                        : "Completed"
                      : "Booked"}
                  </Status>
                  <Icon icon={ChevronDown} size={18} />
                </button>
                {opened === lesson.id && (
                  <div className="lesson-details">
                    {lesson.origin.kind === "google" && (
                      <p className="imported-detail">
                        Date and time are imported from Google Calendar.{" "}
                        {role === "student"
                          ? "Change this booking in the calendar event."
                          : "Ask Snir to update the calendar event if this booking needs to change."}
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
                      {lesson.status === "booked" &&
                        lesson.origin.kind === "local" && (
                          <>
                            <button
                              className="text-link"
                              onClick={() => startBooking(lesson.id)}
                            >
                              Reschedule
                            </button>
                            <button
                              className="text-link quiet-link"
                              onClick={() => setCancelId(lesson.id)}
                            >
                              Cancel lesson
                            </button>
                          </>
                        )}
                    </div>
                    {cancelId === lesson.id && (
                      <div className="notice">
                        <span>Remove this sample booking?</span>
                        <Button
                          variant="text"
                          onClick={() => setCancelId(null)}
                        >
                          Keep it
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            onChange(
                              lessons.filter((item) => item.id !== lesson.id),
                            );
                            setCancelId(null);
                            onOpen(null);
                            notify(
                              "Sample booking removed. No real calendar was changed.",
                            );
                          }}
                        >
                          Remove booking
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}
        </section>
        <aside className="scheduling-aside">
          <Icon icon={CalendarDays} size={25} />
          <h2>A rhythm that fits.</h2>
          <p>
            Sunday–Thursday
            <br />
            New bookings: 08:00–14:30, Israel time
          </p>
          <p>
            Choose 45, 60, or 90 minutes. Teacher picks a time that also works
            for her.
          </p>
          <div className="schedule-rule">
            <Icon icon={Check} size={17} />
            Your OOO can stay available.
          </div>
          <div className="schedule-rule">
            <Icon icon={LockKeyhole} size={17} />
            Work event details stay private.
          </div>
          <p className="sample-caption">
            This prototype uses sample conflicts. Live calendars are not
            connected.
          </p>
        </aside>
      </div>
      {booking && (
        <section
          ref={bookingRef}
          tabIndex={-1}
          className="booking-panel"
          aria-labelledby="booking-title"
        >
          <div className="section-title">
            <div>
              <h2 id="booking-title">
                {rescheduling
                  ? "Choose a new lesson time"
                  : "Find your next lesson time"}
              </h2>
              <p className="quiet">
                Sample availability · Israel time · Every lesson finishes by
                14:30
              </p>
            </div>
            <button
              className="icon-button"
              aria-label="Close booking"
              onClick={() => setBooking(false)}
            >
              <Icon icon={X} />
            </button>
          </div>
          <div className="booking-controls">
            <div className="segmented" aria-label="Lesson duration">
              {[45, 60, 90].map((value) => (
                <button
                  className={duration === value ? "selected" : ""}
                  aria-pressed={duration === value}
                  key={value}
                  onClick={() => {
                    const result = durationSchema.safeParse(value);
                    if (result.success) setDuration(result.data);
                    setSelected(null);
                  }}
                >
                  {value === 60
                    ? "1 hour"
                    : value === 90
                      ? "1.5 hours"
                      : "45 min"}
                </button>
              ))}
            </div>
            <div className="week-switch">
              <button
                className="icon-button"
                aria-label="Previous sample week"
                disabled={weekOffset === 0}
                onClick={() => {
                  setWeekOffset(0);
                  chooseDate("2026-11-05");
                }}
              >
                <Icon icon={ChevronLeft} />
              </button>
              <span>{weekOffset === 0 ? "1–5 November" : "8–12 November"}</span>
              <button
                className="icon-button"
                aria-label="Next sample week"
                disabled={weekOffset === 1}
                onClick={() => {
                  setWeekOffset(1);
                  chooseDate("2026-11-08");
                }}
              >
                <Icon icon={ChevronRight} />
              </button>
            </div>
          </div>
          <div className="booking-days">
            {dates.map((value) => (
              <button
                className={date === value ? "selected" : ""}
                aria-pressed={date === value}
                onClick={() => chooseDate(value)}
                key={value}
              >
                <span>
                  {new Intl.DateTimeFormat("en", {
                    weekday: "short",
                    timeZone: "UTC",
                  }).format(new Date(`${value}T12:00:00Z`))}
                </span>
                <strong>{Number(value.slice(-2))}</strong>
              </button>
            ))}
          </div>
          {date === "2026-11-05" && (
            <p className="availability-note">
              <Icon icon={Check} size={16} />
              {role === "student"
                ? "Sample OOO day. Lessons remain available; the 12:00 meeting still blocks its time."
                : "Lesson times are available on this day."}
            </p>
          )}
          <div className="time-slots" aria-label="Available lesson times">
            {available.map((start) => (
              <button
                className={selected === start ? "selected" : ""}
                aria-pressed={selected === start}
                onClick={() => setSelected(start)}
                key={start}
              >
                {formatTime(start)}
              </button>
            ))}
          </div>
          {!available.length && (
            <p>
              No slots fit this duration. Try another day or a shorter lesson.
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="booking-confirm">
            <p>
              {selected === null
                ? "Choose a time to continue."
                : `${dateLabel(date)} · ${formatTime(selected)}–${formatTime(selected + duration)} · ${duration} minutes`}
              <small>Prototype only. No invitations will be sent.</small>
            </p>
            <Button disabled={selected === null} onClick={confirm} icon={Check}>
              {rescheduling
                ? "Confirm sample change"
                : "Confirm sample booking"}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}

function Settings({ state, role }: { state: AppState; role: Role }) {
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
              <dd>08:00–14:30</dd>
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
          <h2>Calendar connections</h2>
          <div className="connection-row">
            <Icon icon={CalendarDays} size={21} />
            <div>
              <strong>
                {role === "student"
                  ? calendarSnapshot.calendarId
                  : "Romanian lessons"}
              </strong>
              <span>
                {calendarLessons.length} lesson entries imported ·{" "}
                {dateLabel(calendarSnapshot.importedOn)}
              </span>
            </div>
            <Status tone="blue">Snapshot imported</Status>
          </div>
          {role === "student" && (
            <div className="connection-row">
              <Icon icon={CalendarDays} size={21} />
              <div>
                <strong>VACATIONS_CALENDAR_TITLE</strong>
                <span>Calendar ID and OOO format need verification</span>
              </div>
              <Status>Not connected</Status>
            </div>
          )}
          <p className="quiet connection-explanation">
            Your existing lesson dates and times have been imported. This is a
            saved snapshot, not continuous calendar synchronization. New booking
            availability still uses sample conflicts; no invitations are sent.
          </p>
        </section>
        <section className="settings-section">
          <h2>Your data</h2>
          <p>
            Words, drafts, feedback, and sample bookings save in this browser.
            Export a copy before moving devices.
          </p>
          <Button variant="secondary" onClick={exportData} icon={Download}>
            Export learning data
          </Button>
        </section>
        <section className="settings-section">
          <h2>Before the first real lesson</h2>
          <p>
            Agree on your Romanian level and goal, confirm both timezones,
            connect the calendars, and give Teacher her own sign-in.
          </p>
          <p className="quiet">
            Teacher’s preview demonstrates shared workflows. It does not
            provide authentication or cross-device access.
          </p>
        </section>
      </div>
    </>
  );
}
