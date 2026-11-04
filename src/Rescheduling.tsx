import { Wordmark } from "./Wordmark";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { request, type Session } from "./api";
import { durationSchema, TODAY, type Lesson, type Duration } from "./model";
import { proposalSchema, scheduleLabel, type Proposal } from "./proposals";

const statusCopy: Record<Proposal["status"], string> = {
  pending:
    "Waiting for the other person to review. Your current booking stays unchanged.",
  applying:
    "The calendar update needs confirmation. The recipient can check its outcome below. Do not create a replacement booking.",
  accepted:
    "Approved. The original lesson has been updated in Google Calendar.",
  declined: "Declined. The original booking stays unchanged.",
  withdrawn: "Withdrawn. The original booking stays unchanged.",
  expired: "This proposal expired. Open Lessons to suggest another time.",
  stale:
    "The original event changed in Google Calendar. Sync the schedule and create a fresh proposal.",
};
export function ReviewTimes({ proposal }: { proposal: Proposal }) {
  return (
    <dl className="proposal-times">
      <div>
        <dt>Current lesson</dt>
        <dd>{scheduleLabel(proposal.original)}</dd>
      </div>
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
export function ProposalComposer({
  lesson,
  canChange,
  onCreated,
}: {
  lesson: Lesson;
  canChange: () => boolean;
  onCreated: () => void;
}) {
  const [date, setDate] = useState(lesson.date),
    [duration, setDuration] = useState<Duration>(lesson.duration);
  const [slots, setSlots] = useState<number[]>([]),
    [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const attempt = useRef({ body: "", id: crypto.randomUUID() });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setSlots([]);
    setSelected(null);
    setError("");
    const query = new URLSearchParams({
      lessonId: lesson.id,
      date,
      duration: String(duration),
    });
    void request(
      `/api/reschedule-availability?${query}`,
      z.object({ slots: z.array(z.number().int()) }),
    )
      .then((value) => {
        if (active) setSlots(value.slots);
      })
      .catch((failure: unknown) => {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not check both calendars.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lesson.id, date, duration]);
  async function create() {
    if (selected === null || busy) return;
    if (!canChange()) {
      setError("Wait for your lesson notes to save before suggesting a time.");
      return;
    }
    const input = { lessonId: lesson.id, date, start: selected, duration },
      body = JSON.stringify(input);
    if (attempt.current.body !== body)
      attempt.current = { body, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      setProposal(
        await request("/api/proposals", proposalSchema, {
          ...input,
          requestId: attempt.current.id,
        }),
      );
      onCreated();
    } catch (failure) {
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
      <h3>Suggest another time</h3>
      <p>
        The current lesson stays booked until the other person approves. This
        suggestion does not reserve the new time.
      </p>
      <div className="proposal-fields">
        <label>
          New date
          <input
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
        Sunday–Thursday, 08:00–15:30 Israel time. The current lesson does not
        block its own change. Any extra time must be free on both calendars.
      </p>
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
                    disabled={busy}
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
      {loading && <p role="status">Checking both calendars…</p>}
      {!loading && !slots.length && !error && (
        <p>No mutually free times fit. Try another date or duration.</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="proposal-submit">
        <div className="proposal-selection" role="status">
          <strong>
            {selected === null ? "Choose a start time" : "Suggested lesson"}
          </strong>
          <span>
            {selected === null
              ? "Select an available time above to continue."
              : `${scheduleLabel({ date, start: selected, duration })} · Israel time`}
          </span>
        </div>
        <button
          className="button button-primary"
          disabled={busy || selected === null || loading}
          onClick={() => void create()}
        >
          {busy ? "Saving suggestion…" : "Create review link"}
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
              {proposal.proposer} suggested a change to {proposal.title}.
            </p>
            <ReviewTimes proposal={proposal} />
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
                ? "Review this suggestion. The current booking stays unchanged until you approve."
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
                  Keep current time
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
                Approval rechecks both calendars and updates the original event.
                Google sends the Calendar update to its guests. The new time is
                not reserved while you review.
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
    </div>
  );
}
