import { Database } from "./database.ts";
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
  expires: z.coerce.number(),
});
const workspaceSchema = z.object({
  body: z.string(),
  revision: z.coerce.number(),
});
export class Store {
  db: Database;
  private constructor(db: Database) {
    this.db = db;
  }
  static async open(path: string, url: string | null = null) {
    const db = await Database.open(url, path);
    const store = new Store(db);
    try {
      await db.bookingLock(async () => {
        await db.exec(`
      CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY,role TEXT NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_user_per_role ON users(role);
      CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,email TEXT REFERENCES users(email),expires BIGINT NOT NULL);
      CREATE TABLE IF NOT EXISTS invitations(hash TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT NOT NULL,expires BIGINT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_invite_per_role ON invitations(role);
      CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL,revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS secrets(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth(state TEXT PRIMARY KEY,session_hash TEXT NOT NULL,verifier TEXT NOT NULL,expires BIGINT NOT NULL);
      ALTER TABLE oauth ADD COLUMN IF NOT EXISTS target TEXT;
      ALTER TABLE oauth ADD COLUMN IF NOT EXISTS expected_email TEXT;
      CREATE TABLE IF NOT EXISTS reschedule_proposals(id TEXT PRIMARY KEY,event_id TEXT NOT NULL,proposer TEXT NOT NULL,recipient TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,created BIGINT NOT NULL,expires BIGINT NOT NULL,email_state TEXT NOT NULL DEFAULT 'unsent');
      CREATE UNIQUE INDEX IF NOT EXISTS one_open_proposal_per_event ON reschedule_proposals(event_id) WHERE status IN ('pending','applying');
      CREATE TABLE IF NOT EXISTS lesson_cancellations(id TEXT PRIMARY KEY,event_id TEXT NOT NULL,actor TEXT NOT NULL,actor_name TEXT NOT NULL,recipient TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,created BIGINT NOT NULL,email_state TEXT NOT NULL DEFAULT 'unsent');
      CREATE UNIQUE INDEX IF NOT EXISTS one_applying_cancellation_per_event ON lesson_cancellations(event_id) WHERE status='applying';
      CREATE TABLE IF NOT EXISTS booking_requests(id TEXT PRIMARY KEY,event_id TEXT NOT NULL,proposer TEXT NOT NULL,recipient TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,created BIGINT NOT NULL,expires BIGINT NOT NULL,email_state TEXT NOT NULL DEFAULT 'unsent');
      CREATE TABLE IF NOT EXISTS bookings(request_id TEXT PRIMARY KEY,body TEXT NOT NULL,result TEXT);
      CREATE TABLE IF NOT EXISTS auth_attempts(address TEXT PRIMARY KEY,count INTEGER NOT NULL,expires BIGINT NOT NULL);
    `);
        await db
          .prepare("INSERT INTO workspace VALUES(1,?,0) ON CONFLICT DO NOTHING")
          .run(
            JSON.stringify({
              version: 1,
              words: [],
              homework: [],
              lessons: calendarLessons,
              reviewCount: 0,
            }),
          );
      });
    } catch (error) {
      await db.close().catch(() => undefined);
      throw error;
    }
    return store;
  }
  async workspace(): Promise<Workspace> {
    const row = workspaceSchema.parse(
      await this.db
        .prepare("SELECT body,revision FROM workspace WHERE id=1")
        .get(),
    );
    return {
      state: stateSchema.parse(JSON.parse(row.body)),
      revision: row.revision,
    };
  }
  async save(state: AppState, revision: number): Promise<Workspace> {
    const result = await this.db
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
  async invite(email: string, role: Actor["role"]) {
    const token = secret();
    await this.db
      .prepare(
        "INSERT INTO invitations(hash,email,role,expires) VALUES(?,?,?,?) ON CONFLICT(role) DO UPDATE SET hash=excluded.hash,email=excluded.email,expires=excluded.expires",
      )
      .run(digest(token), email, role, Date.now() + 7 * 86400000);
    return token;
  }
  async claim(token: string, password: string): Promise<Actor> {
    const row = invitationSchema.safeParse(
      await this.db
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
    return this.db.transaction(async () => {
      const consumed = await this.db
        .prepare("DELETE FROM invitations WHERE hash=?")
        .run(digest(token));
      if (consumed.changes !== 1)
        throw new ApiError(400, "Invitation already used.");
      await this.db
        .prepare(
          "INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET password=excluded.password",
        )
        .run(actor.email, actor.role, actor.name, hash);
      await this.db
        .prepare("DELETE FROM sessions WHERE email=?")
        .run(actor.email);
      return actor;
    });
  }
  async login(email: string, password: string): Promise<Actor> {
    const row = credentialSchema.safeParse(
      await this.db.prepare("SELECT * FROM users WHERE email=?").get(email),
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
  async session(actor: Actor) {
    const token = secret();
    await this.db
      .prepare("DELETE FROM sessions WHERE expires<?")
      .run(Date.now());
    await this.db
      .prepare("INSERT INTO sessions VALUES(?,?,?)")
      .run(digest(token), actor.email, Date.now() + 14 * 86400000);
    return token;
  }
  async actor(token: string): Promise<Actor> {
    const row = actorSchema.safeParse(
      await this.db
        .prepare(
          "SELECT u.email,u.role,u.name FROM users u JOIN sessions s ON s.email=u.email WHERE s.hash=? AND s.expires>?",
        )
        .get(digest(token), Date.now()),
    );
    if (!row.success)
      throw new ApiError(401, "Sign in to your learning space.");
    return row.data;
  }
  async getSecret(key: string) {
    const row = z
      .object({ value: z.string() })
      .safeParse(
        await this.db.prepare("SELECT value FROM secrets WHERE key=?").get(key),
      );
    return row.success ? row.data.value : null;
  }
  async setSecret(key: string, value: string) {
    await this.db
      .prepare(
        "INSERT INTO secrets VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(key, value);
  }
  async logout(token: string) {
    await this.db
      .prepare("DELETE FROM sessions WHERE hash=?")
      .run(digest(token));
  }
  async teacherEmail() {
    const row = z
      .object({ email: z.string() })
      .safeParse(
        await this.db
          .prepare("SELECT email FROM users WHERE role='teacher'")
          .get(),
      );
    return row.success ? row.data.email : null;
  }
  async consumeAuthAttempt(address: string) {
    const now = Date.now();
    const row = z.object({ count: z.number() }).parse(
      (
        await this.db.query(
          `INSERT INTO auth_attempts(address,count,expires) VALUES($1,1,$2)
      ON CONFLICT(address) DO UPDATE SET count=CASE WHEN auth_attempts.expires<$3 THEN 1 ELSE auth_attempts.count+1 END,
      expires=CASE WHEN auth_attempts.expires<$3 THEN $2 ELSE auth_attempts.expires END RETURNING count`,
          [digest(address), now + 15 * 60000, now],
        )
      ).rows[0],
    );
    if (row.count > 20)
      throw new ApiError(429, "Too many attempts. Try again in 15 minutes.");
    await this.db.prepare("DELETE FROM auth_attempts WHERE expires<?").run(now);
  }
  async close() {
    await this.db.close();
  }
}
