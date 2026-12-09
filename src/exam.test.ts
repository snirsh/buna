import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  checkExamAnswer,
  drillSteps,
  examContentProblems,
  examDrillSchema,
  examItemSchema,
  filterExamItems,
  ownInstruction,
  recommendedInstruction,
  toPublicExamItem,
  type ExamItem,
} from "./exam.ts";

const fixture = examItemSchema
  .array()
  .parse(
    JSON.parse(
      await readFile(
        fileURLToPath(new URL("../server/exam-items.fixture.json", import.meta.url)),
        "utf8",
      ),
    ),
  );

function item(id: string): ExamItem {
  const found = fixture.find((entry) => entry.id === id);
  assert.ok(found, id);
  return found;
}

test("the fixture is tiny, fake, and valid for every item type", () => {
  assert.deepEqual(examContentProblems(fixture), []);
  assert.deepEqual(
    fixture.map((entry) => entry.itemType).sort(),
    [
      "bracket_form",
      "gap_words",
      "mc",
      "mc",
      "mc",
      "mc",
      "mc",
      "open_cloze",
      "segment_insert",
      "tf",
      "tf",
      "word_bank",
      "word_formation",
    ],
  );
  const text = JSON.stringify(fixture);
  assert.match(text, /Testică/);
  assert.match(text, /inventat/);
  for (const entry of fixture)
    if (entry.id !== "fixture-listen-c-2")
      assert.equal(entry.payload.instruction, recommendedInstruction[entry.itemType]);
});

test("true/false accepts A or F, and the Romanian words, in either case", () => {
  const card = item("fixture-listen-a-1");
  for (const answer of ["F", "f", "fals", "Fals", "falsă"])
    assert.equal(checkExamAnswer(card, answer).verdict, "correct", answer);
  for (const answer of ["A", "adevărat", "adevarat", "verde"])
    assert.equal(checkExamAnswer(card, answer).verdict, "incorrect", answer);
  assert.equal(checkExamAnswer(card, "F").score, 1);
  assert.equal(checkExamAnswer(card, "A").missed, true);
});

test("multiple choice matches the letter or the option text, not a near miss", () => {
  const card = item("fixture-lang-a-1");
  assert.equal(checkExamAnswer(card, "a").verdict, "correct");
  assert.equal(checkExamAnswer(card, "bea").verdict, "correct");
  assert.equal(checkExamAnswer(card, "B").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "beau").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "bee").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "A").score, 0.4);
});

test("a gap of 1 to 3 words flags a spelling slip and rejects a fourth word", () => {
  const card = item("fixture-listen-b-1");
  assert.deepEqual(checkExamAnswer(card, "ceai albastru"), {
    verdict: "correct",
    slip: null,
    expected: "ceai albastru",
    match: null,
    score: 1,
    points: 1,
    missed: false,
  });
  const slipped = checkExamAnswer(card, "ceai albasrru");
  assert.equal(slipped.verdict, "close");
  assert.equal(slipped.slip, "spelling");
  assert.equal(slipped.score, 0);
  assert.equal(slipped.missed, true);
  assert.equal(checkExamAnswer(card, "ceai").verdict, "incorrect");
  assert.equal(
    checkExamAnswer(card, "ceai albastru foarte dulce").verdict,
    "incorrect",
  );
});

test("the bracket word left unchanged is a form slip, and a missing accent is close", () => {
  const card = item("fixture-lang-b-1");
  assert.equal(checkExamAnswer(card, "a băut").verdict, "correct");
  const accent = checkExamAnswer(card, "a baut");
  assert.equal(accent.verdict, "close");
  assert.equal(accent.slip, "accents");
  assert.equal(accent.score, 0);
  const form = checkExamAnswer(card, "a bea");
  assert.equal(form.verdict, "close");
  assert.equal(form.slip, "form");
  assert.equal(checkExamAnswer(card, "merge").verdict, "incorrect");
  const strict = checkExamAnswer(card, "a baut", true);
  assert.equal(strict.verdict, "incorrect");
  assert.equal(strict.slip, "accents");
  assert.equal(strict.score, 0);
});

test("open cloze flags a missing accent and rejects a different preposition", () => {
  const card = item("fixture-lang-c-1");
  assert.equal(checkExamAnswer(card, "într-o").verdict, "correct");
  const accent = checkExamAnswer(card, "intr-o");
  assert.equal(accent.verdict, "close");
  assert.equal(accent.slip, "accents");
  assert.equal(checkExamAnswer(card, "pe").verdict, "incorrect");
});

