import assert from "node:assert/strict";
import test from "node:test";
import fixture from "../server/lesson-homework.fixture.json" with { type: "json" };
import {
  classifyHomeworkItem,
  decodeStoredAnswer,
  encodeFillAnswer,
  fillSeparator,
  markedCorrect,
} from "./homework-input.ts";
import {
  comparePlanKeys,
  gradeHomeworkAnswer,
  homeworkAttemptBatchInputSchema,
  homeworkAttemptInputSchema,
  homeworkContentSchema,
  homeworkItemLang,
  homeworkKeysFileSchema,
  homeworkMarkInputSchema,
  homeworkPlanSchema,
  lessonMatchersSchema,
  matchesLesson,
  normalizeAnswer,
  plansForLesson,
  savedAfter,
  type CatalogPlan,
  type LessonMatchers,
} from "./lesson-homework.ts";

const contains = (...titleContains: string[]): LessonMatchers => ({
  titleContains,
  titleRegex: null,
  lessonDates: [],
});
type Plan = Pick<CatalogPlan, "planKey" | "matchers" | "source">;
/** A lesson on a date no plan lists, so only its title can match. */
const titled = (title: string) => ({ title, date: "2026-11-30" });

test("a lesson title matches its plan ignoring case, spacing and Unicode form", () => {
  const seven = contains("lesson 7", "שיעור 7");
  assert.equal(matchesLesson(seven, titled("Lesson 7")), true);
  assert.equal(
    matchesLesson(seven, titled("  LESSON   7 – Zuzu's hat  ")),
    true,
  );
  assert.equal(matchesLesson(seven, titled("Weekly class: שיעור 7")), true);
  assert.equal(
    matchesLesson(contains("lecție"), titled("Lecție".normalize("NFD"))),
    true,
  );
  assert.equal(matchesLesson(seven, titled("Lesson 8")), false);
  assert.equal(matchesLesson(seven, titled("")), false);
  assert.equal(matchesLesson(contains(), titled("Lesson 7")), false);
});

test("lesson 1 does not match lesson 12 or lesson 1b", () => {
  const one = contains("lesson 1");
  assert.equal(matchesLesson(one, titled("Lesson 12")), false);
  assert.equal(matchesLesson(one, titled("Lesson 1b")), false);
  assert.equal(matchesLesson(one, titled("Lesson 1")), true);
  assert.equal(matchesLesson(one, titled("Lesson 1: colours")), true);
  assert.equal(matchesLesson(contains("שיעור 1"), titled("שיעור 12")), false);
  assert.equal(matchesLesson(one, titled("Lesson 1\u{10400}")), false);
});

test("a title regex matches with the i and u flags", () => {
  const regex: LessonMatchers = {
    titleContains: [],
    titleRegex: "^plan\\s*0?6b\\b",
    lessonDates: [],
  };
  assert.equal(matchesLesson(regex, titled("Plan 6B: hats")), true);
  assert.equal(matchesLesson(regex, titled("plan 06b")), true);
  assert.equal(matchesLesson(regex, titled("plan 6")), false);
  assert.equal(matchesLesson(regex, titled("Before plan 6b")), false);
});

test("a lesson matches a plan that lists its date, whatever its title", () => {
  const dated: LessonMatchers = {
    ...contains("lesson 7"),
    lessonDates: ["2026-12-02"],
  };
  assert.equal(
    matchesLesson(dated, { title: "Weekly class", date: "2026-12-02" }),
    true,
  );
  assert.equal(
    matchesLesson(dated, { title: "Weekly class", date: "2026-12-03" }),
    false,
  );
  assert.equal(matchesLesson(dated, titled("Lesson 7")), true);
});

test("matchers stored without lessonDates read as no dates; bad dates are refused", () => {
  assert.deepEqual(
    lessonMatchersSchema.parse({ titleContains: [], titleRegex: null }),
    { titleContains: [], titleRegex: null, lessonDates: [] },
  );
  assert.equal(
    lessonMatchersSchema.safeParse({
      titleContains: [],
      titleRegex: null,
      lessonDates: ["2 December"],
    }).success,
    false,
  );
});

