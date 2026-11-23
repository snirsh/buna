import test from "node:test";
import assert from "node:assert/strict";
import {
  renderProposalEmail,
  gmailRaw,
  renderCancellationEmail,
  gmailCancellationRaw,
  renderPasswordResetEmail,
  passwordResetRaw,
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

function decodeParts(raw: string) {
  const mime = Buffer.from(raw, "base64url").toString();
  const parts = [
    ...mime.matchAll(/base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g),
  ].map((match) =>
    Buffer.from(match[1]!.replace(/\r\n/g, ""), "base64").toString(),
  );
  return { mime, parts };
}
test("password reset email carries the subject, one recipient, the link and the expiry", () => {
  const link = 'https://buna.example/#/reset?token=a&b"c';
  const mail = renderPasswordResetEmail(link);
  assert.equal(mail.subject, "Reset your Bună password");
  assert.ok(mail.text.includes(link));
  assert.ok(mail.text.includes("60 minutes"));
  assert.ok(mail.text.includes("ignore this email"));
  assert.ok(mail.html.includes("token=a&amp;b&quot;c"));
  assert.equal(mail.html.includes(link), false);
  const { mime, parts } = decodeParts(
    passwordResetRaw(
      "learner@example.com",
      link,
      "owner@example.com",
      "reset-1",
    ),
  );
  const headers = mime.split("\r\n\r\n")[0]!.split("\r\n");
  assert.deepEqual(
    headers.filter((line) => /^to:/i.test(line)),
    ["To: learner@example.com"],
  );
  assert.ok(headers.includes("From: Buna <owner@example.com>"));
  assert.equal(
    headers.some((line) => /^(cc|bcc):/i.test(line)),
    false,
  );
  const subject = headers.find((line) => line.startsWith("Subject: "));
  assert.equal(
    Buffer.from(
      subject!.slice("Subject: =?UTF-8?B?".length, -2),
      "base64",
    ).toString(),
    "Reset your Bună password",
  );
  assert.equal(parts.length, 2);
  assert.equal(parts[0], mail.text);
  assert.equal(parts[1], mail.html);
  assert.equal(
    mime.split("\r\n").every((line) => line.length <= 998),
    true,
  );
});
test("password reset email refuses a recipient that could add a header or a second address", () => {
  for (const recipient of [
    "a@example.com\r\nBcc: evil@example.com",
    "a@example.com\n",
    "a@example.com, b@example.com",
    "A <a@example.com>",
  ])
    assert.throws(() =>
      passwordResetRaw(
        recipient,
        "https://buna.example/#/reset?token=x",
        "owner@example.com",
        "reset-1",
      ),
    );
});