test("vocabulary multiple choice is still a letter", () => {
  const card = item("fixture-lang-d-1");
  assert.equal(checkExamAnswer(card, "A").verdict, "correct");
  assert.equal(checkExamAnswer(card, "dulce").verdict, "correct");
  assert.equal(checkExamAnswer(card, "dulcețe").verdict, "incorrect");
});

test("a word-bank distractor is wrong even when it is one edit from the answer", () => {
  const card = item("fixture-lang-e-1");
  assert.equal(checkExamAnswer(card, "pălărie").verdict, "correct");
  assert.equal(checkExamAnswer(card, "Palarie").slip, "accents");
  assert.equal(checkExamAnswer(card, "Palarie").verdict, "close");
  assert.equal(checkExamAnswer(card, "tren").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "nor").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "tren").slip, null);
});

test("word formation flags the unchanged base as the wrong form", () => {
  const card = item("fixture-lang-f-1");
  assert.equal(checkExamAnswer(card, "mică").verdict, "correct");
  assert.equal(checkExamAnswer(card, "mica").slip, "accents");
  const form = checkExamAnswer(card, "mic");
  assert.equal(form.verdict, "close");
  assert.equal(form.slip, "form");
  assert.equal(checkExamAnswer(card, "mare").verdict, "incorrect");
  const strict = checkExamAnswer(card, "mic", true);
  assert.equal(strict.verdict, "incorrect");
  assert.equal(strict.slip, "form");
});

test("segment insert accepts the letter or the fragment text", () => {
  const card = item("fixture-read-c-1");
  assert.equal(checkExamAnswer(card, "b").verdict, "correct");
  assert.equal(checkExamAnswer(card, "Înăuntru găsește o ceașcă.").verdict, "correct");
  assert.equal(checkExamAnswer(card, "A").verdict, "incorrect");
  assert.equal(checkExamAnswer(card, "B").score, 1);
});

test("language elements come first and a shared group stays together", () => {
  const queue = filterExamItems(fixture, {
    skill: "language",
    part: null,
    grammarPoint: null,
    missedOnly: false,
    missedIds: new Set(),
  });
  assert.deepEqual(
    queue.map((entry) => entry.id),
    [
      "fixture-lang-a-1",
      "fixture-lang-a-2",
      "fixture-lang-b-1",
      "fixture-lang-c-1",
      "fixture-lang-d-1",
      "fixture-lang-e-1",
      "fixture-lang-f-1",
    ],
  );
  const missed = filterExamItems(fixture, {
    skill: "language",
    part: "B",
    grammarPoint: "test-past",
    missedOnly: true,
    missedIds: new Set(["fixture-lang-b-1"]),
  });
  assert.deepEqual(missed.map((entry) => entry.id), ["fixture-lang-b-1"]);
  assert.deepEqual(
    filterExamItems(fixture, {
      skill: "listening",
      part: "A",
      grammarPoint: null,
      missedOnly: false,
      missedIds: new Set(),
    }).map((entry) => entry.itemType),
    ["tf", "tf"],
  );
});

test("a repeated id, a mismatched passage and a bad part are refused", () => {
  const [first, second] = fixture;
  assert.ok(first && second);
  assert.deepEqual(examContentProblems([first, { ...first }]), [
    {
      id: first.id,
      problem: "This id is listed twice. A correction needs a new id.",
    },
    {
      id: first.id,
      problem: "Position 0 is repeated in group fixture-lang-a.",
    },
  ]);
  assert.ok(second.itemType === "mc");
  const drifted = {
    ...second,
    id: "fixture-lang-a-3",
    position: 2,
    payload: { ...second.payload, passage: "Alt text inventat pentru teste." },
  };
  assert.deepEqual(examContentProblems([first, drifted]), [
    {
      id: drifted.id,
      problem: "Group fixture-lang-a must share one passage.",
    },
  ]);
  const broken = examItemSchema.safeParse({
    ...first,
    itemType: "tf",
    skill: "language",
    part: "A",
    points: 0.4,
    payload: {
      instruction: recommendedInstruction.tf,
      statement: "Testică zboară.",
    },
    answerKey: { choice: "F" },
  });
  assert.equal(broken.success, false);
  if (!broken.success)
    assert.match(broken.error.issues[0]?.message ?? "", /language part A is mc/);
});

const listeningFilter = {
  skill: "listening",
  part: null,
  grammarPoint: null,
  missedOnly: false,
  missedIds: new Set<string>(),
} as const;

