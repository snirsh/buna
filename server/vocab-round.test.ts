import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { stateSchema, type Word } from "../src/model.ts";
import type { PracticeAliases } from "../src/practice.ts";
import {
  vocabRoundSchema,
  type VocabCard,
  type VocabRound,
} from "../src/vocab-drills.ts";
import { createApplication, type Config } from "./index.ts";
import { buildVocabRound } from "./vocab-round.ts";

const wordSchema = stateSchema.shape.words.element;

/** A synthetic word. Its id is "w-" and its Romanian. */
function word(
  romanian: string,
  meaning: string,
  extra: {
    section?: string;
    english?: string;
    he?: string[];
    en?: string[];
    id?: string;
  } = {},
): Word {
  return wordSchema.parse({
    id: extra.id ?? `w-${romanian}`,
    romanian,
    meaning,
    english: extra.english ?? "",
    example: "",
    source: "self",
    reviewedByTeacher: false,
    stage: "new",
    due: "2026-11-30",
    successes: 0,
    section: extra.section ?? null,
    alsoAccepted: { he: extra.he ?? [], en: extra.en ?? [] },
  });
}

/** A small deterministic generator, so a failing seed can be replayed. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function rounds(words: Word[], aliases: PracticeAliases = {}, count = 120) {
  return Array.from({ length: count }, (_, seed) =>
    buildVocabRound(words, aliases, seeded(seed + 1)),
  );
}

/** Every word a card shows, prompt or option. */
const idsOn = (card: VocabCard) =>
  card.kind === "choice"
    ? card.options.map(({ id }) => id)
    : card.hebrew.map(({ id }) => id);
const prompts = (round: VocabRound) =>
  round.cards.flatMap((card) =>
    card.kind === "choice" ? [card.wordId] : card.hebrew.map(({ id }) => id),
  );
/** Whether `a` and `b` are ever each other's distractor or share a match. */
const paired = (list: VocabRound[], a: string, b: string) =>
  list.some((round) =>
    round.cards.some((card) =>
      card.kind === "match"
        ? idsOn(card).includes(a) && idsOn(card).includes(b)
        : (card.wordId === a || card.wordId === b) &&
          idsOn(card).includes(a) &&
          idsOn(card).includes(b),
    ),
  );
const shown = (list: VocabRound[]) =>
  new Set(list.flatMap((round) => round.cards.flatMap(idsOn)));

const hebrew = [
  "פלורט",
  "גמזוז",
  "קרשוף",
  "דלמון",
  "זבנוק",
  "טרפיל",
  "שמגל",
  "בלוזר",
  "נקפור",
  "חרדום",
  "צלבוט",
  "יגרוף",
  "עזלון",
  "פסטוק",
  "רגמיל",
  "קלפוז",
];
const romanian = [
  "zalvă",
  "brendu",
  "mircó",
  "plenk",
  "drusca",
  "vintor",
  "felmă",
  "cuzmet",
  "lăpor",
  "trinzu",
  "golbu",
  "tiblo",
  "mardec",
  "crevin",
  "rusfen",
  "pondal",
];
/** `count` clean, unrelated words. */
const clean = (count: number, section?: string) =>
  romanian
    .slice(0, count)
    .map((text, index) => word(text, hebrew[index]!, { section }));

test("the pool keeps one-word entries with a Hebrew meaning, verbs with a leading a included", () => {
  const kept = [
    word("zalvă", "פלורט"),
    word("brendu", "גמזוז"),
    word("a toflí", "קרשוף"),
    word("trinzu", "דלמון"),
  ];
  const dropped = [
    word("plenk", "glorp"),
    word("vintor drusca", "זבנוק"),
    word("felmă, cuzmet", "טרפיל"),
    word("lăpor (pl)", "שמגל"),
    word("a garni bine", "בלוזר"),
    word("golbu/tiblo", "נקפור"),
  ];
  const list = rounds([...kept, ...dropped]);
  assert.ok(list.every((round) => round.eligible === 4));
  assert.deepEqual(
    [...shown(list)].sort(),
    kept.map(({ id }) => id).sort(),
  );
});

