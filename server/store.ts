import { Database } from "./database.ts";
import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { stateSchema, type AppState, type Rating } from "../src/model.ts";
import type { PracticeMode } from "../src/practice-input.ts";
import { sentenceFileSchema, type SentenceEntry } from "../src/sentences.ts";
import {
  diffById,
  phraseIdentity,
  phraseSchema,
  promptIdentity,
  writingPromptSchema,
  type Phrase,
  type WritingContent,
  type WritingImportPlan,
  type WritingPrompt,
} from "../src/writing.ts";
import {
  builtinIdPrefix,
  checkExamAnswer,
  compareExamOrder,
  examContentProblems,
  examItemToRow,
  readExamRows,
  rivalForms,
  sameExamItem,
  toPublicExamItem,
  type ExamCheck,
  type ExamDrill,
  type ExamImportReport,
  type ExamItem,
} from "../src/exam.ts";
import {
  planTopicImport,
  topicAssignmentSchema,
  type TopicAssignment,
  type TopicImportPlan,
} from "../src/topics.ts";
import { gradeAnswer } from "../src/answer-grade.ts";
import {
  comparePlanKeys,
  homeworkAttemptSchema,
  homeworkItemSchema,
  homeworkPlanSchema,
  isSyllabusPlan,
  type HomeworkAttempt,
  type HomeworkAttemptBatchWrite,
  type HomeworkAttemptInput,
  type HomeworkAttemptWrite,
  type HomeworkCatalog,
  type HomeworkContent,
  type HomeworkItem,
  type HomeworkKey,
  type HomeworkPlan,
  type HomeworkResult,
} from "../src/lesson-homework.ts";
import {
  fillSeparator,
  markedCorrect,
  parseHomeworkV2,
  type GradeShape,
  type HomeworkPlanV2,
} from "../src/homework-v2.ts";
import {
  compareHomeworkContent,
  compareHomeworkKeys,
  compareHomeworkV2,
  mismatchedItemIds,
  type HomeworkImportReport,
  type HomeworkKeysReport,
  type HomeworkV2Plan,
  type HomeworkV2Report,
} from "./lesson-homework.ts";
import {
  ENRICHMENT_KINDS,
  parseEnrichment,
  type EnrichmentEntries,
} from "../src/enrichment.ts";
import {
  compareEnrichment,
  storedEnrichment,
  type EnrichmentImportReport,
  type EnrichmentQuery,
  type EnrichmentRow,
} from "./enrichment.ts";
import {
  compareLessonPlanDates,
  lessonPlanDateSchema,
  type LessonPlanDate,
  type LessonPlanDatesReport,
} from "./lesson-plan-dates.ts";
import { grammarSetItems } from "./grammar-sets.ts";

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
function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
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
export const studyAttemptSchema = z.object({
  id: z.uuid(),
  wordId: z.string().min(1).max(200),
  exerciseType: z.enum([
    ...(["type", "flip", "sentence"] satisfies PracticeMode[]),
    "choice",
    "match",
  ]),
  correct: z.boolean(),
  rating: z.enum(["easy", "difficult", "forgot"] satisfies Rating[]),
  slip: z.enum(["none", "accent", "typo"]),
  lessonKey: z.string().min(1).max(200).optional(),
});
export type StudyAttempt = z.infer<typeof studyAttemptSchema>;
export const studyDaySchema = z.object({
  date: z.iso.date(),
  xp: z.number().int().min(0),
  wordsDone: z.number().int().min(0),
  goalMinutes: z.number().int().min(1).max(1440).optional(),
});
export type StudyDay = z.infer<typeof studyDaySchema>;
/** What a study write did. A teacher's call writes nothing. */
export type StudyWrite = {
  status: "recorded" | "duplicate" | "teacher-skipped";
};
const storedAttemptSchema = studyAttemptSchema
  .extend({
    ts: z.coerce.number(),
    correct: z.union([z.literal(0), z.literal(1)]).transform((x) => x === 1),
    lessonKey: z.string().nullable(),
  })
  .transform(({ lessonKey, ...attempt }) =>
    lessonKey === null ? attempt : { ...attempt, lessonKey },
  );
