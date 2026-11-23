import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const pages = (await readdir("dist")).filter((file) => file.endsWith(".html"));
const html = (
  await Promise.all(pages.map((file) => readFile(`dist/${file}`, "utf8")))
).join("\n");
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
const sentences = JSON.parse(
  await readFile("server/practice-sentences.json", "utf8"),
);
for (const { ro } of sentences)
  assert.equal(
    html.includes(ro.replace(/[{}]/gu, "")),
    false,
    `Practice sentences load on demand, not in the first page: "${ro}".`,
  );
assert.ok(
  (await readFile("dist/index.html", "utf8")).includes("https://snirsh.codes"),
  "The app bundle carries the maker credit link.",
);
process.stdout.write(
  "Verified: private calendar snapshot and practice sentences are absent from the frontend bundle; the maker credit is in it.\n",
);