test("a listening group is one step under its script, and other items stay single", () => {
  const items = fixture.map(toPublicExamItem);
  const listening = drillSteps(filterExamItems(items, listeningFilter));
  const passage = (id: string) => {
    const found = item(id);
    return found.payload.passage;
  };
  assert.deepEqual(
    listening.map((step) => ({
      key: step.key,
      ids: step.items.map((entry) => entry.id),
      script: step.script,
    })),
    [
      {
        key: "fixture-listen-a-1",
        ids: ["fixture-listen-a-1", "fixture-listen-a-2"],
        script: passage("fixture-listen-a-1"),
      },
      {
        key: "fixture-listen-b-1",
        ids: ["fixture-listen-b-1"],
        script: passage("fixture-listen-b-1"),
      },
      {
        key: "fixture-listen-c",
        ids: ["fixture-listen-c-1", "fixture-listen-c-2"],
        script: passage("fixture-listen-c-1"),
      },
    ],
  );
  assert.match(listening[2]?.script ?? "", /^\[Testică\] .*\n\[Ursuleț\] /u);
  assert.deepEqual(
    listening.map((step) => step.items.map((entry) => ownInstruction(step, entry))),
    [[null, null], [null], [null, "Alegeți varianta care răspunde la întrebare."]],
    "only a question whose instruction differs from the heading repeats it",
  );

  const language = drillSteps(
    filterExamItems(items, { ...listeningFilter, skill: "language" }),
  );
  assert.equal(language.length, 7, "the shared language group stays one item per card");
  for (const step of language) {
    assert.equal(step.items.length, 1);
    assert.equal(step.key, step.items[0].id);
    assert.equal(step.script, null);
  }

  const missed = drillSteps(
    filterExamItems(items, {
      ...listeningFilter,
      missedOnly: true,
      missedIds: new Set(["fixture-listen-a-2", "fixture-listen-c-1"]),
    }),
  );
  assert.deepEqual(
    missed.map((step) => [step.key, step.items.map((entry) => entry.id)]),
    [
      ["fixture-listen-a-1", ["fixture-listen-a-2"]],
      ["fixture-listen-c", ["fixture-listen-c-1"]],
    ],
  );
  assert.equal(missed[1]?.script, passage("fixture-listen-c-1"));
});

test("a malformed speaker marker is reported once per listening script, and reading or language passages are not checked", () => {
  const withPassage = (id: string, passage: string) => {
    const entry = item(id);
    return examItemSchema.parse({
      ...entry,
      payload: { ...entry.payload, passage },
    });
  };
  const group = (passage: string) =>
    examContentProblems([
      withPassage("fixture-listen-c-1", passage),
      withPassage("fixture-listen-c-2", passage),
    ]);
  const noName =
    'Line 2 has a speaker marker with no name. Write the name inside the brackets, as in "[Ana] Bună ziua!".';
  const notMarker =
    'Line 2 starts with "[" but is not a speaker marker such as "[Ana] Bună ziua!".';
  assert.deepEqual(
    ["[] Bună ziua!", "[  ] Bună ziua!", "[Ana Bună ziua!", "[[Ana]] Bună ziua!", "[Ana]"].map(
      (line) => group(`[Ursuleț] Bună ziua!\n${line}`),
    ),
    [
      [{ id: "fixture-listen-c-1", problem: noName }],
      [{ id: "fixture-listen-c-1", problem: noName }],
      [{ id: "fixture-listen-c-1", problem: notMarker }],
      [{ id: "fixture-listen-c-1", problem: notMarker }],
      [
        {
          id: "fixture-listen-c-1",
          problem: 'Line 2 has the speaker marker "[Ana]" but nothing after it to read aloud.',
        },
      ],
    ],
  );
  assert.deepEqual(
    examContentProblems([withPassage("fixture-listen-b-1", "[] Testică vine.")]),
    [
      {
        id: "fixture-listen-b-1",
        problem:
          'Line 1 has a speaker marker with no name. Write the name inside the brackets, as in "[Ana] Bună ziua!".',
      },
    ],
  );
  assert.deepEqual(
    group("[Ana] Bună ziua!\nAtenție: Trenul pleacă.\n[Domnul Popescu] Bună ziua, Ana."),
    [],
  );
  assert.deepEqual(
    examContentProblems([
      withPassage("fixture-read-c-1", "[Ana Testică deschide cutia. (1) Apoi bea ceai.\n[] Gata."),
      withPassage("fixture-lang-c-1", "[Notă] \n[ Testică vine."),
    ]),
    [],
  );
});

