import assert from "node:assert/strict";
import test from "node:test";
import { bestGrade, gradeAnswer, type Grade } from "./answer-grade.ts";

const grades = (typed: string, book: string, expected: Grade) =>
  assert.equal(gradeAnswer(typed, [book]), expected, `${typed} vs ${book}`);

test("case, spacing and compatibility forms never count", () => {
  grades("Luni", "luni", "correct");
  grades("ＺＵＺＵ", "Zuzu", "correct");
  grades("ﬁe", "fie", "correct");
  grades("  Zuzu \t are\n o   pălărie  ", "Zuzu are o pălărie", "correct");
  grades("The BUS is blue", "the bus is blue", "correct");
  grades("ΚΟΣ ΤΑΣ", "κοσ τασ", "correct");
  grades("GROẞ", "gross", "correct");
});

test("Romanian diacritics never count, cedilla and comma below alike", () => {
  for (const typed of ["şapte ţări", "ŞAPTE ŢĂRI", "sapte tari", "șapte țări"])
    grades(typed, "Șapte țări", "correct");
  grades("palarie", "pălărie", "correct");
  grades("in", "în", "correct");
  grades("caine", "câine", "correct");
});

test("punctuation anywhere reads as a space", () => {
  grades("da sigur", "Da, sigur.", "correct");
  grades("Da!", "„Da!”", "correct");
  grades("Zuzu-are o palarie", "Zuzu are o pălărie?", "correct");
  grades("ce faci", "ce...faci", "correct");
  grades("Zuzu merge", "Zuzu (merge)", "correct");
});

test("Hebrew ignores niqqud, a maqaf, a geresh and its punctuation", () => {
  grades("חָתוּל", "חתול", "correct");
  grades("חָת֖וּל", "חתול", "correct");
  grades("בית־ספר", "בית ספר", "correct");
  grades("ג׳ירפה", "ג'ירפה", "correct");
  grades("מה צבע האוטובוס", "מה צבע האוטובוס?", "correct");
  grades("חתול׃ כלב", "חתול כלב", "correct");
  grades("כובע כחולמ", "כובע כחולם", "almost");
  grades("חתול", "כלב", "wrong");
});

test("a leading un, o or niște on one side is correct, unui and unei almost", () => {
  grades("o pisica", "pisică", "correct");
  grades("pisica", "o pisică", "correct");
  grades("un baiat", "băiat", "correct");
  grades("niște mere", "mere", "correct");
  grades("niste mere", "mere", "correct");
  grades("unui baiat", "băiat", "almost");
  grades("baiat", "unei fete", "wrong");
  grades("fete", "unei fete", "almost");
  grades("o", "o pisică", "wrong");
});

test("an article is never dropped from both sides, so un is not o", () => {
  assert.notEqual(gradeAnswer("un casa", ["o casă"]), "correct");
  assert.notEqual(gradeAnswer("o pisica", ["un pisica"]), "correct");
  grades("un casa", "o casă", "wrong");
});

test("an enclitic article on a word of 3 or more letters is almost", () => {
  grades("baiatul", "băiat", "almost");
  grades("baiat", "băiatul", "almost");
  grades("cartea", "carte", "almost");
  grades("casele", "case", "almost");
  grades("Zuzului", "Zuzu", "almost");
  grades("pisica Zuzului", "pisica Zuzu", "almost");
  grades("un baiat", "băiatul", "almost");
  grades("abul", "ab", "wrong");
  grades("aba", "ab", "wrong");
  grades("baiatism", "băiat", "wrong");
});

test("typos allowed grow with the book answer: 1 up to 6 letters, 2 up to 20, then 3", () => {
  grades("pisaca", "pisica", "almost");
  grades("pusuca", "pisica", "wrong");
  grades("psiica", "pisica", "almost");
  grades("aitobyz", "autobuz", "almost");
  grades("aitibyz", "autobuz", "wrong");
  grades("zizu urca in autobiz", "Zuzu urcă în autobuz", "almost");
  grades("zizu urca un autobiz", "Zuzu urcă în autobuz", "wrong");
  grades("zizu coboara le piatu", "Zuzu coboară la piață", "almost");
  grades("zizu cobiara le piatu", "Zuzu coboară la piață", "wrong");
  grades("dar", "da", "wrong");
  grades("Zuzuare o palarie", "Zuzu are o pălărie", "almost");
});

test("an answer of 1 or 2 letters is correct or wrong, never almost", () => {
  grades("Da", "da", "correct");
  grades("da", "dar", "wrong");
  grades("a b", "b a", "wrong");
  grades("ab", "a.b", "wrong");
  grades("o", "on", "wrong");
  assert.equal(
    gradeAnswer("Zuzu are o pisica", ["Zuzu are un pisica"]),
    "almost",
  );
  assert.equal(
    gradeAnswer("Zuzu are o pisica", ["Zuzu are un pisica"], "o"),
    "wrong",
  );
});

test("an empty answer, or no book answer, is wrong", () => {
  grades("", "Zuzu", "wrong");
  grades("   ", "Zuzu", "wrong");
  grades("...", "Zuzu", "wrong");
  grades("Zuzu", "?!", "wrong");
  assert.equal(gradeAnswer("Zuzu", []), "wrong");
});

test("2 to 6 words in another order are almost; 7 are not", () => {
  grades("albastru este autobuzul", "Autobuzul este albastru.", "almost");
  grades(
    "albastra foarte palarie o are zuzu",
    "Zuzu are o pălărie foarte albastră.",
    "almost",
  );
  grades(
    "albastra foarte palarie o azi are zuzu",
    "Zuzu are azi o pălărie foarte albastră.",
    "wrong",
  );
  grades("autobuzul este este", "Autobuzul este albastru.", "wrong");
});

test("the best grade against any accepted answer wins", () => {
  const accepted = [
    "Zuzu are o pălărie albastră.",
    "Pălăria lui Zuzu este albastră.",
  ];
  assert.equal(
    gradeAnswer("palaria lui zuzu este albastra", accepted),
    "correct",
  );
  assert.equal(gradeAnswer("Palaria lui Zuzu e albastra", accepted), "almost");
  assert.equal(gradeAnswer("Zuzu are o pălărie verde.", accepted), "wrong");
  assert.equal(bestGrade(["wrong", "almost"]), "almost");
  assert.equal(bestGrade(["almost", "correct", "wrong"]), "correct");
  assert.equal(bestGrade([]), "wrong");
});
