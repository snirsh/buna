import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  practiceKey,
  practiceKeyAction,
  startsAtScreenEdge,
  swipeOutcome,
  swipeProgress,
  type PracticeKeyAction,
  type PracticeMode,
  type PracticePhase,
} from "./practice-input";

/**
 * One `keydown` listener on the document while a practice card is shown.
 * `practiceKeyAction` decides what belongs to practice; everything else,
 * such as typing in a field or the section picker, is left alone.
 */
export function usePracticeKeys(
  state: { mode: PracticeMode; phase: PracticePhase; formOpen: boolean },
  onAction: (action: PracticeKeyAction) => void,
) {
  const latest = useRef({ state, onAction });
  useLayoutEffect(() => {
    latest.current = { state, onAction };
  });
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      const { state, onAction } = latest.current;
      const action = practiceKeyAction(practiceKey(event), state);
      if (!action) return;
      event.preventDefault();
      onAction(action);
    }
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, []);
}

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type Direction = "left" | "right";
/**
 * One touch on the card. `pressed` has not moved past the slop yet, so it may
 * still be a tap or a scroll; `dragging` follows the finger.
 */
type Gesture =
  | { kind: "idle" }
  | { kind: "pressed"; id: number; x: number; y: number }
  | {
      kind: "dragging";
      id: number;
      x: number;
      y: number;
      dx: number;
      dy: number;
      width: number;
      reduced: boolean;
    };
/** What the card shows: the grade a release would apply, and if it would commit. */
type Lean = {
  direction: Direction | null;
  locked: boolean;
  moving: boolean;
};
const upright: Lean = { direction: null, locked: false, moving: false };
// Movement before a touch counts as a drag; smaller moves stay taps.
const slop = 8;
const exitMs = 150;
/** Up to 6° on a phone-width card, less on wide ones, whose corners swing further. */
const maxTilt = (width: number) => Math.min(6, 2400 / Math.max(width, 1));
const tilt = (dx: number, width: number) =>
  Math.max(-maxTilt(width), Math.min(maxTilt(width), dx / 24));

/**
 * A card that follows a horizontal touch drag, shows which grade a release
 * would apply, and commits past the threshold. Vertical drags scroll the
 * page (`touch-action: pan-y`), touches at the screen edge are left to the
 * browser's back swipe, and a tap outside buttons, links and disclosures
 * calls `onTap`.
 *
 * The finger's position is painted once per frame straight onto the card's
 * style; React renders only when the lean changes (a direction appears, the
 * threshold locks, the drag starts or ends).
 */