test("the schema refuses a title regex that does not compile", () => {
  assert.equal(
    lessonMatchersSchema.safeParse({ titleContains: [], titleRegex: "(" })
      .success,
    false,
  );
  assert.equal(
    homeworkPlanSchema.safeParse({
      planKey: "07",
      revision: 1,
      title: "Lesson 7",
      matchers: { titleContains: [], titleRegex: "[z-a]" },
      source: "booklet",
    }).success,
    false,
  );
  assert.equal(
    lessonMatchersSchema.safeParse({
      titleContains: [],
      titleRegex: "lesson\\s+7",
    }).success,
    true,
  );
});

test("plansForLesson returns every matching plan in the order given", () => {
  const plans: Plan[] = [
    { planKey: "03", matchers: contains("lesson 3"), source: "lesson-plan" },
    {
      planKey: "06b",
      matchers: { titleContains: [], titleRegex: "plan 6b", lessonDates: [] },
      source: "lesson-plan",
    },
    {
      planKey: "07",
      matchers: contains("lesson 7", "plan 07"),
      source: "booklet",
    },
    { planKey: "syllabus", matchers: contains(), source: "syllabus" },
  ];
  assert.deepEqual(
    plansForLesson(titled("Lesson 7, then plan 6b"), plans).map(
      (plan) => plan.planKey,
    ),
    ["06b", "07"],
  );
  assert.deepEqual(
    plansForLesson(titled("Plan 07"), plans).map((plan) => plan.planKey),
    ["07"],
  );
  assert.deepEqual(plansForLesson(titled("Lesson 9"), plans), []);
});

test("plansForLesson never ties the syllabus to a lesson, whatever its matchers", () => {
  const everything: LessonMatchers = {
    titleContains: ["fixture class"],
    titleRegex: "^fixture",
    lessonDates: ["2030-01-06"],
  };
  const plans: Plan[] = [
    { planKey: "07", matchers: everything, source: "booklet" },
    { planKey: "syllabus", matchers: everything, source: "syllabus" },
    { planKey: "outline", matchers: everything, source: "syllabus" },
    { planKey: "syllabus", matchers: everything, source: "lesson-plan" },
  ];
  for (const lesson of [
    { title: "Fixture class", date: "2030-01-06" },
    titled("Fixture class"),
    { title: "Weekly class", date: "2030-01-06" },
  ])
    assert.deepEqual(
      plansForLesson(lesson, plans).map((plan) => plan.planKey),
      ["07"],
    );
});

test("a synced lesson finds its plan by date, not by its generic title", () => {
  // The parser's default matchers for a numbered plan.
  const numbered = (planKey: string, lessonDates: string[] = []): Plan => {
    const number = planKey.replace(/^0/u, "");
    return {
      planKey,
      matchers: {
        titleContains: [
          `lesson ${number}`,
          `plan ${planKey}`,
          `שיעור ${number}`,
        ],
        titleRegex: null,
        lessonDates,
      },
      source: "lesson-plan",
    };
  };
  const plans = [
    numbered("06b"),
    numbered("07", ["2030-01-06"]),
    numbered("08"),
    numbered("20"),
  ];
  const weekly = (date: string) =>
    plansForLesson({ title: "Fixture weekly class", date }, plans).map(
      (plan) => plan.planKey,
    );
  assert.deepEqual(weekly("2030-01-06"), ["07"]);
  assert.deepEqual(weekly("2030-01-13"), []);
  assert.deepEqual(
    plansForLesson(titled("Lesson 8"), plans).map((plan) => plan.planKey),
    ["08"],
  );
});

test("plan keys sort by number, a letter after its number, word keys last", () => {
  assert.deepEqual(
    ["syllabus", "20", "07", "06b", "02", "06"].sort(comparePlanKeys),
    ["02", "06", "06b", "07", "20", "syllabus"],
  );
});

test("an item is Hebrew when its first letter is Hebrew, otherwise Romanian", () => {
  assert.equal(homeworkItemLang("תרגמו לרומנית: החתול זוזו."), "he");
  assert.equal(homeworkItemLang("■ 1. כתבו שאלה."), "he");
  assert.equal(homeworkItemLang("Scrie trei propoziții."), "ro");
  assert.equal(homeworkItemLang("pisică | חתול"), "ro");
  assert.equal(homeworkItemLang("־Scrie două propoziții."), "ro");
  assert.equal(homeworkItemLang("..."), "ro");
});

