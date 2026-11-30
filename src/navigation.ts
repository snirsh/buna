import { z } from "zod";
import type { Session } from "./api.ts";
import { topicIdSchema, type TopicId } from "./topics.ts";

const viewSchema = z.enum([
  "today",
  "lessons",
  "homework",
  "vocabulary",
  "topics",
  "practice",
  "writing",
  "drills",
  "vocab",
  "settings",
]);
export type View = z.infer<typeof viewSchema>;
const viewsByRole = {
  student: [
    "today",
    "lessons",
    "homework",
    "vocabulary",
    "topics",
    "practice",
    "writing",
    "drills",
    "vocab",
    "settings",
  ],
  teacher: ["today", "lessons", "homework"],
} satisfies Record<Session["role"], View[]>;

export function canOpenView(role: Session["role"], view: View): boolean {
  return viewsByRole[role].some((allowed) => allowed === view);
}

export function resolveView(role: Session["role"], hash: string): View {
  const parsed = viewSchema.safeParse(hash.replace(/^#\//, "").split("?")[0]);
  return parsed.success && canOpenView(role, parsed.data)
    ? parsed.data
    : "today";
}

function queryValue(hash: string, view: "practice" | "topics", key: string) {
  const prefix = `#/${view}?`;
  if (!hash.startsWith(prefix)) return null;
  return new URLSearchParams(hash.slice(prefix.length)).get(key);
}

/** The topic a practice round is limited to, when the hash asks for one. */
export function topicFromHash(hash: string): TopicId | null {
  const parsed = topicIdSchema.safeParse(queryValue(hash, "practice", "topic"));
  return parsed.success ? parsed.data : null;
}

/** The topic pack open on the coverage page, when the hash names one. */
export function packFromHash(hash: string): TopicId | null {
  const parsed = topicIdSchema.safeParse(queryValue(hash, "topics", "pack"));
  return parsed.success ? parsed.data : null;
}

/**
 * The hash this role should show. Lesson queries are left as written.
 * An unknown topic or pack is dropped. Other roles lose student-only views.
 */
export function canonicalHash(role: Session["role"], hash: string): string {
  const view = resolveView(role, hash);
  if (view === "lessons" && hash.startsWith("#/lessons?")) return hash;
  if (view === "practice") {
    const topic = topicFromHash(hash);
    return topic ? `#/practice?topic=${topic}` : "#/practice";
  }
  if (view === "topics") {
    const pack = packFromHash(hash);
    return pack ? `#/topics?pack=${pack}` : "#/topics";
  }
  return `#/${view}`;
}

export function lessonEventFromHash(hash: string): string | null {
  if (!hash.startsWith("#/lessons?")) return null;
  return new URLSearchParams(hash.split("?")[1]).get("event") || null;
}

export type AccountRoute =
  { kind: "forgot" } | { kind: "reset"; token: string | null };

export function accountRoute(hash: string): AccountRoute | null {
  if (hash === "#/forgot") return { kind: "forgot" };
  if (hash === "#/reset") return { kind: "reset", token: null };
  if (hash.startsWith("#/reset?"))
    return {
      kind: "reset",
      token:
        new URLSearchParams(hash.slice("#/reset?".length)).get("token") || null,
    };
  return null;
}
