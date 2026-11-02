import { useEffect, useState } from "react";
import { z } from "zod";
import { calendarStatusSchema, request } from "./api";

export function CalendarConnection({ role }: { role: "student" | "teacher" }) {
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
                ? "Both calendars are connected. Each offered time is checked against both calendars again when you book."
                : !status.ownerConnected
                  ? "Waiting for Snir to connect Google Calendar. Booking will open when both calendars are connected."
                  : role === "teacher"
                    ? "Connect your Google Calendar to find times when you and Snir are both free."
                    : "Waiting for Teacher to connect Google Calendar from her Lessons page. Booking will open when both calendars are connected."}
            </p>
            <p className="quiet">
              Snir: {status.ownerConnected ? "Connected" : "Not connected"} ·
              Teacher:{" "}
              {status.teacherConnected ? "Connected" : "Not connected"}
            </p>
          </>
        )}
        <p className="quiet">
          Sunday–Thursday, 08:00–14:30 Israel time. Your choice of 45, 60 or 90
          minutes. Snir’s OOO stays available.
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