test("the import file refuses duplicates, unknown plans and ids from another plan", () => {
  const content = homeworkContentSchema.parse(fixture);
  const [first] = content.items;
  const [plan] = content.plans;
  if (!first || !plan || first.planKey === "07")
    throw new Error("Fixture items missing.");
  const refusal = (value: unknown) => {
    const result = homeworkContentSchema.safeParse(value);
    assert.equal(result.success, false);
    return result.error?.issues.map((issue) => issue.message).join(" ");
  };
  assert.match(
    refusal({ ...content, items: [...content.items, first] }),
    /appears twice/,
  );
  assert.match(
    refusal({ ...content, plans: [...content.plans, plan] }),
    /appears twice/,
  );
  assert.match(
    refusal({
      ...content,
      items: [
        ...content.items,
        { ...first, planKey: "09", id: "hw:09:0123456789" },
      ],
    }),
    /not in the file/,
  );
  assert.match(
    refusal({
      ...content,
      items: [...content.items.slice(1), { ...first, planKey: "07" }],
    }),
    /does not belong to plan 07/,
  );
});

const same = (a: string, b: string) =>
  assert.equal(
    normalizeAnswer(a),
    normalizeAnswer(b),
    `${a} should match ${b}`,
  );
const differs = (a: string, b: string) =>
  assert.notEqual(
    normalizeAnswer(a),
    normalizeAnswer(b),
    `${a} should not match ${b}`,
  );

test("an answer matches ignoring compatibility forms, case and spacing", () => {
  same("ＺＵＺＵ", "Zuzu");
  same("ﬁe", "fie");
  same("ZUZU ARE O PĂLĂRIE", "zuzu are o pălărie");
  same("  Zuzu \t are\n o   pălărie  ", "Zuzu are o pălărie");
  differs("Zuzuare o pălărie", "Zuzu are o pălărie");
});

test("an answer matches without Romanian diacritics, and cedilla equals comma below", () => {
  same("casa", "casă");
  same("palarie", "pălărie");
  same("in", "în");
  same("caine", "câine");
  same("sapte tari", "șapte țări");
  same("şapte ţări", "șapte țări");
  same("ŞAPTE ŢĂRI", "ȘAPTE ȚĂRI");
  same("Şi", "și");
  differs("casă mare", "casă");
});

test("trailing punctuation and quotes are dropped; punctuation inside counts", () => {
  for (const mark of [
    ".",
    ",",
    "!",
    "?",
    ";",
    ":",
    "…",
    "'",
    '"',
    "”",
    "“",
    "„",
    "«",
    "»",
    "’",
    "‘",
    "׳",
    "״",
  ])
    same(`albastră${mark}`, "albastră");
  same("Zuzu are o pălărie!?”  ", "Zuzu are o pălărie.");
  same("albastră .", "albastră");
  differs("da sigur", "da, sigur");
  differs("ab", "a.b");
  assert.equal(normalizeAnswer("a.b"), "a.b");
  assert.equal(normalizeAnswer("Da, sigur."), "da, sigur");
  differs("Da!", "„Da!”");
});

test("Hebrew answers ignore niqqud and cantillation and keep their letters", () => {
  same("חָתוּל", "חתול");
  same("חָת֖וּל", "חתול");
  same("מה צבע האוטובוס", "מה צבע האוטובוס?");
  same("בית־ספר", "בית ספר");
  same("חָתוּל׃ כֶּלֶב", "חתול׃ כלב");
  same("חתול כלב׃", "חתול כלב");
  differs("חתול׃ כלב", "חתול כלב");
  differs("חתול ׀ כלב", "חתול כלב");
  differs("חתול׆כלב", "חתולכלב");
  assert.equal(normalizeAnswer("כובע כחול"), "כובע כחול");
  differs("כובע כחולמ", "כובע כחולם");
  differs("חתול", "כלב");
});