test("a verb with a leading a takes verbs as its distractors", () => {
  const verbs = ["a toflí", "a garni", "a strobi", "a pelzi"].map((text, index) =>
    word(text, hebrew[index]!),
  );
  const nouns = romanian
    .slice(4, 9)
    .map((text, index) => word(text, hebrew[index + 4]!));
  const verbIds = new Set<string>(verbs.map(({ id }) => id));
  let checked = 0;
  for (const round of rounds([...verbs, ...nouns]))
    for (const card of round.cards) {
      if (card.kind !== "choice") continue;
      checked++;
      const verb = verbIds.has(card.wordId);
      assert.ok(
        card.options.every(({ id }) => verbIds.has(id) === verb),
        `${card.wordId} has options of its own shape`,
      );
    }
  assert.ok(checked > 0);
});

test("every word sharing a spelling is left out", () => {
  const list = rounds([
    ...clean(4),
    word("golbu", "צלבוט", { id: "w-golbu-1" }),
    word("Golbu ", "יגרוף", { id: "w-golbu-2" }),
  ]);
  assert.ok(list.every((round) => round.eligible === 4));
  assert.equal(shown(list).has("w-golbu-1"), false);
  assert.equal(shown(list).has("w-golbu-2"), false);
});

test("a definite form and its base are both left out", () => {
  const pairs = [
    ["mardecă", "mardeca"],
    ["rusfene", "rusfenea"],
    ["tiblie", "tiblia"],
    ["crevin", "crevina"],
  ];
  const list = rounds([
    ...clean(4),
    ...pairs.flat().map((text, index) => word(text, hebrew[index + 4]!)),
  ]);
  assert.ok(list.every((round) => round.eligible === 4));
  for (const text of pairs.flat())
    assert.equal(shown(list).has(`w-${text}`), false, text);
});

test("the halves of a slash entry, and a slash pair in both orders, are left out", () => {
  const list = rounds([
    ...clean(4),
    word("zumpo / zumpa", "צלבוט"),
    word("zumpo", "יגרוף"),
    word("zumpa", "עזלון"),
    word("a pelzi / a strobi", "פסטוק"),
    word("a pelzi", "רגמיל"),
    word("lirvu / dască", "קלפוז"),
    word("dască / lirvu", "נקפור"),
  ]);
  assert.ok(list.every((round) => round.eligible === 4));
  for (const id of ["w-zumpo", "w-zumpa", "w-a pelzi", "w-lirvu / dască"])
    assert.equal(shown(list).has(id), false, id);
});

test("words that share an accepted answer are never each other's distractor or match partner", () => {
  const target = word("zalvă", "פלורט", {
    english: "zorbit",
    he: ["גמזוז"],
    en: ["fleem"],
  });
  const conflicting = [
    word("brendu", "פלורט"),
    word("trinzu", "דלמון", { english: "zorbit" }),
    word("plenk", "גמזוז"),
    word("vintor", "זבנוק", { en: ["fleem"] }),
    word("felmă", "קרשוף"),
  ];
  const neutral = [
    word("drusca", "טרפיל"),
    word("cuzmet", "שמגל"),
    word("lăpor", "בלוזר"),
    word("mircó", "נקפור"),
  ];
  const aliases: PracticeAliases = {
    [target.id]: { romanian: "zalvă", meaning: "פלורט", answers: ["קרשוף"] },
  };
  const list = rounds([target, ...conflicting, ...neutral], aliases);
  for (const other of conflicting)
    assert.equal(paired(list, target.id, other.id), false, other.romanian);
  for (const other of neutral)
    assert.ok(paired(list, target.id, other.id), other.romanian);
});

test("a private alias saved for an older spelling or meaning is ignored", () => {
  const base = clean(6);
  const aliasFor = (romanian: string, meaning: string): PracticeAliases => ({
    "w-zalvă": { romanian, meaning, answers: ["גמזוז"] },
  });
  assert.equal(
    paired(rounds(base, aliasFor("zalvă", "פלורט")), "w-zalvă", "w-brendu"),
    false,
  );
  assert.ok(
    paired(rounds(base, aliasFor("zalvo", "פלורט")), "w-zalvă", "w-brendu"),
  );
  assert.ok(
    paired(rounds(base, aliasFor("zalvă", "פלורטים")), "w-zalvă", "w-brendu"),
  );
});

