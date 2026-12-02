import assert from "node:assert/strict";
import test from "node:test";
import { foldAnswer, gradeAnswer } from "./answer-grade.ts";
import type { GradeShape, ItemType } from "./homework-v2.ts";

const short: GradeShape = { type: "short_answer" };
const shape = (type: ItemType): GradeShape => ({ type });
const grade = (item: GradeShape, answer: string, ...accepted: string[]) =>
  gradeAnswer(item, answer, accepted);
/** "Zuzu ___ pâine." */
const oneBlank: GradeShape = {
  type: "fill_blank",
  parts: [{ text: "Zuzu " }, { blank: 0 }, { text: " pâine." }],
};
/** "Pisica ___ un corn și ___ lapte." */
const twoBlanks: GradeShape = {
  type: "fill_blank",
  parts: [
    { text: "Pisica " },
    { blank: 0 },
    { text: " un corn și " },
    { blank: 1 },
    { text: " lapte." },
  ],
};
const fill = (...values: string[]) =>
  (values.length === 1 ? "\u001f" : "") + values.join("\u001f");

test("no book answer is unchecked, or marked when Snir marked it", () => {
  assert.equal(gradeAnswer(short, "orice", null), "unchecked");
  assert.equal(gradeAnswer(short, "orice", []), "unchecked");
  assert.equal(gradeAnswer(short, "orice", null, { marked: true }), "marked");
});

test("a marked answer stays correct when it is, and reads marked otherwise", () => {
  const marked = { marked: true };
  assert.equal(gradeAnswer(short, "luni", ["luni"], marked), "correct");
  assert.equal(gradeAnswer(short, "lunu", ["luni"], marked), "marked");
  assert.equal(gradeAnswer(short, "marți", ["luni"], marked), "marked");
  assert.equal(gradeAnswer(short, "marți", ["luni"]), "wrong");
});

test("case, diacritics, niqqud, cantillation, punctuation and spacing are ignored", () => {
  assert.equal(grade(short, "Luni", "luni"), "correct");
  assert.equal(grade(short, "palarie", "pălărie"), "correct");
  assert.equal(grade(short, "mâine în oraș", "maine in oras"), "correct");
  assert.equal(grade(short, "și ține", "şi ţine"), "correct");
  assert.equal(grade(short, "ȘI ȚINE", "şi ţine"), "correct");
  assert.equal(grade(short, "pălărie", "pălărie"), "correct");
  assert.equal(grade(short, "מָה צֶבַע", "מה צבע"), "correct");
  assert.equal(grade(short, "מ֑ה צ֥בע", "מה צבע"), "correct");
  assert.equal(
    grade(short, "  Zuzu,  are o pălărie!! ", "Zuzu are o pălărie."),
    "correct",
  );
  assert.equal(grade(short, "da, sigur", "da sigur"), "correct");
  assert.equal(grade(short, "„Bună ziua”", "Bună ziua"), "correct");
  assert.equal(foldAnswer("Ţară-ș\u001f!"), "tara s");
});

test("an empty answer is never correct, even against an empty book answer", () => {
  for (const answer of ["", "   ", "...", "?!", "\u001f"]) {
    assert.equal(grade(short, answer, "luni"), "wrong", answer);
    assert.equal(grade(short, answer, "-"), "wrong", answer);
    assert.equal(grade(short, answer, "..."), "wrong", answer);
  }
});

test("a leading article before one word is dropped from both sides on free-text items", () => {
  for (const type of [
    "translate",
    "short_answer",
    "read_answer",
    "open",
    "free_write",
    "task",
  ] as const) {
    assert.equal(grade(shape(type), "corn", "un corn"), "correct", type);
    assert.equal(grade(shape(type), "o casă", "casă"), "correct", type);
    assert.equal(grade(shape(type), "unei case", "case"), "correct", type);
    assert.equal(grade(shape(type), "unui băiat", "un băiat"), "correct", type);
    assert.equal(grade(shape(type), "בית", "הבית"), "correct", type);
    assert.equal(grade(shape(type), "הַבַּיִת", "בית"), "correct", type);
  }
  assert.notEqual(grade(short, "casa mare", "o casa mare"), "correct");
  assert.notEqual(grade(short, "o", "un"), "correct");
  assert.notEqual(grade(short, "ר", "הר"), "correct");
  assert.notEqual(grade(short, "בית גדול", "הבית גדול"), "correct");
});

