import { Wordmark } from "./Wordmark";
import { Credit } from "./Credit";
import { useEffect, useRef, useState, type FormEvent } from "react";
import App from "./App";
import { accountRoute, lessonEventFromHash } from "./navigation";
import { z } from "zod";
import { ProposalReview } from "./Rescheduling";
import { TeacherName } from "./teacher-name";
import {
  ApiError,
  request,
  sessionSchema,
  signOut,
  successSchema,
  workspaceSchema,
  type Session,
  type Workspace,
} from "./api";

type Connection =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "error"; message: string }
  | { kind: "ready"; session: Session; workspace: Workspace };
export default function Connection() {
  const [connection, setConnection] = useState<Connection>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [hash, setHash] = useState(window.location.hash);
  const [email, setEmail] = useState("");
  const [teacherName, setTeacherName] = useState("Teacher");
  useEffect(() => {
    const changed = () => setHash(window.location.hash);
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  const parsedReview = z
    .uuid()
    .safeParse(/^#\/review\/([^/?]+)$/.exec(hash)?.[1]);
  const token = hash.startsWith("#/claim?")
    ? new URLSearchParams(hash.split("?")[1] ?? "").get("token")
    : null;
  const route = accountRoute(hash);
  async function logout() {
    await signOut();
    setHash(window.location.hash);
    setConnection({ kind: "signed-out" });
  }
  useEffect(() => {
    if (window.location.hash.startsWith("#/reset?"))
      window.history.replaceState(null, "", "#/reset");
  }, [hash]);
  useEffect(() => {
    let active = true;
    setConnection({ kind: "loading" });
    async function load() {
      try {
        const session = await request("/api/session", sessionSchema);
        if (active) setTeacherName(session.teacherName);
        const workspace = await request("/api/state", workspaceSchema);
        if (active) setConnection({ kind: "ready", session, workspace });
      } catch (error) {
        const named = z
          .object({ teacherName: z.string().min(1) })
          .safeParse(error instanceof ApiError ? error.body : null);
        if (active && named.success) setTeacherName(named.data.teacherName);
        if (active)
          setConnection(
            error instanceof ApiError && error.status === 401
              ? { kind: "signed-out" }
              : {
                  kind: "error",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Could not reach Bună.",
                },
          );
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [attempt, parsedReview.success]);
  if (route?.kind !== "reset") {
    if (connection.kind === "ready" && parsedReview.success)
      return (
        <TeacherName.Provider value={teacherName}>
          <ProposalReview
            key={parsedReview.data}
            id={parsedReview.data}
            session={connection.session}
            onLogout={logout}
          />
        </TeacherName.Provider>
      );
    if (connection.kind === "ready")
      return (
        <TeacherName.Provider value={teacherName}>
          <App
            session={connection.session}
            workspace={connection.workspace}
            onLogout={logout}
          />
        </TeacherName.Provider>
      );
  }
  return (
    <main className="auth-page">
      <a className="wordmark" href="#/today">
        <Wordmark />
      </a>
      <section className="auth-card">
        {route?.kind === "reset" ? (
          <ResetPassword
            key={route.token ?? ""}
            token={route.token}
            onSuccess={() => {
              setConnection({ kind: "loading" });
              setHash("#/today");
              window.history.replaceState(null, "", "#/today");
              setAttempt(attempt + 1);
            }}
          />
        ) : connection.kind === "loading" ? (
          <p role="status">Opening your learning space…</p>
        ) : connection.kind === "error" ? (
          <>
            <h1>Let’s reconnect.</h1>
            <p role="alert">{connection.message}</p>
            <button
              className="button button-primary"
              onClick={() => setAttempt(attempt + 1)}
            >
              Try again
            </button>
            <p className="quiet">
              Start the Bună server to use this app. Your shared data stays on
              the server.
            </p>
          </>
        ) : route?.kind === "forgot" ? (
          <ForgotPassword email={email} onEmail={setEmail} />
        ) : (
          <SignIn
            token={token}
            teacherName={teacherName}
            reviewing={parsedReview.success}
            email={email}
            onEmail={setEmail}
            onSuccess={() => {
              setEmail("");
              if (
                !parsedReview.success &&
                !lessonEventFromHash(window.location.hash)
              )
                window.location.hash = "/today";
              setAttempt(attempt + 1);
            }}
          />
        )}
      </section>
      <footer className="quiet page-credit">
        <Credit />
      </footer>
    </main>
  );
}
function SignIn({
  token,
  teacherName,
  reviewing,
  email,
  onEmail,
  onSuccess,
}: {
  token: string | null;
  teacherName: string;
  reviewing: boolean;
  email: string;
  onEmail: (email: string) => void;
  onSuccess: () => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request(
        token ? "/api/claim" : "/api/login",
        successSchema,
        token ? { token, password } : { email, password },
      );
      onSuccess();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="eyebrow">A little Romanian, every day</p>
      <h1>{token ? "Make yourself at home." : "Bună, you."}</h1>
      <p>
        {token
          ? "Choose a password to activate your private invitation."
          : reviewing
            ? "Sign in to review the suggested lesson change. Opening this link does not approve it."
            : "Sign in to your shared space for lessons, words, and practice."}
      </p>
      <form onSubmit={(event) => void submit(event)} className="auth-form">
        {!token && (
          <label>
            Email
            <input
              autoComplete="username"
              type="email"
              value={email}
              onChange={(event) => onEmail(event.target.value)}
              required
            />
          </label>
        )}
        <label>
          Password
          <input
            autoComplete={token ? "new-password" : "current-password"}
            type="password"
            minLength={token ? 12 : 1}
            maxLength={256}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {token && <small>Use at least 12 characters.</small>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" disabled={busy}>
          {busy ? "Opening…" : token ? "Join your learning space" : "Sign in"}
        </button>
        {!token && (
          <a className="text-link auth-link" href="#/forgot">
            Forgot password?
          </a>
        )}
      </form>
      <p className="quiet">
        Only Snir and {teacherName} can join. Ask Snir for a new invitation if
        yours has expired.
      </p>
      <p className="quiet">
        <a href="/about.html">About Bună</a> ·{" "}
        <a href="/privacy.html">Privacy and your data</a>
      </p>
    </>
  );
}

const neutralSent =
  "If that email belongs to a Bună account, we sent a reset link. It works for 60 minutes.";
const unreachable = "Could not reach Bună. Try again.";
function ForgotPassword({
  email,
  onEmail,
}: {
  email: string;
  onEmail: (email: string) => void;
}) {
  const [status, setStatus] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (status === "sent") heading.current?.focus();
  }, [status]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setStatus("busy");
    setError("");
    try {
      await request("/api/password/forgot", successSchema, { email });
      setStatus("sent");
    } catch (failure) {
      setStatus("idle");
      setError(
        failure instanceof ApiError
          ? failure.status === 400
            ? "Check the email address and try again."
            : failure.message
          : unreachable,
      );
    }
  }
  return (
    <>
      <p className="eyebrow">A little Romanian, every day</p>
      {status === "sent" ? (
        <>
          <h1 ref={heading} tabIndex={-1}>
            Check your email
          </h1>
          <p role="status">{neutralSent}</p>
          <div className="auth-form">
            <a className="text-link auth-link" href="#/today">
              Back to sign in
            </a>
          </div>
          <p className="quiet">
            Nothing after a few minutes? Check spam, or ask Snir.
          </p>
        </>
      ) : (
        <>
          <h1>Forgot your password?</h1>
          <p id="forgot-intro">
            Enter your account email and we’ll send a link to choose a new one.
          </p>
          <form onSubmit={(event) => void submit(event)} className="auth-form">
            <label>
              Email
              <input
                autoComplete="email"
                type="email"
                value={email}
                onChange={(event) => onEmail(event.target.value)}
                aria-describedby="forgot-intro"
                autoFocus
                required
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="button button-primary"
              disabled={status === "busy"}
            >
              {status === "busy" ? "Sending…" : "Send reset link"}
            </button>
            <a className="text-link auth-link" href="#/today">
              Back to sign in
            </a>
          </form>
        </>
      )}
    </>
  );
}
type ResetProblem =
  { kind: "too-short" } | { kind: "request"; message: string };
function ResetPassword({
  token,
  onSuccess,
}: {
  token: string | null;
  onSuccess: () => void;
}) {
  const [view, setView] = useState<"form" | "busy" | "missing" | "refused">(
    token ? "form" : "missing",
  );
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<ResetProblem | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (view === "refused") heading.current?.focus();
  }, [view]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 12) {
      setProblem({ kind: "too-short" });
      input.current?.focus();
      return;
    }
    setView("busy");
    setProblem(null);
    try {
      await request("/api/password/reset", successSchema, { token, password });
      onSuccess();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 400)
        setView("refused");
      else {
        setView("form");
        setProblem({
          kind: "request",
          message: failure instanceof ApiError ? failure.message : unreachable,
        });
      }
    }
  }
  if (view === "missing" || view === "refused")
    return (
      <>
        <p className="eyebrow">A little Romanian, every day</p>
        <h1 ref={heading} tabIndex={-1}>
          {view === "missing"
            ? "Open your reset link again"
            : "This link can’t be used"}
        </h1>
        {view === "missing" ? (
          <p>
            This page needs the link from your reset email. Open it again, or
            request a new one.
          </p>
        ) : (
          <p role="alert">
            This reset link is invalid or expired. Request a new one.
          </p>
        )}
        <div className="auth-form">
          <a className="button button-primary" href="#/forgot">
            Request a new link
          </a>
          <a className="text-link auth-link" href="#/today">
            Back to sign in
          </a>
        </div>
      </>
    );
  const tooShort = problem?.kind === "too-short";
  return (
    <>
      <p className="eyebrow">A little Romanian, every day</p>
      <h1>Choose a new password</h1>
      <p>You’ll be signed in here and signed out everywhere else.</p>
      <form
        onSubmit={(event) => void submit(event)}
        className="auth-form"
        noValidate
      >
        <label>
          New password
          <input
            ref={input}
            autoComplete="new-password"
            type="password"
            minLength={12}
            maxLength={256}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setProblem(null);
            }}
            aria-invalid={tooShort || undefined}
            aria-describedby={
              tooShort ? "reset-rule reset-error" : "reset-rule"
            }
            autoFocus
          />
        </label>
        <small id="reset-rule">Use at least 12 characters.</small>
        {problem && (
          <p className="form-error" id="reset-error" role="alert">
            {problem.kind === "too-short"
              ? "That password is too short. Use at least 12 characters."
              : problem.message}
          </p>
        )}
        <button className="button button-primary" disabled={view === "busy"}>
          {view === "busy" ? "Saving…" : "Set new password"}
        </button>
        <a className="text-link auth-link" href="#/today">
          Back to sign in
        </a>
      </form>
    </>
  );
}
