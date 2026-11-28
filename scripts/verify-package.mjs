import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const pages = (await readdir("dist")).filter((file) => file.endsWith(".html"));
const html = (
  await Promise.all(pages.map((file) => readFile(`dist/${file}`, "utf8")))
).join("\n");
assert.equal(
  html.includes("calendar/event?eid="),
  false,
  "A Google Calendar event link must never ship in unauthenticated HTML.",
);
// Only the app bundle: the public pages carry the owner's public contact address.
const app = (await readFile("dist/index.html", "utf8")).toLowerCase();
for (const name of ["OWNER_EMAIL", "TEACHER_EMAIL"]) {
  const email = process.env[name]?.trim().toLowerCase();
  if (email)
    assert.equal(
      app.includes(email),
      false,
      `The configured account email in ${name} must not be in the app bundle.`,
    );
}
// The preview and the tests seed these sentences, so a bundle that inlined
// practice data would carry them.
const sentences = JSON.parse(
  await readFile("server/practice-sentences.fixture.json", "utf8"),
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
  "Verified: calendar event links, configured account emails and practice sentences are absent from the frontend bundle; the maker credit is in it.\n",
);
