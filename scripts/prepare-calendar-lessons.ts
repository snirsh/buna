import { createApplication, configuration } from "../server/index.ts";
const app = await createApplication(configuration());
try {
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
