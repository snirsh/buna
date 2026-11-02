import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { ApiError, request, workspaceSchema, type Workspace } from "./api";
import { cancellationSchema } from "./cancellations";
import { scheduleLabel } from "./proposals";
import type { Lesson } from "./model";
const cancelResultSchema = z.object({
  workspace: workspaceSchema,
  cancellation: cancellationSchema,
});
export function CancelLesson({
  lesson,
  canChange,
  onComplete,
  onRefresh,
  notify,
}: {
  lesson: Lesson;
  canChange: () => boolean;
  onComplete: (workspace: Workspace) => void;
  onRefresh: () => void;
  notify: (message: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const requestId = useRef(crypto.randomUUID());
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!canChange()) {
      setError("Wait for your learning edits to save before cancelling.");
      return;
    }
    setBusy(true);
    setError("");
    setPending(true);
    try {
      const result = await request("/api/cancellations", cancelResultSchema, {
        requestId: requestId.current,
        lessonId: lesson.id,
        expected: {
          date: lesson.date,
          start: lesson.start,
          duration: lesson.duration,
        },
        note,
      });
      setPending(result.cancellation.status === "applying");
      if (result.cancellation.status === "cancelled")
        notify("Lesson cancelled. Your note is saved in cancellation history.");
      onComplete(result.workspace);
      if (result.cancellation.status === "stale") {
        setError(
          "The booking changed in Google Calendar and was not cancelled. Sync the schedule, then review its time before trying again.",
        );
        setOpen(false);
      }
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        failure.status >= 400 &&
        failure.status < 500
      ) {
        setPending(false);
        requestId.current = crypto.randomUUID();
      }
      setError(
        failure instanceof Error
          ? failure.message
          : "The cancellation could not be confirmed. Check its outcome below or in cancellation history.",
      );
    } finally {
      setBusy(false);
      onRefresh();
    }
  }
  return (
    <div className="cancel-lesson">
      {!open ? (
        <button
          className="text-link cancel-link"
          onClick={() => {
            setOpen(true);
            setError("");
          }}
        >
          Cancel lesson
        </button>
      ) : (
        <form className="cancel-form" onSubmit={(event) => void submit(event)}>
          <h3>Cancel this lesson?</h3>
          <p>
            {scheduleLabel({
              date: lesson.date,
              start: lesson.start,
              duration: lesson.duration,
            })}{" "}
            · Israel time
          </p>
          <p>
            This removes the original Google Calendar event and requests guest
            notifications. Your note stays in Bună’s history. If email sending
            is connected, Bună also emails the note to the other person.
          </p>
          <label>
            Cancellation note
            <textarea
              required
              maxLength={2000}
              rows={3}
              value={note}
              disabled={pending || busy}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Let the other person know why this lesson needs to be cancelled."
            />
          </label>
          {pending && (
            <p className="quiet">
              This request is saved. Check its outcome before starting another
              cancellation.
            </p>
          )}
          <div className="proposal-actions">
            <button
              className="button button-danger"
              disabled={busy || !note.trim()}
            >
              {busy
                ? "Confirming cancellation…"
                : pending
                  ? "Check cancellation outcome"
                  : "Cancel lesson and notify"}
            </button>
            {!pending && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setOpen(false)}
              >
                Keep lesson
              </button>
            )}
          </div>
        </form>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
export function CancellationHistory({
  refresh,
  canChange,
  onComplete,
}: {
  refresh: number;
  canChange: () => boolean;
  onComplete: (workspace: Workspace) => void;
}) {
  const [items, setItems] = useState<z.infer<typeof cancellationSchema>[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void request(
      "/api/cancellations",
      z.object({ cancellations: z.array(cancellationSchema) }),
    )
      .then((value) => {
        if (active) setItems(value.cancellations);
      })
      .catch((failure: unknown) => {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not load cancellation history.",
          );
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  async function retry(id: string) {
    if (!canChange()) {
      setError(
        "Wait for your learning edits to save before checking cancellation.",
      );
      return;
    }
    setBusy(id);
    setError("");
    try {
      const result = await request(
        `/api/cancellations/${id}/retry`,
        cancelResultSchema,
        {},
      );
      setItems((current) =>
        current.map((item) => (item.id === id ? result.cancellation : item)),
      );
      onComplete(result.workspace);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Cancellation is still unconfirmed. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }
  if (!items.length && !error) return null;
  return (
    <section className="cancellation-history" aria-label="Cancellation history">
      <h2>Cancellation history</h2>
      {items.map((item) => (
        <article key={item.id}>
          <div className="cancellation-summary">
            <h3>{item.title}</h3>
            <span>
              {item.status === "cancelled"
                ? "Cancelled"
                : item.status === "applying"
                  ? "Checking cancellation"
                  : "Not cancelled"}
            </span>
          </div>
          <p>{scheduleLabel(item.schedule)} · Israel time</p>
          <p className="quiet">Requested by {item.byName}</p>
          <p className="cancellation-note">{item.note}</p>
          {item.status === "cancelled" && (
            <p className="quiet">
              {item.email === "sent"
                ? "The cancellation note was submitted to Google for email delivery."
                : item.email === "unknown" || item.email === "attempted"
                  ? "Email submission is unconfirmed. The note is saved here; Bună will not automatically resend it."
                  : "The note is saved here. An email note has not been sent."}
            </p>
          )}
          {item.status === "stale" && (
            <p>
              The booking changed in Google Calendar. This request did not
              cancel the new version. Sync the schedule before trying again.
            </p>
          )}
          {item.status === "applying" && (
            <p>
              The Calendar outcome is unconfirmed. Do not create a replacement
              cancellation.
            </p>
          )}
          {item.canRetry && (
            <button
              className="button button-secondary"
              disabled={busy !== null}
              onClick={() => void retry(item.id)}
            >
              {busy === item.id ? "Checking…" : "Check cancellation outcome"}
            </button>
          )}
        </article>
      ))}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </section>
  );
}
