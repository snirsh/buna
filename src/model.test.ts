import { calendarLessons, mergeCalendarLessons } from "../server/seed.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  availableSlots,
  createLesson,
  createWord,
  formatTime,
  groupLessons,
  initialState,
  rateWord,
  stateSchema,
  studyWeekDates,
} from "./model.ts";

test("an OOO day remains bookable while an overlapping real meeting stays blocked", () => {
  const slots = availableSlots({
    date: "2026-11-05",
    duration: 60,
    lessons: [],
  });
  assert.equal(slots.includes(480), true);
  assert.equal(slots.includes(720), false);
  assert.equal(slots.includes(690), false);
  assert.equal(slots.includes(750), true);
});

test("a colleague vacation does not remove lesson availability", () => {
  assert.equal(
    availableSlots({ date: "2026-11-02", duration: 45, lessons: [] }).includes(
      480,
    ),
    true,
  );
});

test("each allowed duration finishes by 15:30", () => {
  assert.equal(
    formatTime(
      availableSlots({ date: "2026-11-04", duration: 45, lessons: [] }).at(
        -1,
      ) ?? 0,
    ),
    "14:45",
  );
  assert.equal(
    formatTime(
      availableSlots({ date: "2026-11-04", duration: 60, lessons: [] }).at(
        -1,
      ) ?? 0,
    ),
    "14:30",
  );
  assert.equal(
    formatTime(
      availableSlots({ date: "2026-11-04", duration: 90, lessons: [] }).at(
        -1,
      ) ?? 0,
    ),
    "14:00",
  );
});

test("Friday and Saturday offer no lessons", () => {
  assert.deepEqual(
    availableSlots({ date: "2026-11-06", duration: 45, lessons: [] }),
    [],
  );
  assert.deepEqual(
    availableSlots({ date: "2026-11-07", duration: 60, lessons: [] }),
    [],
  );
});

test("a booked lesson prevents overlapping bookings", () => {
  const slots = availableSlots({
    date: "2026-11-02",
    duration: 45,
    lessons: [createLesson({ date: "2026-11-02", start: 540, duration: 45 })],
  });
  assert.equal(slots.includes(540), false);
  assert.equal(slots.includes(525), false);
  assert.equal(slots.includes(585), true);
});

test("a forgotten word returns today and a familiar word is scheduled later", () => {
  const word = initialState.words.find((entry) => entry.romanian === "mâine");
  assert.ok(word);
  assert.equal(rateWord(word, "forgot", "2026-11-01").due, "2026-11-01");
  assert.equal(rateWord(word, "forgot").stage, "learning");
  assert.equal(rateWord(word, "easy", "2026-11-01").due, "2026-11-15");
});

test("saved words from before connections were added retain their existing content", () => {
  const restored = stateSchema.parse({
    ...initialState,
    words: [
      {
        id: "legacy-word",
        romanian: "mâine",
        meaning: "tomorrow",
        example: "My existing example",
        source: "self",
        reviewedByTeacher: false,
        stage: "learning",
        due: "2026-11-02",
        successes: 2,
      },
    ],
  });
  assert.deepEqual(
    restored.words.map((word) => ({
      romanian: word.romanian,
      meaning: word.meaning,
      example: word.example,
      connection: word.connection,
      successes: word.successes,
    })),
    [
      {
        romanian: "mâine",
        meaning: "tomorrow",
        example: "My existing example",
        connection: "",
        successes: 2,
      },
    ],
  );
});

test("a saved word from before sections parses as Unsorted and round-trips unchanged", () => {
  const legacy = {
    id: "legacy-word",
    romanian: "mâine",
    meaning: "tomorrow",
    example: "",
    connection: "",
    source: "self",
    reviewedByTeacher: false,
    stage: "learning",
    due: "2026-11-02",
    successes: 2,
  };
  const restored = stateSchema.parse({ ...initialState, words: [legacy] });
  assert.deepEqual(restored.words[0], {
    ...legacy,
    english: "",
    section: null,
  });
  const again = stateSchema.parse(JSON.parse(JSON.stringify(restored)));
  assert.deepEqual(again, restored);
  const sectioned = stateSchema.parse({
    ...initialState,
    words: [{ ...legacy, section: " Family " }],
  });
  assert.equal(sectioned.words[0]?.section, "Family");
  assert.equal(rateWord(sectioned.words[0]!, "easy").section, "Family");
  assert.equal(
    stateSchema.safeParse({
      ...initialState,
      words: [{ ...legacy, section: "" }],
    }).success,
    false,
  );
  assert.equal(
    createWord({
      romanian: "a",
      meaning: "b",
      english: "b",
      example: "",
      connection: "",
      section: "Verbs",
    }).section,
    "Verbs",
  );
});

test("a word saved before glosses parses with an empty English meaning", () => {
  const legacy = {
    id: "legacy-gloss",
    romanian: "a alerga",
    meaning: "לרוץ",
    example: "",
    connection: "",
    source: "lesson",
    reviewedByTeacher: true,
    stage: "new",
    due: "2026-11-20",
    successes: 0,
    section: null,
  };
  const restored = stateSchema.parse({ ...initialState, words: [legacy] });
  assert.deepEqual(restored.words[0], { ...legacy, english: "" });
  assert.deepEqual(
    stateSchema.parse(JSON.parse(JSON.stringify(restored))),
    restored,
  );
});

test("createWord trims the English meaning and refuses a missing or Hebrew one", () => {
  const fields = {
    romanian: "a alerga",
    meaning: "לרוץ",
    example: "",
    connection: "",
  };
  assert.equal(
    createWord({ ...fields, english: "  to run " }).english,
    "to run",
  );
  assert.throws(
    () => createWord({ ...fields, english: "" }),
    /Every word needs one/,
  );
  assert.throws(
    () => createWord({ ...fields, english: "לרוץ" }),
    /Hebrew letters/,
  );
});

