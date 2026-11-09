import test from "node:test";
import assert from "node:assert/strict";
import {
  renderProposalEmail,
  gmailRaw,
  renderCancellationEmail,
  gmailCancellationRaw,
} from "./mail.ts";
test("proposal email renders old and suggested times with an escaped authenticated review link", () => {
  const input = {
    proposer: '<script>alert("x")</script>',
    recipient: "teacher@example.com",
    original: { date: "2030-01-06", start: 600, duration: 60 as const },
    suggested: { date: "2030-01-07", start: 840, duration: 90 as const },
    url: "https://example.com/#/review/123?x=1&y=2",
    expires: Date.parse("2030-01-06T08:00:00Z"),
  };
  const result = renderProposalEmail(input);
  assert.ok(result.html.includes("14:00 · 90 minutes"));
  assert.ok(result.html.includes("10:00 · 60 minutes"));
  assert.equal(result.html.includes("<script>alert"), false);
  assert.ok(result.html.includes("&lt;script&gt;"));
  assert.ok(result.html.includes("x=1&amp;y=2"));
  assert.ok(result.text.includes(input.url));
  assert.ok(
    result.html.includes("calendar changes only after both people approve"),
  );
  const raw = Buffer.from(
    gmailRaw(
      { ...input, proposer: "student@example.com" },
      "sender@example.com",
      "id",
    ),
    "base64url",
  ).toString();
  assert.ok(raw.includes("Date: "));
  assert.equal(
    raw.split("\r\n").every((line) => line.length <= 998),
    true,
  );
  assert.ok(raw.includes("Content-Type: multipart/alternative"));
  assert.ok(raw.includes("Content-Type: text/html; charset=UTF-8"));
  assert.ok(raw.includes("Content-Type: text/plain; charset=UTF-8"));
});

test("cancellation mail includes the saved note and escapes markup", () => {
  const input = {
    by: "teacher@example.com",
    byName: "Teacher",
    recipient: "owner@example.com",
    schedule: { date: "2030-01-06", start: 840, duration: 60 as const },
    note: "I cannot make it. <script>no()</script>\nCould we meet tomorrow?",
    url: "https://example.com/#/lessons",
  };
  const mail = renderCancellationEmail(input);
  assert.ok(mail.subject.includes("cancelled"));
  assert.ok(mail.text.includes(input.note));
  assert.ok(mail.html.includes("14:00 · 60 minutes"));
  assert.equal(mail.html.includes("<script>"), false);
  assert.ok(mail.html.includes("&lt;script&gt;"));
  assert.ok(mail.html.includes("Teacher"));
  const mime = Buffer.from(
    gmailCancellationRaw(input, "owner@example.com", "test"),
    "base64url",
  ).toString();
  assert.ok(mime.includes("To: owner@example.com"));
  assert.ok(mime.includes("Reply-To: teacher@example.com"));
  assert.equal(
    mime.split("\r\n").every((line) => line.length <= 998),
    true,
  );
});