test("articles count on fill, transform, error, reorder and match items", () => {
  assert.notEqual(grade(oneBlank, fill("casa"), "o casa"), "correct");
  assert.notEqual(grade(shape("transform"), "pâine", "o pâine"), "correct");
  assert.notEqual(grade(shape("error_correct"), "pâine", "o pâine"), "correct");
  assert.equal(grade(shape("reorder_words"), "pâine", "o pâine"), "wrong");
  assert.equal(grade(shape("match"), "a", "o a"), "wrong");
});

test("a definite transform takes diacritics but not a missing or extra article ending", () => {
  const definite = shape("transform");
  assert.equal(grade(definite, "casa", "casă"), "correct");
  assert.equal(grade(definite, "casa", "casa mare"), "wrong");
  // A 5-letter book answer allows 1 typo, so 2 extra letters are wrong.
  assert.equal(grade(definite, "câinele", "câine"), "wrong");
  // A 7-letter one allows 2, so the same 2 letters missing are almost.
  assert.equal(grade(definite, "câine", "câinele"), "almost");
});

test("almost allows 1, 2 or 3 typos by the book answer's length, and a swap is one", () => {
  assert.equal(grade(short, "csaa", "casa"), "almost");
  assert.equal(grade(short, "coza", "casa"), "wrong");
  assert.equal(grade(short, "abxxe", "abcde"), "wrong");
  assert.equal(grade(short, "abxxef", "abcdef"), "almost");
  assert.equal(grade(short, "abxxxfghijkl", "abcdefghijkl"), "wrong");
  assert.equal(grade(short, "abxxxfghijklm", "abcdefghijklm"), "almost");
  assert.equal(grade(short, "abxxxxghijklm", "abcdefghijklm"), "wrong");
  assert.equal(grade(short, "brutria", "brutărie"), "almost");
  assert.equal(
    grade(short, "Zuzu are o plarie", "Zuzu are o pălărie"),
    "almost",
  );
  assert.equal(
    grade(short, "Zuzu are o pălărie verde.", "Zuzu are o pălărie albastră."),
    "wrong",
  );
});

test("an answer under 3 characters is never almost", () => {
  assert.equal(grade(short, "ab", "abc"), "wrong");
  assert.equal(grade(short, "da", "dar"), "wrong");
  assert.equal(grade(short, "o", "un"), "wrong");
  assert.equal(grade(short, "nu.", "nu"), "correct");
  assert.equal(grade(short, "abd", "abc"), "almost");
});

test("the same words in another order are correct on free-text items", () => {
  for (const type of [
    "translate",
    "short_answer",
    "transform",
    "read_answer",
    "open",
    "free_write",
    "task",
  ] as const) {
    assert.equal(
      grade(shape(type), "caldă este pâinea", "Pâinea este caldă."),
      "correct",
      type,
    );
    assert.equal(
      grade(shape(type), "caldă este pâinea pâinea", "Pâinea este caldă."),
      "wrong",
      type,
    );
  }
});

test("the same words in another order are only almost on an error item, whose error can be the order", () => {
  const error: GradeShape = {
    type: "error_correct",
    given: "Pâinea caldă este.",
  };
  assert.equal(
    grade(error, "caldă este pâinea", "Pâinea este caldă."),
    "almost",
  );
  assert.equal(
    grade(error, "Pâinea caldă este", "Pâinea este caldă."),
    "wrong",
  );
});

test("swapped blanks are wrong", () => {
  assert.equal(
    grade(twoBlanks, fill("bea", "mănâncă"), "mănâncă bea"),
    "wrong",
  );
});

test("a match answer is its letter exactly", () => {
  const match = shape("match");
  assert.equal(grade(match, "a", "a"), "correct");
  assert.equal(grade(match, "A)", "a"), "correct");
  assert.equal(grade(match, "b", "a"), "wrong");
  assert.equal(grade(match, "ab", "a"), "wrong");
  assert.equal(grade(match, "a", "ab"), "wrong");
  assert.equal(grade(match, "abd", "abc"), "wrong");
});