export function SwipeCard({
  className,
  labels,
  onCommit,
  onSwipe,
  onTap,
  children,
}: {
  className: string;
  /** Directions that may commit, with the badge text for each. */
  labels: Partial<Record<Direction, string>>;
  /** The finger lifted past the threshold; `onSwipe` follows after the exit. */
  onCommit?: (direction: Direction) => void;
  onSwipe: (direction: Direction) => void;
  onTap?: () => void;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture>({ kind: "idle" });
  const frame = useRef(0);
  const moved = useRef(false);
  const [lean, setLean] = useState<Lean>(upright);
  const shownLean = useRef<Lean>(upright);
  const [leaving, setLeaving] = useState<Direction | null>(null);
  const enabled = !!(labels.left || labels.right);
  const latest = useRef({ labels, onCommit, onSwipe });
  useLayoutEffect(() => {
    latest.current = { labels, onCommit, onSwipe };
  });

  function paint() {
    frame.current = 0;
    const element = card.current;
    const current = gesture.current;
    if (!element) return;
    if (current.kind !== "dragging") {
      element.style.removeProperty("transform");
      element.style.removeProperty("transition");
      element.style.setProperty("--swipe-strength", "0");
      show(upright);
      return;
    }
    const { labels } = latest.current;
    const progress = swipeProgress({ dx: current.dx, width: current.width });
    const direction: Direction | null =
      progress < 0 && labels.left
        ? "left"
        : progress > 0 && labels.right
          ? "right"
          : null;
    const strength = direction ? Math.abs(progress) : 0;
    element.style.setProperty("--swipe-strength", String(strength));
    if (!current.reduced) {
      element.style.transition = "none";
      element.style.transform = `translateX(${current.dx}px) rotate(${tilt(current.dx, current.width)}deg)`;
    }
    // Locked means a release would commit, so it uses the release's own rule.
    show({
      direction,
      locked: direction !== null && swipeOutcome(current) === direction,
      moving: true,
    });
  }
  /** Renders only when the lean differs from what the card shows. */
  function show(next: Lean) {
    const shown = shownLean.current;
    if (
      shown.direction === next.direction &&
      shown.locked === next.locked &&
      shown.moving === next.moving
    )
      return;
    shownLean.current = next;
    setLean(next);
  }
  function schedulePaint() {
    if (!frame.current) frame.current = requestAnimationFrame(paint);
  }
  function release() {
    gesture.current = { kind: "idle" };
    cancelAnimationFrame(frame.current);
    paint();
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    if (!leaving) return;
    const element = card.current;
    if (element) {
      element.style.transition = `transform ${exitMs}ms ease-in`;
      const angle = maxTilt(element.offsetWidth);
      element.style.transform = `translateX(${leaving === "left" ? -120 : 120}%) rotate(${leaving === "left" ? -angle : angle}deg)`;
      element.style.setProperty("--swipe-strength", "1");
    }
    const timer = window.setTimeout(() => {
      setLeaving(null);
      release();
      latest.current.onSwipe(leaving);
    }, exitMs);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    moved.current = false;
    if (
      !enabled ||
      leaving ||
      event.pointerType === "mouse" ||
      !event.isPrimary ||
      startsAtScreenEdge(event.clientX, window.innerWidth)
    )
      return;
    gesture.current = {
      kind: "pressed",
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (current.kind === "idle" || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (current.kind === "pressed") {
      if (Math.abs(dy) > slop && Math.abs(dy) >= Math.abs(dx)) {
        // A scroll: the browser owns it from here.
        gesture.current = { kind: "idle" };
        return;
      }
      if (Math.abs(dx) <= slop) return;
      moved.current = true;
      // Capture only once dragging, so taps still reach buttons in the card.
      card.current?.setPointerCapture(event.pointerId);
      gesture.current = {
        ...current,
        kind: "dragging",
        dx,
        dy,
        width: card.current?.offsetWidth ?? 1,
        reduced: prefersReducedMotion(),
      };
    } else {
      current.dx = dx;
      current.dy = dy;
    }
    schedulePaint();
  }

  function up(event: ReactPointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (current.kind === "idle" || current.id !== event.pointerId) return;
    if (current.kind === "pressed") {
      gesture.current = { kind: "idle" };
      return;
    }
    const direction = swipeOutcome(current);
    if (direction && latest.current.labels[direction]) {
      latest.current.onCommit?.(direction);
      if (current.reduced) {
        release();
        latest.current.onSwipe(direction);
      } else {
        gesture.current = { kind: "idle" };
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        show({ direction, locked: true, moving: true });
        setLeaving(direction);
      }
    } else release();
  }

  return (
    <div
      ref={card}
      className={[
        className,
        "swipe-card",
        enabled ? "swipe-enabled" : "",
        lean.direction ? `swipe-${lean.direction}` : "",
        lean.locked ? "swipe-locked" : "",
        lean.moving ? "swipe-dragging" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-swipe={lean.direction ?? undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(event) => {
        // Only the dragging pointer's cancel resets the card; a stray touch
        // cancelled during the exit must not snap it back.
        const current = gesture.current;
        if (current.kind !== "idle" && current.id === event.pointerId)
          release();
      }}
      onClick={(event) => {
        if (moved.current) {
          moved.current = false;
          return;
        }
        if (
          !onTap ||
          (event.target instanceof Element &&
            event.target.closest(
              "button, a, input, select, textarea, label, details",
            ))
        )
          return;
        onTap();
      }}
    >
      {children}
      {enabled && (
        <span className="swipe-badges" aria-hidden="true">
          {labels.left && (
            <span className="swipe-badge swipe-badge-left">{labels.left}</span>
          )}
          {labels.right && (
            <span className="swipe-badge swipe-badge-right">
              {labels.right}
            </span>
          )}
        </span>
      )}
    </div>
  );
}
