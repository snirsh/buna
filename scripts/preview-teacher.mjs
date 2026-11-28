import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { createApplication } from "../server/index.ts";
import { addDays, stateSchema, createWord } from "../src/model.ts";
import { jerusalemDate, jerusalemTime } from "../server/calendar.ts";
import sentences from "../server/practice-sentences.fixture.json" with { type: "json" };

// A separate local database and a closed Calendar fixture keep production out of this preview.
const port = 3188;
const origin = `http://localhost:${port}`;
const directory = await mkdtemp(join(tmpdir(), "buna-teacher-preview-"));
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
await app.store.upsertPracticeSentences(sentences);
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
// verify-practice-ui.mjs depends on these seven due words and their order.
// verify-sentence-ui.mjs needs server/practice-sentences.fixture.json to hold
// a sentence for each of them and for luni, ploaia, bucătăria and uneori below;
// astăzi is the one word without a sentence.
const practiceWords = [
  // Sections are subject headings of the doc tab "חוברת מתכללת".
  ["mamă", "mother", "family breakfast", "תיאור אנשים ומקומות"],
  ["pisică", "cat", "", "הבית שלי: חדרים ורהיטים"],
  ["a avea", "to have", "", "שגרה יומיומית ופעלים"],
  ["frate", "brother", "", "תיאור אנשים ומקומות"],
  ["fată", "daughter", "", "תיאור אנשים ומקומות"],
  ["tată", "father", "", "תיאור אנשים ומקומות"],
  ["bunic", "grandfather", "a favourite story", "תיאור אנשים ומקומות"],
].map(([romanian, meaning, connection, section]) =>
  createWord({
    romanian,
    meaning,
    english: meaning,
    connection,
    section,
    example: "Familia mea.",
  }),
);
// Self-added words that are not due yet, so today's round is unchanged:
// five in booklet sections and two without a section (shown as Unsorted).
// verify-english-ui.mjs needs "a alerga" (a Hebrew meaning with an English
// gloss) and "a citi" (saved before glosses existed, so it has none).
const laterWords = [
  ["luni", "Monday", "Monday", "ימים, חודשים ושעות"],
  ["ploaia", "the rain", "the rain", "מזג האוויר ועונות השנה"],
  ["bucătăria", "the kitchen", "the kitchen", "הבית שלי: חדרים ורהיטים"],
  ["uneori", "sometimes", "sometimes", null],
  ["astăzi", "today", "today", null],
  ["a alerga", "לרוץ", "to run", "שגרה יומיומית ופעלים"],
  ["a citi", "לקרוא", "", "שגרה יומיומית ופעלים"],
].map(([romanian, meaning, english, section]) => ({
  ...createWord({
    romanian,
    meaning,
    english: english || "to read",
    connection: "",
    example: "",
    section,
  }),
  english,
  due: addDays(jerusalemDate(), 3),
}));
await app.store.setSecret(
  "practice-accepted-answers",
  JSON.stringify({
    [practiceWords[0].id]: {
      romanian: "mamă",
      meaning: "mother",
      answers: ["אמא", "mom", "mum"],
    },
  }),
);
await app.store.save(
  stateSchema.parse({
    ...current.state,
    words: [...practiceWords, ...laterWords],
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
  await rm(directory, { recursive: true, force: true });
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Proposal review: ${origin}/#/review/${previewProposal.id}`);
  console.log(`Teacher preview: ${origin}/preview/start`);
  console.log(
    `Example lesson and busy period: ${day}. Real Google requests are blocked.`,
  );
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () =>
    server.close(async () => {
      await app.store.close();
      await rm(directory, { recursive: true, force: true });
      process.exit(0);
    }),
  );
}
