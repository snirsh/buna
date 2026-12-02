import assert from "node:assert/strict";
import test from "node:test";
import {
  answerCandidates,
  classifyHomeworkItem,
  decodeFillAnswer,
  displayAnswer,
  encodeFillAnswer,
  fillSentence,
  fillSeparator,
  initialAnswer,
  type HomeworkInputShape,
} from "./homework-input.ts";

const classify = (body: string, style = "plain", groupLabel?: string | null) =>
  classifyHomeworkItem({ body, style, groupLabel });
const kind = (body: string, style = "plain", groupLabel?: string | null) =>
  classify(body, style, groupLabel).kind;
const given = (body: string, style = "plain", groupLabel?: string | null) => {
  const shape = classify(body, style, groupLabel);
  return shape.kind === "change" ? shape.given : shape.kind;
};
const fill = (body: string): Extract<HomeworkInputShape, { kind: "fill" }> => {
  const shape = classify(body);
  assert.equal(shape.kind, "fill", body);
  if (shape.kind !== "fill") throw new Error("not fill");
  return shape;
};

test("a blank splits the body into text and a numbered blank", () => {
  assert.deepEqual(classify("Zuzu ___ la piață.", "numbered"), {
    kind: "fill",
    parts: [{ text: "Zuzu " }, { blank: 0 }, { text: " la piață." }],
    blankCount: 1,
  });
});

test("every kind of blank is found, numbered left to right", () => {
  assert.deepEqual(
    fill("Zuzu ( ) o pălărie, [...] un autobuz și cas__ … mere ---"),
    {
      kind: "fill",
      parts: [
        { text: "Zuzu " },
        { blank: 0 },
        { text: " o pălărie, " },
        { blank: 1 },
        { text: " un autobuz și cas" },
        { blank: 2 },
        { text: " " },
        { blank: 3 },
        { text: " mere " },
        { blank: 4 },
      ],
      blankCount: 5,
    },
  );
});

test("an empty bracket pair is one blank, whatever fills it", () => {
  for (const gap of ["( )", "()", "(...)", "(…)", "(__)", "[ ]", "[]", "[...]"])
    assert.deepEqual(fill(`Zuzu ${gap} la piață.`).parts, [
      { text: "Zuzu " },
      { blank: 0 },
      { text: " la piață." },
    ]);
});

test("underscores and dashes may touch a word; dashes may end the body", () => {
  assert.deepEqual(fill("Zuzu are o pălări__ albastră.").parts, [
    { text: "Zuzu are o pălări" },
    { blank: 0 },
    { text: " albastră." },
  ]);
  for (const dash of ["---", "‐‐‐", "‑‑‑", "‒‒‒", "–––", "———", "―――"])
    assert.deepEqual(fill(`Zuzu merge la pia${dash}`).parts, [
      { text: "Zuzu merge la pia" },
      { blank: 0 },
    ]);
});

test("a dash run is a gap unless it opens a line before a space", () => {
  assert.deepEqual(fill("Zuzu ––– la piață.").parts, [
    { text: "Zuzu " },
    { blank: 0 },
    { text: " la piață." },
  ]);
  assert.deepEqual(fill("--- Zuzu merge la ---.").parts, [
    { text: "--- Zuzu merge la " },
    { blank: 0 },
    { text: "." },
  ]);
  assert.equal(fill("---merge Zuzu la piață.").blankCount, 1);
});

test("an ellipsis apart from the word before it is a gap", () => {
  assert.equal(fill("Zuzu … la piață.").blankCount, 1);
  assert.equal(fill("Zuzu ..... la piață.").blankCount, 1);
  assert.equal(fill("… merge la piață.").blankCount, 1);
  assert.equal(fill("Zuzu cumpără ...").blankCount, 1);
  assert.equal(fill("Zuzu cumpără ..., apoi pleacă.").blankCount, 1);
  assert.deepEqual(fill("„…” a spus Zuzu.").parts, [
    { text: "„" },
    { blank: 0 },
    { text: "” a spus Zuzu." },
  ]);
});

