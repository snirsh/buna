# Try Teacher's booking flow

Run the teacher preview from the repository:

```sh
npm run preview:teacher
```

Open http://localhost:3188/preview/start on this Mac. The start link signs into a disposable teacher account. The page identifies itself as Teacher's preview.

1. Open **Lessons**, then choose **Book a lesson**.
2. Choose a day and a duration of 45, 60, or 90 minutes.
3. Select an available time and choose **Book lesson**.
4. Reload. The test lesson stays in the preview until the server stops.
5. Expand a lesson to inspect the current instructions for changing its time.

The fixture creates one lesson on the next working day at 08:30, a private meeting from 10:00 to 11:00, and an out-of-office entry that leaves the day available. Busy meeting times are excluded without exposing the meeting title to the teacher. All times use Asia/Jerusalem.

The preview runs the production application code with a temporary local database and simulated Google responses. It ignores production database and OAuth environment values. Its Calendar adapter rejects requests outside the fixture. It does not consume Teacher's real invitation or create real Calendar events. Stop it with Ctrl+C to remove its temporary data. The preview is available only on this computer.

## Current scheduling limits

Teacher can book a new lesson. A confirmed production booking creates a real event on Snir's calendar. Calendar invitations and emails are not sent automatically. Teacher selects a time that also works for her; her own calendar is not connected.

Teacher cannot reschedule or cancel an existing lesson inside Bună yet. The lesson details ask her to have Snir update the source Google Calendar event. Snir then uses **Sync lesson schedule** in Bună. This preview shows that limitation rather than presenting rescheduling controls that do not exist.

Verified on 2 November 2026 in the browser with an actual teacher-role session: selected a 60-minute slot, confirmed the simulated booking, reloaded, and found the retained lesson. The 10:00 meeting remained unavailable. No production data was used.
