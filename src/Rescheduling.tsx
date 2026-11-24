import { LessonTimePicker } from "./LessonTimePicker";
import { availabilitySchema, type DayAvailability } from "./availability";
import { Wordmark } from "./Wordmark";
import { Credit } from "./Credit";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ApiError, request, type Session } from "./api";
import { durationSchema, TODAY, type Lesson, type Duration } from "./model";
import {
  proposalSchema,
  scheduleLabel,
  warningSchema,
  warningLabels,
  type SchedulingWarning,
  type Proposal,
} from "./proposals";
import { useTeacherName } from "./teacher-name";

const statusCopy: Record<Proposal["status"], string> = {
  pending:
    "Waiting for the other person to review. No calendar change is made until approval.",
  applying:
    "The calendar update needs confirmation. The recipient can check its outcome below. Do not create a replacement booking.",
  accepted: "Approved. The lesson is confirmed in Google Calendar.",
  declined: "Declined. No calendar change was made.",
  withdrawn: "Withdrawn. No calendar change was made.",
  expired: "This proposal expired. Open Lessons to suggest another time.",
  stale:
    "The original event changed in Google Calendar. Sync the schedule and create a fresh proposal.",
};
export function ReviewTimes({ proposal }: { proposal: Proposal }) {
  return (
    <dl className="proposal-times">
      {proposal.kind === "reschedule" && (
        <div>
          <dt>Current lesson</dt>
          <dd>{scheduleLabel(proposal.original)}</dd>
        </div>
      )}
      <div>
        <dt>Suggested time</dt>
        <dd>{scheduleLabel(proposal.suggested)}</dd>
      </div>
    </dl>
  );
}
function ProposalSharing({
  proposal,
  onChange,
}: {
  proposal: Proposal;
  onChange: (p: Proposal) => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function email() {
    setBusy(true);
    setMessage("");
    try {
      onChange(
        await request(
          `/api/proposals/${proposal.id}/email`,
          proposalSchema,
          {},
        ),
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not send email. Copy the review link instead.",
      );
    } finally {
      setBusy(false);
    }
  }
  const mailto = `mailto:${encodeURIComponent(proposal.recipient)}?subject=${encodeURIComponent("A new time for our Romanian lesson")}&body=${encodeURIComponent(`I've suggested a new lesson time in Bună.\n\n${scheduleLabel(proposal.suggested)} (Israel time)\n\nReview it here: ${proposal.url}\n\nThe original booking stays unchanged until you approve.`)}`;
  return (
    <div className="proposal-sharing">
      <label>
        Private review link
        <input
          readOnly
          value={proposal.url}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <a
        className="text-link"
        href={`/api/proposals/${proposal.id}/email-preview`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Preview email
      </a>
      <div className="proposal-actions">
        <button
          className="button button-secondary"
          onClick={() =>
            void navigator.clipboard
              .writeText(proposal.url)
              .then(() => setMessage("Review link copied."))
              .catch(() => setMessage("Select and copy the link above."))
          }
        >
          Copy review link
        </button>
        {proposal.canEmail && (
          <button
            className="button button-primary"
            disabled={busy}
            onClick={() => void email()}
          >
            {busy ? "Submitting email…" : "Email review link"}
          </button>
        )}
        {proposal.status === "pending" && (
          <a className="text-link" href={mailto}>
            Open my email app
          </a>
        )}
      </div>
      {proposal.email === "sent" && (
        <p role="status">
          Email submitted to Google for {proposal.recipient}. Delivery is
          handled by Google.
        </p>
      )}
      {(proposal.email === "attempted" || proposal.email === "unknown") && (
        <p role="status">
          Email submission could not be confirmed. Bună will not automatically
          resend it. You can share the review link yourself.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <p className="quiet">
        Only the intended recipient can approve after signing in. Opening the
        link does not change the booking.
      </p>
    </div>
  );
}
const pendingBookingSchema = z.object({
  requestId: z.uuid(),
  date: z.iso.date(),
  start: z.number().int().min(0).max(1439),
  duration: durationSchema,
});
export function readPendingBooking() {
  try {
    return pendingBookingSchema
      .nullable()
      .parse(
        JSON.parse(sessionStorage.getItem("buna-pending-booking") ?? "null"),
      );
  } catch {
    return null;
  }
}
export function ProposalComposer({
  lesson,
  role,
  canChange,
  onCreated,
}: {
  lesson?: Lesson;
  role: Session["role"];
  canChange: () => boolean;
  onCreated: () => void;
}) {
  const [pendingBooking, setPendingBooking] = useState(() =>
    lesson ? null : readPendingBooking(),
  );
  const [date, setDate] = useState(
      lesson?.date ?? pendingBooking?.date ?? TODAY,
    ),
    [duration, setDuration] = useState<Duration>(
      lesson?.duration ?? pendingBooking?.duration ?? 45,
    );
  const [availability, setAvailability] = useState<DayAvailability | null>(
    null,
  );
  const slots = availability?.slots ?? [];
  const [availabilityError, setAvailabilityError] = useState("");
  const [selected, setSelected] = useState<number | null>(
    pendingBooking?.start ?? null,
  );
  const [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const attempt = useRef({
    body: pendingBooking
      ? JSON.stringify({
          date: pendingBooking.date,
          start: pendingBooking.start,
          duration: pendingBooking.duration,
        })
      : "",
    id: pendingBooking?.requestId ?? crypto.randomUUID(),
  });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setAvailability(null);
    setAvailabilityError("");
    setError("");
    const query = new URLSearchParams({
      ...(lesson ? { lessonId: lesson.id } : {}),
      date,
      duration: String(duration),
    });
    void request(`/api/availability-day?${query}`, availabilitySchema)
      .then((value) => {
        if (active) setAvailability(value);
      })
      .catch((failure: unknown) => {
        if (active)
          setAvailabilityError(
            failure instanceof Error
              ? failure.message
              : "Could not load the calendars. Enter a time below to check it.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lesson?.id, date, duration]);
  const [warningError, setWarningError] = useState("");
  const [warnings, setWarnings] = useState<SchedulingWarning[]>([]);
  const [checkingWarnings, setCheckingWarnings] = useState(false);
  const [confirmWarnings, setConfirmWarnings] = useState(false);
  const [warningRefresh, setWarningRefresh] = useState(0);
  useEffect(() => {
    setConfirmWarnings(false);
    setWarnings([]);
    setWarningError("");
    if (selected === null) return;
    let active = true;
    setCheckingWarnings(true);
    const query = new URLSearchParams({
      date,
      start: String(selected),
      duration: String(duration),
      ...(lesson ? { lessonId: lesson.id } : {}),
    });
    void request(
      `/api/scheduling-warnings?${query}`,
      z.object({ warnings: z.array(warningSchema) }),
    )
      .then((value) => {
        if (active) {
          setWarnings(value.warnings);
        }
      })
      .catch((failure: unknown) => {
        if (active)
          setWarningError(
            failure instanceof Error
              ? failure.message
              : "Could not check this time.",
          );
      })
      .finally(() => {
        if (active) setCheckingWarnings(false);
      });
    return () => {
      active = false;
    };
  }, [date, selected, duration, lesson?.id, warningRefresh]);
  async function create(acknowledged = false) {
    if (selected === null || busy) return;
    if (!canChange()) {
      setError("Wait for your lesson notes to save before suggesting a time.");
      return;
    }
    if (warnings.length && !acknowledged) {
      setConfirmWarnings(true);
      return;
    }
    setConfirmWarnings(false);
    const input = {
        ...(lesson ? { lessonId: lesson.id } : {}),
        date,
        start: selected,
        duration,
        acknowledgedWarnings: acknowledged ? warnings : [],
      },
      body = JSON.stringify({
        lessonId: lesson?.id,
        date,
        start: selected,
        duration,
      });
    if (attempt.current.body !== body)
      attempt.current = { body, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      if (!lesson) {
        const savedAttempt = pendingBookingSchema.parse({
          ...input,
          requestId: attempt.current.id,
        });
        sessionStorage.setItem(
          "buna-pending-booking",
          JSON.stringify(savedAttempt),
        );
        setPendingBooking(savedAttempt);
      }
      setProposal(
        await request(
          lesson ? "/api/proposals" : "/api/bookings",
          proposalSchema,
          {
            ...input,
            requestId: attempt.current.id,
          },
        ),
      );
      if (!lesson) {
        sessionStorage.removeItem("buna-pending-booking");
        setPendingBooking(null);
      }
      onCreated();
    } catch (failure) {
      if (
        !lesson &&
        failure instanceof ApiError &&
        [400, 409, 422].includes(failure.status)
      ) {
        sessionStorage.removeItem("buna-pending-booking");
        setPendingBooking(null);
      }
      if (failure instanceof ApiError && failure.status === 409)
        setWarningRefresh((value) => value + 1);
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not save the proposal. Try the same time again.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (proposal)
    return (
      <section
        className="proposal-composer"
        aria-label="Suggested lesson change"
      >
        <h3>Your suggestion is ready to share</h3>
        <ReviewTimes proposal={proposal} />
        <p>{statusCopy[proposal.status]}</p>
        <ProposalSharing proposal={proposal} onChange={setProposal} />
        <a
          className="text-link"
          href={`#/review/${proposal.id}`}
          onClick={(event) => {
            if (!canChange()) {
              event.preventDefault();
              setError(
                "Wait for your notes to save before opening the proposal.",
              );
            }
          }}
        >
          Open proposal
        </a>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </section>
    );
  return (
    <section
      className="proposal-composer"
      aria-label="Suggest another lesson time"
    >
      <h3>{lesson ? "Suggest another time" : "Choose a lesson time"}</h3>
      <p>
        Sending this request is your approval. The other person must approve
        before the calendar changes. This request does not reserve the time.
      </p>
      <div className="proposal-fields">
        {pendingBooking && (
          <p role="status">
            Resume this request at its saved time to check its outcome before
            choosing another time.
          </p>
        )}
        <label>
          New date
          <input
            disabled={busy || pendingBooking !== null}
            type="date"
            min={TODAY}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>
        <label>
          Lesson length
          <select
            aria-label="Lesson length"
            disabled={busy || pendingBooking !== null}
            value={duration}
            onChange={(e) =>
              setDuration(durationSchema.parse(Number(e.target.value)))
            }
          >
            <option value={45}>45 minutes</option>
            <option value={60}>1 hour</option>
            <option value={90}>1.5 hours</option>
          </select>
        </label>
      </div>
      <p className="quiet">
        Usual hours are Sunday–Thursday, 08:00–15:30 Israel time. You can
        request any future time.
      </p>
      {z.iso.date().safeParse(date).success && (
        <LessonTimePicker
          date={date}
          role={role}
          availability={availability}
          value={selected === null ? null : { start: selected, duration }}
          duration={duration}
          disabled={busy || pendingBooking !== null}
          onChange={(selection) => {
            setSelected(selection.start);
            setDuration(selection.duration);
          }}
        />
      )}
      {loading && <p role="status">Checking both calendars…</p>}
      {availabilityError && (
        <p className="form-error" role="alert">
          Calendar availability is unknown. {availabilityError} Enter a time
          below to check it.
        </p>
      )}
      <label className="calendar-manual-time">
        Start time (Israel time)
        <input
          type="time"
          value={
            selected === null
              ? ""
              : `${String(Math.floor(selected / 60)).padStart(2, "0")}:${String(selected % 60).padStart(2, "0")}`
          }
          disabled={busy || pendingBooking !== null}
          onChange={(event) => {
            const [hour, minute] = event.target.value.split(":").map(Number);
            setSelected(event.target.value ? hour * 60 + minute : null);
          }}
        />
      </label>
      <SchedulingWarnings warnings={warnings} />
      {checkingWarnings && <p role="status">Checking this time…</p>}
      {warningError && (
        <p className="form-error" role="alert">
          {warningError}
        </p>
      )}
      <div
        className="suggested-time-groups"
        aria-label="Available suggested times"
      >
        {[
          { label: "Morning", times: slots.filter((time) => time < 720) },
          { label: "Afternoon", times: slots.filter((time) => time >= 720) },
        ]
          .filter((group) => group.times.length > 0)
          .map((group) => (
            <fieldset key={group.label} className="suggested-time-group">
              <legend>{group.label}</legend>
              <div className="time-slots">
                {group.times.map((start) => (
                  <button
                    key={start}
                    disabled={busy || pendingBooking !== null}
                    className={selected === start ? "selected" : ""}
                    aria-pressed={selected === start}
                    onClick={() => setSelected(start)}
                  >
                    {String(Math.floor(start / 60)).padStart(2, "0")}:
                    {String(start % 60).padStart(2, "0")}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
      </div>
      {!loading && !slots.length && !error && (
        <p>
          No suggested free times. You can still enter any future time above.
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {confirmWarnings && (
        <div
          className="notice"
          role="alertdialog"
          aria-label="Send despite availability warnings?"
        >
          <div>
            <strong>Send this request anyway?</strong>
            <p>
              The other person must still approve before the calendar changes.
            </p>
            <SchedulingWarnings warnings={warnings} />
            <button
              className="button button-secondary"
              onClick={() => setConfirmWarnings(false)}
            >
              Go back
            </button>
            <button
              className="button button-primary"
              onClick={() => void create(true)}
            >
              Yes, send request
            </button>
          </div>
        </div>
      )}
      <div className="proposal-submit">
        <div className="proposal-selection" role="status">
          <strong>
            {selected === null ? "Choose a start time" : "Suggested lesson"}
          </strong>
          <span>
            {selected === null
              ? "Select on the calendar, enter a time or choose a suggestion."
              : `${scheduleLabel({ date, start: selected, duration })} · Israel time`}
          </span>
        </div>
        <button
          className="button button-primary"
          disabled={
            busy || selected === null || checkingWarnings || !!warningError
          }
          onClick={() => void create()}
        >
          {busy ? "Sending request…" : "Send lesson request"}
        </button>
      </div>
    </section>
  );
}
export function ProposalInbox({
  refresh,
  canNavigate,
}: {
  refresh: number;
  canNavigate: () => boolean;
}) {
  const [proposals, setProposals] = useState<Proposal[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void request(
      "/api/proposals",
      z.object({ proposals: z.array(proposalSchema) }),
    )
      .then((result) => {
        if (active)
          setProposals(
            result.proposals.filter(
              (p) => p.status === "pending" || p.status === "applying",
            ),
          );
      })
      .catch((failure: unknown) => {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not load lesson suggestions.",
          );
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  if (error) return <p role="alert">{error}</p>;
  if (!proposals.length) return null;
  return (
    <section className="proposal-inbox" aria-label="Open lesson suggestions">
      <h2>Suggested changes</h2>
      {proposals.map((p) => (
        <a
          key={p.id}
          href={`#/review/${p.id}`}
          onClick={(e) => {
            if (!canNavigate()) e.preventDefault();
          }}
        >
          <span>
            {scheduleLabel(p.suggested)}
            <small>
              {p.canDecide ? "Your review is needed" : "Waiting for review"}
            </small>
          </span>
          <span>Review change</span>
        </a>
      ))}
    </section>
  );
}
export function ProposalReview({
  id,
  session,
  onLogout,
}: {
  id: string;
  session: Session;
  onLogout: () => Promise<void>;
}) {
  const [proposal, setProposal] = useState<Proposal | null>(null),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void request(`/api/proposals/${id}`, proposalSchema)
      .then((value) => {
        if (active) setProposal(value);
      })
      .catch((failure: unknown) => {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not open this proposal.",
          );
      });
    return () => {
      active = false;
    };
  }, [id]);
  async function decide(action: "accept" | "decline" | "withdraw") {
    setBusy(true);
    setError("");
    try {
      setProposal(
        await request(`/api/proposals/${id}/decision`, proposalSchema, {
          action,
        }),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not confirm the decision. Check its outcome before trying again.",
      );
      try {
        setProposal(await request(`/api/proposals/${id}`, proposalSchema));
      } catch {
        /* Keep the visible proposal for retry. */
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="proposal-page">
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
      <header>
        <a className="wordmark" href="#/today">
          <Wordmark />
        </a>
        <span>{session.name}</span>
        <button className="text-link" onClick={() => void onLogout()}>
          Sign out
        </button>
      </header>
      <main id="main" tabIndex={-1} className="proposal-review">
        <a className="text-link" href="#/lessons">
          Back to Lessons
        </a>
        <h1>A new time for Romanian?</h1>
        {!proposal && !error && (
          <p role="status">Opening the lesson suggestion…</p>
        )}
        {proposal && (
          <>
            <p>
              {proposal.proposer} requested {proposal.title}.
            </p>
            <ReviewTimes proposal={proposal} />
            <SchedulingWarnings warnings={proposal.warnings} />
            <p className="quiet">
              All times are Israel time. Review by{" "}
              {new Intl.DateTimeFormat("en-GB", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Asia/Jerusalem",
              }).format(new Date(proposal.expires))}
              .
            </p>
            <p role="status">
              {proposal.status === "pending" && proposal.canDecide
                ? "Review this request. Approval confirms the lesson even if availability warnings are shown."
                : statusCopy[proposal.status]}
            </p>
            <div className="proposal-actions">
              {proposal.canDecide && (
                <button
                  className="button button-primary"
                  disabled={busy}
                  onClick={() => void decide("accept")}
                >
                  {busy
                    ? "Checking…"
                    : proposal.status === "applying"
                      ? "Check update outcome"
                      : "Approve new time"}
                </button>
              )}
              {proposal.canDecide && proposal.status === "pending" && (
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => void decide("decline")}
                >
                  Decline request
                </button>
              )}
              {proposal.canWithdraw && (
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => void decide("withdraw")}
                >
                  Withdraw suggestion
                </button>
              )}
            </div>
            {proposal.status === "pending" && (
              <p className="quiet">
                Approval confirms the requested time in Google Calendar. Google
                sends an invitation or update. The time is not reserved while
                you review.
              </p>
            )}
            {proposal.proposer === session.email && (
              <ProposalSharing proposal={proposal} onChange={setProposal} />
            )}
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </main>
      <footer className="quiet page-credit">
        <Credit />
      </footer>
    </div>
  );
}

function SchedulingWarnings({ warnings }: { warnings: SchedulingWarning[] }) {
  const labels = warningLabels(useTeacherName());
  if (!warnings.length) return null;
  return (
    <ul className="scheduling-warnings" aria-label="Availability warnings">
      {warnings.map((warning) => (
        <li key={warning}>
          <strong>{labels[warning]}</strong>
        </li>
      ))}
    </ul>
  );
}