test("dots after a word, short dashes, list markers and worded parentheses are not blanks", () => {
  for (const body of [
    "Zuzu merge... la piață.",
    "Zuzu merge la piață...",
    "Zuzu merge.... la piață.",
    "Zuzu…",
    "...merge Zuzu.",
    "Bine-ai venit, Zuzu.",
    "Zuzu -- pisica.",
    "Zuzu — pisica albastră.",
    "Zuzu – pisica albastră.",
    "- Zuzu merge la piață.",
    "--- Zuzu merge la piață.",
    "——— Zuzu merge la piață.",
    "Zuzu:\n  ––– merge la piață.",
    "1. Zuzu merge la piață.",
    "a) Zuzu merge la piață.",
    "Zuzu (a merge) la piață.",
    "Zuzu [pălărie] la piață.",
    "Zuzu _ merge.",
  ])
    assert.equal(kind(body), "free", body);
});

test("blanks with no words around them, or more than 20, are free", () => {
  assert.equal(kind("______"), "free");
  assert.equal(kind("___ ___"), "free");
  assert.equal(kind("( ) [ ] ..."), "free");
  assert.equal(kind("1. ___ 2. ___"), "free");
  const blanks = (count: number) =>
    Array.from({ length: count }, (_, at) => `Zuzu${at} ___`).join(" ");
  assert.equal(fill(blanks(20)).blankCount, 20);
  assert.equal(kind(blanks(21)), "free");
});

test("Hebrew and table rows fill like any other body", () => {
  assert.deepEqual(fill("זוזו ___ לשוק עם ___.").parts, [
    { text: "זוזו " },
    { blank: 0 },
    { text: " לשוק עם " },
    { blank: 1 },
    { text: "." },
  ]);
  assert.deepEqual(classify("pălărie · ___ · albastră", "table"), {
    kind: "fill",
    parts: [{ text: "pălărie · " }, { blank: 0 }, { text: " · albastră" }],
    blankCount: 1,
  });
});

test("blanks win over a rewrite instruction", () => {
  assert.equal(kind("Transformă la plural: Pisica ___ o pălărie."), "fill");
});

test("an instruction and a colon hand over the sentence after it", () => {
  assert.equal(
    given("Transformă la plural: Pisica are o pălărie."),
    "Pisica are o pălărie.",
  );
  assert.equal(
    given("Rescrieți la trecut: „Zuzu merge la piață.”"),
    "Zuzu merge la piață.",
  );
  assert.equal(
    given("Schimbați în negativ: «Zuzu are o pălărie»."),
    "Zuzu are o pălărie.",
  );
  assert.equal(
    given("TRANSFORMATI la plural: Autobuzul este albastru."),
    "Autobuzul este albastru.",
  );
  assert.equal(
    given("Corectează greșelile: Zuzu au o pălărie."),
    "Zuzu au o pălărie.",
  );
  assert.equal(
    given("Rewrite in the past: Zuzu takes the bus."),
    "Zuzu takes the bus.",
  );
  assert.equal(
    given("Schimbă la plural: Zuzu spune: «Bună!»"),
    "Zuzu spune: «Bună!»",
  );
});

test("a Hebrew instruction hands over a Romanian or Hebrew sentence", () => {
  assert.equal(
    given("שַׁנּוּ לְרַבִּים: Pisica are o pălărie."),
    "Pisica are o pălărie.",
  );
  assert.equal(given("שנה לעבר: Zuzu merge la piață."), "Zuzu merge la piață.");
  assert.equal(given("הפכו לשאלה: זוזו נוסע באוטובוס."), "זוזו נוסע באוטובוס.");
  assert.equal(
    given("כתבו מחדש בלשון נקבה: „Pisicul are o pălărie.”"),
    "Pisicul are o pălărie.",
  );
  assert.equal(given("תקנו: Zuzu au o pălărie."), "Zuzu au o pălărie.");
  assert.equal(
    given("העבירו לעתיד: Zuzu merge la piață."),
    "Zuzu merge la piață.",
  );
});