test("distractors and match partners come from the prompt's own section first", () => {
  const words = [...clean(5, "Kelvo"), ...clean(10).slice(5).map((w) => ({ ...w, section: "Darnu" }))];
  const section = new Map<string, string | null>(words.map(({ id, section }) => [id, section]));
  for (const round of rounds(words)) {
    const [first] = round.cards.filter((card) => card.kind === "match");
    assert.ok(first);
    assert.equal(new Set(idsOn(first).map((id) => section.get(id))).size, 1);
    for (const card of round.cards)
      if (card.kind === "choice")
        assert.ok(
          card.options.every(({ id }) => section.get(id) === section.get(card.wordId)),
        );
  }
});

test("a target without three safe distractors is skipped", () => {
  const [a, b, c, d] = clean(4);
  const conflicting = { ...b!, meaning: a!.meaning };
  for (const round of rounds([a!, conflicting, c!, d!])) {
    assert.equal(round.eligible, 4);
    assert.ok(round.cards.every((card) => card.kind === "choice"));
    assert.deepEqual(prompts(round).sort(), [c!.id, d!.id].sort());
  }
});

test("an English-only word is a prompt in English, and a Hebrew meaning wins when a word has both", () => {
  const english = [
    word("zalvă", "zorbit", { english: "zorbit" }),
    word("brendu", "fleem", { english: "to fleem" }),
  ];
  const both = [
    word("trinzu", "דלמון", { english: "a quandle" }),
    word("plenk", "זבנוק", { english: "snarf" }),
  ];
  const expected = new Map([
    ["w-zalvă", { text: "zorbit", lang: "en" }],
    ["w-brendu", { text: "to fleem", lang: "en" }],
    ["w-trinzu", { text: "דלמון", lang: "he" }],
    ["w-plenk", { text: "זבנוק", lang: "he" }],
  ]);
  const list = rounds([...english, ...both, ...clean(14).slice(10)]);
  const seen = new Set<string>();
  for (const round of list) {
    assert.equal(round.eligible, 8);
    for (const card of round.cards) {
      const tiles =
        card.kind === "choice"
          ? [{ id: card.wordId, text: card.hebrew, lang: card.lang }]
          : card.hebrew;
      for (const { id, text, lang } of tiles) {
        const want = expected.get(id) ?? { text: hebrew[romanian.indexOf(id.slice(2))], lang: "he" };
        assert.deepEqual({ text, lang }, want, id);
        seen.add(`${card.kind}:${lang}`);
      }
    }
  }
  assert.deepEqual(
    [...seen].sort(),
    ["choice:en", "choice:he", "match:en", "match:he"],
    "English and Hebrew prompts reach both card kinds",
  );
});

test("a word with no Hebrew meaning and no usable English one is left out", () => {
  const list = rounds([
    ...clean(4),
    word("golbu", "glorp"),
    word("tiblo", "fleem", { english: "   " }),
    word("mardec", "snarf", { english: "צלבוט" }),
    word("crevin", "quandle", { english: "123" }),
  ]);
  assert.ok(list.every((round) => round.eligible === 4));
  for (const id of ["w-golbu", "w-tiblo", "w-mardec", "w-crevin"])
    assert.equal(shown(list).has(id), false, id);
});

test("no usable meanings, or only three clean words, give an empty round", () => {
  assert.deepEqual(
    buildVocabRound([word("zalvă", "glorp"), word("brendu", "fleem")], {}),
    { eligible: 0, cards: [] },
  );
  assert.deepEqual(buildVocabRound(clean(3), {}), { eligible: 3, cards: [] });
  assert.deepEqual(buildVocabRound([], {}), { eligible: 0, cards: [] });
});

