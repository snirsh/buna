# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React, explicitly chosen by the user. TypeScript and Vite are implementation choices for a maintainable interactive prototype. A production backend is outside this design pass.

## Users

Snir studies Romanian with Teacher, a private teacher outside work. Both need to plan lessons and keep learning work organized. Snir captures unfamiliar words, meanings, and personal connections for further practice.

## Product Purpose

Keep scheduling, lessons, homework, vocabulary capture, and practice connected so Snir can sustain four to five lessons per week.

## Operating Context

Work availability is on owner@example.com. A shared VACATIONS_CALENDAR_TITLE calendar may contain Snir's OOO. Lessons can happen Sunday through Thursday between 08:00 and 14:30, lasting 45, 60, or 90 minutes. Snir's OOO can remain available for lessons. Other people's vacations must not block Snir. The private teacher must not need work calendar access.

## Capabilities and Constraints

- Capture Romanian words or phrases and their meanings. An optional connection records the first thing that comes to mind on seeing a word, separately from examples and notes. Connections can be edited and revealed as hints during practice. Review previously captured words.
- Organize lesson records, homework, and practice. The teacher provides curriculum and corrections.
- Student and teacher perspectives must distinguish private work scheduling from shared learning material.
- This deliverable is an interactive design prototype. Seven events titled Romanian Lesson or Romanian studies were imported from owner@example.com on 2026-11-01. Vocabulary, homework, and new-booking availability still include clearly labeled sample content. No real invitations, emails, or calendar mutations.
- Vocabulary, homework, and simulated bookings persist in this browser through local storage. This is not multi-user synchronization or authentication.
- The calendar import is a saved snapshot, not continuous synchronization. Imported dates and times stay faithful to Google, including existing bookings outside preferred hours. Imported bookings link back to Google Calendar; their dates and times are not edited locally. Genuine teacher access and live synchronization require further implementation.

## Open Decisions

- Israel timezone is a working assumption based on the client's timezone, not an explicit user confirmation.
- Romanian level, study goal, target date, teacher email, and teacher timezone remain unknown.
- The shared vacation calendar ID and OOO convention need verification before integration.
- Product name is a design proposal, not an established brand.

## Product Principles

- A new word should take seconds to capture.
- Show the next useful action and keep the amount of daily work visible.
- Preserve work privacy in the teacher-facing experience.
- Treat OOO as separate from unavailability for lessons.
- Make simulation and synchronization states clear.