test("an instruction with a quoted sentence hands over the quote", () => {
  assert.equal(
    given("Schimbă la negativ „Zuzu are o pălărie.”"),
    "Zuzu are o pălărie.",
  );
  assert.equal(
    given("הפכי לשאלה «Zuzu merge la piață» בבקשה"),
    "Zuzu merge la piață",
  );
  assert.equal(given('Change "Zuzu has a hat." to plural'), "Zuzu has a hat.");
});

test("an instruction line hands over the lines below it", () => {
  assert.equal(
    given("Rescrie la plural\nPisica are o pălărie albastră."),
    "Pisica are o pălărie albastră.",
  );
  assert.equal(
    given("שנו לרבים\r\nZuzu are un autobuz."),
    "Zuzu are un autobuz.",
  );
});

test("an arrow with nothing or only a hint after it hands over its left side", () => {
  assert.equal(given("Pisica are o pălărie →"), "Pisica are o pălărie");
  assert.equal(given("Zuzu merge la piață. => plural"), "Zuzu merge la piață.");
  assert.equal(
    given("Zuzu merge la piață ⇒ (la trecut)"),
    "Zuzu merge la piață",
  );
  assert.equal(
    given("La plural: Pisica are o pălărie. ->"),
    "Pisica are o pălărie.",
  );
  assert.equal(given("Schimbă: Zuzu are o pălărie →"), "Zuzu are o pălărie");
  assert.equal(given("זוזו נוסע באוטובוס → עבר"), "זוזו נוסע באוטובוס");
  assert.equal(given("Zuzu spune: bună →"), "Zuzu spune: bună");
});

test("an arrow followed by more than a hint is not a change", () => {
  assert.equal(kind("pisică → חתול"), "free");
  assert.equal(kind("Pisica are o pălărie → Pisicile au pălării."), "free");
  assert.equal(kind("Pisica → Pisicile (plural)"), "free");
  assert.equal(kind("Zuzu → piață → autobuz"), "free");
});

test("a trailing hint in parentheses marks the sentence to change", () => {
  assert.equal(
    given("Pisica are o pălărie (plural)."),
    "Pisica are o pălărie.",
  );
  assert.equal(
    given("Pisica are o pălărie. (la trecut)"),
    "Pisica are o pălărie.",
  );
  assert.equal(given("Zuzu merge la piață (ברבים)"), "Zuzu merge la piață");
  assert.equal(given("Zuzu are o pălărie (negativă)!"), "Zuzu are o pălărie!");
  assert.equal(
    given("Transformă: Pisica are o pălărie (plural)."),
    "Pisica are o pălărie.",
  );
  assert.equal(kind("Zuzu are o pălărie (a lui)."), "free");
  assert.equal(kind("Zuzu cumpără mere (fructe de toamnă bune)."), "free");
  assert.equal(kind("(plural)"), "free");
});

test("a group label with a rewrite instruction or a hint makes a plain sentence a change", () => {
  const body = "Pisica are o pălărie.";
  assert.equal(given(body, "numbered", "Transformă la plural"), body);
  assert.equal(given(body, "numbered", "Propoziții (la negativ):"), body);
  assert.equal(given(body, "numbered", "שנו לעבר"), body);
  assert.equal(
    given("Pisica are o pălărie (plural).", "numbered", "Rescrie"),
    "Pisica are o pălărie.",
  );
  assert.equal(kind(body, "numbered", "Pălăriile albastre"), "free");
  assert.equal(kind(body, "numbered", null), "free");
  assert.equal(
    kind("Zuzu spune: bună.", "numbered", "Rescrie la plural"),
    "free",
  );
  assert.equal(
    kind("Pisica are\no pălărie.", "numbered", "Rescrie la plural"),
    "free",
  );
});

