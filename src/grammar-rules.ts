/**
 * The B1 built-in grammar sets and their rule cards. The server's sets take
 * their grammar point names from here, so a set and its card share one key.
 * Card text is original. `form`, `ro`, `wrong` and `right` are Romanian, and
 * `en` is plain English. `use` and `why` are English with Romanian runs marked
 * `{like this}`; render those two through `ruleText`.
 */
export const b1GrammarPoint = {
  conditional: "B1 · Conditional (aș face, aș fi făcut)",
  subjunctive: "B1 · Subjunctive (să fac, să facă)",
  relative: "B1 · Relative clauses (care, pe care, al cărui)",
  supine: "B1 · Supine (de făcut)",
  passive: "B1 · Passive (a fost construită, se vând)",
  cel: "B1 · cel, cea, cei, cele (cel mai bun)",
  pluperfect: "B1 · Pluperfect (plecasem)",
  reported: "B1 · Reported speech (a spus că)",
  connectors: "B1 · Connectors (deși, prin urmare)",
} as const;
export type B1Topic = keyof typeof b1GrammarPoint;

export type RuleExample = { ro: string; en: string };
export type RuleTrap = { wrong: string; right: string; why: string };
export type RuleCard = {
  form: string;
  use: string;
  examples: readonly [RuleExample, RuleExample, RuleExample?];
  traps: readonly [RuleTrap, RuleTrap?];
};

