import { Wordmark } from "./Wordmark";
import { Credit } from "./Credit";
import { useEffect, useState, type FormEvent } from "react";
import App from "./App";
import { lessonEventFromHash } from "./navigation";
import { z } from "zod";
import { ProposalReview } from "./Rescheduling";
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
  useEffect(() => {
    let active = true;
    setConnection({ kind: "loading" });
    async function load() {
      try {
        const session = await request("/api/session", sessionSchema);
        const workspace = await request("/api/state", workspaceSchema);
        if (active) setConnection({ kind: "ready", session, workspace });
      } catch (error) {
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
  if (connection.kind === "ready" && parsedReview.success)
    return (
      <ProposalReview
        key={parsedReview.data}
        id={parsedReview.data}
        session={connection.session}
        onLogout={async () => {
          await signOut();
          setConnection({ kind: "signed-out" });
        }}
      />
    );
  if (connection.kind === "ready")
    return (
      <App
        session={connection.session}
        workspace={connection.workspace}
        onLogout={async () => {
          await signOut();
          setConnection({ kind: "signed-out" });
        }}
      />
    );
  return (
    <main className="auth-page">
      <a className="wordmark" href="#/today">
        <Wordmark />
      </a>
      <section className="auth-card">
        {connection.kind === "loading" ? (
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
        ) : (
          <SignIn
            token={token}
            reviewing={parsedReview.success}
            onSuccess={() => {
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
  reviewing,
  onSuccess,
}: {
  token: string | null;
  reviewing: boolean;
  onSuccess: () => void;
}) {
  const [email, setEmail] = useState("");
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
              onChange={(event) => setEmail(event.target.value)}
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
      </form>
      <p className="quiet">
        Only Snir and Teacher can join. Ask Snir for a new invitation if yours
        has expired.
      </p>
      <p className="quiet">
        <a href="/about.html">About Bună</a> ·{" "}
        <a href="/privacy.html">Privacy and your data</a>
      </p>
    </>
  );
}