test("a numbered exercise label whose topic is a hint makes a plain sentence a change", () => {
  const ro = "Pisica are o pălărie.";
  const he = "זוזו קונה כובע כחול.";
  const en = "Zuzu has a blue hat.";
  assert.equal(given(he, "numbered", "תרגיל 4 – שלילה"), he);
  assert.equal(given("כובע", "numbered", "תרגיל 2 - צורות עבר"), "כובע");
  assert.equal(given(he, "numbered", "תרגיל 7: ברבים"), he);
  assert.equal(given(ro, "numbered", "Exercițiul 4 – Negația"), ro);
  assert.equal(given(ro, "numbered", "Exercițiu 3: La trecut"), ro);
  assert.equal(given(ro, "numbered", "Exercițiul 5b – Pluralul"), ro);
  assert.equal(given(en, "numbered", "Exercise 4 – Past forms"), en);
  assert.equal(given(en, "numbered", "Exercise B: plural"), en);
  assert.equal(given(en, "numbered", "Negative"), en);
});

test("a numbered exercise label with one tense to another makes a plain sentence a change", () => {
  assert.equal(
    given("זוזו נוסע באוטובוס.", "numbered", "תרגיל 6 – הווה → עבר"),
    "זוזו נוסע באוטובוס.",
  );
  assert.equal(
    given(
      "Zuzu merge la piață.",
      "numbered",
      "Exercițiul 2 – prezent → viitor",
    ),
    "Zuzu merge la piață.",
  );
  assert.equal(
    given(
      "Zuzu takes the bus (tomorrow).",
      "numbered",
      "Exercise 9: present -> future",
    ),
    "Zuzu takes the bus (tomorrow).",
  );
  assert.equal(
    given(
      "Zuzu merge la piață (ieri).",
      "numbered",
      "Exercițiul 8 – Prezent → trecut",
    ),
    "Zuzu merge la piață (ieri).",
  );
  assert.equal(
    given(
      "Zuzu merge la piață (la trecut).",
      "numbered",
      "Exercițiul 8 – Prezent → trecut",
    ),
    "Zuzu merge la piață.",
  );
  assert.equal(
    kind("Zuzu merge la piață.", "numbered", "Exercițiul 2 – pisică → pisici"),
    "free",
  );
});

test("a numbered exercise label asking to add or arrange makes the body a change", () => {
  assert.equal(
    given("כובע כחול", "numbered", "תרגיל 3 – הוסיפו ה' הידיעה"),
    "כובע כחול",
  );
  assert.equal(
    given("pisică", "numbered", "Exercițiul 3 – Adăugați articolul hotărât"),
    "pisică",
  );
  assert.equal(
    given("cat", "numbered", "Exercise 3 – Add the definite article"),
    "cat",
  );
  assert.equal(
    given("כובע / זוזו / קונה / כחול", "numbered", "תרגיל 5 – סדרו את המילים"),
    "כובע / זוזו / קונה / כחול",
  );
  assert.equal(
    given(
      "pălărie / Zuzu / o / are",
      "numbered",
      "Exercițiul 5: Ordonați cuvintele",
    ),
    "pălărie / Zuzu / o / are",
  );
  assert.equal(
    given("hat / Zuzu / a / has", "numbered", "Exercise 5 – Put in order"),
    "hat / Zuzu / a / has",
  );
  assert.equal(
    given("hat / Zuzu / a / has", "numbered", "Exercise 5 – Arrange the words"),
    "hat / Zuzu / a / has",
  );
  assert.equal(kind("cat", "numbered", "Exercise 3 – Add"), "free");
});

test("a numbered exercise label for writing, translating, reading or finding stays free", () => {
  const body = "Zuzu are o pălărie albastră.";
  for (const label of [
    "Exercițiul 1 – Scriere",
    "Exercițiul 1 – Traducere la trecut",
    "Exercițiul 1 – Înțelegerea textului",
    "Exercițiul 1 – Întrebări și răspunsuri",
    "Exercițiul 1 – Vocabular",
    "Exercițiul 1 – Găsiți pluralul",
    "תרגיל 1 – כתיבה",
    "תרגיל 1 – תרגום",
    "תרגיל 1 – הבנת הנקרא",
    "תרגיל 1 – שאלות פתוחות",
    "תרגיל 1 – שאלות ותשובות",
    "תרגיל 1 – אוצר מילים",
    "תרגיל 1 – התאמה",
    "תרגיל 1 – מצאו את העבר",
    "תרגיל 1 – מה בעבר?",
    "Exercise 1 – Writing",
    "Exercise 1 – Translate to the past",
    "Exercise 1 – Reading comprehension",
    "Exercise 1 – Open questions",
    "Exercise 1 – Questions and answers",
    "Exercise 1 – Word list",
    "Exercise 1 – Match the plural",
    "Exercise 1 – Find the plural",
    "Exercise 1 – What is plural?",
    "Exercise 4",
    "תרגיל 4 –",
  ])
    assert.equal(kind(body, "numbered", label), "free", label);
});