test("a listening item without a passage is refused, a language item is not", () => {
  const listen = item("fixture-listen-a-1");
  assert.ok(listen.itemType === "tf");
  const { passage: _passage, ...withoutPassage } = listen.payload;
  const refused = examItemSchema.safeParse({ ...listen, payload: withoutPassage });
  assert.equal(refused.success, false);
  if (!refused.success)
    assert.deepEqual(
      refused.error.issues.map((issue) => issue.message),
      ["Listening items need a passage: the script read aloud."],
    );
  assert.equal(examItemSchema.safeParse(item("fixture-lang-d-1")).success, true);
});

test("a typed item keeps its English hint through the drill payload, and a blank hint is refused", () => {
  const card = item("fixture-lang-e-1");
  assert.ok(card.itemType === "word_bank");
  const english = "Testică wears a yellow hat.";
  const hinted = examItemSchema.parse({
    ...card,
    payload: { ...card.payload, english },
  });
  const [sent] = examDrillSchema.parse({
    items: [toPublicExamItem(hinted)],
    missedIds: [],
  }).items;
  assert.ok(sent?.itemType === "word_bank");
  assert.equal(sent.payload.english, english);
  const blank = { ...card, payload: { ...card.payload, english: " " } };
  assert.equal(examItemSchema.safeParse(blank).success, false);
});

test("a Romanian answer that starts with a needs the a, and an extra a is wrong", () => {
  const card = item("fixture-lang-b-1");
  assert.equal(checkExamAnswer(card, "a băut").verdict, "correct");
  const short = checkExamAnswer(card, "băut");
  assert.equal(short.verdict, "incorrect");
  assert.equal(short.score, 0);
  const bank = item("fixture-lang-e-1");
  assert.ok(bank.itemType === "word_bank");
  const [word] = bank.answerKey.accept;
  assert.ok(word);
  assert.equal(checkExamAnswer(bank, `a ${word}`).verdict, "incorrect");
});

test("imported items come before built-in items in the same part", () => {
  const imported = toPublicExamItem(item("fixture-lang-e-1"));
  const builtin = {
    ...imported,
    id: "builtin-aaa-01-x",
    groupId: "builtin-aaa-01-x",
  };
  const queue = filterExamItems([builtin, imported], {
    skill: "language",
    part: "E",
    grammarPoint: null,
    missedOnly: false,
    missedIds: new Set(),
  });
  assert.deepEqual(
    queue.map((entry) => entry.id),
    [imported.id, builtin.id],
  );
});

test("an extra a before a multi-word answer is wrong, even when another answer has as many words", () => {
  const card = examItemSchema.parse({
    ...item("fixture-lang-b-1"),
    payload: {
      ...item("fixture-lang-b-1").payload,
      text: "Mâine eu ___ (a fi) acasă.",
      bracket: "a fi",
    },
    answerKey: { accept: ["voi fi", "o să fiu", "am să fiu"] },
  });
  assert.equal(checkExamAnswer(card, "a voi fi").verdict, "incorrect");
  for (const answer of ["voi fi", "o să fiu", "am să fiu"])
    assert.equal(checkExamAnswer(card, answer).verdict, "correct", answer);
});

test("a leading a counts as a word, and alternatives expand as in practice", () => {
  const base = item("fixture-lang-b-1");
  const card = (accept: string[]) =>
    examItemSchema.parse({
      ...base,
      payload: { ...base.payload, text: "Ea ___ (a fi) acasă.", bracket: "a fi" },
      answerKey: { accept },
    });
  const verdict = (accept: string[], answer: string) =>
    checkExamAnswer(card(accept), answer).verdict;
  assert.equal(verdict(["este / e"], "este"), "correct");
  const extra = checkExamAnswer(card(["este / e"]), "a este");
  assert.equal(extra.verdict, "incorrect");
  assert.equal(extra.score, 0);
  for (const answer of ["voi fi", "o să fiu", "am să fiu"])
    assert.equal(verdict(["voi fi", "o să fiu", "am să fiu"], answer), "correct", answer);
  assert.equal(verdict(["voi fi", "o să fiu", "am să fiu"], "a voi fi"), "incorrect");
  assert.equal(verdict(["a fost"], "a fost"), "correct");
  assert.equal(verdict(["a fost"], "fost"), "incorrect");
  assert.equal(verdict(["a fost", "fi"], "fost"), "incorrect");
  assert.equal(verdict(["a fost", "fi"], "fi"), "correct");
  assert.equal(verdict(["1,5"], "1,5"), "correct");
  assert.equal(verdict(["1,5"], "1"), "incorrect");
  assert.equal(verdict(["el / ea are"], "el are"), "correct");
  assert.equal(verdict(["el / ea are"], "ea are"), "correct");
  assert.equal(verdict(["el / ea are"], "el"), "incorrect");
  assert.equal(verdict(["este", "e"], "e"), "correct");
});
