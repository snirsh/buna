import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const html = await readFile("dist/index.html", "utf8");
const seed = JSON.parse(await readFile("server/calendar-lessons.json", "utf8"));
for (const event of seed.events) {
  assert.equal(
    html.includes(event.id),
    false,
    "An imported calendar event ID must never ship in unauthenticated HTML.",
  );
  assert.equal(
    html.includes(event.start),
    false,
    "An imported calendar timestamp must never ship in unauthenticated HTML.",
  );
}
assert.equal(
  html.includes(seed.calendarId),
  false,
  "The owner calendar ID must not be bundled.",
);
process.stdout.write(
  "Verified: private calendar snapshot is absent from the frontend bundle.\n",
);