test("a topic of expressions or phrases asks for an answer, with a hint or without", () => {
  const body = "Zuzu merge acasă.";
  for (const label of [
    "ביטויי זמן עבר",
    "ביטויי זמן (עבר)",
    "תרגיל 2 – הביטויים (בעבר)",
    "time expressions (of the past)",
    "Exercise 6 – Phrases (plural)",
    "Exercițiul 6 – Expresii de timp (trecut)",
  ])
    assert.equal(kind(body, "numbered", label), "free", label);
});

test("a hint of up to three words, with no word that asks for an answer, still makes a change", () => {
  const body = "Zuzu merge acasă.";
  for (const label of [
    "la forma negativă",
    "la timpul trecut",
    "Exercițiul 3 – la trecut",
    "צורות עבר",
    "שלילה",
    "past forms",
    "Propoziții (întrebări)",
  ])
    assert.equal(given(body, "numbered", label), body, label);
});

test("סדר alone is the noun order; as a verb it takes an object", () => {
  const body = "Zuzu merge acasă.";
  assert.equal(kind(body, "numbered", "סדר היום"), "free");
  assert.equal(kind(body, "numbered", "תרגיל 2 – סדר היום"), "free");
  assert.equal(given(body, "numbered", "סדר את המשפט"), body);
  assert.equal(given(body, "numbered", "סדרי את המילים"), body);
  assert.equal(given(body, "numbered", "סדרו לפי הסדר"), body);
  assert.equal(
    given("סדר את המילים: כובע / זוזו / קונה"),
    "כובע / זוזו / קונה",
  );
  assert.equal(kind("סדר היום: Zuzu merge acasă."), "free");
});

test("a group label that orders the dialogue leaves each line free, but one item that orders a dialogue is a change", () => {
  const line = "Bună, Pisica! Unde mergi?";
  for (const label of [
    "סדרו את הדיאלוג",
    "תרגיל 4 – סדרו את השיחה",
    "Exercițiul 4 – Ordonați dialogul",
    "Arrange the dialogue",
    "Reorder the conversation",
    "Put the dialogue in order",
    "Arrange the dialogue (past)",
    "Arrange dialogue past",
    "Ordonați dialogul (la trecut)",
    "סדרו את הדיאלוג (עבר)",
  ])
    assert.equal(kind(line, "numbered", label), "free", label);
  assert.equal(given(line, "numbered", "Arrange the words"), line);
  assert.equal(given(line, "numbered", "סדרו את המילים"), line);
  assert.equal(
    given("Ordonați dialogul: Pa! / Bună! / Ce faci?"),
    "Pa! / Bună! / Ce faci?",
  );
});

test("a numbered exercise label never changes a body with a colon or a line break, or a table row", () => {
  const label = "Exercițiul 4 – Negația";
  assert.equal(kind("Zuzu spune: bună.", "numbered", label), "free");
  assert.equal(kind("Pisica are\no pălărie.", "numbered", label), "free");
  assert.equal(kind("pisică · pălărie", "table", label), "free");
  assert.equal(classify("Zuzu ___ o pălărie.", "numbered", label).kind, "fill");
});

test("verbs that often mean something else need a hint word", () => {
  assert.equal(kind("Pune pălăria pe masă și spune: «Bună!»"), "free");
  assert.equal(kind("Make sentences with these words: hat, bus"), "free");
  assert.equal(kind("Turn to the next page: Zuzu waits."), "free");
  assert.equal(kind("Treceți pe la piață: Zuzu are mere."), "free");
  assert.equal(
    given("Puneți la trecut: Zuzu merge la piață."),
    "Zuzu merge la piață.",
  );
  assert.equal(given("Make negative: Zuzu has a hat."), "Zuzu has a hat.");
  assert.equal(
    given("Treceți la plural: Pisica are o pălărie."),
    "Pisica are o pălărie.",
  );
  assert.equal(
    given("Turn into questions: Zuzu takes the bus."),
    "Zuzu takes the bus.",
  );
});

