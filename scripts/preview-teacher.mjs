import { createServer } from "node:http";
import { rmSync } from "node:fs";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { createApplication } from "../server/index.ts";
import { addDays, stateSchema } from "../src/model.ts";
import {
  homeworkContentSchema,
  homeworkKeysFileSchema,
  homeworkV2FileSchema,
} from "../src/lesson-homework.ts";
import { enrichmentFileSchema } from "../server/enrichment.ts";
import { parseLessonPlanDatesCsv } from "../server/lesson-plan-dates.ts";
import { previewAliases, previewWords } from "./preview-words.ts";
import { jerusalemDate, jerusalemTime } from "../server/calendar.ts";
import sentences from "../server/practice-sentences.fixture.json" with { type: "json" };
import examFixture from "../server/exam-items.fixture.json" with { type: "json" };
import exercisesFixture from "../server/lesson-homework-v2.fixture.json" with { type: "json" };
import { examItemSchema } from "../src/exam.ts";

// A separate local database and a closed Calendar fixture keep production out of this preview.
// PREVIEW_PORT moves it off 3188. Ports do not isolate cookies; use separate
// browser contexts or distinct hostnames for side-by-side previews.
const port = Number(process.env.PREVIEW_PORT ?? 3188);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("PREVIEW_PORT is not a port number.");
const origin = `http://localhost:${port}`;
const directory = await mkdtemp(join(tmpdir(), "buna-teacher-preview-"));
// Runs on every exit, including a failed startup, so no copy of the data stays.
process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
// Ctrl+C skips "exit" listeners unless a handler exits, so one is set from the
// start. Once the store opens, `stop` closes the server, then the store.
let stop = async () => {};
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await stop();
    process.exit(0);
  });
}
const config = {
  origin,
  allowedOrigins: [origin],
  port,
  production: false,
  vercel: false,
  ownerEmail: "learner@example.com",
  teacherEmail: "teacher@example.com",
  teacherName: "Teacher",
  vacationsCalendarTitle: null,
  googleClientId: "preview-only",
  googleClientSecret: "preview-only",
  encryptionKey: randomBytes(32).toString("base64"),
  databasePath: join(directory, "database"),
  databaseUrl: null,
};
const app = await createApplication(config);
stop = () => app.store.close();
await app.store.upsertPracticeSentences(sentences);
// Drills show the fake test fixture. PREVIEW_EXAM_CONTENT adds a local folder
// of exam JSON (such as the gitignored data/exam) for a fuller look.
const examFolder = process.env.PREVIEW_EXAM_CONTENT;
const examFiles = examFolder
  ? (await readdir(examFolder)).filter((name) => name.endsWith(".json"))
  : [];
const examContent = await Promise.all(
  examFiles.map(async (name) =>
    JSON.parse(await readFile(join(examFolder, name), "utf8")),
  ),
);
await app.store.addExamItems(
  examItemSchema.array().parse([examFixture, ...examContent].flat()),
);
// PREVIEW_LESSON_HOMEWORK imports a lesson-plan homework file (import format),
// `fixture` for the invented test plans, or `empty` for none, and adds two
// local lessons with invented titles: one plan 07 matches, one no plan matches.
// It also imports the invented date template and adds three lessons that share
// one generic title, as synced lessons do: the template maps the first date to
// plan 07 and the second to plan 08, which the fixture lacks. The third date
// is not mapped. With `fixture` it also imports the invented book answers in
// scripts/lesson-homework-keys.example.json. `fixture-v2` is `fixture` plus
// the invented bakery plan 09 in server/lesson-homework-v2.fixture.json, with
// its book answers and exercises, and a local lesson that plan 09 matches.
const lessonHomework = process.env.PREVIEW_LESSON_HOMEWORK;
const fixtures =
  lessonHomework === "fixture" || lessonHomework === "fixture-v2";
if (lessonHomework && lessonHomework !== "empty")
  await app.store.addLessonHomework(
    homeworkContentSchema.parse(
      JSON.parse(
        await readFile(
          fixtures
            ? new URL("../server/lesson-homework.fixture.json", import.meta.url)
            : resolve(lessonHomework),
          "utf8",
        ),
      ),
    ),
  );
if (fixtures)
  await app.store.addLessonHomeworkKeys(
    homeworkKeysFileSchema.parse(
      JSON.parse(
        await readFile(
          new URL("lesson-homework-keys.example.json", import.meta.url),
          "utf8",
        ),
      ),
    ).keys,
  );
