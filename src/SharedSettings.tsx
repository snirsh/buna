import { useEffect, useState } from "react";
import { z } from "zod";
import {
  calendarStatusSchema,
  request,
  workspaceSchema,
  type Workspace,
} from "./api";
import { stateSchema, type AppState } from "./model";
import { useTeacherName } from "./teacher-name";

export function SharedSettings({
  role,
  revision,
  onWorkspace,
  canChange,
}: {
  state: AppState;
  role: "student" | "teacher";
  revision: () => number;
  onWorkspace: (workspace: Workspace) => void;
  canChange: () => boolean;
}) {
  const teacherName = useTeacherName();
  const [status, setStatus] = useState<z.infer<
    typeof calendarStatusSchema
  > | null>(null);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void request("/api/calendar/status", calendarStatusSchema)
      .then(setStatus)
      .catch((error: unknown) =>
        setMessage(
          error instanceof Error
            ? error.message
            : "Calendar status unavailable.",
        ),
      );
  }, []);
  async function sync() {
    if (!canChange()) {
      setMessage("Save or discard your pending edit first.");
      return;
    }
    setBusy(true);
    try {
      onWorkspace(await request("/api/calendar/sync", workspaceSchema, {}));
      setMessage("Your lesson schedule is up to date.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Calendar sync failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function createInvite() {
    setBusy(true);
    setInvite("");
    try {
      const result = await request("/api/invite", z.object({ url: z.url() }), {
        email,
      });
      setInvite(result.url);
      setMessage(
        `Invitation created. Copy the private link and share it with ${teacherName}. Bună has not sent an email.`,
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not create invitation.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function importData(file: File) {
    if (!canChange()) {
      setMessage("Save or discard your pending edit first.");
      return;
    }
    setBusy(true);
    try {
      if (file.size > 1_000_000)
        throw new Error("Choose an export smaller than 1 MB.");
      const state = stateSchema.parse(JSON.parse(await file.text()));
      onWorkspace(
        await request("/api/import", workspaceSchema, {
          state,
          revision: revision(),
        }),
      );
      setMessage(
        "Learning data imported. Calendar bookings stay under calendar control.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not import this file.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="shared-settings settings-section">
      <h2>Your shared connection</h2>
      <p>
        Calendar access imports lessons, checks meetings, and creates requested
        lesson bookings. {teacherName} sees lessons and available times. Read
        our <a href="/privacy.html">privacy notice</a> for data access and
        deletion choices.
      </p>
      <p>
        {status
          ? status.ownerConnected
            ? "Your Google Calendar is connected. Lessons checks both calendars before offering a time."
            : "Google Calendar is not connected yet. Booking stays unavailable until Snir connects it."
          : "Checking the calendar connection…"}
      </p>
      {role === "student" && (
        <>
          {status?.configured ? (
            <a className="button button-secondary" href="/api/calendar/connect">
              {status.ownerConnected
                ? "Reconnect Google Calendar"
                : "Connect Google Calendar"}
            </a>
          ) : (
            <p className="quiet">
              Add the Google OAuth client ID and secret to the server
              configuration to enable connection.
            </p>
          )}
          {status?.ownerConnected && (
            <>
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={() => void sync()}
              >
                Sync lesson schedule
              </button>
              <p className="quiet">
                Vacations calendar:{" "}
                {status.vacationsConnected
                  ? "found. OOO remains available."
                  : "not found. Your OOO remains available; primary meetings still block."}
              </p>
            </>
          )}
          <h3>Send proposal emails</h3>
          <p>
            Connect send-only access to your Google account. Bună can then email
            lesson suggestions to the other participant, and password reset
            links. Your calendar connection stays separate.
          </p>
          {status?.configured && (
            <a className="button button-secondary" href="/api/email/connect">
              {status.emailConnected
                ? "Reconnect email sending"
                : "Connect email sending"}
            </a>
          )}
          <p className="quiet">
            {status?.emailConnected
              ? "Email sending is connected. Each proposal has an explicit Email review link action. Password reset emails use it too."
              : "Email sending is not connected, so password reset emails can’t be sent. Review links can still be copied and shared."}
          </p>
          <h3>Invite {teacherName}</h3>
          <p>
            The invitation creates {teacherName}’s account using this email. She
            will set her own password and use her own Bună account.
          </p>
          <form
            className="invite-form"
            onSubmit={(event) => {
              event.preventDefault();
              void createInvite();
            }}
          >
            <label>
              {teacherName}’s email
              <input
                type="email"
                value={email}
                required
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <button className="button button-secondary" disabled={busy}>
              Create private invitation
            </button>
          </form>
          {invite && (
            <label>
              Private invitation link
              <input
                readOnly
                value={invite}
                onFocus={(event) => event.target.select()}
              />
              <small>
                Treat this link as a password until {teacherName} claims it.
                Share it privately.
              </small>
            </label>
          )}
          <h3>Bring your existing words</h3>
          <p>
            Export learning data from the original prototype’s settings, then
            choose that JSON file here. This includes any personal word
            connections you saved there.
          </p>
          <label className="import-label">
            Import learning export
            <input
              type="file"
              accept="application/json,.json"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importData(file);
                event.target.value = "";
              }}
            />
          </label>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