test("other instructions, word lists and true-or-false items stay free", () => {
  for (const body of [
    "Scrie trei propoziții despre pălăria albastră a lui Zuzu.",
    "Traduceți: Zuzu are o pălărie.",
    "תרגמו לרומנית: החתול זוזו קונה כובע כחול.",
    "כתבו שלוש שאלות לזוזו על האוטובוס הכחול.",
    "Repetă culorile cu Zuzu: albastru, roșu, verde.",
    "Correct or incorrect: Zuzu has a blue hat.",
    "Corect sau greșit: Zuzu are o pălărie.",
    "Transformă propozițiile de mai sus la plural.",
    "Schimbătorul de pălării: Zuzu.",
    "Pisica are o pălărie.",
  ])
    assert.equal(kind(body), "free", body);
});

test("a table row is never a change, and a given needs a letter", () => {
  assert.equal(kind("Transformă la plural: pisică · pălărie", "table"), "free");
  assert.equal(kind("pisică · pălărie (plural)", "table"), "free");
  assert.equal(kind("Transformă la plural: 12 + 3 = 15"), "free");
  assert.equal(kind("Schimbă la plural: «»"), "free");
});

test("blank values survive an encode and decode, separators and line breaks as spaces", () => {
  const encoded = encodeFillAnswer([
    " merge ",
    `pia${fillSeparator}ță`,
    "la\npiață",
    "",
  ]);
  assert.equal(encoded.split(fillSeparator).length, 4);
  const four = fill("Zuzu ___ la ___, ___ și ___.");
  assert.deepEqual(decodeFillAnswer(four, encoded), [
    "merge",
    "pia ță",
    "la piață",
    "",
  ]);
  assert.deepEqual(
    decodeFillAnswer(fill("Zuzu ___ și ___."), encodeFillAnswer(["", ""])),
    ["", ""],
  );
  assert.deepEqual(
    decodeFillAnswer(fill("___ merge la piață."), encodeFillAnswer(["זוזו"])),
    ["זוזו"],
  );
  assert.equal(
    decodeFillAnswer(fill("Zuzu ___ la ___ cu ___."), encoded),
    null,
  );
});

test("a plain answer is the value of a one-blank item and no value of a two-blank item", () => {
  assert.deepEqual(decodeFillAnswer(fill("Zuzu ___ la piață."), "merge"), [
    "merge",
  ]);
  assert.equal(
    decodeFillAnswer(fill("Zuzu ___ la ___."), "merge la piață"),
    null,
  );
});

test("a one-blank answer saved as the whole sentence shows the sentence once", () => {
  const bus = fill("Zuzu ___ din autobuz.");
  for (const [legacy, shown] of [
    ["Zuzu coboară din autobuz.", "Zuzu coboară din autobuz."],
    ["  zuzu   coboara din autobuz", "Zuzu coboara din autobuz."],
    ["ZUZU coboară repede din autobuz!", "Zuzu coboară repede din autobuz."],
  ])
    assert.equal(displayAnswer(bus, legacy), shown, legacy);
  assert.equal(
    displayAnswer(fill("זוזו ___ באוטובוס."), "זוזו נוסע באוטובוס."),
    "זוזו נוסע באוטובוס.",
  );
  assert.equal(
    displayAnswer(
      fill("___ coboară din autobuz."),
      "Zuzu coboară din autobuz.",
    ),
    "Zuzu coboară din autobuz.",
  );
  assert.equal(displayAnswer(bus, "coboară"), "Zuzu coboară din autobuz.");
  assert.equal(displayAnswer(fill("Zuzu ___."), "Zuzuel"), "Zuzu Zuzuel.");
});