if (lessonHomework === "fixture-v2") {
  await app.store.addLessonHomework(
    homeworkContentSchema.parse(exercisesFixture.content),
  );
  await app.store.addLessonHomeworkKeys(
    homeworkKeysFileSchema.parse(exercisesFixture.keys).keys,
  );
  await app.store.addLessonHomeworkV2(
    homeworkV2FileSchema.parse(exercisesFixture.v2).plans,
  );
}
// PREVIEW_WORD_ENRICHMENT inserts a word enrichment file (import format), such
// as the invented server/homework-enrichment.fixture.json for plan 09's items.
const wordEnrichment = process.env.PREVIEW_WORD_ENRICHMENT;
if (wordEnrichment)
  await app.store.addWordEnrichment(
    enrichmentFileSchema.parse(
      JSON.parse(await readFile(resolve(wordEnrichment), "utf8")),
    ),
  );
const weeklyDates = ["2030-01-06", "2030-01-13", "2030-01-20"];
if (lessonHomework) {
  const dates = parseLessonPlanDatesCsv(
    await readFile(
      new URL("lesson-plan-dates.example.csv", import.meta.url),
      "utf8",
    ),
  );
  if (dates.refused.length) throw new Error(dates.refused.join("\n"));
  await app.store.addLessonPlanDates(dates.rows);
}
// Mail the preview pretended to send, decoded, for GET /preview/mail.
const sentMail = [];
let day = addDays(jerusalemDate(), 1);
while ([5, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()))
  day = addDays(day, 1);
