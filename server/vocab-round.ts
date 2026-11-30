import { englishGlossProblem } from "../src/english.ts";
import { hebrewLetter, type Word } from "../src/model.ts";
import {
  answerKeys,
  meaningAnswers,
  type PracticeAliases,
} from "../src/practice.ts";
import type {
  ChoiceCard,
  MatchCard,
  MeaningTile,
  VocabRound,
  VocabTile,
} from "../src/vocab-drills.ts";
import { wordKey } from "../src/word-key.ts";

type Shape = "verb" | "word";
type Prompt = Omit<MeaningTile, "id">;
type Entry = {
  word: Word;
  shape: Shape;
  prompt: Prompt;
  keys: ReadonlySet<string>;
};

const infinitive = "a ";

/** Null for a phrase. A leading "a " is kept so verbs can take part. */
function shapeOf(key: string): Shape | null {
  const verb = key.startsWith(infinitive);
  const bare = verb ? key.slice(infinitive.length) : key;
  if (/[\s/,()]/u.test(bare)) return null;
  return verb ? "verb" : "word";
}

/**
 * Keys that may name one word twice: a spelling saved more than once, a
 * definite form beside its base (zalvă/zalva, brende/brendea, toflie/toflia), the
 * halves of a slash entry, and a slash pair saved in both orders.
 */
function ambiguousKeys(keys: readonly string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  const out = new Set<string>();
  for (const [key, count] of counts) {
    if (count > 1) out.add(key);
    const definite = [`${key}a`];
    if (key.endsWith("ă") || key.endsWith("ie"))
      definite.push(`${key.slice(0, -1)}a`);
    for (const form of definite)
      if (counts.has(form)) out.add(key).add(form);
    if (!key.includes(" / ")) continue;
    const halves = key.split(" / ");
    for (const half of halves) if (counts.has(half)) out.add(half);
    const swapped = [...halves].reverse().join(" / ");
    if (swapped !== key && counts.has(swapped)) out.add(key).add(swapped);
  }
  return out;
}

/** The Hebrew meaning when it is Hebrew, otherwise a usable English one. */
function promptOf(word: Word): Prompt | null {
  if (hebrewLetter.test(word.meaning)) return { text: word.meaning, lang: "he" };
  if (englishGlossProblem(word.english) === null)
    return { text: word.english, lang: "en" };
  return null;
}

function cleanPool(words: readonly Word[], aliases: PracticeAliases): Entry[] {
  const keyed = words.map((word) => ({ word, key: wordKey(word.romanian) }));
  const ambiguous = ambiguousKeys(keyed.map(({ key }) => key));
  return keyed.flatMap(({ word, key }) => {
    const shape = shapeOf(key);
    const prompt = promptOf(word);
    if (!shape || !prompt || ambiguous.has(key)) return [];
    return [
      { word, shape, prompt, keys: answerKeys(meaningAnswers(word, aliases)) },
    ];
  });
}

/** Words that share an accepted answer would make a card ambiguous. */
const conflicts = (a: Entry, b: Entry) =>
  [...a.keys].some((key) => b.keys.has(key));

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/** Same section and shape first, then same shape, then same section. */
function byTier(anchor: Entry, entries: readonly Entry[], random: () => number) {
  const tier = (entry: Entry) => {
    const section =
      anchor.word.section !== null &&
      entry.word.section === anchor.word.section;
    const shape = entry.shape === anchor.shape;
    return section && shape ? 0 : shape ? 1 : section ? 2 : 3;
  };
  return shuffle(entries, random).sort((a, b) => tier(a) - tier(b));
}

function matchGroup(seed: Entry, unused: readonly Entry[], random: () => number) {
  const group = [seed];
  for (const entry of byTier(seed, unused, random)) {
    if (group.length === 4) break;
    if (entry !== seed && !group.some((member) => conflicts(member, entry)))
      group.push(entry);
  }
  return group.length === 4 ? group : null;
}

const romanianTile = ({ word }: Entry): VocabTile => ({
  id: word.id,
  text: word.romanian,
});
const meaningTile = ({ word, prompt }: Entry): MeaningTile => ({
  id: word.id,
  ...prompt,
});

/**
 * A tap-practice round from the student's own words: up to two match cards
 * and six meaning-to-Romanian choice cards, each word a prompt at most once.
 */
export function buildVocabRound(
  words: readonly Word[],
  aliases: PracticeAliases,
  random: () => number = Math.random,
): VocabRound {
  const pool = cleanPool(words, aliases);
  const eligible = pool.length;
  if (eligible < 4) return { eligible, cards: [] };
  const used = new Set<Entry>();
  const unused = () => pool.filter((entry) => !used.has(entry));
  const matches: MatchCard[] = [];
  for (const seed of shuffle(pool, random)) {
    if (matches.length === (eligible >= 10 ? 2 : 1)) break;
    if (used.has(seed)) continue;
    const group = matchGroup(seed, unused(), random);
    if (!group) continue;
    for (const entry of group) used.add(entry);
    matches.push({
      kind: "match",
      hebrew: shuffle(group, random).map(meaningTile),
      romanian: shuffle(group, random).map(romanianTile),
    });
  }
  const choices: ChoiceCard[] = [];
  for (const target of shuffle(unused(), random)) {
    if (choices.length === 6) break;
    const safe = pool.filter(
      (entry) => entry !== target && !conflicts(entry, target),
    );
    const distractors = byTier(target, safe, random).slice(0, 3);
    if (distractors.length < 3) continue;
    choices.push({
      kind: "choice",
      wordId: target.word.id,
      hebrew: target.prompt.text,
      lang: target.prompt.lang,
      options: shuffle([target, ...distractors], random).map(romanianTile),
    });
  }
  const cards = [
    choices.slice(0, 3),
    matches.slice(0, 1),
    choices.slice(3),
    matches.slice(1),
  ].flat();
  return { eligible, cards };
}