test("the filled sentence puts each value in its blank and keeps empty ones", () => {
  const { parts } = fill("Zuzu   ___\n la ___ cu autobuzul.");
  assert.equal(
    fillSentence(parts, ["merge", "piață"]),
    "Zuzu merge la piață cu autobuzul.",
  );
  assert.equal(
    fillSentence(parts, ["", " piață "]),
    "Zuzu ___ la piață cu autobuzul.",
  );
  assert.equal(
    fillSentence(parts, ["merge"]),
    "Zuzu merge la ___ cu autobuzul.",
  );
  assert.equal(
    fillSentence(fill("Zuzu are o pălări__.").parts, ["e"]),
    "Zuzu are o pălărie.",
  );
});

test("an answer is shown as a person reads it", () => {
  const two = fill("Zuzu ___ la ___.");
  const one = fill("Zuzu ___ la piață.");
  assert.equal(
    displayAnswer(two, encodeFillAnswer(["merge", "piață"])),
    "Zuzu merge la piață.",
  );
  assert.equal(displayAnswer(one, "merge"), "Zuzu merge la piață.");
  assert.equal(displayAnswer(two, "merge la piață"), "merge la piață");
  assert.equal(
    displayAnswer(two, encodeFillAnswer(["a", "b", "c"])),
    "a / b / c",
  );
  assert.equal(
    displayAnswer(
      { kind: "change", given: "Pisica are o pălărie." },
      "Pisicile au pălării.",
    ),
    "Pisicile au pălării.",
  );
  assert.equal(displayAnswer({ kind: "free" }, "Zuzu."), "Zuzu.");
});

test("a fill answer is checked as joined values and as the filled sentence", () => {
  const two = fill("Zuzu ___ la ___.");
  const sorted = (values: string[]) => [...values].sort();
  assert.deepEqual(
    sorted(answerCandidates(two, encodeFillAnswer(["merge", "piață"]))),
    sorted([
      "merge piață",
      "merge, piață",
      "merge / piață",
      "Zuzu merge la piață.",
    ]),
  );
  assert.deepEqual(
    sorted(answerCandidates(fill("Zuzu ___ la piață."), "merge")),
    sorted(["merge", "Zuzu merge la piață."]),
  );
  assert.deepEqual(
    answerCandidates(two, `merge${fillSeparator}la${fillSeparator}piață`),
    ["merge la piață"],
  );
  assert.deepEqual(answerCandidates(two, "merge la piață"), ["merge la piață"]);
  assert.deepEqual(
    answerCandidates({ kind: "change", given: "Pisica." }, "Pisicile."),
    ["Pisicile."],
  );
  assert.deepEqual(answerCandidates({ kind: "free" }, "Zuzu."), ["Zuzu."]);
});

test("a fill answer with an empty value has no reading, whatever its count of values", () => {
  const two = fill("Zuzu ___ acasă ___.");
  assert.deepEqual(
    answerCandidates(two, encodeFillAnswer(["merge", "", ""])),
    [],
  );
  assert.deepEqual(
    answerCandidates(two, encodeFillAnswer(["merge", "azi", " "])),
    [],
  );
  assert.deepEqual(
    answerCandidates(fill("Zuzu ___ acasă."), `merge${fillSeparator}`),
    [],
  );
  assert.deepEqual(
    answerCandidates(two, encodeFillAnswer(["merge", "azi", "seara"])),
    ["merge azi seara"],
  );
  assert.deepEqual(answerCandidates(two, "merge azi"), ["merge azi"]);
});

test("a person starts from nothing, the given sentence, or empty blanks", () => {
  assert.equal(initialAnswer({ kind: "free" }), "");
  assert.equal(
    initialAnswer({ kind: "change", given: "Pisica are o pălărie." }),
    "Pisica are o pălărie.",
  );
  const three = fill("Zuzu ___ la ___ cu ___.");
  assert.deepEqual(decodeFillAnswer(three, initialAnswer(three)), ["", "", ""]);
  const one = fill("Zuzu ___.");
  assert.deepEqual(decodeFillAnswer(one, initialAnswer(one)), [""]);
});