const builtinExamItems = new Map(grammarSetItems.map((item) => [item.id, item]));
const builtinRivals = rivalForms(grammarSetItems);
export class Store {
  db: Database;
  private constructor(db: Database) {
    this.db = db;
  }
  /** Opens the database without creating or altering any table. */
  static async connect(path: string, url: string | null = null) {
    return new Store(await Database.open(url, path));
  }
  static async open(path: string, url: string | null = null) {
    const store = await Store.connect(path, url);
    const db = store.db;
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
      CREATE TABLE IF NOT EXISTS password_resets(hash TEXT PRIMARY KEY,email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,expires BIGINT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_reset_per_email ON password_resets(email);
      CREATE TABLE IF NOT EXISTS practice_sentences(key TEXT NOT NULL,ro TEXT NOT NULL,en TEXT NOT NULL,also TEXT NOT NULL DEFAULT '[]',meaning TEXT,position INTEGER NOT NULL,PRIMARY KEY(key,ro));
      CREATE TABLE IF NOT EXISTS study_events(id TEXT PRIMARY KEY,user_email TEXT NOT NULL REFERENCES users(email),word_id TEXT,ts BIGINT NOT NULL,exercise_type TEXT,correct INTEGER,rating TEXT,slip TEXT,lesson_key TEXT,reset_at BIGINT,CHECK((reset_at IS NULL AND word_id IS NOT NULL AND exercise_type IS NOT NULL AND correct IS NOT NULL AND rating IS NOT NULL AND slip IS NOT NULL) OR (reset_at IS NOT NULL AND word_id IS NULL AND exercise_type IS NULL AND correct IS NULL AND rating IS NULL AND slip IS NULL)));
      CREATE TABLE IF NOT EXISTS study_days(user_email TEXT NOT NULL REFERENCES users(email),date TEXT NOT NULL,xp INTEGER NOT NULL DEFAULT 0,goal_minutes INTEGER NOT NULL DEFAULT 30,words_done INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_email,date));
    `);
        await db.exec(`
      CREATE TABLE IF NOT EXISTS writing_prompts(id TEXT PRIMARY KEY,task TEXT NOT NULL,sphere TEXT NOT NULL,register TEXT NOT NULL,prompt TEXT NOT NULL,support_points TEXT NOT NULL,min_words INTEGER NOT NULL,max_words INTEGER NOT NULL,source TEXT NOT NULL,teacher_checked BOOLEAN NOT NULL);
      CREATE TABLE IF NOT EXISTS phrase_bank(id TEXT PRIMARY KEY,kind TEXT NOT NULL,register TEXT NOT NULL,romanian TEXT NOT NULL,gloss TEXT NOT NULL,hebrew TEXT,tags TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS exam_items(id TEXT PRIMARY KEY,group_id TEXT NOT NULL,position INTEGER NOT NULL,skill TEXT NOT NULL,part TEXT NOT NULL,item_type TEXT NOT NULL,topic TEXT,grammar_point TEXT,payload TEXT NOT NULL,answer_key TEXT NOT NULL,points TEXT NOT NULL,source TEXT NOT NULL,teacher_checked INTEGER NOT NULL,version INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS exam_items_group ON exam_items(group_id,position);
      CREATE TABLE IF NOT EXISTS exam_attempts(id TEXT PRIMARY KEY,user_email TEXT NOT NULL,item_id TEXT NOT NULL,mock_id TEXT,answer TEXT NOT NULL,score TEXT NOT NULL,seconds INTEGER NOT NULL,strict INTEGER NOT NULL,attempted_at BIGINT NOT NULL);
      CREATE INDEX IF NOT EXISTS exam_attempts_user_item ON exam_attempts(user_email,item_id,attempted_at);
    `);
        // Separate statement: topic labels overlay the synced word list and
        // must not be folded into a word-row migration.
        await db.exec(`
      CREATE TABLE IF NOT EXISTS word_topics(id TEXT PRIMARY KEY,word_key TEXT NOT NULL,sphere TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS word_topics_word_sphere ON word_topics(word_key,sphere);
    `);
        await db.exec(`
      CREATE TABLE IF NOT EXISTS lesson_homework_plans(plan_key TEXT NOT NULL,revision INTEGER NOT NULL,title TEXT NOT NULL,matchers TEXT NOT NULL,source TEXT NOT NULL,PRIMARY KEY(plan_key,revision));
      ALTER TABLE lesson_homework_plans ADD COLUMN IF NOT EXISTS exercises TEXT;
      CREATE TABLE IF NOT EXISTS lesson_homework(id TEXT PRIMARY KEY,plan_key TEXT NOT NULL,position INTEGER NOT NULL,body TEXT NOT NULL,style TEXT NOT NULL,group_label TEXT,source TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS lesson_homework_plan ON lesson_homework(plan_key,position);
    `);
        await db.exec(`
      CREATE TABLE IF NOT EXISTS lesson_plan_dates(lesson_date TEXT PRIMARY KEY,plan_key TEXT NOT NULL,source TEXT NOT NULL);
    `);
        await db.exec(`
      CREATE TABLE IF NOT EXISTS lesson_homework_keys(item_id TEXT PRIMARY KEY,answers TEXT NOT NULL,source TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lesson_homework_attempts(id TEXT PRIMARY KEY,user_email TEXT NOT NULL REFERENCES users(email),item_id TEXT NOT NULL,answer TEXT NOT NULL,result TEXT NOT NULL CHECK(result IN ('correct','incorrect','unchecked')),ts BIGINT NOT NULL,seq BIGSERIAL);
      ALTER TABLE lesson_homework_attempts ADD COLUMN IF NOT EXISTS seq BIGSERIAL;
      CREATE INDEX IF NOT EXISTS lesson_homework_attempts_user_item ON lesson_homework_attempts(user_email,item_id,ts);
    `);
        await db.exec(`
      CREATE TABLE IF NOT EXISTS word_enrichment(entry_id TEXT NOT NULL,revision INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('word','phrase','homework')),body TEXT NOT NULL,source TEXT NOT NULL,generator TEXT NOT NULL,verifier TEXT NOT NULL,verified_at BIGINT NOT NULL,PRIMARY KEY(entry_id,revision));
    `);
        await db
          .prepare("INSERT INTO workspace VALUES(1,?,0) ON CONFLICT DO NOTHING")
          .run(
            JSON.stringify({
              version: 1,
              words: [],
              homework: [],
              lessons: [],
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
  async claim(
    token: string,
    password: string,
    teacherName: string,
  ): Promise<Actor> {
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
    const hash = passwordHash(password);
    const actor = {
      email: row.data.email,
      role: row.data.role,
      name: row.data.role === "student" ? "Snir" : teacherName,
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
  /** Replaces the email's reset token. Null when no user has that email. */
  async createPasswordReset(email: string): Promise<string | null> {
    const token = secret(),
      now = Date.now();
    await this.db
      .prepare("DELETE FROM password_resets WHERE expires<?")
      .run(now);
    const created = await this.db
      .prepare(
        "INSERT INTO password_resets(hash,email,expires) SELECT ?,email,? FROM users WHERE email=? ON CONFLICT(email) DO UPDATE SET hash=excluded.hash,expires=excluded.expires",
      )
      .run(digest(token), now + 60 * 60000, email);
    return created.changes === 1 ? token : null;
  }
  async deletePasswordReset(token: string) {
    await this.db
      .prepare("DELETE FROM password_resets WHERE hash=?")
      .run(digest(token));
  }
  /** Consumes the token, sets the password and ends every session of that user. */
  async resetPassword(token: string, password: string): Promise<Actor> {
    const hash = passwordHash(password);
    return this.db.transaction(async () => {
      const consumed = z
        .object({ email: z.string() })
        .safeParse(
          await this.db
            .prepare(
              "DELETE FROM password_resets WHERE hash=? AND expires>? RETURNING email",
            )
            .get(digest(token), Date.now()),
        );
      if (!consumed.success)
        throw new ApiError(
          400,
          "This reset link is invalid or expired. Request a new one.",
        );
      const actor = actorSchema.parse(
        await this.db
          .prepare(
            "UPDATE users SET password=? WHERE email=? RETURNING email,role,name",
          )
          .get(hash, consumed.data.email),
      );
      await this.db
        .prepare("DELETE FROM sessions WHERE email=?")
        .run(actor.email);
      return actor;
    });
  }
  /** Opens a session only while the password still matches the one checked. */
  async login(
    email: string,
    password: string,
  ): Promise<{ actor: Actor; session: string }> {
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
    const session = secret();
    await this.db
      .prepare("DELETE FROM sessions WHERE expires<?")
      .run(Date.now());
    const opened = await this.db
      .prepare(
        "INSERT INTO sessions(hash,email,expires) SELECT ?,email,? FROM users WHERE email=? AND password=?",
      )
      .run(
        digest(session),
        Date.now() + 14 * 86400000,
        email,
        row.data.password,
      );
    if (opened.changes !== 1)
      throw new ApiError(401, "Email or password is incorrect.");
    return { actor: actorSchema.parse(row.data), session };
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
  async deleteSecret(key: string) {
    await this.db.prepare("DELETE FROM secrets WHERE key=?").run(key);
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
  /** Counts one attempt in `key`'s 15-minute window. False once the window holds more than `limit`. */
  async consumeAuthAttempt(key: string, limit: number) {
    const now = Date.now();
    const row = z.object({ count: z.number() }).parse(
      (
        await this.db.query(
          `INSERT INTO auth_attempts(address,count,expires) VALUES($1,1,$2)
      ON CONFLICT(address) DO UPDATE SET count=CASE WHEN auth_attempts.expires<$3 THEN 1 ELSE auth_attempts.count+1 END,
      expires=CASE WHEN auth_attempts.expires<$3 THEN $2 ELSE auth_attempts.expires END RETURNING count`,
          [digest(key), now + 15 * 60000, now],
        )
      ).rows[0],
    );
    await this.db.prepare("DELETE FROM auth_attempts WHERE expires<?").run(now);
    return row.count <= limit;
  }
  /** Every stored practice sentence, in the order it was seeded. */
  async practiceSentences(): Promise<SentenceEntry[]> {
    const rows = z
      .array(
        z.object({
          key: z.string(),
          ro: z.string(),
          en: z.string(),
          also: z.string(),
          meaning: z.string().nullable(),
        }),
      )
      .parse(
        await this.db
          .prepare(
            "SELECT key,ro,en,also,meaning FROM practice_sentences ORDER BY position,key,ro",
          )
          .all(),
      );
    return sentenceFileSchema.parse(
      rows.map(({ also, meaning, ...entry }) => {
        const forms = z.array(z.string()).parse(JSON.parse(also));
        return {
          ...entry,
          ...(forms.length ? { also: forms } : {}),
          ...(meaning === null ? {} : { meaning }),
        };
      }),
    );
  }
  /** How an upsert of `entries`, positioned by their order, would change the table. */
  async comparePracticeSentences(
    entries: readonly SentenceEntry[],
  ): Promise<SentenceSeed> {
    const { rows } = await this.db.query(
      `WITH incoming AS (${incomingSentences})
      SELECT count(*) FILTER (WHERE s.key IS NULL) AS inserted,
        count(*) FILTER (WHERE s.key IS NOT NULL AND (s.en,s.also,s.meaning,s.position) IS DISTINCT FROM (i.en,i.also,i.meaning,i.position)) AS updated,
        count(*) FILTER (WHERE s.key IS NOT NULL AND (s.en,s.also,s.meaning,s.position) IS NOT DISTINCT FROM (i.en,i.also,i.meaning,i.position)) AS unchanged
      FROM incoming i LEFT JOIN practice_sentences s ON s.key=i.key AND s.ro=i.ro`,
      [sentenceRows(entries)],
    );
    return sentenceSeedSchema.parse(rows[0]);
  }
  /** Inserts new sentences and updates changed ones in place. Never deletes a row. */
  async upsertPracticeSentences(
    entries: readonly SentenceEntry[],
  ): Promise<SentenceSeed> {
    return this.db.transaction(async () => {
      const seed = await this.comparePracticeSentences(entries);
      const written = await this.db.query(
        `INSERT INTO practice_sentences(key,ro,en,also,meaning,position) ${incomingSentences}
        ON CONFLICT(key,ro) DO UPDATE SET en=excluded.en,also=excluded.also,meaning=excluded.meaning,position=excluded.position
        WHERE (practice_sentences.en,practice_sentences.also,practice_sentences.meaning,practice_sentences.position) IS DISTINCT FROM (excluded.en,excluded.also,excluded.meaning,excluded.position)`,
        [sentenceRows(entries)],
      );
      if (written.changes !== seed.inserted + seed.updated)
        throw new Error(
          `The upsert wrote ${written.changes} rows, not the ${seed.inserted + seed.updated} compared. Nothing was saved.`,
        );
      return seed;
    });
  }
  async writingPrompts(): Promise<WritingPrompt[]> {
    const rows = await this.db
      .prepare(
        "SELECT id,task,sphere,register,prompt,support_points,min_words,max_words,source,teacher_checked FROM writing_prompts ORDER BY task,sphere,register,id",
      )
      .all();
    return rows.map((row) => writingPromptFromRow(row));
  }
  async phraseBank(): Promise<Phrase[]> {
    const rows = await this.db
      .prepare(
        "SELECT id,kind,register,romanian,gloss,hebrew,tags FROM phrase_bank ORDER BY kind,register,id",
      )
      .all();
    return rows.map((row) => phraseFromRow(row));
  }
  /** How an add-only import would change the writing tables. Reads only. */
  async planWritingContent(
    content: WritingContent,
  ): Promise<WritingImportPlan> {
    return this.db.transaction(() => this.diffWritingContent(content));
  }
  /**
   * Inserts prompts and phrases whose ids are missing. An existing id is left
   * unchanged when the file differs, and nothing is deleted.
   */
  async applyWritingContent(
    content: WritingContent,
  ): Promise<WritingImportPlan> {
    return this.db.transaction(async () => {
      const plan = await this.diffWritingContent(content);
      const prompts = await this.db.query(
        `INSERT INTO writing_prompts(id,task,sphere,register,prompt,support_points,min_words,max_words,source,teacher_checked)
        SELECT id,task,sphere,register,prompt,support_points,min_words,max_words,source,teacher_checked
        FROM json_to_recordset($1::json) AS x(id TEXT,task TEXT,sphere TEXT,register TEXT,prompt TEXT,support_points TEXT,min_words INTEGER,max_words INTEGER,source TEXT,teacher_checked BOOLEAN)
        ON CONFLICT(id) DO NOTHING`,
        [writingPromptRows(content.prompts)],
      );
      const phrases = await this.db.query(
        `INSERT INTO phrase_bank(id,kind,register,romanian,gloss,hebrew,tags)
        SELECT id,kind,register,romanian,gloss,hebrew,tags
        FROM json_to_recordset($1::json) AS x(id TEXT,kind TEXT,register TEXT,romanian TEXT,gloss TEXT,hebrew TEXT,tags TEXT)
        ON CONFLICT(id) DO NOTHING`,
        [phraseRows(content.phrases)],
      );
      if (
        prompts.changes !== plan.prompts.insert ||
        phrases.changes !== plan.phrases.insert
      )
        throw new Error(
          "The writing import wrote a different number of rows than it compared. Nothing was saved.",
        );
      return plan;
    });
  }
  private async diffWritingContent(
    content: WritingContent,
  ): Promise<WritingImportPlan> {
    return {
      prompts: diffById(
        await this.writingPrompts(),
        content.prompts,
        promptIdentity,
      ),
      phrases: diffById(
        await this.phraseBank(),
        content.phrases,
        phraseIdentity,
      ),
    };
  }
  /** Every stored plan revision and homework item. */
  async lessonHomework(): Promise<{
    plans: HomeworkPlan[];
    items: HomeworkItem[];
  }> {
    const plans = await this.db
      .prepare(
        "SELECT plan_key,revision,title,matchers,source FROM lesson_homework_plans ORDER BY plan_key,revision",
      )
      .all();
    const items = await this.db
      .prepare(
        "SELECT id,plan_key,position,body,style,group_label,source FROM lesson_homework ORDER BY plan_key,position,id",
      )
      .all();
    return {
      plans: plans.map((row) => homeworkPlanFromRow(row)),
      items: items.map((row) => homeworkItemFromRow(row)),
    };
  }
  /**
   * The exercises of each plan's latest revision, by plan key, for the plans
   * in `planKeys` (see `exercisesByPlan`).
   */
  private async latestExercises(
    planKeys: readonly string[],
  ): Promise<Map<string, HomeworkPlanV2>> {
    return exercisesByPlan(
      (
        await this.db.query(
          "SELECT DISTINCT ON (plan_key) plan_key,exercises FROM lesson_homework_plans WHERE plan_key=ANY($1) ORDER BY plan_key,revision DESC",
          [planKeys],
        )
      ).rows,
    );
  }
  /**
   * Each plan's latest revision with its items. A plan with no items is left
   * out. A plan's `lessonDates` also hold the dates mapped to it, except the
   * syllabus's; a date mapped to a plan that is not here adds nothing. A plan
   * whose latest revision holds exercises is `v2`, each item's `hasKey` set
   * from the keys here, whatever the stored exercises say.
   */
  async lessonHomeworkCatalog(): Promise<HomeworkCatalog> {
    const { plans, items } = await this.lessonHomework();
    const keyed = new Set(
      z
        .array(z.object({ item_id: z.string() }))
        .parse(
          await this.db
            .prepare("SELECT item_id FROM lesson_homework_keys")
            .all(),
        )
        .map((row) => row.item_id),
    );
    const latest = new Map<string, HomeworkPlan>();
    for (const plan of plans)
      if (plan.revision > (latest.get(plan.planKey)?.revision ?? 0))
        latest.set(plan.planKey, plan);
    const mapped = new Map<string, string[]>();
    for (const { lessonDate, planKey } of await this.lessonPlanDates())
      mapped.set(planKey, [...(mapped.get(planKey) ?? []), lessonDate]);
    // The revisions read above, not the latest now: an import may have
    // committed a newer one since.
    const exercises = exercisesByPlan(
      (
        await this.db.query(
          "SELECT plan_key,exercises FROM lesson_homework_plans WHERE (plan_key,revision) IN (SELECT * FROM unnest($1::text[],$2::int[]))",
          [
            [...latest.keys()],
            [...latest.values()].map((plan) => plan.revision),
          ],
        )
      ).rows,
    );
    return {
      plans: [...latest.values()]
        .sort((a, b) => comparePlanKeys(a.planKey, b.planKey))
        .map((plan) => ({
          ...withExercises(
            exercises.get(plan.planKey),
            keyed,
            hiddenLegacyRowCount(
              exercises.get(plan.planKey),
              items,
              plan.planKey,
            ),
          ),
          planKey: plan.planKey,
          title: plan.title,
          matchers: isSyllabusPlan(plan)
            ? plan.matchers
            : {
                ...plan.matchers,
                lessonDates: [
                  ...new Set([
                    ...plan.matchers.lessonDates,
                    ...(mapped.get(plan.planKey) ?? []),
                  ]),
                ].sort(),
              },
          source: plan.source,
          items: exercises.has(plan.planKey)
            ? []
            : items
                .filter((item) => item.planKey === plan.planKey)
                .sort(
                  (a, b) =>
                    a.position - b.position ||
                    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
                )
                .map(({ id, position, body, style, groupLabel }) => ({
                  id,
                  position,
                  body,
                  style,
                  groupLabel,
                  hasKey: keyed.has(id),
                })),
        }))
        .filter(
          (plan) =>
            plan.items.length > 0 ||
            (plan.format === "v2" && plan.exercises.groups.length > 0),
        ),
    };
  }
  /**
   * How an insert-only import of `content` would change the homework tables.
   * Reads only. Throws, naming ids and never item text, when the import must
   * be refused: a stored id or plan revision holds different content, or an
   * item id does not come from its own body.
   */
  async compareLessonHomework(
    content: HomeworkContent,
  ): Promise<HomeworkImportReport> {
    const report = compareHomeworkContent(await this.lessonHomework(), content);
    const mismatched = mismatchedItemIds(content.items);
    if (report.conflicts.length || mismatched.length)
      throw new Error(
        [
          "The lesson homework import was refused. Nothing was written.",
          report.conflicts.length
            ? `Stored with different content: ${report.conflicts.join(", ")}.`
            : "",
          mismatched.length
            ? `Id does not come from its body: ${mismatched.join(", ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    return report;
  }
  /**
   * Inserts the plan revisions and items that are missing. Never updates or
   * deletes, and writes nothing when `compareLessonHomework` refuses.
   */
  async addLessonHomework(
    content: HomeworkContent,
  ): Promise<HomeworkImportReport> {
    return this.db.bookingLock(async () => {
      const report = await this.compareLessonHomework(content);
      const plans = await this.db.query(
        `INSERT INTO lesson_homework_plans(plan_key,revision,title,matchers,source)
        SELECT plan_key,revision,title,matchers,source
        FROM json_to_recordset($1::json) AS x(plan_key TEXT,revision INTEGER,title TEXT,matchers TEXT,source TEXT)
        ON CONFLICT DO NOTHING`,
        [homeworkPlanRows(content.plans)],
      );
      const items = await this.db.query(
        `INSERT INTO lesson_homework(id,plan_key,position,body,style,group_label,source)
        SELECT id,plan_key,position,body,style,group_label,source
        FROM json_to_recordset($1::json) AS x(id TEXT,plan_key TEXT,position INTEGER,body TEXT,style TEXT,group_label TEXT,source TEXT)
        ON CONFLICT DO NOTHING`,
        [homeworkItemRows(content.items)],
      );
      if (
        plans.changes !== report.plans.insert ||
        items.changes !== report.items.insert
      )
        throw new Error(
          "The lesson homework import wrote a different number of rows than it compared. Nothing was saved.",
        );
      return report;
    });
  }
  /** Every stored lesson date and its plan, by date. */
  async lessonPlanDates(): Promise<LessonPlanDate[]> {
    const rows = await this.db
      .prepare(
        "SELECT lesson_date,plan_key,source FROM lesson_plan_dates ORDER BY lesson_date",
      )
      .all();
    return rows.map((row) => lessonPlanDateFromRow(row));
  }
  /**
   * How an insert-only import of `rows` would change lesson_plan_dates. Reads
   * only. Throws, naming each date and both plans, when a date is stored with
   * a different plan.
   */
  async compareLessonPlanDates(
    rows: readonly LessonPlanDate[],
  ): Promise<LessonPlanDatesReport> {
    const stored = await this.lessonPlanDates();
    const report = compareLessonPlanDates(stored, rows);
    if (report.conflicts.length) {
      const storedPlan = new Map(
        stored.map((row) => [row.lessonDate, row.planKey]),
      );
      const filePlan = new Map(
        rows.map((row) => [row.lessonDate, row.planKey]),
      );
      throw new Error(
        `The lesson plan date import was refused. Nothing was written. Stored with a different plan: ${report.conflicts
          .map(
            (date) =>
              `${date} (stored ${storedPlan.get(date)}, file ${filePlan.get(date)})`,
          )
          .join(", ")}.`,
      );
    }
    return report;
  }
  /**
   * Inserts the dates that are missing. Never updates or deletes, and writes
   * nothing when `compareLessonPlanDates` refuses.
   */
  async addLessonPlanDates(
    rows: readonly LessonPlanDate[],
  ): Promise<LessonPlanDatesReport> {
    return this.db.bookingLock(async () => {
      const report = await this.compareLessonPlanDates(rows);
      const written = await this.db.query(
        `INSERT INTO lesson_plan_dates(lesson_date,plan_key,source)
        SELECT lesson_date,plan_key,source
        FROM json_to_recordset($1::json) AS x(lesson_date TEXT,plan_key TEXT,source TEXT)
        ON CONFLICT DO NOTHING`,
        [
          JSON.stringify(
            rows.map((row) => ({
              lesson_date: row.lessonDate,
              plan_key: row.planKey,
              source: row.source,
            })),
          ),
        ],
      );
      if (written.changes !== report.insert)
        throw new Error(
          "The lesson plan date import wrote a different number of rows than it compared. Nothing was saved.",
        );
      return report;
    });
  }
  /** Every stored book answer key, by item id. */
  private async lessonHomeworkKeys(): Promise<Map<string, string[]>> {
    const rows = z
      .array(z.object({ item_id: z.string(), answers: z.string() }))
      .parse(
        await this.db
          .prepare("SELECT item_id,answers FROM lesson_homework_keys")
          .all(),
      );
    return new Map(
      rows.map((row) => [row.item_id, storedAnswersSchema.parse(row.answers)]),
    );
  }
  /**
   * How an insert-only import of `keys` would change lesson_homework_keys.
   * Reads only. Throws, naming ids and never answer text, when a stored key
   * holds different answers or an id is not a lesson homework item.
   */
  async compareLessonHomeworkKeys(
    keys: readonly HomeworkKey[],
  ): Promise<HomeworkKeysReport> {
    const items = z
      .array(z.object({ id: z.string() }))
      .parse(await this.db.prepare("SELECT id FROM lesson_homework").all());
    const report = compareHomeworkKeys(
      await this.lessonHomeworkKeys(),
      new Set(items.map((item) => item.id)),
      keys,
    );
    if (report.conflicts.length || report.unknownItems.length)
      throw new Error(
        [
          "The lesson homework key import was refused. Nothing was written.",
          report.conflicts.length
            ? `Stored with different answers: ${report.conflicts.join(", ")}.`
            : "",
          report.unknownItems.length
            ? `Not a lesson homework item: ${report.unknownItems.join(", ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    return report;
  }
  /**
   * Inserts the keys that are missing, as book answers. Never updates or
   * deletes, and writes nothing when `compareLessonHomeworkKeys` refuses.
   */
  async addLessonHomeworkKeys(
    keys: readonly HomeworkKey[],
  ): Promise<HomeworkKeysReport> {
    return this.db.bookingLock(async () => {
      const report = await this.compareLessonHomeworkKeys(keys);
      const written = await this.db.query(
        `INSERT INTO lesson_homework_keys(item_id,answers,source)
        SELECT item_id,answers,source
        FROM json_to_recordset($1::json) AS x(item_id TEXT,answers TEXT,source TEXT)
        ON CONFLICT DO NOTHING`,
        [
          JSON.stringify(
            keys.map((key) => ({
              item_id: key.itemId,
              answers: JSON.stringify(key.answers),
              source: "book",
            })),
          ),
        ],
      );
      if (written.changes !== report.insert)
        throw new Error(
          "The lesson homework key import wrote a different number of rows than it compared. Nothing was saved.",
        );
      return report;
    });
  }
  /**
   * How an insert-only import of v2 plan revisions would change
   * lesson_homework_plans (see `compareHomeworkV2`). Reads only. Throws,
   * naming plan revisions and item ids and never text, when the import must
   * be refused.
   */
  async compareLessonHomeworkV2(
    plans: readonly HomeworkV2Plan[],
  ): Promise<HomeworkV2Report> {
    const planKeys = [...new Set(plans.map((plan) => plan.planKey))];
    const itemIds = plans.flatMap((plan) =>
      plan.exercises.groups.flatMap((group) =>
        group.items.map((item) => item.id),
      ),
    );
    const stored = z
      .array(homeworkPlanRowSchema.extend({ exercises: z.string().nullable() }))
      .parse(
        (
          await this.db.query(
            "SELECT plan_key,revision,title,matchers,source,exercises FROM lesson_homework_plans WHERE plan_key=ANY($1)",
            [planKeys],
          )
        ).rows,
      )
      .map((row) => ({
        ...homeworkPlanFromRow(row),
        exercises: row.exercises,
      }));
    const planItems = new Map<string, Set<string>>();
    for (const row of z
      .array(z.object({ id: z.string(), plan_key: z.string() }))
      .parse(
        (
          await this.db.query(
            "SELECT id,plan_key FROM lesson_homework WHERE plan_key=ANY($1)",
            [planKeys],
          )
        ).rows,
      ))
      planItems.set(
        row.plan_key,
        (planItems.get(row.plan_key) ?? new Set()).add(row.id),
      );
    const keyed = z
      .array(z.object({ item_id: z.string() }))
      .parse(
        (
          await this.db.query(
            "SELECT item_id FROM lesson_homework_keys WHERE item_id=ANY($1)",
            [itemIds],
          )
        ).rows,
      );
    const report = compareHomeworkV2(
      stored,
      planItems,
      new Set(keyed.map((row) => row.item_id)),
      plans,
    );
    if (
      report.conflicts.length ||
      report.unknownIds.length ||
      report.refused.length
    )
      throw new Error(
        [
          "The lesson homework exercises import was refused. Nothing was written.",
          report.conflicts.length
            ? `Stored with different content: ${report.conflicts.join(", ")}.`
            : "",
          report.unknownIds.length
            ? `Not a lesson homework item of its plan: ${report.unknownIds.join(", ")}.`
            : "",
          report.refused.length ? `${report.refused.join("; ")}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    return report;
  }
  /**
   * Inserts the plan revisions that are missing, each with its exercises.
   * Never updates or deletes, and writes nothing when
   * `compareLessonHomeworkV2` refuses.
   */
  async addLessonHomeworkV2(
    plans: readonly HomeworkV2Plan[],
  ): Promise<HomeworkV2Report> {
    return this.db.bookingLock(async () => {
      const report = await this.compareLessonHomeworkV2(plans);
      const written = await this.db.query(
        `INSERT INTO lesson_homework_plans(plan_key,revision,title,matchers,source,exercises)
        SELECT plan_key,revision,title,matchers,source,exercises
        FROM json_to_recordset($1::json) AS x(plan_key TEXT,revision INTEGER,title TEXT,matchers TEXT,source TEXT,exercises TEXT)
        ON CONFLICT DO NOTHING`,
        [
          JSON.stringify(
            plans.map((plan) => ({
              plan_key: plan.planKey,
              revision: plan.revision,
              title: plan.title,
              matchers: JSON.stringify(plan.matchers),
              source: plan.source,
              exercises: JSON.stringify(plan.exercises),
            })),
          ),
        ],
      );
      if (written.changes !== report.plans.insert)
        throw new Error(
          "The lesson homework exercises import wrote a different number of rows than it compared. Nothing was saved.",
        );
      return report;
    });
  }
  /**
   * What the answer check reads of each item: its exercise in its plan's
   * latest exercises, or a short answer when that revision has none for it.
   */
  private async gradeShapes(planKeys: readonly string[]) {
    return this.gradeShapesFromExercises(await this.latestExercises(planKeys));
  }
  private gradeShapesFromExercises(exercises: Map<string, HomeworkPlanV2>) {
    const shapes = new Map<string, GradeShape>();
    for (const [planKey, plan] of exercises)
      for (const group of plan.groups)
        for (const item of group.items)
          shapes.set(`${planKey} ${item.id}`, item);
    return (row: { plan_key: string; item_id: string }): GradeShape =>
      shapes.get(`${row.plan_key} ${row.item_id}`) ?? { type: "short_answer" };
  }
  /** Saves Snir's answer to one lesson homework item, as `recordHomeworkAttempts` does. */
  async recordHomeworkAttempt(
    actor: Actor,
    input: HomeworkAttemptInput,
    now = Date.now(),
  ): Promise<HomeworkAttemptWrite> {
    const write = await this.recordHomeworkAttempts(actor, [input], now);
    return write.status === "recorded"
      ? { status: "recorded", attempt: write.attempts[0] }
      : write;
  }
  /**
   * Saves Snir's answers to lesson homework items in one transaction, at one
   * time no earlier than any answer or mark already saved for them, each
   * graded against its item's book answers when it has them, and returns them
   * in input order. An unknown item saves nothing, and neither does a fill
   * separator in an answer to an item without blanks. Runs under the write
   * lock, so a mark never lands between its reads and its insert.
   * The teacher's call reads and writes nothing.
   */
  async recordHomeworkAttempts(
    actor: Actor,
    inputs: readonly HomeworkAttemptInput[],
    now = Date.now(),
  ): Promise<HomeworkAttemptBatchWrite> {
    if (actor.role !== "student") return { status: "teacher-skipped" };
    return this.db.bookingLock(async () => {
      const items = new Map(
        z
          .array(attemptedItemRowSchema)
          .parse(
            (
              await this.db.query(
                "SELECT h.id AS item_id,h.plan_key,k.answers FROM lesson_homework h LEFT JOIN lesson_homework_keys k ON k.item_id=h.id WHERE h.id=ANY($1)",
                [inputs.map((input) => input.itemId)],
              )
            ).rows,
          )
          .map((row) => [row.item_id, row]),
      );
      const shapeOf = await this.gradeShapes([
        ...new Set([...items.values()].map((item) => item.plan_key)),
      ]);
      const v2 = await this.latestExercises([
        ...new Set([...items.values()].map((item) => item.plan_key)),
      ]);
      const [{ ts: savedTs }] = z
        .array(z.object({ ts: z.coerce.number() }))
        .length(1)
        .parse(
          (
            await this.db.query(
              "SELECT COALESCE(MAX(ts),0) AS ts FROM lesson_homework_attempts WHERE user_email=$1 AND item_id=ANY($2)",
              [actor.email, inputs.map((input) => input.itemId)],
            )
          ).rows,
        );
      const ts = Math.max(now, savedTs);
      const checked = inputs.map((input) => {
        const item = items.get(input.itemId);
        if (!item) throw new ApiError(404, "Unknown homework item.");
        if (
          v2.has(item.plan_key) &&
          !v2
            .get(item.plan_key)
            ?.groups.some((group) =>
              group.items.some((exercise) => exercise.id === item.item_id),
            )
        )
          throw new ApiError(404, "Unknown homework item.");
        if (
          input.answer.includes(fillSeparator) &&
          shapeOf(item).type !== "fill_blank"
        )
          throw new ApiError(
            400,
            "Only an answer with blanks can hold a unit separator.",
          );
        return {
          id: randomUUID(),
          attempt: shownAttempt(shapeOf(item), item.answers, {
            item_id: input.itemId,
            answer: input.answer,
            result: storedResults.unchecked,
            ts,
            seq: 0,
          }),
        };
      });
      const saved = await this.db.query(
        `INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts)
        SELECT id,user_email,item_id,answer,result,ts
        FROM json_to_recordset($1::json) AS x(position INTEGER,id TEXT,user_email TEXT,item_id TEXT,answer TEXT,result TEXT,ts BIGINT)
        ORDER BY position
        RETURNING id,seq`,
        [
          JSON.stringify(
            checked.map(({ id, attempt }, position) => ({
              position,
              id,
              user_email: actor.email,
              item_id: attempt.itemId,
              answer: attempt.answer,
              result: storedResults[attempt.result],
              ts,
            })),
          ),
        ],
      );
      const seqs = new Map(
        z
          .array(z.object({ id: z.string(), seq: z.coerce.number() }))
          .parse(saved.rows)
          .map((row) => [row.id, row.seq]),
      );
      return {
        status: "recorded" as const,
        attempts: checked.map(({ id, attempt }): HomeworkAttempt => {
          const seq = seqs.get(id);
          if (seq === undefined)
            throw new Error(
              "A homework answer was not saved. Nothing was saved.",
            );
          return { ...attempt, seq };
        }),
      };
    });
  }
  /**
   * The email's latest answer per item, by item id, in `planKey` alone when
   * given, graded against each item's current book answers and exercise. A
   * checked answer carries those book answers; nothing else does.
   */
  async latestHomeworkAttempts(
    email: string,
    planKey: string | null = null,
  ): Promise<HomeworkAttempt[]> {
    const rows = z
      .array(attemptedItemRowSchema.extend(storedAttemptRowSchema.shape))
      .parse(
        (
          await this.db.query(
            `SELECT DISTINCT ON (a.item_id) a.item_id,a.answer,a.result,a.ts,a.seq,h.plan_key,k.answers
            FROM lesson_homework_attempts a JOIN lesson_homework h ON h.id=a.item_id LEFT JOIN lesson_homework_keys k ON k.item_id=a.item_id
            WHERE a.user_email=$1 AND ($2::text IS NULL OR h.plan_key=$2)
            ORDER BY a.item_id,a.ts DESC,a.seq DESC`,
            [email, planKey],
          )
        ).rows,
      );
    const v2 = await this.latestExercises([
      ...new Set(rows.map((row) => row.plan_key)),
    ]);
    const shapeOf = this.gradeShapesFromExercises(v2);
    return rows
      .filter((row) => {
        const plan = v2.get(row.plan_key);
        return (
          !plan ||
          plan.groups.some((group) =>
            group.items.some((item) => item.id === row.item_id),
          )
        );
      })
      .map((row) => shownAttempt(shapeOf(row), row.answers, row));
  }
  /**
   * Counts Snir's latest answer to an item as correct, keyed or not: appends
   * it again behind the marker, as a correct row. Refuses with 409 when there
   * is no answer yet or it already shows correct or marked. Runs under the
   * write lock, so the answer it copies is still the latest when it appends.
   * The teacher's call reads and writes nothing.
   */
  async markHomeworkCorrect(
    actor: Actor,
    itemId: string,
    now = Date.now(),
  ): Promise<HomeworkAttemptWrite> {
    if (actor.role !== "student") return { status: "teacher-skipped" };
    return this.db.bookingLock(async () => {
      const [item] = z
        .array(attemptedItemRowSchema)
        .parse(
          (
            await this.db.query(
              "SELECT h.id AS item_id,h.plan_key,k.answers FROM lesson_homework h LEFT JOIN lesson_homework_keys k ON k.item_id=h.id WHERE h.id=$1",
              [itemId],
            )
          ).rows,
        );
      if (!item) throw new ApiError(404, "Unknown homework item.");
      const activeV2 = (await this.latestExercises([item.plan_key])).get(
        item.plan_key,
      );
      if (
        activeV2 &&
        !activeV2.groups.some((group) =>
          group.items.some((exercise) => exercise.id === itemId),
        )
      )
        throw new ApiError(404, "Unknown homework item.");
      const [latest] = z
        .array(storedAttemptRowSchema)
        .parse(
          (
            await this.db.query(
              "SELECT item_id,answer,result,ts,seq FROM lesson_homework_attempts WHERE user_email=$1 AND item_id=$2 ORDER BY ts DESC,seq DESC LIMIT 1",
              [actor.email, itemId],
            )
          ).rows,
        );
      if (!latest) throw new ApiError(409, "Save an answer first.");
      const shape = (await this.gradeShapes([item.plan_key]))(item);
      const shown = shownAttempt(shape, item.answers, latest);
      if (shown.result === "correct" || shown.result === "marked")
        throw new ApiError(409, "This answer already counts as correct.");
      const answer = markedCorrect + shown.answer;
      const ts = Math.max(now, latest.ts);
      const [{ seq }] = z
        .array(z.object({ seq: z.coerce.number() }))
        .length(1)
        .parse(
          (
            await this.db.query(
              "INSERT INTO lesson_homework_attempts(id,user_email,item_id,answer,result,ts) VALUES($1,$2,$3,$4,$5,$6) RETURNING seq",
              [
                randomUUID(),
                actor.email,
                itemId,
                answer,
                storedResults.marked,
                ts,
              ],
            )
          ).rows,
        );
      return {
        status: "recorded",
        attempt: shownAttempt(shape, item.answers, {
          item_id: itemId,
          answer,
          result: storedResults.marked,
          ts,
          seq,
        }),
      };
    });
  }
  /** Appends a student's attempt. A retry with the same id writes nothing. */
  async recordStudyAttempt(
    actor: Actor,
    attempt: StudyAttempt,
    now = Date.now(),
  ): Promise<StudyWrite> {
    if (actor.role !== "student") return { status: "teacher-skipped" };
    const written = await this.db
      .prepare(
        "INSERT INTO study_events(id,user_email,word_id,ts,exercise_type,correct,rating,slip,lesson_key) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
      )
      .run(
        attempt.id,
        actor.email,
        attempt.wordId,
        now,
        attempt.exerciseType,
        attempt.correct ? 1 : 0,
        attempt.rating,
        attempt.slip,
        attempt.lessonKey ?? null,
      );
    return { status: written.changes === 1 ? "recorded" : "duplicate" };
  }
  /** Appends a reset marker that hides every earlier attempt. Deletes nothing. */
  async resetStudyProgress(
    actor: Actor,
    id: string,
    now = Date.now(),
  ): Promise<StudyWrite> {
    if (actor.role !== "student") return { status: "teacher-skipped" };
    const written = await this.db.query(
      "INSERT INTO study_events(id,user_email,ts,reset_at) VALUES($1,$2,$3,$3) ON CONFLICT(id) DO NOTHING",
      [id, actor.email, now],
    );
    return { status: written.changes === 1 ? "recorded" : "duplicate" };
  }
  /** The email's attempts after its latest reset, oldest first. */
  async studyAttempts(
    email: string,
  ): Promise<(StudyAttempt & { ts: number })[]> {
    const { rows } = await this.db.query(
      `SELECT id,word_id AS "wordId",ts,exercise_type AS "exerciseType",correct,rating,slip,lesson_key AS "lessonKey"
      FROM study_events e WHERE user_email=$1 AND reset_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM study_events r WHERE r.user_email=$1 AND r.reset_at>=e.ts)
      ORDER BY ts,id`,
      [email],
    );
    return z.array(storedAttemptSchema).parse(rows);
  }
  /** Replaces the day's totals, keeping the stored goal when none is given. */
  async upsertStudyDay(actor: Actor, day: StudyDay): Promise<StudyWrite> {
    if (actor.role !== "student") return { status: "teacher-skipped" };
    await this.db.query(
      `INSERT INTO study_days(user_email,date,xp,words_done,goal_minutes) VALUES($1,$2,$3,$4,COALESCE($5,30))
      ON CONFLICT(user_email,date) DO UPDATE SET xp=excluded.xp,words_done=excluded.words_done,goal_minutes=COALESCE($5,study_days.goal_minutes)`,
      [actor.email, day.date, day.xp, day.wordsDone, day.goalMinutes ?? null],
    );
    return { status: "recorded" };
  }
  /** Every stored exam item, language elements first, then listening and reading. */
  async examItems(): Promise<ExamItem[]> {
    return (await this.examCatalog()).items;
  }
  /** A stored row whose id equals a built-in id wins, keeping its history. */
  private async drillItems(): Promise<ExamItem[]> {
    const { items, unreadable } = await this.examCatalog();
    const stored = new Set([...items.map((item) => item.id), ...unreadable]);
    return [
      ...grammarSetItems.filter((item) => !stored.has(item.id)),
      ...items,
    ].sort(compareExamOrder);
  }
  /** Stored items, plus the ids of rows that today's rules reject. */
  private async examCatalog() {
    return readExamRows(
      await this.db
        .prepare(
          "SELECT id,group_id,position,skill,part,item_type,topic,grammar_point,payload,answer_key,points,source,teacher_checked,version FROM exam_items",
        )
        .all(),
    );
  }
  /**
   * How an add-only import would treat `items`. Existing rows are never updated.
   * Ids already stored keep the stored copy, even one that today's rules
   * reject, which reports as differing. New ids are checked with that catalog,
   * and the whole import is refused when the combination conflicts.
   */
  async compareExamItems(
    items: readonly ExamItem[],
  ): Promise<ExamImportReport> {
    const { items: stored, unreadable } = await this.examCatalog();
    const byId = new Map(stored.map((item) => [item.id, item]));
    const kept = new Set(unreadable);
    const fresh = items.filter(
      (item) => !byId.has(item.id) && !kept.has(item.id),
    );
    const problems = [
      ...examContentProblems([...stored, ...fresh]),
      ...fresh
        .filter((item) => item.id.startsWith(builtinIdPrefix))
        .map((item) => ({
          id: item.id,
          problem: `The ${builtinIdPrefix} prefix belongs to the built-in grammar sets.`,
        })),
    ];
    if (problems.length)
      throw new Error(
        `Exam content conflicts with items already stored. Nothing was written. ${problems
          .map((problem) => `${problem.id}: ${problem.problem}`)
          .join(" ")}`,
      );
    const differed: string[] = [];
    let inserted = 0;
    let unchanged = 0;
    for (const item of items) {
      const prior = byId.get(item.id);
      if (kept.has(item.id)) differed.push(item.id);
      else if (!prior) inserted += 1;
      else if (sameExamItem(prior, item)) unchanged += 1;
      else differed.push(item.id);
    }
    return { inserted, unchanged, differed };
  }
  /** Inserts ids that are missing. Skips ids that already exist, even when they differ. */
  async addExamItems(items: readonly ExamItem[]): Promise<ExamImportReport> {
    return this.db.bookingLock(async () => {
      const report = await this.compareExamItems(items);
      const { items: stored, unreadable } = await this.examCatalog();
      const existing = new Set([
        ...stored.map((item) => item.id),
        ...unreadable,
      ]);
      const fresh = items.filter((item) => !existing.has(item.id));
      if (!fresh.length) return report;
      const written = await this.db.query(
        `INSERT INTO exam_items(id,group_id,position,skill,part,item_type,topic,grammar_point,payload,answer_key,points,source,teacher_checked,version)
        SELECT id,group_id,position,skill,part,item_type,topic,grammar_point,payload,answer_key,points,source,teacher_checked,version
        FROM json_to_recordset($1::json) AS x(id TEXT,group_id TEXT,position INTEGER,skill TEXT,part TEXT,item_type TEXT,topic TEXT,grammar_point TEXT,payload TEXT,answer_key TEXT,points TEXT,source TEXT,teacher_checked INTEGER,version INTEGER)
        ON CONFLICT(id) DO NOTHING`,
        [JSON.stringify(fresh.map(examItemToRow))],
      );
      if (written.changes !== fresh.length)
        throw new Error(
          `The import wrote ${written.changes} rows, not the ${fresh.length} new ids. Nothing was saved.`,
        );
      return report;
    });
  }
  /** Drill items without answer keys, plus ids whose latest drill attempt missed. */
  async examDrills(email: string): Promise<ExamDrill> {
    return {
      items: (await this.drillItems()).map(toPublicExamItem),
      missedIds: await this.missedExamItemIds(email),
    };
  }
  async missedExamItemIds(email: string): Promise<string[]> {
    const points = new Map(
      (await this.drillItems()).map((item) => [item.id, item.points]),
    );
    const rows = z
      .array(z.object({ item_id: z.string(), score: z.string() }))
      .parse(
        await this.db
          .prepare(
            `SELECT DISTINCT ON (item_id) item_id, score FROM exam_attempts
            WHERE user_email=? AND mock_id IS NULL
            ORDER BY item_id, attempted_at DESC, id DESC`,
          )
          .all(email),
      );
    return rows
      .filter((row) => {
        const worth = points.get(row.item_id);
        return worth !== undefined && Number(row.score) + 1e-9 < worth;
      })
      .map((row) => row.item_id)
      .sort();
  }
  /** Checks `answer` on the server and stores the attempt. Never trusts a client score. */
  async recordExamAttempt(input: {
    email: string;
    itemId: string;
    answer: string;
    seconds: number;
    strict: boolean;
  }): Promise<ExamCheck> {
    const row = await this.db
      .prepare(
        "SELECT id,group_id,position,skill,part,item_type,topic,grammar_point,payload,answer_key,points,source,teacher_checked,version FROM exam_items WHERE id=?",
      )
      .get(input.itemId);
    const [item] = row
      ? readExamRows([row]).items
      : [builtinExamItems.get(input.itemId)];
    if (!item) throw new ApiError(404, "This drill is no longer available.");
    const result = checkExamAnswer(
      item,
      input.answer,
      input.strict,
      builtinRivals.get(item.id),
    );
    const score = result.score === 1 ? "1" : result.score === 0 ? "0" : "0.4";
    await this.db
      .prepare(
        "INSERT INTO exam_attempts(id,user_email,item_id,mock_id,answer,score,seconds,strict,attempted_at) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        secret(),
        input.email,
        input.itemId,
        null,
        input.answer,
        score,
        input.seconds,
        input.strict ? 1 : 0,
        Date.now(),
      );
    return result;
  }

  /** A restore must refuse a database that already holds accounts or topic rows. */
  async blocksBackupImport(): Promise<boolean> {
    const current = await this.workspace();
    const users = await this.db.query("SELECT email FROM users LIMIT 1");
    const topics = await this.db.query("SELECT id FROM word_topics LIMIT 1");
    return (
      current.revision !== 0 ||
      current.state.words.length > 0 ||
      current.state.homework.length > 0 ||
      users.rows.length > 0 ||
      topics.rows.length > 0 ||
      Boolean(await this.getSecret("postgres-backup-imported"))
    );
  }
  /** Topic labels for existing spellings. The word rows themselves are untouched. */
  async wordTopics(): Promise<TopicAssignment[]> {
    const rows = z
      .array(
        z.object({
          id: z.string(),
          word_key: z.string(),
          sphere: z.string(),
        }),
      )
      .parse(
        await this.db
          .prepare("SELECT id, word_key, sphere FROM word_topics ORDER BY id")
          .all(),
      );
    return rows.map((row) =>
      topicAssignmentSchema.parse({
        id: row.id,
        wordKey: row.word_key,
        sphere: row.sphere,
      }),
    );
  }
  /** How an add-only import of `entries` would change `word_topics`. Writes nothing. */
  async compareTopicAssignments(
    entries: readonly TopicAssignment[],
  ): Promise<TopicImportPlan> {
    return planTopicImport(await this.wordTopics(), entries);
  }
  /**
   * Inserts exactly these rows. Refuses if any id or spelling pair is already
   * present, and never updates or deletes.
   */
  async insertTopicAssignments(
    entries: readonly TopicAssignment[],
  ): Promise<number> {
    if (!entries.length) return 0;
    return this.db.transaction(async () => {
      const plan = planTopicImport(await this.wordTopics(), entries);
      if (
        plan.insert.length !== entries.length ||
        plan.differed.length > 0 ||
        plan.conflicts.length > 0 ||
        plan.unchanged > 0
      )
        throw new Error(
          "Topic assignments changed before the insert. Nothing was saved.",
        );
      const written = await this.db.query(
        `INSERT INTO word_topics(id, word_key, sphere)
        SELECT id, word_key, sphere FROM json_to_recordset($1::json) AS x(id TEXT, word_key TEXT, sphere TEXT)`,
        [
          JSON.stringify(
            plan.insert.map((row) => ({
              id: row.id,
              word_key: row.wordKey,
              sphere: row.sphere,
            })),
          ),
        ],
      );
      if (written.changes !== entries.length)
        throw new Error(
          `The insert wrote ${written.changes} rows, not ${entries.length}. Nothing was saved.`,
        );
      return written.changes;
    });
  }
  /**
   * The newest revision of each entry `query` asks for (see `enrichmentScope`).
   * An entry whose newest revision has another kind or an invalid body is left
   * out; an older revision never stands in.
   */
  async wordEnrichment(query: EnrichmentQuery): Promise<EnrichmentEntries> {
    const { where, param, kinds } = enrichmentScope(query);
    const rows = z
      .array(
        z.object({ entry_id: z.string(), kind: z.string(), body: z.string() }),
      )
      .parse(
        (
          await this.db.query(
            `SELECT DISTINCT ON (entry_id) entry_id, kind, body FROM word_enrichment
            WHERE ${where}
            ORDER BY entry_id, revision DESC`,
            [param],
          )
        ).rows,
      );
    return Object.fromEntries(
      rows.flatMap((row) => {
        const body = kinds.includes(row.kind)
          ? parseEnrichment(row.body)
          : null;
        return body ? [[row.entry_id, body]] : [];
      }),
    );
  }
  /**
   * How an insert-only import of `rows` would change word_enrichment. Reads
   * only the stored revisions of the entries in `rows`.
   */
  async compareWordEnrichment(
    rows: readonly EnrichmentRow[],
  ): Promise<EnrichmentImportReport> {
    const stored = z
      .array(
        z
          .object({
            entry_id: z.string(),
            revision: z.coerce.number(),
            kind: z.enum(ENRICHMENT_KINDS),
            body: z.string(),
            source: z.string(),
            generator: z.string(),
            verifier: z.string(),
            verified_at: z.coerce.number(),
          })
          .transform(({ entry_id, verified_at, ...row }) => ({
            ...row,
            entryId: entry_id,
            verifiedAt: verified_at,
          })),
      )
      .parse(
        (
          await this.db.query(
            "SELECT entry_id,revision,kind,body,source,generator,verifier,verified_at FROM word_enrichment WHERE entry_id = ANY($1)",
            [[...new Set(rows.map((row) => row.entryId))]],
          )
        ).rows,
      );
    return compareEnrichment(stored, rows);
  }
  /**
   * Inserts the rows not stored yet. Never updates or deletes, and writes
   * nothing when any row is stored with different content.
   */
  async addWordEnrichment(
    rows: readonly EnrichmentRow[],
  ): Promise<EnrichmentImportReport> {
    return this.db.bookingLock(async () => {
      const report = await this.compareWordEnrichment(rows);
      if (report.conflicts.length)
        throw new Error(
          `The word enrichment import was refused. Nothing was written. Stored with different content: ${report.conflicts.join(", ")}.`,
        );
      const written = await this.db.query(
        `INSERT INTO word_enrichment(entry_id,revision,kind,body,source,generator,verifier,verified_at)
        SELECT entry_id,revision,kind,body,source,generator,verifier,verified_at
        FROM json_to_recordset($1::json) AS x(entry_id TEXT,revision INTEGER,kind TEXT,body TEXT,source TEXT,generator TEXT,verifier TEXT,verified_at BIGINT)
        ON CONFLICT DO NOTHING`,
        [
          JSON.stringify(
            rows.map((row) => {
              const stored = storedEnrichment(row);
              return {
                entry_id: stored.entryId,
                revision: stored.revision,
                kind: stored.kind,
                body: stored.body,
                source: stored.source,
                generator: stored.generator,
                verifier: stored.verifier,
                verified_at: stored.verifiedAt,
              };
            }),
          ),
        ],
      );
      if (written.changes !== report.insert.length)
        throw new Error(
          "The word enrichment import wrote a different number of rows than it compared. Nothing was saved.",
        );
      return report;
    });
  }
  async close() {
    await this.db.close();
  }
}
const sentenceSeedSchema = z.object({
  inserted: z.coerce.number(),
  updated: z.coerce.number(),
  unchanged: z.coerce.number(),
});
export type SentenceSeed = z.infer<typeof sentenceSeedSchema>;
/** The entries as one JSON parameter, each with its index as `position`. */
const sentenceRows = (entries: readonly SentenceEntry[]) =>
  JSON.stringify(
    entries.map(({ key, ro, en, also = [], meaning }, position) => ({
      key,
      ro,
      en,
      also: JSON.stringify(also),
      meaning: meaning ?? null,
      position,
    })),
  );
const incomingSentences =
  "SELECT key,ro,en,also,meaning,position FROM json_to_recordset($1::json) AS x(key TEXT,ro TEXT,en TEXT,also TEXT,meaning TEXT,position INTEGER)";
const writingPromptRows = (prompts: readonly WritingPrompt[]) =>
  JSON.stringify(
    prompts.map((prompt) => ({
      id: prompt.id,
      task: prompt.task,
      sphere: prompt.sphere,
      register: prompt.register,
      prompt: prompt.prompt,
      support_points: JSON.stringify(prompt.supportPoints),
      min_words: prompt.minWords,
      max_words: prompt.maxWords,
      source: prompt.source,
      teacher_checked: prompt.teacherChecked,
    })),
  );
const phraseRows = (phrases: readonly Phrase[]) =>
  JSON.stringify(
    phrases.map((phrase) => ({
      id: phrase.id,
      kind: phrase.kind,
      register: phrase.register,
      romanian: phrase.romanian,
      gloss: phrase.gloss,
      hebrew: phrase.hebrew ?? null,
      tags: JSON.stringify(phrase.tags),
    })),
  );

function asBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string")
    return value === "t" || value === "true" || value === "1";
  return false;
}
function asJson(value: unknown): unknown {
  return typeof value === "string" ? JSON.parse(value) : value;
}
const promptRowSchema = z.object({
  id: z.string(),
  task: z.string(),
  sphere: z.string(),
  register: z.string(),
  prompt: z.string(),
  support_points: z.unknown(),
  min_words: z.coerce.number(),
  max_words: z.coerce.number(),
  source: z.string(),
  teacher_checked: z.unknown(),
});
function writingPromptFromRow(row: unknown): WritingPrompt {
  const record = promptRowSchema.parse(row);
  return writingPromptSchema.parse({
    id: record.id,
    task: record.task,
    sphere: record.sphere,
    register: record.register,
    prompt: record.prompt,
    supportPoints: asJson(record.support_points),
    minWords: record.min_words,
    maxWords: record.max_words,
    source: record.source,
    teacherChecked: asBoolean(record.teacher_checked),
  });
}
const phraseRowSchema = z.object({
  id: z.string(),
  kind: z.string(),
  register: z.string(),
  romanian: z.string(),
  gloss: z.string(),
  hebrew: z.string().nullable(),
  tags: z.unknown(),
});
function phraseFromRow(row: unknown): Phrase {
  const record = phraseRowSchema.parse(row);
  return phraseSchema.parse({
    id: record.id,
    kind: record.kind,
    register: record.register,
    romanian: record.romanian,
    gloss: record.gloss,
    ...(record.hebrew ? { hebrew: record.hebrew } : {}),
    tags: asJson(record.tags),
  });
}
const homeworkPlanRows = (plans: readonly HomeworkPlan[]) =>
  JSON.stringify(
    plans.map((plan) => ({
      plan_key: plan.planKey,
      revision: plan.revision,
      title: plan.title,
      matchers: JSON.stringify(plan.matchers),
      source: plan.source,
    })),
  );
const homeworkItemRows = (items: readonly HomeworkItem[]) =>
  JSON.stringify(
    items.map((item) => ({
      id: item.id,
      plan_key: item.planKey,
      position: item.position,
      body: item.body,
      style: item.style,
      group_label: item.groupLabel,
      source: item.source,
    })),
  );
const homeworkPlanRowSchema = z.object({
  plan_key: z.string(),
  revision: z.coerce.number(),
  title: z.string(),
  matchers: z.string(),
  source: z.string(),
});
function homeworkPlanFromRow(row: unknown): HomeworkPlan {
  const record = homeworkPlanRowSchema.parse(row);
  return homeworkPlanSchema.parse({
    planKey: record.plan_key,
    revision: record.revision,
    title: record.title,
    matchers: JSON.parse(record.matchers),
    source: record.source,
  });
}
const homeworkItemRowSchema = z.object({
  id: z.string(),
  plan_key: z.string(),
  position: z.coerce.number(),
  body: z.string(),
  style: z.string(),
  group_label: z.string().nullable(),
  source: z.string(),
});
function homeworkItemFromRow(row: unknown): HomeworkItem {
  const record = homeworkItemRowSchema.parse(row);
  return homeworkItemSchema.parse({
    id: record.id,
    planKey: record.plan_key,
    position: record.position,
    body: record.body,
    style: record.style,
    groupLabel: record.group_label,
    source: record.source,
  });
}
/**
 * Each plan revision row's exercises, by plan key. A row that holds none, or
 * text that is not a v2 plan for its key, is left out and reads as v1.
 */
function exercisesByPlan(rows: unknown[]): Map<string, HomeworkPlanV2> {
  const byPlan = new Map<string, HomeworkPlanV2>();
  for (const row of z
    .array(z.object({ plan_key: z.string(), exercises: z.string().nullable() }))
    .parse(rows)) {
    const exercises =
      row.exercises === null ? null : parseHomeworkV2(row.exercises);
    if (exercises?.planKey === row.plan_key)
      byPlan.set(row.plan_key, exercises);
  }
  return byPlan;
}
/** Legacy rows of this plan whose id is not a v2 exercise item. */
function hiddenLegacyRowCount(
  exercises: HomeworkPlanV2 | undefined,
  items: readonly { id: string; planKey: string }[],
  planKey: string,
) {
  if (!exercises) return 0;
  const named = new Set(
    exercises.groups.flatMap((group) => group.items.map((item) => item.id)),
  );
  return items.filter((item) => item.planKey === planKey && !named.has(item.id))
    .length;
}
/** A catalog plan's format, and its exercises with `hasKey` read from `keyed`. */
function withExercises(
  exercises: HomeworkPlanV2 | undefined,
  keyed: ReadonlySet<string>,
  hiddenLegacyRows: number,
) {
  return exercises
    ? {
        format: "v2" as const,
        hiddenLegacyRows,
        exercises: {
          ...exercises,
          groups: exercises.groups.map((group) => ({
            ...group,
            items: group.items.map((item) => ({
              ...item,
              hasKey: keyed.has(item.id),
            })),
          })),
        },
      }
    : { format: "v1" as const };
}
/** A key's answers column: a JSON array of strings. */
const storedAnswersSchema = z
  .string()
  .transform((text) => JSON.parse(text))
  .pipe(z.array(z.string()).min(1));
/** A homework item as an answer to it is graded: its plan, for its exercise, and its book answers, if any. */
const attemptedItemRowSchema = z.object({
  item_id: z.string(),
  plan_key: z.string(),
  answers: z.string().nullable(),
});
const storedAttemptRowSchema = z.object({
  item_id: z.string(),
  answer: z.string(),
  result: z.string(),
  ts: z.coerce.number(),
  seq: z.coerce.number(),
});
/** The result column keeps only correct, incorrect and unchecked. */
const storedResults = {
  correct: "correct",
  marked: "correct",
  almost: "incorrect",
  wrong: "incorrect",
  unchecked: "unchecked",
} as const satisfies Record<HomeworkResult, string>;
/**
 * A stored answer as everyone above the store sees it: without its marker,
 * and graded again against the item's current book answers in its shape. A
 * mark is the marker on a row stored correct; an answer saved before marks
 * existed may start with the marker on another row, and keeps it.
 */
function shownAttempt(
  shape: GradeShape,
  answers: string | null,
  {
    item_id,
    answer: stored,
    result,
    ts,
    seq,
  }: z.infer<typeof storedAttemptRowSchema>,
): HomeworkAttempt {
  const marked =
    stored.startsWith(markedCorrect) && result === storedResults.marked;
  const answer = marked ? stored.slice(markedCorrect.length) : stored;
  const accepted = answers === null ? null : storedAnswersSchema.parse(answers);
  return homeworkAttemptSchema.parse({
    itemId: item_id,
    answer,
    ts,
    seq,
    result: gradeAnswer(shape, answer, accepted, { marked }),
    ...(accepted ? { accepted } : {}),
  });
}
const lessonPlanDateRowSchema = z.object({
  lesson_date: z.string(),
  plan_key: z.string(),
  source: z.string(),
});
function lessonPlanDateFromRow(row: unknown): LessonPlanDate {
  const record = lessonPlanDateRowSchema.parse(row);
  return lessonPlanDateSchema.parse({
    lessonDate: record.lesson_date,
    planKey: record.plan_key,
    source: record.source,
  });
}
function enrichmentScope(query: EnrichmentQuery): {
  where: string;
  param: string | readonly string[];
  kinds: readonly string[];
} {
  if ("plan" in query)
    return {
      where: "starts_with(entry_id, 'hw:' || $1 || ':')",
      param: query.plan,
      kinds: ["homework"],
    };
  const kinds = ["word", "phrase"];
  if ("topic" in query)
    return {
      where:
        "entry_id IN (SELECT 'w:' || word_key FROM word_topics WHERE sphere = $1)",
      param: query.topic,
      kinds,
    };
  return { where: "entry_id = ANY($1)", param: query.keys, kinds };
}