test("a reordered sentence is correct only in an accepted order", () => {
  for (const type of ["reorder_words", "reorder_dialogue"] as const) {
    const reorder = shape(type);
    assert.equal(
      grade(reorder, "pâinea este caldă", "Pâinea este caldă."),
      "correct",
    );
    assert.equal(
      grade(
        reorder,
        "este pâinea caldă",
        "Pâinea este caldă.",
        "Caldă este pâinea.",
      ),
      "wrong",
    );
    assert.equal(
      grade(
        reorder,
        "caldă este pâinea",
        "Pâinea este caldă.",
        "Caldă este pâinea.",
      ),
      "correct",
    );
    assert.equal(
      grade(reorder, "pâinea este cadă", "Pâinea este caldă."),
      "wrong",
    );
  }
});

test("an error answer that is still the given sentence is wrong, never almost", () => {
  const error: GradeShape = {
    type: "error_correct",
    given: "Zuzu mănânc o pâine.",
  };
  assert.equal(
    grade(error, "zuzu mananc o paine", "Zuzu mănâncă o pâine."),
    "wrong",
  );
  assert.equal(
    grade(error, "Zuzu mănâncă o pâine", "Zuzu mănâncă o pâine."),
    "correct",
  );
  assert.equal(
    grade(error, "Zuzu mănânca o pâin", "Zuzu mănâncă o pâine."),
    "almost",
  );
});

test("a fill answer reads as its blanks joined and as the filled sentence", () => {
  assert.equal(grade(oneBlank, fill("cumpără"), "cumpără"), "correct");
  assert.equal(
    grade(oneBlank, fill("cumpara"), "Zuzu cumpără pâine."),
    "correct",
  );
  for (const key of [
    "mănâncă bea",
    "mănâncă, bea",
    "mănâncă / bea",
    "mănâncă ... bea",
    "Pisica mănâncă un corn și bea lapte.",
  ])
    assert.equal(grade(twoBlanks, fill("mănâncă", "bea"), key), "correct", key);
  assert.equal(grade(oneBlank, fill("cumpra"), "cumpără"), "almost");
  assert.equal(grade(oneBlank, "cumpără", "cumpără"), "correct");
});

test("a fill answer with an empty blank or the wrong number of blanks is wrong", () => {
  assert.equal(
    grade(twoBlanks, fill("mănâncă", ""), "mănâncă bea", "mănâncă"),
    "wrong",
  );
  assert.equal(grade(twoBlanks, fill("", "bea"), "bea"), "wrong");
  assert.equal(grade(twoBlanks, fill("mănâncă", "..."), "mănâncă"), "wrong");
  assert.equal(grade(oneBlank, fill(""), "-"), "wrong");
  assert.equal(
    grade(twoBlanks, fill("mănâncă", "bea", "apă"), "mănâncă bea apă"),
    "wrong",
  );
  assert.equal(grade(oneBlank, "cumpără\u001fpâine", "cumpără pâine"), "wrong");
  assert.equal(grade(twoBlanks, fill("mănâncă"), "mănâncă"), "wrong");
});

test("a ' / ' piece with fewer words than the item has blanks is not a whole answer", () => {
  const key = "mănâncă / bea";
  assert.equal(grade(twoBlanks, "mănâncă", key), "wrong");
  assert.equal(grade(twoBlanks, "bea", key), "wrong");
  assert.equal(grade(twoBlanks, "mănâncă / bea", key), "correct");
  assert.equal(grade(twoBlanks, fill("mănâncă", "bea"), key), "correct");
  const either = "mănâncă bea / bea mănâncă";
  assert.equal(grade(twoBlanks, fill("bea", "mănâncă"), either), "correct");
  assert.equal(grade(oneBlank, fill("ia"), "cumpără / ia"), "correct");
});

test("a one-blank answer that fills part of the book answer is wrong", () => {
  assert.equal(grade(oneBlank, fill("la"), "la piață"), "wrong");
  assert.equal(grade(oneBlank, fill("piață"), "la piață"), "wrong");
});

test("each book answer also counts as each of its ' / ' alternatives", () => {
  const key = "Pâinea este caldă. / Pâinea e caldă.";
  assert.equal(grade(short, "Pâinea e caldă", key), "correct");
  assert.equal(grade(short, "Pâinea este caldă", key), "correct");
  assert.equal(grade(short, "merge", "merge/piață"), "wrong");
  assert.equal(grade(short, "pisica", "casa", "pisica"), "correct");
  assert.equal(grade(short, "pisca", "casa", "pisica"), "almost");
});
