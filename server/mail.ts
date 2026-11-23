import { z } from "zod";
import { scheduleLabel, type Schedule } from "../src/proposals.ts";
export type ProposalMail = {
  proposer: string;
  recipient: string;
  original: Schedule | null;
  suggested: Schedule;
  url: string;
  expires: number;
};
function escape(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );
}
export function renderProposalEmail(input: ProposalMail) {
  const name = input.proposer;
  const oldTime = input.original
      ? scheduleLabel(input.original)
      : "No lesson booked yet",
    newTime = scheduleLabel(input.suggested);
  const expires = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jerusalem",
  }).format(new Date(input.expires));
  const subject = "A new time for your Romanian lesson";
  const text = `${name} suggested a new lesson time.\n\nCurrent: ${oldTime}\nSuggested: ${newTime}\nAll times are Israel time.\n\nReview the change: ${input.url}\n\nSign in to Bună to approve or decline. The calendar changes only after both people approve. This proposal expires ${expires}, Israel time. Opening this link does not approve the change.`;
  const html = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>${subject}</title></head><body style="margin:0;background:#f5f6f7;color:#242b30;font-family:Arial,sans-serif"><div style="display:none;max-height:0;overflow:hidden">Review a suggested lesson time. Your current booking stays unchanged until you approve.</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#fff;border:1px solid #e0e4e6;border-radius:10px;overflow:hidden"><tr><td style="padding:24px 28px;background:#f1d044;font-size:32px;font-weight:700;letter-spacing:-1px">bună.</td></tr><tr><td style="padding:32px 28px"><h1 style="margin:0 0 16px;font-size:28px;line-height:1.2">A new time for Romanian?</h1><p style="font-size:16px;line-height:1.6;margin:0 0 24px">${escape(name)} suggested a change. Review it together before the calendar changes.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:16px;line-height:1.6"><tr><td style="padding:16px 0;border-top:1px solid #e0e4e6"><strong>Current lesson</strong><br>${escape(oldTime)}</td></tr><tr><td style="padding:16px 0;border-top:1px solid #e0e4e6;border-bottom:1px solid #e0e4e6"><strong>Suggested time</strong><br>${escape(newTime)}</td></tr></table><p style="font-size:14px;color:#637078;margin:12px 0 28px">All times are Israel time.</p><a href="${escape(input.url)}" style="display:inline-block;background:#242b30;color:#fff;text-decoration:none;padding:15px 22px;border-radius:6px;font-size:16px;font-weight:700">Review proposed time</a><p style="font-size:16px;line-height:1.6;margin:24px 0 0">Sign in to Bună to approve or decline. The calendar changes only after both people approve.</p><p style="font-size:14px;line-height:1.6;color:#637078;margin:16px 0 0">Expires ${escape(expires)}, Israel time. Opening this link does not approve the change.</p></td></tr><tr><td style="padding:20px 28px;border-top:1px solid #e0e4e6;font-size:13px;line-height:1.6;color:#637078">Romanian, together.<br>If the button doesn’t open, copy this address:<br><a style="color:#242b30;word-break:break-all" href="${escape(input.url)}">${escape(input.url)}</a></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
