import { useEffect, useState } from "react";
import { z } from "zod";
import { calendarStatusSchema, request } from "./api";
import { useTeacherName } from "./teacher-name";

export function CalendarConnection({ role }: { role: "student" | "teacher" }) {
  const teacherName = useTeacherName();
  const [status, setStatus] = useState<z.infer<
    typeof calendarStatusSchema
  > | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void request("/api/calendar/status", calendarStatusSchema)
      .then((value) => {
        if (active) setStatus(value);
      })
      .catch((failure: unknown) => {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not check calendar connections. Reload to try again.",
          );
      });
    return () => {
      active = false;
    };
  }, []);
  const connected =
    role === "teacher" ? status?.teacherConnected : status?.ownerConnected;
  return (
    <section className="calendar-connection" aria-label="Calendar connections">
      <div>
        <h2>Time that works for both of you</h2>
        {error ? (
          <p role="alert">{error}</p>
        ) : !status ? (
          <p role="status">Checking calendar connections…</p>
        ) : (
          <>
            <p>
              {status.ownerConnected && status.teacherConnected
                ? "Both calendars are connected. Availability warnings help you choose, and both people must approve each request."
                : !status.ownerConnected
                  ? "Snir needs to connect Google Calendar before approved requests can create events. You can still send a request."
                  : role === "teacher"
                    ? "Connect your Google Calendar to find times when you and Snir are both free."
                    : `${teacherName} can connect Google Calendar from her Lessons page. Until then, her availability is unknown.`}
            </p>
            <p className="quiet">
              Snir: {status.ownerConnected ? "Connected" : "Not connected"} ·{" "}
              {teacherName}:{" "}
              {status.teacherConnected ? "Connected" : "Not connected"}
            </p>
          </>
        )}
        <p className="quiet">
          Usual hours are Sunday–Thursday, 08:00–15:30 Israel time. Request any
          future time for 45, 60 or 90 minutes. Snir’s OOO stays available.
        </p>
        {role === "teacher" && (
          <p className="quiet">
            Google shares only your busy times with Bună. Your event titles and
            details stay private.
          </p>
        )}
      </div>
      {status?.configured &&
        (role === "student" || status.teacherConfigured) && (
          <a className="button button-secondary" href="/api/calendar/connect">
            {connected ? "Reconnect my calendar" : "Connect my calendar"}
          </a>
        )}
    </section>
  );
}
