import { useEffect, useId, useRef, type PointerEvent } from "react";
import type { Session } from "./api";
import { clockTime, type DayAvailability } from "./availability";
import { type Duration } from "./model";
import { useTeacherName } from "./teacher-name";

type Selection = { start: number; duration: Duration };
type Props = {
  date: string;
  role: Session["role"];
  availability: DayAvailability | null;
  value: Selection | null;
  duration: Duration;
  disabled: boolean;
  onChange: (selection: Selection) => void;
};
const durations: Duration[] = [45, 60, 90];
const dayMinutes = 1440;

export function LessonTimePicker({
  date,
  role,
  availability,
  value,
  duration,
  disabled,
  onChange,
}: Props) {
  const teacherName = useTeacherName();
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    anchor: number;
    current: Selection;
  } | null>(null);
  const instructions = useId();
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 7 * 72;
  }, [date]);
  function minuteAt(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        1425,
        Math.floor(
          (((event.clientY - bounds.top) / bounds.height) * dayMinutes) / 15,
        ) * 15,
      ),
    );
  }
  function selectionAt(anchor: number, minute: number): Selection {
    const distance = Math.abs(minute - anchor);
    const length =
      distance < 15
        ? duration
        : durations.reduce(
            (best, candidate) =>
              Math.abs(candidate - distance) < Math.abs(best - distance)
                ? candidate
                : best,
            45,
          );
    return {
      start: Math.min(Math.min(anchor, minute), dayMinutes - length),
      duration: length,
    };
  }
  const self = role === "student" ? "Snir" : teacherName;
  const other = role === "student" ? teacherName : "Snir";
  const sources = [
    { role, label: `${self} (you)`, className: "self" },
    {
      role: role === "student" ? "teacher" : "student",
      label: other,
      className: "other",
    },
  ] satisfies { role: Session["role"]; label: string; className: string }[];
  const suggestions: number[] = [];
  for (const start of availability?.slots ?? []) {
    const previous = suggestions.at(-1);
    if (previous === undefined || start >= previous + duration)
      suggestions.push(start);
  }
  return (
    <div className="lesson-time-picker">
      <div className="calendar-day-heading">
        <strong>
          {new Intl.DateTimeFormat("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            timeZone: "UTC",
          }).format(new Date(`${date}T12:00:00Z`))}
        </strong>
        <span>Israel time · 24 hours</span>
      </div>
      <ul className="calendar-legend" aria-label="Calendar legend">
        <li>
          <i className="calendar-key self" />
          {self} (you)
        </li>
        <li>
          <i className="calendar-key other" />
          {other}
        </li>
        <li>
          <i className="calendar-key free" />
          Suggested free time
        </li>
      </ul>
      <p id={instructions} className="calendar-instructions">
        Click or tap anywhere, including busy times. With a mouse, drag to
        choose a range. Drag length snaps to 45, 60 or 90 minutes. Use arrow
        keys for 15-minute steps, or enter an exact time below.
      </p>
      {sources.map(
        (source) =>
          availability?.calendars[source.role].status === "unknown" && (
            <p className="calendar-unknown" role="status" key={source.role}>
              {source.label}'s availability is unknown. You can still select a
              time and review the warnings.
            </p>
          ),
      )}
      <div className="calendar-scroll" ref={viewport}>
        <div className="calendar-time-axis" aria-hidden="true">
          {Array.from({ length: 24 }, (_, hour) => (
            <span key={hour} style={{ top: `${hour * 72}px` }}>
              {clockTime(hour * 60)}
            </span>
          ))}
        </div>
        <div
          className={`calendar-day-grid${disabled ? " disabled" : ""}`}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Lesson time on calendar"
          aria-describedby={instructions}
          aria-valuemin={0}
          aria-valuemax={dayMinutes - duration}
          aria-valuenow={value?.start ?? 480}
          aria-valuetext={
            value
              ? `${clockTime(value.start)} to ${clockTime(value.start + value.duration)}, ${value.duration} minutes`
              : "No time selected"
          }
          aria-disabled={disabled}
          onKeyDown={(event) => {
            if (disabled) return;
            const step = event.shiftKey ? 60 : 15;
            const current = value?.start ?? 480;
            const next =
              event.key === "ArrowDown" || event.key === "ArrowRight"
                ? current + step
                : event.key === "ArrowUp" || event.key === "ArrowLeft"
                  ? current - step
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? dayMinutes - duration
                      : null;
            if (next === null) return;
            event.preventDefault();
            onChange({
              start: Math.max(0, Math.min(dayMinutes - duration, next)),
              duration,
            });
          }}
          onPointerDown={(event) => {
            if (disabled || event.button !== 0) return;
            const anchor = minuteAt(event);
            const current = selectionAt(anchor, anchor);
            drag.current = { pointer: event.pointerId, anchor, current };
            if (event.pointerType !== "touch")
              event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.focus({ preventScroll: true });
            if (event.pointerType !== "touch") onChange(current);
          }}
          onPointerMove={(event) => {
            if (
              event.pointerType === "touch" ||
              !drag.current ||
              drag.current.pointer !== event.pointerId
            )
              return;
            const current = selectionAt(drag.current.anchor, minuteAt(event));
            drag.current.current = current;
            onChange(current);
          }}
          onPointerUp={(event) => {
            if (drag.current?.pointer !== event.pointerId) return;
            onChange(drag.current.current);
            drag.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          {Array.from({ length: 24 }, (_, hour) => (
            <div
              className="calendar-hour"
              key={hour}
              style={{ top: `${hour * 72}px` }}
            />
          ))}
          {suggestions.map((start) => (
            <div
              className="calendar-free"
              key={start}
              style={{
                top: `${(start / dayMinutes) * 100}%`,
                height: `${(duration / dayMinutes) * 100}%`,
              }}
            >
              <span>Free · {clockTime(start)}</span>
            </div>
          ))}
          {sources.flatMap((source) => {
            const calendar = availability?.calendars[source.role];
            return calendar?.status === "known"
              ? calendar.busy.map((interval, index) => (
                  <div
                    key={`${source.role}-${index}`}
                    className={`calendar-busy ${source.className}`}
                    style={{
                      top: `${(interval.start / dayMinutes) * 100}%`,
                      height: `${((interval.end - interval.start) / dayMinutes) * 100}%`,
                    }}
                  >
                    <strong>{source.label} · busy</strong>
                    <span>
                      {clockTime(interval.start)}–{clockTime(interval.end)}
                    </span>
                  </div>
                ))
              : [];
          })}
          {value && (
            <div
              className="calendar-selection"
              style={{
                top: `${(value.start / dayMinutes) * 100}%`,
                height: `${(value.duration / dayMinutes) * 100}%`,
              }}
            >
              <strong>
                Lesson · {clockTime(value.start)}–
                {clockTime(value.start + value.duration)}
              </strong>
              <span>{value.duration} minutes · your selection</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