export function gmailRaw(input: ProposalMail, sender: string, id: string) {
  return mimeRaw(
    renderProposalEmail(input),
    sender,
    input.recipient,
    input.proposer,
    id,
  );
}
function mimeRaw(
  mail: { subject: string; text: string; html: string },
  sender: string,
  recipient: string,
  replyTo: string,
  id: string,
) {
  const boundary = `buna-${id}`;
  const encodedSubject = Buffer.from(mail.subject).toString("base64");
  const encodePart = (value: string) =>
    Buffer.from(value)
      .toString("base64")
      .match(/.{1,76}/g)
      ?.join("\r\n") ?? "";
  const mime = [
    `From: Buna <${sender}>`,
    `To: ${recipient}`,
    `Reply-To: ${replyTo}`,
    `Subject: =?UTF-8?B?${encodedSubject}?=`,
    `Message-ID: <buna-proposal-${id}@${sender.split("@")[1]}>`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: text/plain; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    "",
    encodePart(mail.text),
    `--${boundary}`,
    `Content-Type: text/html; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    "",
    encodePart(mail.html),
    `--${boundary}--`,
    "",
  ].join("\r\n");
  return Buffer.from(mime).toString("base64url");
}

export type CancellationMail = {
  by: string;
  byName: string;
  recipient: string;
  schedule: Schedule;
  note: string;
  url: string;
};
export function renderCancellationEmail(input: CancellationMail) {
  const subject = "Your Romanian lesson has been cancelled";
  const when = scheduleLabel(input.schedule);
  const text = `${input.byName} cancelled the Romanian lesson.\n\n${when} (Israel time)\n\nCancellation note:\n${input.note}\n\nView your lessons: ${input.url}`;
  const html = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head><body style="margin:0;background:#f5f6f7;color:#242b30;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#fff;border:1px solid #e0e4e6;border-radius:10px"><tr><td style="padding:24px 28px;background:#f1d044;font-size:32px;font-weight:700">bună.</td></tr><tr><td style="padding:32px 28px"><h1 style="font-size:28px;line-height:1.2;margin:0 0 20px">This lesson is cancelled.</h1><p style="font-size:16px;line-height:1.6">${escape(input.byName)} cancelled the Romanian lesson.</p><p style="font-size:18px;line-height:1.6;font-weight:700;padding:18px 0;border-top:1px solid #e0e4e6;border-bottom:1px solid #e0e4e6">${escape(when)}<br><span style="font-size:14px;font-weight:400;color:#637078">Israel time</span></p><h2 style="font-size:18px;margin:28px 0 12px">Cancellation note</h2><p style="font-size:16px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word">${escape(input.note)}</p><a href="${escape(input.url)}" style="display:inline-block;margin-top:20px;background:#242b30;color:#fff;text-decoration:none;padding:15px 22px;border-radius:6px;font-size:16px;font-weight:700">Open Lessons</a><p style="font-size:14px;line-height:1.6;color:#637078;margin-top:28px">The note is saved in Bună’s cancellation history. You can reply to this email to contact ${escape(input.byName)}.</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
export function gmailCancellationRaw(
  input: CancellationMail,
  sender: string,
  id: string,
) {
  return mimeRaw(
    renderCancellationEmail(input),
    sender,
    input.recipient,
    input.by,
    `cancel-${id}`,
  );
}

export function renderPasswordResetEmail(link: string) {
  const subject = "Reset your Bună password";
  const text = `Someone asked to reset the password for your Bună account.\n\nChoose a new password: ${link}\n\nThis link works once and expires in 60 minutes. If you didn't ask for this, ignore this email. Your password stays the same.`;
  const html = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head><body style="margin:0;background:#f5f6f7;color:#242b30;font-family:Arial,sans-serif"><div style="display:none;max-height:0;overflow:hidden">Choose a new password for Bună. The link expires in 60 minutes.</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#fff;border:1px solid #e0e4e6;border-radius:10px;overflow:hidden"><tr><td style="padding:24px 28px;background:#f1d044;font-size:32px;font-weight:700;letter-spacing:-1px">bună.</td></tr><tr><td style="padding:32px 28px"><h1 style="margin:0 0 16px;font-size:28px;line-height:1.2">Reset your password</h1><p style="font-size:16px;line-height:1.6;margin:0 0 24px">Someone asked to reset the password for your Bună account.</p><a href="${escape(link)}" style="display:inline-block;background:#242b30;color:#fff;text-decoration:none;padding:15px 22px;border-radius:6px;font-size:16px;font-weight:700">Choose a new password</a><p style="font-size:14px;line-height:1.6;color:#637078;margin:24px 0 0">This link works once and expires in 60 minutes. If you didn’t ask for this, ignore this email. Your password stays the same.</p></td></tr><tr><td style="padding:20px 28px;border-top:1px solid #e0e4e6;font-size:13px;line-height:1.6;color:#637078">Romanian, together.<br>If the button doesn’t open, copy this address:<br><a style="color:#242b30;word-break:break-all" href="${escape(link)}">${escape(link)}</a></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
export function passwordResetRaw(
  recipient: string,
  link: string,
  sender: string,
  id: string,
) {
  return mimeRaw(
    renderPasswordResetEmail(link),
    sender,
    z.email().parse(recipient),
    sender,
    id,
  );
}