test("a round interleaves three choices, a match, three choices, a match", () => {
  const kinds = (round: VocabRound) => round.cards.map((card) => card.kind);
  for (const round of rounds(clean(16), {}, 30))
    assert.deepEqual(kinds(round), [
      "choice",
      "choice",
      "choice",
      "match",
      "choice",
      "choice",
      "choice",
      "match",
    ]);
  for (const round of rounds(clean(10), {}, 30))
    assert.deepEqual(kinds(round), ["choice", "choice", "match", "match"]);
  for (const round of rounds(clean(4), {}, 30))
    assert.deepEqual(kinds(round), ["match"]);
});

test("each word is a prompt once, choices hold four distinct words with the answer, and match tiles pair up", () => {
  const words = [
    ...clean(13),
    word("a toflí", "חרדום"),
    word("a garni", "צלבוט", { section: "Kelvo" }),
  ];
  const byId = new Map<string, Word>(words.map((item) => [item.id, item]));
  let shuffled = false;
  for (const round of rounds(words)) {
    assert.equal(vocabRoundSchema.safeParse(round).success, true);
    const asked = prompts(round);
    assert.equal(new Set(asked).size, asked.length);
    for (const card of round.cards) {
      if (card.kind === "choice") {
        const ids = card.options.map(({ id }) => id);
        assert.equal(new Set(ids).size, 4);
        assert.ok(ids.includes(card.wordId));
        assert.equal(card.hebrew, byId.get(card.wordId)?.meaning);
        assert.equal(card.lang, "he");
        for (const option of card.options)
          assert.equal(option.text, byId.get(option.id)?.romanian);
        continue;
      }
      const he = card.hebrew.map(({ id }) => id);
      assert.equal(new Set(he).size, 4);
      assert.deepEqual([...he].sort(), card.romanian.map(({ id }) => id).sort());
      for (const tile of card.hebrew)
        assert.deepEqual(
          { text: tile.text, lang: tile.lang },
          { text: byId.get(tile.id)?.meaning, lang: "he" },
        );
      for (const tile of card.romanian)
        assert.equal(tile.text, byId.get(tile.id)?.romanian);
      if (he.join() !== card.romanian.map(({ id }) => id).join()) shuffled = true;
    }
  }
  assert.ok(shuffled, "the two columns are shuffled independently");
});

test("GET /api/vocab/round gives the student a round built with the private aliases, and refuses the teacher", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-vocab-"));
  const config: Config = {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: "owner@example.com",
    teacherEmail: "teacher@example.com",
    teacherName: "Teacher",
    vacationsCalendarTitle: null,
    googleClientId: "",
    googleClientSecret: "",
    encryptionKey: randomBytes(32).toString("base64"),
    databasePath: join(directory, "database"),
    databaseUrl: null,
    vercel: false,
    port: 0,
    production: false,
  };
  const app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  const call = (path: string, method: string, cookie: string, data?: unknown) =>
    fetch(config.origin + path, {
      method,
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
  const claim = async (email: string, role: "student" | "teacher") => {
    const response = await call("/api/claim", "POST", "", {
      token: await app.store.invite(email, role),
      password: "long-enough-password",
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  try {
    const words = clean(4);
    const current = await app.store.workspace();
    await app.store.save({ ...current.state, words }, current.revision);
    // Only the alias ties the first two words, so neither can be a prompt.
    await app.store.setSecret(
      "practice-accepted-answers",
      JSON.stringify({
        [words[0]!.id]: {
          romanian: words[0]!.romanian,
          meaning: words[0]!.meaning,
          answers: [words[1]!.meaning],
        },
      } satisfies PracticeAliases),
    );
    const student = await claim("owner@example.com", "student");
    const response = await call("/api/vocab/round", "GET", student);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const round = vocabRoundSchema.parse(await response.json());
    assert.equal(round.eligible, 4);
    assert.deepEqual(prompts(round).sort(), [words[2]!.id, words[3]!.id].sort());
    const teacher = await claim("teacher@example.com", "teacher");
    assert.equal((await call("/api/vocab/round", "GET", teacher)).status, 403);
  } finally {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
