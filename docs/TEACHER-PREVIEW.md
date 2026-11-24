# Try the teacher's workspace

Run the preview from the repository with the project's Node 24 runtime and dependencies installed:

```sh
npm run preview:teacher
```

This builds the application and starts a loopback server on port 3188. Open [the teacher's preview](http://localhost:3188/preview/start) on this Mac. The start link signs into a disposable teacher account and opens Lessons. The page identifies itself as the teacher's preview.

## Review and assign homework

1. Open the navigation menu on a narrow screen. The teacher sees Today, Lessons, and Homework only.
2. Open Today. Check the review queue, Snir's work in progress, and the next lesson. Open the submitted assignment from the review queue.
3. In Homework, Submitted is the default filter. Expand the submission, enter feedback, and choose **Save feedback**. Reload and check the Reviewed filter for the saved feedback.
4. Open the To do filter and expand the unfinished assignment. The teacher sees a waiting message rather than Snir's draft editor or submission controls.
5. Choose **Add homework** to create an assignment.
6. Try `/#/practice`, `/#/vocabulary`, or `/#/settings` in the teacher session. Each resolves to Today.

## Book a simulated lesson

1. Open Lessons, then choose **Book a lesson**.
2. Choose a day and a duration of 45, 60, or 90 minutes.
3. Select an available time and choose **Book lesson**.
4. Reload. The test lesson stays in the preview until the server stops.
5. Expand a lesson to inspect the instructions for changing its time.

The fixture creates one lesson on the next working day at 08:30, a private meeting from 10:00 to 11:00, and an out-of-office entry that leaves the day available. Busy meeting times are excluded without exposing the meeting title to the teacher. All times use Asia/Jerusalem.

## Check Snir's learning flow

Open [Snir's preview](http://localhost:3188/preview/student) to switch this browser to the disposable student session. Capture a Romanian word, its meaning, and a personal connection. Open Practice to check recall and the connection hint. Reopen `/preview/start` to return to the teacher. Both sessions share the same disposable workspace, so a new assignment or saved feedback can also be checked from Snir's perspective.

## Isolation and scheduling limits

The preview runs the production application code with a temporary local database and simulated Google responses. It ignores production database and OAuth environment values. Its Calendar adapter rejects requests outside the fixture. It sends no real email: `GET /preview/mail` lists the mail it pretended to send, such as a password-reset link. It does not consume the teacher's real invitation or create real Calendar events. Stop it with Ctrl+C to remove its temporary data. Starting it again creates a fresh fixture. The preview is available only on this computer.

The teacher can book a new lesson. A confirmed production booking creates a real event on Snir's calendar. Calendar invitations and emails are not sent automatically. The teacher selects a time that also works for her; her own calendar is not connected.

The teacher cannot reschedule or cancel an existing lesson inside Bună yet. The lesson details ask her to have Snir update the source Google Calendar event. Snir then uses **Sync lesson schedule** in Bună.

On 2 November 2026, browser checks exercised teacher feedback saving, simulated 90-minute booking, and student word capture with a personal connection followed by practice. No production data was used. See [mobile validation](TEACHER-MOBILE-VALIDATION.md) for viewport evidence and Safari limits.