export const ruleCards: Record<B1Topic, RuleCard> = {
  conditional: {
    form: "aș, ai, ar, am, ați, ar + infinitiv: aș merge · aș fi + participiu: aș fi mers",
    use: "Wishes, polite requests and “if” sentences. With {dacă}, both halves usually take the conditional.",
    examples: [
      { ro: "Dacă aș avea timp, aș merge la mare.", en: "If I had time, I would go to the seaside." },
      { ro: "Ați putea să-mi spuneți cât e ceasul?", en: "Could you tell me what time it is?" },
      { ro: "Dacă ar fi plecat mai devreme, n-ar fi pierdut trenul.", en: "If he had left earlier, he wouldn't have missed the train." },
    ],
    traps: [
      { wrong: "Dacă aș avea bani, cumpăr o mașină.", right: "Dacă aș avea bani, aș cumpăra o mașină.", why: "The result half takes the conditional too." },
      { wrong: "Dacă aș fi știut, aș venit.", right: "Dacă aș fi știut, aș fi venit.", why: "The past conditional keeps {fi}: {aș fi} + participle." },
    ],
  },
  subjunctive: {
    form: "să merg, să mergi, să meargă, să mergem, să mergeți, să meargă",
    use: "After wanting, being able and having to ({vreau, pot, trebuie}) and after {ca … să}. The 3rd person usually has its own form, the same in the singular and plural: {merge → să meargă, lucrează → să lucreze}.",
    examples: [
      { ro: "Vreau să învăț româna până în ianuarie.", en: "I want to learn Romanian by January." },
      { ro: "Trebuie să fie acasă la șase.", en: "He has to be home at six." },
      { ro: "Mama vrea ca noi să venim duminică.", en: "Mum wants us to come on Sunday." },
    ],
    traps: [
      { wrong: "El trebuie să merge la medic.", right: "El trebuie să meargă la medic.", why: "The 3rd person changes after {să}: {merge → meargă, face → facă, vine → vină}." },
      { wrong: "Vreau ca tu să ești punctual.", right: "Vreau ca tu să fii punctual.", why: "{a fi} has its own forms: {să fiu, să fii, să fie, să fim, să fiți}." },
    ],
  },
  relative: {
    form: "care, pe care, unde, când, ce · al cărui, a cărei, ai căror, ale căror",
    use: "{care} is the subject, {pe care} the object. In {al cărui}, {al / a / ai / ale} agrees with the thing owned and {cărui / cărei / căror} with the owner.",
    examples: [
      { ro: "Colegul care stă lângă mine vorbește trei limbi.", en: "The colleague who sits next to me speaks three languages." },
      { ro: "Rochia pe care am cumpărat-o ieri e prea lungă.", en: "The dress I bought yesterday is too long." },
      { ro: "Vecinul a cărui mașină e parcată în fața blocului s-a mutat.", en: "The neighbour whose car is parked in front of the block has moved out." },
    ],
    traps: [
      { wrong: "Filmul care am văzut aseară a fost lung.", right: "Filmul pe care l-am văzut aseară a fost lung.", why: "For the object use {pe care} and repeat it with {l-, o, i-} or {le}." },
      { wrong: "Doamna a cărei fiu lucrează la bancă s-a mutat.", right: "Doamna al cărei fiu lucrează la bancă s-a mutat.", why: "{al} matches {fiu}, the thing owned; {cărei} matches {doamna}, the owner." },
    ],
  },
  supine: {
    form: "de + participiu: de făcut, de citit, de spălat",
    use: "What something is for or what is still to do ({mașină de spălat, am de lucrat}), and after easy and hard ({ușor de înțeles, greu de crezut}).",
    examples: [
      { ro: "Am multe de făcut înainte de vacanță.", en: "I have a lot to do before the holiday." },
      { ro: "Instrucțiunile sunt ușor de înțeles.", en: "The instructions are easy to understand." },
      { ro: "Ne trebuie o mașină de spălat vase.", en: "We need a dishwasher." },
    ],
    traps: [
      { wrong: "Textul e greu de a înțelege.", right: "Textul e greu de înțeles.", why: "After {de} use the participle, not the infinitive with {a}." },
      { wrong: "Am de scriu un raport.", right: "Am de scris un raport.", why: "Keep the participle: {am de scris, am de citit}." },
    ],
  },
  passive: {
    form: "a fi + participiu acordat: a fost construită, au fost construite · se vinde, se vând",
    use: "The participle agrees with the subject in gender and number, and {de către} names who did it. Everyday Romanian often prefers the {se} passive.",
    examples: [
      { ro: "Podul a fost construit acum o sută de ani.", en: "The bridge was built a hundred years ago." },
      { ro: "Cererile sunt verificate de către un funcționar.", en: "The applications are checked by a clerk." },
      { ro: "Aici se vând bilete de tren.", en: "Train tickets are sold here." },
    ],
    traps: [
      { wrong: "Casa a fost vândut anul trecut.", right: "Casa a fost vândută anul trecut.", why: "The participle agrees: {casa → vândută, casele → vândute}." },
      { wrong: "Aici se vinde legume proaspete.", right: "Aici se vând legume proaspete.", why: "With {se}, the verb agrees with the thing: {legumele se vând}." },
    ],
  },
  cel: {
    form: "cel (m./n. sg.) · cea (f. sg.) · cei (m. pl.) · cele (f./n. pl.) + mai + adjectiv",
    use: "The superlative ({cel mai bun, cea mai bună}), “the … one” in place of a noun ({cel nou, cele două}), and ordinals ({cel de-al doilea, cea de-a doua}). It agrees with the noun.",
    examples: [
      { ro: "Este cea mai bună cafenea din cartier.", en: "It's the best café in the neighbourhood." },
      { ro: "Care pantofi îți plac? Cei negri.", en: "Which shoes do you like? The black ones." },
      { ro: "Cele două surori lucrează la același spital.", en: "The two sisters work at the same hospital." },
    ],
    traps: [
      { wrong: "Este cel mai frumoasă zi.", right: "Este cea mai frumoasă zi.", why: "{cel / cea} agrees with the noun, like the adjective: {zi → cea … frumoasă}." },
      { wrong: "Am stat în cei mai scumpe hoteluri.", right: "Am stat în cele mai scumpe hoteluri.", why: "Neuter nouns take {cel} in the singular and {cele} in the plural." },
    ],
  },
  pluperfect: {
    form: "plecasem, plecaseși, plecase, plecaserăm, plecaserăți, plecaseră",
    use: "An action before another past action. Most participles drop {-t} and add {-sem, -seși, -se, -serăm, -serăți, -seră}; {-s} ones add {-esem} ({spus → spusesem}) and {-pt} ones {-sesem} ({rupt → rupsesem}); {a fi} gives {fusesem}.",
    examples: [
      { ro: "Când am ajuns la gară, trenul plecase deja.", en: "When I got to the station, the train had already left." },
      { ro: "Nu mai fusesem niciodată la Iași.", en: "I had never been to Iași before." },
      { ro: "Ne-am dat seama că uitaserăm cheile acasă.", en: "We realised we had left the keys at home." },
    ],
    traps: [
      { wrong: "Când am ajuns, trenul plecasese deja.", right: "Când am ajuns, trenul plecase deja.", why: "Add {-se} to the participle stem once: {plecat → plecase}." },
      { wrong: "Noi terminasem deja.", right: "Noi terminaserăm deja.", why: "{noi}, {voi} and {ei} add {-ră-}: {terminaserăm, terminaserăți, terminaseră}." },
    ],
  },
  reported: {
    form: "a spus că … · a întrebat dacă … / unde … · a zis să + conjunctiv",
    use: "Statements take {că}, yes/no questions {dacă}, orders {să}. Romanian keeps the original tense. The person shifts, and so do place and time words when the report is made elsewhere or later.",
    examples: [
      { ro: "„Sunt obosită.” → Mi-a spus că e obosită.", en: "“I'm tired.” → She told me she was tired." },
      { ro: "„Vii mâine?” → M-a întrebat dacă vin a doua zi.", en: "“Are you coming tomorrow?” → He asked me if I was coming the next day." },
      { ro: "„Închide ușa!” → Mi-a zis să închid ușa.", en: "“Close the door!” → She told me to close the door." },
    ],
    traps: [
      { wrong: "M-a întrebat că plec.", right: "M-a întrebat dacă plec.", why: "A reported yes/no question takes {dacă}, not {că}." },
      { wrong: "Mi-a spus că închid ușa.", right: "Mi-a spus să închid ușa.", why: "A reported order takes {să} + the subjunctive." },
    ],
  },
  connectors: {
    form: "deși + propoziție sau adjectiv · în ciuda / din cauza + genitiv · ca să / în loc să / cu condiția să + conjunctiv",
    use: "Contrast, cause, result, purpose and order in longer texts. Check what follows: a full clause, a noun in the genitive, or {să} + the subjunctive.",
    examples: [
      { ro: "Deși plouă, ieșim la plimbare.", en: "Although it's raining, we're going for a walk." },
      { ro: "În ciuda vremii, avionul a decolat la timp.", en: "Despite the weather, the plane took off on time." },
      { ro: "Am strâns bani ca să ne cumpărăm un apartament.", en: "We saved money to buy a flat." },
    ],
    traps: [
      { wrong: "În ciuda plouă, ieșim.", right: "În ciuda ploii, ieșim.", why: "{în ciuda} and {din cauza} need a noun; before a clause use {deși} or {pentru că}." },
      { wrong: "Deși ar ploua mâine, tot am merge la munte.", right: "Chiar dacă ar ploua mâine, tot am merge la munte.", why: "{deși} is for facts; for a hypothetical use {chiar dacă} + the conditional." },
    ],
  },
};

const cardByPoint = new Map<string, RuleCard>(
  (Object.keys(b1GrammarPoint) as B1Topic[]).map((topic) => [
    b1GrammarPoint[topic],
    ruleCards[topic],
  ]),
);

/** The rule card for a grammar point, or null when it has none. */
export function ruleCardFor(grammarPoint: string | null): RuleCard | null {
  return grammarPoint ? (cardByPoint.get(grammarPoint) ?? null) : null;
}

/** Splits `use` or `why` into English and Romanian runs, dropping the braces. */
export function ruleText(text: string): { text: string; ro: boolean }[] {
  return text
    .split(/\{([^{}]*)\}/u)
    .map((part, index) => ({ text: part, ro: index % 2 === 1 }))
    .filter((part) => part.text);
}