test("case variants that lower case leaves apart still match", () => {
  same("ΚΟΣ ΤΑΣ", "κοσ τασ");
  same("κος τας", "ΚΟΣ ΤΑΣ");
  same("ΒΑΣ", "βας");
  same("GROSS", "groß");
  same("GROẞ", "gross");
  differs("κοσ", "κοτ");
});

test("blank or punctuation-only text normalizes to nothing and is not an answer", () => {
  for (const blank of ["", "   ", "...", "?!", "„”", " … "]) {
    assert.equal(normalizeAnswer(blank), "", JSON.stringify(blank));
    assert.equal(
      homeworkAttemptInputSchema.safeParse({
        itemId: "hw:07:98b7f0a0a1",
        answer: blank,
      }).success,
      false,
      JSON.stringify(blank),
    );
  }
  assert.deepEqual(
    homeworkAttemptInputSchema.parse({
      itemId: "hw:07:98b7f0a0a1",
      answer: "  Zuzu.  ",
    }),
    { itemId: "hw:07:98b7f0a0a1", answer: "Zuzu." },
  );
  for (const refused of [
    { itemId: "hw:07:98b7f0a0a1", answer: "a".repeat(501) },
    { itemId: "07:98b7f0a0a1", answer: "Zuzu" },
    { itemId: "hw:07:98b7f0a0a1", answer: "Zuzu", extra: true },
  ])
    assert.equal(homeworkAttemptInputSchema.safeParse(refused).success, false);
});

test("the key file refuses empty, blank and duplicate keys, naming ids only", () => {
  const key = (answers: unknown, itemId = "hw:07:98b7f0a0a1") => ({
    itemId,
    answers,
  });
  assert.deepEqual(
    homeworkKeysFileSchema.parse({ keys: [key(["  albastră  "])] }),
    { keys: [key(["albastră"])] },
  );
  for (const keys of [
    [key([])],
    [key([""])],
    [key(["albastră", "  "])],
    [key(["?!"])],
    [key(["a".repeat(501)])],
    [key(Array.from({ length: 51 }, (_, at) => `Zuzu ${at}`))],
    [key(["albastră"], "hw:07:zz")],
    [{ ...key(["albastră"]), source: "book" }],
  ])
    assert.equal(
      homeworkKeysFileSchema.safeParse({ keys }).success,
      false,
      JSON.stringify(keys).slice(0, 80),
    );
  assert.equal(
    homeworkKeysFileSchema.safeParse({ keys: [], extra: [] }).success,
    false,
  );
  const twice = homeworkKeysFileSchema.safeParse({
    keys: [key(["Zuzu are o pisică secretă."]), key(["Altceva."])],
  });
  assert.deepEqual(
    twice.error?.issues.map((issue) => issue.path),
    [["keys", 1, "itemId"]],
  );
  assert.doesNotMatch(
    JSON.stringify(twice.error?.issues),
    /pisică secretă|Altceva/,
  );
});

test("an answer saved in the same millisecond is newer by its server order", () => {
  const saved = (ts: number, seq: number) => ({
    itemId: "hw:07:98b7f0a0a1",
    answer: "Zuzu",
    result: "unchecked" as const,
    ts,
    seq,
  });
  assert.equal(savedAfter(saved(1_000, 2), undefined), true);
  assert.equal(savedAfter(saved(1_000, 2), saved(1_000, 1)), true);
  assert.equal(savedAfter(saved(1_000, 1), saved(1_000, 2)), false);
  assert.equal(savedAfter(saved(1_000, 2), saved(1_000, 2)), false);
  assert.equal(savedAfter(saved(1_001, 1), saved(1_000, 9)), true);
  assert.equal(savedAfter(saved(999, 9), saved(1_000, 1)), false);
});

