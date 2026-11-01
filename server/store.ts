import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { stateSchema, type AppState } from "../src/model.ts";
import { calendarLessons } from "./seed.ts";

export const actorSchema = z.object({
  email: z.email(),
  role: z.enum(["student", "teacher"]),
  name: z.string(),
});
export type Actor = z.infer<typeof actorSchema>;
export type Workspace = { state: AppState; revision: number };
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
export function secret() {
  return randomBytes(32).toString("base64url");
}
const credentialSchema = actorSchema.extend({ password: z.string() });
const invitationSchema = z.object({
  email: z.email(),
  role: z.enum(["student", "teacher"]),
  expires: z.number(),
});
const workspaceSchema = z.object({ body: z.string(), revision: z.number() });
export class Store {
  db: DatabaseSync;
  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY,role TEXT NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_user_per_role ON users(role);
      CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,email TEXT REFERENCES users(email),expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS invitations(hash TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL,revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS secrets(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth(state TEXT PRIMARY KEY,session_hash TEXT NOT NULL,verifier TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS bookings(request_id TEXT PRIMARY KEY,body TEXT NOT NULL,result TEXT);`);
    this.db.prepare("INSERT OR IGNORE INTO workspace VALUES(1,?,0)").run(
      JSON.stringify({
        version: 1,
        words: [],
        homework: [],
        lessons: calendarLessons,
        reviewCount: 0,
      }),
    );
  }
  workspace(): Workspace {
    const row = workspaceSchema.parse(
      this.db.prepare("SELECT body,revision FROM workspace WHERE id=1").get(),
    );
    return {
      state: stateSchema.parse(JSON.parse(row.body)),
      revision: row.revision,
    };
  }
  save(state: AppState, revision: number): Workspace {
    const result = this.db
      .prepare(
        "UPDATE workspace SET body=?,revision=revision+1 WHERE id=1 AND revision=?",
      )
      .run(JSON.stringify(state), revision);
    if (result.changes !== 1)
      throw new ApiError(
        409,
        "The workspace changed. Your draft has not overwritten the newer version.",
      );
    return { state, revision: revision + 1 };
  }
  invite(email: string, role: Actor["role"]) {
    const token = secret();
    this.db.prepare("DELETE FROM invitations WHERE role=?").run(role);
    this.db
      .prepare("INSERT INTO invitations VALUES(?,?,?,?)")
      .run(digest(token), email, role, Date.now() + 7 * 86400000);
    return token;
  }
  claim(token: string, password: string): Actor {
    const row = invitationSchema.safeParse(
      this.db
        .prepare("SELECT email,role,expires FROM invitations WHERE hash=?")
        .get(digest(token)),
    );
    if (!row.success || row.data.expires < Date.now())
      throw new ApiError(
        400,
        "This invitation is invalid or expired. Ask Snir for a new link.",
      );
    const salt = randomBytes(16).toString("hex");
    const hash = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
    const actor = {
      email: row.data.email,
      role: row.data.role,
      name: row.data.role === "student" ? "Snir" : "Teacher",
    };
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const consumed = this.db
        .prepare("DELETE FROM invitations WHERE hash=?")
        .run(digest(token));
      if (consumed.changes !== 1)
        throw new ApiError(400, "Invitation already used.");
      this.db
        .prepare(
          "INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET password=excluded.password",
        )
        .run(actor.email, actor.role, actor.name, hash);
      this.db.prepare("DELETE FROM sessions WHERE email=?").run(actor.email);
      this.db.exec("COMMIT");
      return actor;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  login(email: string, password: string): Actor {
    const row = credentialSchema.safeParse(
      this.db.prepare("SELECT * FROM users WHERE email=?").get(email),
    );
    const salt = row.success
      ? (row.data.password.split(":")[0] ?? "invalid")
      : "invalid";
    const actual = scryptSync(password, salt, 64);
    const expected = Buffer.from(
      row.success ? (row.data.password.split(":")[1] ?? "") : "",
      "hex",
    );
    if (
      !row.success ||
      expected.length !== actual.length ||
      !timingSafeEqual(actual, expected)
    )
      throw new ApiError(401, "Email or password is incorrect.");
    return actorSchema.parse(row.data);
  }
  session(actor: Actor) {
    const token = secret();
    this.db.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
    this.db
      .prepare("INSERT INTO sessions VALUES(?,?,?)")
      .run(digest(token), actor.email, Date.now() + 14 * 86400000);
    return token;
  }
  actor(token: string): Actor {
    const row = actorSchema.safeParse(
      this.db
        .prepare(
          "SELECT u.email,u.role,u.name FROM users u JOIN sessions s ON s.email=u.email WHERE s.hash=? AND s.expires>?",
        )
        .get(digest(token), Date.now()),
    );
    if (!row.success)
      throw new ApiError(401, "Sign in to your learning space.");
    return row.data;
  }
  getSecret(key: string) {
    const row = z
      .object({ value: z.string() })
      .safeParse(
        this.db.prepare("SELECT value FROM secrets WHERE key=?").get(key),
      );
    return row.success ? row.data.value : null;
  }
  setSecret(key: string, value: string) {
    this.db
      .prepare(
        "INSERT INTO secrets VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(key, value);
  }
  close() {
    this.db.close();
  }
}