function event(id, summary, start, duration) {
  return {
    id,
    etag: `"${id}"`,
    organizer: { self: true, email: config.ownerEmail },
    summary,
    start: { dateTime: jerusalemTime(day, start).toISOString() },
    end: { dateTime: jerusalemTime(day, start + duration).toISOString() },
  };
}
const events = [
  event("preview-lesson", "Romanian Lesson", 840, 60),
  event("preview-meeting", "Example private meeting", 600, 60),
  {
    id: "preview-ooo",
    summary: "Out of office",
    eventType: "outOfOffice",
    start: { date: day },
    end: { date: addDays(day, 1) },
  },
];
app.calendar.fetch = async (value, init = {}) => {
  const url = new URL(value);
  if (
    url.origin === "https://oauth2.googleapis.com" &&
    url.pathname === "/token"
  ) {
    return Response.json({ access_token: "preview-only" });
  }
  if (url.pathname === "/calendar/v3/freeBusy") {
    const range = JSON.parse(String(init.body));
    return Response.json({
      timeMin: range.timeMin,
      timeMax: range.timeMax,
      calendars: {
        [config.teacherEmail]: {
          busy: [
            {
              start: jerusalemTime(day, 720).toISOString(),
              end: jerusalemTime(day, 780).toISOString(),
            },
            ...events
              .filter((item) => item.summary === "Romanian Lesson")
              .map((item) => ({
                start: item.start.dateTime,
                end: item.end.dateTime,
              })),
          ].filter(
            (interval) =>
              Date.parse(interval.end) > Date.parse(range.timeMin) &&
              Date.parse(interval.start) < Date.parse(range.timeMax),
          ),
        },
      },
    });
  }
  if (
    url.origin === "https://gmail.googleapis.com" &&
    url.pathname.endsWith("/messages/send")
  ) {
    sentMail.push(
      Buffer.from(JSON.parse(String(init.body)).raw, "base64url").toString(),
    );
    return Response.json({ id: "preview-email" });
  }
  const base = `/calendar/v3/calendars/${encodeURIComponent(config.ownerEmail)}/events`;
  if (
    url.origin !== "https://www.googleapis.com" ||
    !url.pathname.startsWith(base)
  ) {
    throw new Error("The teacher preview blocks external calendar requests.");
  }
  if (url.pathname !== base) {
    const found = events.find(
      (item) =>
        item.id === decodeURIComponent(url.pathname.slice(base.length + 1)),
    );
    if (found && init.method === "DELETE") {
      events.splice(events.indexOf(found), 1);
      return new Response(null, { status: 204 });
    }
    if (found && init.method === "PATCH") {
      const changes = JSON.parse(String(init.body));
      Object.assign(found, changes, { etag: '"updated-preview"' });
    }
    return found ? Response.json(found) : new Response(null, { status: 404 });
  }
  if (init.method === "POST") {
    const created = JSON.parse(String(init.body));
    events.push(created);
    return Response.json(created);
  }
  const from = Date.parse(url.searchParams.get("timeMin") ?? "1970-01-01");
  const to = Date.parse(url.searchParams.get("timeMax") ?? "2100-01-01");
  return Response.json({
    items: events.filter((item) => {
      const start = item.start.dateTime
        ? Date.parse(item.start.dateTime)
        : jerusalemTime(item.start.date, 0).getTime();
      const end = item.end.dateTime
        ? Date.parse(item.end.dateTime)
        : jerusalemTime(item.end.date, 0).getTime();
      return end > from && start < to;
    }),
  });
};
await app.store.setSecret(
  "google-refresh",
  app.calendar.encrypt("preview-only"),
);
await app.store.setSecret(
  `google-teacher-refresh:${config.teacherEmail}`,
  app.calendar.encrypt("teacher-preview-only"),
);
await app.store.setSecret(
  `google-mail-refresh:${config.ownerEmail}`,
  app.calendar.encrypt("mail-preview-only"),
);
await app.store.setSecret("vacations-calendar", "preview-only");
await app.calendar.sync();
const teacher = await app.store.claim(
  await app.store.invite(config.teacherEmail, "teacher"),
  "disposable-preview-password",
  config.teacherName,
);
const session = await app.store.session(teacher);
const student = await app.store.claim(
  await app.store.invite(config.ownerEmail, "student"),
  "disposable-preview-password",
  config.teacherName,
);
const studentSession = await app.store.session(student);
const current = await app.store.workspace();
const words = previewWords(jerusalemDate());
await app.store.setSecret(
  "practice-accepted-answers",
  JSON.stringify(previewAliases(words)),
);
await app.store.save(
  stateSchema.parse({
    ...current.state,
    lessons: lessonHomework
      ? [
          ...current.state.lessons,
          {
            id: "preview-plan-lesson",
            title: "Lesson 7 · fixture practice",
            date: day,
            start: 600,
            duration: 60,
            status: "booked",
            notes: "",
          },
          ...(lessonHomework === "fixture-v2"
            ? [
                {
                  id: "preview-exercises-lesson",
                  title: "Lesson 9 · bakery practice",
                  date: day,
                  start: 720,
                  duration: 60,
                  status: "booked",
                  notes: "",
                },
              ]
            : []),
          {
            id: "preview-unmatched-lesson",
            title: "Fixture conversation hour",
            date: day,
            start: 480,
            duration: 60,
            status: "booked",
            notes: "",
          },
          ...weeklyDates.map((date) => ({
            id: `preview-weekly-${date}`,
            title: "Fixture weekly class",
            date,
            start: 600,
            duration: 60,
            status: "booked",
            notes: "",
          })),
        ]
      : current.state.lessons,
    words,
    homework: [
      {
        id: "preview-submitted",
        title: "Introduce yourself in Romanian and describe a favourite place",
        instructions:
          "Write a few sentences about yourself and a place you enjoy.",
        minutes: 15,
        due: day,
        lessonTitle: "Conversation",
        work: {
          kind: "submitted",
          text: "Bună! Mă numesc Snir. Îmi place să învăț limba română.",
        },
      },
      {
        id: "preview-todo",
        title: "A short conversation at the café",
        instructions: "Prepare a greeting and order a coffee in Romanian.",
        minutes: 10,
        due: day,
        lessonTitle: "Everyday Romanian",
        work: { kind: "todo", draft: "Unfinished learner draft" },
      },
    ],
  }),
  current.revision,
);
const previewProposal = await app.calendar.propose(student, {
  requestId: randomUUID(),
  lessonId: `google:${config.ownerEmail}:preview-lesson`,
  date: day,
  start: 840,
  duration: 90,
});
const banner = `<aside aria-label="Teacher preview" style="background:#242b30;color:#fff;padding:12px 20px;font:15px/1.5 Figtree,sans-serif;text-align:center"><strong>Teacher's preview</strong> · Simulated calendar and disposable learning data. Confirming a booking creates a test lesson only. <a href="/#/lessons" style="color:#f1d044;text-decoration:underline">Lessons</a></aside>`;
const server = createServer(async (request, response) => {
  if (request.url === "/preview/start" || request.url === "/preview/student") {
    response.writeHead(302, {
      Location: "/#/lessons",
      "Set-Cookie": `buna_session=${request.url === "/preview/student" ? studentSession : session}; HttpOnly; SameSite=Lax; Path=/`,
      "Cache-Control": "no-store",
    });
    response.end();
  } else if (request.url === "/preview/mail" && request.method === "GET") {
    response.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(sentMail));
  } else if (request.url === "/" && request.method === "GET") {
    const html = await readFile(
      new URL("../dist/index.html", import.meta.url),
      "utf8",
    );
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    const previewBanner = request.headers.cookie?.includes(studentSession)
      ? banner.replace("Teacher's preview", "Snir's preview")
      : banner;
    response.end(html.replace("<body>", `<body>${previewBanner}`));
  } else {
    await app.handler(request, response);
  }
});
server.on("error", async (error) => {
  console.error(error.message);
  await app.store.close();
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Proposal review: ${origin}/#/review/${previewProposal.id}`);
  console.log(`Teacher preview: ${origin}/preview/start`);
  console.log(
    `Example lesson and busy period: ${day}. Real Google requests are blocked.`,
  );
});
stop = () =>
  new Promise((resolve) => server.close(resolve)).then(() => app.store.close());