test("a fill answer needs one filled blank, and keeps its empty ones", () => {
  const parse = (answer: string) =>
    homeworkAttemptInputSchema.safeParse({
      itemId: "hw:07:98b7f0a0a1",
      answer,
    });
  for (const empty of [
    fillSeparator,
    `${fillSeparator}${fillSeparator}`,
    ` ${fillSeparator} . ${fillSeparator} `,
  ])
    assert.equal(parse(empty).success, false, JSON.stringify(empty));
  assert.equal(
    parse(`Zuzu${fillSeparator}`).data?.answer,
    `Zuzu${fillSeparator}`,
  );
  assert.equal(
    parse(`${fillSeparator}Zuzu`).data?.answer,
    `${fillSeparator}Zuzu`,
  );
  assert.equal(parse(`${fillSeparator}${"a".repeat(499)}`).success, true);
  assert.equal(parse(`${fillSeparator}${"a".repeat(500)}`).success, false);
});

test("a one-blank answer saved as the whole sentence is graded by its blank", () => {
  const bus = classifyHomeworkItem({
    body: "Zuzu ___ din autobuz.",
    style: "numbered",
  });
  assert.equal(
    gradeHomeworkAnswer(bus, "Zuzu coboară din autobuz.", ["coboară"]),
    "correct",
  );
  assert.equal(
    gradeHomeworkAnswer(bus, "Zuzu urcă în autobuz.", ["coboară"]),
    "wrong",
  );
});

test("a fill answer is graded as its blank values joined, or the filled sentence", () => {
  const two = classifyHomeworkItem({
    body: "Zuzu ___ la ___.",
    style: "numbered",
  });
  const answer = encodeFillAnswer(["Merge", "piata"]);
  for (const accepted of [
    "merge piață",
    "merge, piață",
    "merge / piață",
    "merge; piață",
    "Zuzu merge la piață!",
  ])
    assert.equal(
      gradeHomeworkAnswer(two, answer, [accepted]),
      "correct",
      accepted,
    );
  assert.equal(gradeHomeworkAnswer(two, answer, ["piață merge"]), "almost");
  assert.equal(
    gradeHomeworkAnswer(two, encodeFillAnswer(["merge", "piaa"]), [
      "Zuzu merge la piață.",
    ]),
    "almost",
  );
  assert.equal(
    gradeHomeworkAnswer(two, encodeFillAnswer(["zboară", "lună"]), [
      "Zuzu merge la piață.",
    ]),
    "wrong",
  );
  assert.equal(
    gradeHomeworkAnswer(two, "merge piață", ["merge piață"]),
    "correct",
  );
  assert.equal(
    gradeHomeworkAnswer(two, `merge${fillSeparator}la${fillSeparator}piață`, [
      "merge la piață",
    ]),
    "correct",
  );
});

test("a fill answer with an empty blank is always wrong", () => {
  const two = classifyHomeworkItem({
    body: "Zuzu ___ la ___.",
    style: "numbered",
  });
  for (const values of [
    ["", "piață"],
    ["merge", ""],
  ])
    for (const accepted of ["piață", "merge", "Zuzu merge la piață."])
      assert.equal(
        gradeHomeworkAnswer(two, encodeFillAnswer(values), [accepted]),
        "wrong",
        `${values.join("|")} vs ${accepted}`,
      );
});

test("a short blank in a long sentence is correct or wrong, never almost", () => {
  const one = classifyHomeworkItem({
    body: "Zuzu cumpără ___ pisică albastră de la piață.",
    style: "numbered",
  });
  const key = ["Zuzu cumpără o pisică albastră de la piață."];
  assert.equal(gradeHomeworkAnswer(one, "un", key), "wrong");
  assert.equal(gradeHomeworkAnswer(one, "O", key), "correct");
  const verb = classifyHomeworkItem({
    body: "Zuzu ___ o pisică albastră de la piață.",
    style: "numbered",
  });
  const sold = ["Zuzu cumpără o pisică albastră de la piață."];
  assert.equal(gradeHomeworkAnswer(verb, "cumpra", sold), "almost");
});

test("a change or free answer is graded as the whole text", () => {
  const change = classifyHomeworkItem({
    body: "Transformă la plural: Pisica are o pălărie.",
    style: "numbered",
  });
  assert.equal(change.kind, "change");
  const plural = ["Pisicile au pălării."];
  assert.equal(
    gradeHomeworkAnswer(change, "pisicile au palarii", plural),
    "correct",
  );
  assert.equal(
    gradeHomeworkAnswer(change, "Pisicile au palari", plural),
    "almost",
  );
  assert.equal(gradeHomeworkAnswer(change, "Pisicile", plural), "wrong");
  assert.equal(
    gradeHomeworkAnswer({ kind: "free" }, "Zuzu.", ["zuzu"]),
    "correct",
  );
});

