import { createApplication, configuration } from "../server/index.ts";
const app = await createApplication(configuration());
try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--meet-source"))
    throw new Error(
      "Usage: prepare-calendar-lessons.ts [--meet-source EVENT_ID]",
    );
  if (args[1]) await app.calendar.useSharedLessonConference(args[1]);
  const results = await app.calendar.prepareScheduledLessons();
  await app.calendar.sync();
  console.log(
    JSON.stringify({
      lessons: results.length,
      ready: results.filter((result) => result.meet !== null).length,
      pending: results.filter((result) => result.state === "pending").length,
      skipped: results.filter((result) => result.state === "skipped").length,
    }),
  );
} finally {
  await app.store.close();
}
