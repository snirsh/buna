import { z } from "zod";
import type { Session } from "./api.ts";

const viewSchema = z.enum([
  "today",
  "lessons",
  "homework",
  "vocabulary",
  "practice",
  "writing",
  "drills",
  "settings",
]);
export type View = z.infer<typeof viewSchema>;
const viewsByRole = {
  student: [
    "today",
    "lessons",
    "homework",
    "vocabulary",
    "practice",
    "writing",
    "drills",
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