test("a changed sentence that is still the given one is wrong, never almost", () => {
  const change = classifyHomeworkItem({
    body: "Rewrite in the plural: Pisica urcă în autobuz.",
    style: "numbered",
  });
  const key = ["Pisicile urcă în autobuz."];
  assert.equal(
    gradeHomeworkAnswer({ kind: "free" }, "Pisica urcă în autobuz.", key),
    "almost",
  );
  assert.equal(
    gradeHomeworkAnswer(change, "Pisica urcă în autobuz.", key),
    "wrong",
  );
  assert.equal(
    gradeHomeworkAnswer(change, "pisica urca in autobuz", key),
    "wrong",
  );
  assert.equal(
    gradeHomeworkAnswer(change, "Pisicile urca in autobus", key),
    "almost",
  );
});

test("a typed answer cannot hold the marked-correct marker; a stored one decodes without it", () => {
  const itemId = "hw:07:98b7f0a0a1";
  for (const answer of [
    `${markedCorrect}Zuzu merge.`,
    `Zuzu${markedCorrect} merge.`,
    `Zuzu merge.${markedCorrect}`,
  ]) {
    assert.equal(
      homeworkAttemptInputSchema.safeParse({ itemId, answer }).success,
      false,
      JSON.stringify(answer),
    );
    assert.equal(
      homeworkAttemptBatchInputSchema.safeParse({
        attempts: [{ itemId, answer }],
      }).success,
      false,
    );
  }
  assert.equal(
    homeworkAttemptInputSchema.safeParse({
      itemId,
      answer: `Zuzu${fillSeparator}merge`,
    }).success,
    true,
  );
  assert.deepEqual(decodeStoredAnswer(`${markedCorrect}Zuzu merge.`), {
    answer: "Zuzu merge.",
    marked: true,
  });
  assert.deepEqual(
    decodeStoredAnswer(`${markedCorrect}ia${fillSeparator}doarme`),
    { answer: `ia${fillSeparator}doarme`, marked: true },
  );
  assert.deepEqual(decodeStoredAnswer("Zuzu merge."), {
    answer: "Zuzu merge.",
    marked: false,
  });
  assert.deepEqual(homeworkMarkInputSchema.parse({ itemId }), { itemId });
  for (const refused of [
    {},
    { itemId: "07:98b7f0a0a1" },
    { itemId, answer: "Zuzu" },
  ])
    assert.equal(homeworkMarkInputSchema.safeParse(refused).success, false);
});

test("a batch holds 1 to 200 answers and names an item given twice", () => {
  const entry = (at: number) => ({
    itemId: `hw:07:${at.toString(16).padStart(10, "0")}`,
    answer: "Zuzu",
  });
  const batch = (count: number) => ({
    attempts: Array.from({ length: count }, (_, at) => entry(at)),
  });
  assert.equal(
    homeworkAttemptBatchInputSchema.safeParse(batch(1)).success,
    true,
  );
  assert.equal(
    homeworkAttemptBatchInputSchema.safeParse(batch(200)).success,
    true,
  );
  assert.equal(
    homeworkAttemptBatchInputSchema.safeParse(batch(0)).success,
    false,
  );
  assert.equal(
    homeworkAttemptBatchInputSchema.safeParse(batch(201)).success,
    false,
  );
  assert.equal(
    homeworkAttemptBatchInputSchema.safeParse({ ...batch(1), extra: true })
      .success,
    false,
  );
  assert.equal(
    homeworkAttemptBatchInputSchema.safeParse({
      attempts: [{ ...entry(0), answer: fillSeparator }],
    }).success,
    false,
  );
  const twice = homeworkAttemptBatchInputSchema.safeParse({
    attempts: [entry(1), entry(2), { ...entry(1), answer: "Altceva" }],
  });
  assert.deepEqual(
    twice.error?.issues.map((issue) => issue.path),
    [["attempts", 2, "itemId"]],
  );
});
