import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { issuesUrl } from "../src/contact.ts";
const pages = (await readdir("dist")).filter((file) => file.endsWith(".html"));
const html = (
  await Promise.all(pages.map((file) => readFile(`dist/${file}`, "utf8")))
).join("\n");
assert.equal(
  html.includes("calendar/event?eid="),
  false,
  "A Google Calendar event link must never ship in unauthenticated HTML.",
);
// Only the app bundle; the public pages are checked below.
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
for (const file of ["about.html", "privacy.html"]) {
  assert.ok(pages.includes(file), `dist/${file} is built.`);
  const page = await readFile(`dist/${file}`, "utf8");
  assert.equal(page.includes("mailto:"), false, `${file} has no mailto link.`);
  assert.equal(
    /[\w.+-]+@[\w-]+(\.[\w-]+)+/u.exec(page)?.[0] ?? null,
    null,
    `${file} publishes no email address.`,
  );
  assert.ok(
    page.includes(`href="${issuesUrl}"`),
    `${file} links to ${issuesUrl} for contact.`,
  );
}
assert.ok(
  (await readFile("dist/index.html", "utf8")).includes("https://snirsh.codes"),
  "The app bundle carries the maker credit link.",
);
process.stdout.write(
  "Verified: calendar event links, configured account emails and practice sentences are absent from the frontend bundle; the maker credit is in it; the public pages link to GitHub issues and publish no email address.\n",
);