test("a personal connection survives saving and a practice rating", () => {
  const word = createWord({
    romanian: "împreună",
    meaning: "together",
    english: "together",
    example: "Învățăm împreună.",
    connection: "Learning together with Teacher",
  });
  const restored = stateSchema.parse(
    JSON.parse(JSON.stringify({ ...initialState, words: [word] })),
  );
  assert.equal(
    restored.words[0]?.connection,
    "Learning together with Teacher",
  );
  assert.equal(
    rateWord(word, "easy").connection,
    "Learning together with Teacher",
  );
});

test("the calendar snapshot includes both studies and lesson titles with their exact times", () => {
  assert.deepEqual(
    calendarLessons.map((lesson) => ({
      title: lesson.title,
      date: lesson.date,
      start: formatTime(lesson.start),
      duration: lesson.duration,
      source: lesson.origin.kind,
    })),
    [
      {
        title: "Romanian studies",
        date: "2026-11-01",
        start: "14:30",
        duration: 60,
        source: "google",
      },
      {
        title: "Romanian studies",
        date: "2026-11-02",
        start: "14:30",
        duration: 60,
        source: "google",
      },
      {
        title: "Romanian studies",
        date: "2026-11-03",
        start: "08:30",
        duration: 60,
        source: "google",
      },
      {
        title: "Romanian studies",
        date: "2026-11-05",
        start: "14:30",
        duration: 60,
        source: "google",
      },
      {
        title: "Romanian Lesson",
        date: "2026-11-08",
        start: "14:30",
        duration: 60,
        source: "google",
      },
      {
        title: "Romanian Lesson",
        date: "2026-11-09",
        start: "14:00",
        duration: 90,
        source: "google",
      },
      {
        title: "Romanian Lesson",
        date: "2026-11-10",
        start: "14:00",
        duration: 90,
        source: "google",
      },
    ],
  );
});

test("calendar import replaces sample lessons once and preserves words, custom bookings, and imported lesson notes", () => {
  const firstImported = calendarLessons[0];
  assert.ok(firstImported);
  const personalWord = createWord({
    romanian: "caiet",
    meaning: "notebook",
    english: "notebook",
    connection: "A blue cover",
    example: "My saved example",
  });
  const customBooking = createLesson({
    date: "2026-11-04",
    start: 480,
    duration: 45,
  });
  const legacy = stateSchema.parse({
    ...initialState,
    words: [personalWord],
    lessons: [
      {
        id: "l1",
        title: "Previous sample lesson",
        date: "2026-11-01",
        start: 540,
        duration: 45,
        status: "completed",
        notes: "Previous sample notes",
      },
      { ...firstImported, notes: "Bring my vocabulary questions" },
      customBooking,
    ],
  });
  const merged = mergeCalendarLessons(legacy);
  assert.equal(merged.lessons.length, 8);
  assert.equal(
    merged.lessons.some((lesson) => lesson.id === "l1"),
    false,
  );
  assert.equal(
    merged.lessons.find((lesson) => lesson.id === firstImported.id)?.notes,
    "Bring my vocabulary questions",
  );
  assert.deepEqual(merged.words, [personalWord]);
  assert.deepEqual(merged.homework, legacy.homework);
  assert.deepEqual(
    merged.lessons.find((lesson) => lesson.id === customBooking.id),
    customBooking,
  );
  assert.deepEqual(mergeCalendarLessons(merged), merged);
});

test("the upcoming lesson week shows the actual November 8–12 dates", () => {
  assert.deepEqual(studyWeekDates("2026-11-09"), [
    "2026-11-08",
    "2026-11-09",
    "2026-11-10",
    "2026-11-11",
    "2026-11-12",
  ]);
});

test("lessons group into today, tomorrow, this week, later and past", () => {
  const at = (
    date: string,
    start = 600,
    status: "booked" | "completed" = "booked",
  ) => ({
    ...createLesson({ date, start, duration: 60 }),
    status,
  });
  // Tuesday 2026-11-03; the week runs Sunday 1 – Saturday 7.
  const lessons = [
    at("2026-11-20"),
    at("2026-10-28"),
    at("2026-11-03", 700),
    at("2026-11-12"),
    at("2026-11-05"),
    at("2026-11-04"),
    at("2026-11-03", 540),
    at("2026-11-01"),
    at("2026-11-03", 480, "completed"),
  ];
  const groups = groupLessons(lessons, "2026-11-03");
  assert.deepEqual(
    groups.map((group) => [
      group.id,
      group.lessons.map((lesson) => `${lesson.date}@${lesson.start}`),
    ]),
    [
      ["today", ["2026-11-03@540", "2026-11-03@700"]],
      ["tomorrow", ["2026-11-04@600"]],
      ["this-week", ["2026-11-05@600"]],
      ["next-week", ["2026-11-12@600"]],
      ["later", ["2026-11-20@600"]],
      ["past", ["2026-11-03@480", "2026-11-01@600", "2026-10-28@600"]],
    ],
  );
});

test("on a Saturday, tomorrow starts next week and empty groups are dropped", () => {
  const groups = groupLessons(
    [
      createLesson({ date: "2026-11-08", start: 600, duration: 45 }),
      createLesson({ date: "2026-11-10", start: 600, duration: 45 }),
    ],
    "2026-11-07",
  );
  assert.deepEqual(
    groups.map((group) => group.id),
    ["tomorrow", "next-week"],
  );
});
