import {
  builtinIdPrefix,
  examItemSchema,
  recommendedInstruction,
  type ExamItem,
} from "../src/exam.ts";
import { conditionalForms, conditionalWords } from "./grammar-b1/conditional.ts";
import { subjunctiveForms, subjunctiveWords } from "./grammar-b1/subjunctive.ts";
import { relativeWords } from "./grammar-b1/relative.ts";
import { supineWords } from "./grammar-b1/supine.ts";
import { passiveWords } from "./grammar-b1/passive.ts";
import { celWords } from "./grammar-b1/cel.ts";
import { pluperfectForms, pluperfectWords } from "./grammar-b1/pluperfect.ts";
import { reportedWords } from "./grammar-b1/reported.ts";
import { connectorWords } from "./grammar-b1/connectors.ts";

/**
 * Built-in grammar sets: invented sentences that ship in the repo and are
 * served read-only next to imported exam items. Each id is
 * `builtin-<set>-<round>-<key>`, where the key is the answer word or the
 * person and the round is that key's nth sentence. Append sentences to a key;
 * never reorder or delete them, because attempts are stored by id.
 */
type Sentence = { text: string; english: string };
type BankSentence = Sentence & {
  others: [string, string, string];
  also?: string[];
};

/** Word-bank items keyed by answer. Give every key the same sentence count. */
export type WordSet = {
  slug: string;
  grammarPoint: string;
  words: Record<string, BankSentence[]>;
};

const persons = ["eu", "tu", "el/ea", "noi", "voi", "ei/ele"] as const;
type Person = (typeof persons)[number];
type Forms = [string, ...string[]];

/** Bracket items keyed by person, each sentence naming its own verb. */
export type FormSet = {
  slug: string;
  grammarPoint: string;
  sentences: Record<Person, (Sentence & { verb: string; forms: Forms })[]>;
};

type VerbSet = {
  slug: string;
  grammarPoint: string;
  verb: "a fi" | "a avea";
  forms: Record<Person, Forms>;
  sentences: Record<Person, Sentence[]>;
};

const questionWords: WordSet = {
  slug: "question-words",
  grammarPoint: "Question words",
  words: {
    cine: [
      { text: "___ vine la cină diseară?", english: "Who is coming to dinner tonight?", others: ["ce", "unde", "când"] },
      { text: "___ e la ușă?", english: "Who is at the door?", others: ["cum", "când", "cât"] },
      { text: "___ a mâncat ultima prăjitură?", english: "Who ate the last cake?", others: ["unde", "când", "cât"] },
    ],
    ce: [
      { text: "___ faci în weekend?", english: "What are you doing at the weekend?", others: ["cine", "când", "unde"] },
      { text: "___ vrei să bei? Apă sau suc?", english: "What do you want to drink? Water or juice?", others: ["cine", "unde", "de ce"] },
      { text: "___ citești acum? O carte nouă?", english: "What are you reading now? A new book?", others: ["cine", "unde", "când"] },
    ],
    unde: [
      { text: "___ locuiești acum?", english: "Where do you live now?", others: ["ce", "cine", "cât"] },
      { text: "___ este stația de autobuz?", english: "Where is the bus stop?", others: ["cine", "când", "de ce"] },
      { text: "___ ai pus cheile?", english: "Where did you put the keys?", others: ["cine", "cât", "care"] },
    ],
    când: [
      { text: "___ pleacă trenul spre Brașov?", english: "When does the train to Brașov leave?", others: ["cine", "ce", "care"] },
      { text: "___ ai timp de o cafea?", english: "When do you have time for a coffee?", others: ["cine", "unde", "care"] },
      { text: "___ e ziua ta?", english: "When is your birthday?", others: ["cine", "unde", "cât"] },
    ],
    cum: [
      { text: "___ te cheamă?", english: "What is your name? (literally: How are you called?)", others: ["ce", "cine", "unde"] },
      { text: "___ ajung la gară, vă rog?", english: "How do I get to the train station, please?", others: ["cine", "cât", "când"] },
      { text: "___ a fost concertul aseară?", english: "How was the concert last night?", others: ["cine", "cât", "care"] },
    ],
    "de ce": [
      { text: "___ nu vii cu noi la film?", english: "Why aren't you coming to the film with us?", others: ["cine", "unde", "ce"] },
      { text: "___ ești trist azi?", english: "Why are you sad today?", others: ["cine", "unde", "cât"] },
      { text: "___ ai învățat limba română?", english: "Why did you learn Romanian?", others: ["cine", "care", "cât"] },
    ],
    cât: [
      { text: "___ costă o pâine?", english: "How much does a loaf of bread cost?", others: ["câtă", "câți", "câte"] },
      { text: "___ timp ai stat în București?", english: "How long did you stay in Bucharest?", others: ["câtă", "câți", "câte"] },
      { text: "___ e ceasul?", english: "What time is it?", others: ["cine", "câtă", "câte"] },
    ],
    câtă: [
      { text: "___ apă bei pe zi?", english: "How much water do you drink a day?", others: ["cât", "câți", "câte"] },
      { text: "___ lume a venit la petrecere?", english: "How many people came to the party?", others: ["cât", "câți", "câte"] },
      { text: "___ brânză vrei pe pizza?", english: "How much cheese do you want on the pizza?", others: ["cât", "câți", "câte"] },
    ],
    câți: [
      { text: "___ ani ai?", english: "How old are you? (literally: How many years do you have?)", others: ["cât", "câtă", "câte"] },
      { text: "___ frați ai?", english: "How many brothers do you have?", others: ["cât", "câtă", "câte"] },
      { text: "___ bani ai în portofel?", english: "How much money do you have in your wallet?", others: ["cât", "câtă", "câte"] },
    ],
    câte: [
      { text: "___ ore lucrezi pe zi?", english: "How many hours do you work a day?", others: ["cât", "câtă", "câți"] },
      { text: "___ cărți ai citit anul acesta?", english: "How many books have you read this year?", others: ["cât", "câtă", "câți"] },
      { text: "___ zile stai la mare?", english: "How many days are you staying at the seaside?", others: ["cât", "câtă", "câți"] },
    ],
    care: [
      { text: "___ e cartea ta, cea roșie sau cea albastră?", english: "Which one is your book, the red one or the blue one?", others: ["cine", "cât", "când"] },
      { text: "___ autobuz merge la centru?", english: "Which bus goes to the centre?", others: ["cine", "cum", "unde"] },
      { text: "___ dintre aceste rochii îți place?", english: "Which of these dresses do you like?", others: ["cine", "cât", "unde"] },
    ],
    "ce fel de": [
      { text: "___ muzică îți place?", english: "What kind of music do you like?", others: ["care", "cât", "cine"] },
      { text: "___ mașină ai?", english: "What kind of car do you have?", others: ["cât", "cine", "unde"] },
      { text: "___ filme preferi?", english: "What kind of films do you prefer?", others: ["câte", "cine", "unde"] },
    ],
    "al cui": [
      { text: "___ este telefonul acesta?", english: "Whose phone is this?", others: ["a cui", "ai cui", "ale cui"] },
      { text: "___ e câinele din curte?", english: "Whose dog is that in the yard?", others: ["a cui", "ai cui", "ale cui"] },
      { text: "___ este caietul de pe masă?", english: "Whose notebook is that on the table?", others: ["a cui", "ai cui", "ale cui"] },
    ],
    "a cui": [
      { text: "___ este geanta asta?", english: "Whose bag is this?", others: ["al cui", "ai cui", "ale cui"] },
      { text: "___ e mașina roșie din fața casei?", english: "Whose is the red car in front of the house?", others: ["al cui", "ai cui", "ale cui"] },
      { text: "___ a fost ideea?", english: "Whose idea was it?", others: ["al cui", "ai cui", "ale cui"] },
    ],
    "ai cui": [
      { text: "___ sunt copiii aceștia?", english: "Whose children are these?", others: ["al cui", "a cui", "ale cui"] },
      { text: "___ sunt pantofii de la ușă?", english: "Whose are the shoes by the door?", others: ["al cui", "a cui", "ale cui"] },
      { text: "___ sunt banii de pe masă?", english: "Whose is the money on the table?", others: ["al cui", "a cui", "ale cui"] },
    ],
    "ale cui": [
      { text: "___ sunt cheile acestea?", english: "Whose keys are these?", others: ["al cui", "a cui", "ai cui"] },
      { text: "___ sunt cărțile de pe raft?", english: "Whose are the books on the shelf?", others: ["al cui", "a cui", "ai cui"] },
      { text: "___ sunt hainele din baie?", english: "Whose are the clothes in the bathroom?", others: ["al cui", "a cui", "ai cui"] },
    ],
    cui: [
      { text: "___ i-ai dat cartea?", english: "Who did you give the book to?", others: ["cine", "pe cine", "cu cine"] },
      { text: "___ îi scrii?", english: "Who are you writing to?", others: ["cine", "pe cine", "cu cine"] },
      { text: "___ îi place ciocolata?", english: "Who likes chocolate? (literally: To whom is chocolate pleasing?)", others: ["cine", "pe cine", "cu cine"] },
    ],
    "pe cine": [
      { text: "___ aștepți?", english: "Who are you waiting for?", others: ["cine", "cui", "cu cine"] },
      { text: "___ ai invitat la petrecere?", english: "Who did you invite to the party?", others: ["cine", "cui", "cu cine"] },
      { text: "___ cauți?", english: "Who are you looking for?", others: ["cine", "cui", "cu cine"] },
    ],
    "cu cine": [
      { text: "___ mergi la film?", english: "Who are you going to the film with?", others: ["cu ce", "pe cine", "cui"] },
      { text: "___ vorbești la telefon?", english: "Who are you talking to on the phone?", others: ["cu ce", "pe cine", "de ce"] },
      { text: "___ locuiești?", english: "Who do you live with?", others: ["pe cine", "cui", "cu ce"] },
    ],
    "cu ce": [
      { text: "___ mergi la serviciu?", english: "How do you get to work? (literally: With what do you go to work?)", others: ["cu cine", "pe cine", "cui"] },
      { text: "___ scrii, cu pixul sau cu creionul?", english: "What are you writing with, a pen or a pencil?", others: ["cu cine", "pe cine", "cui"] },
      { text: "___ te pot ajuta?", english: "What can I help you with?", others: ["cu cine", "pe cine", "cui"] },
    ],
    "pentru ce": [
      { text: "___ ai nevoie de bani?", english: "What do you need money for?", others: ["pentru cine", "cu cine", "de unde"] },
      { text: "___ este acest buton?", english: "What is this button for?", others: ["pentru cine", "cu cine", "cu ce"] },
      { text: "___ te pregătești?", english: "What are you getting ready for?", others: ["pentru cine", "cu cine", "cui"] },
    ],
    "pentru cine": [
      { text: "___ sunt florile?", english: "Who are the flowers for?", others: ["pentru ce", "cu cine", "de unde"] },
      { text: "___ gătești atâta mâncare?", english: "Who are you cooking so much food for?", others: ["pentru ce", "cu cine", "de unde"] },
      { text: "___ lucrezi acum?", english: "Who do you work for now?", others: ["pentru ce", "cu cine", "de unde"] },
    ],
    încotro: [
      { text: "___ mergi cu bicicleta?", english: "Where are you heading on your bike?", others: ["de unde", "cine", "cât"] },
      { text: "___ pleci așa devreme?", english: "Where are you off to so early?", others: ["cine", "cât", "care"] },
      { text: "___ se duc copiii?", english: "Where are the children going?", others: ["de unde", "cine", "cât"] },
    ],
    "de unde": [
      { text: "___ ești?", english: "Where are you from?", others: ["încotro", "când", "cât"] },
      { text: "___ ai cumpărat pantofii?", english: "Where did you buy the shoes?", others: ["încotro", "cine", "cât"] },
      { text: "___ vine trenul acesta?", english: "Where does this train come from?", others: ["încotro", "cât", "care"] },
    ],
    "de când": [
      { text: "___ lucrezi aici?", english: "How long have you been working here? (literally: Since when do you work here?)", others: ["până când", "cine", "care"] },
      { text: "___ înveți română?", english: "How long have you been learning Romanian?", others: ["până când", "cine", "care"] },
      { text: "___ locuiți în acest oraș?", english: "How long have you lived in this town?", others: ["până când", "cine", "cât"] },
    ],
    "până când": [
      { text: "___ stai în București?", english: "Until when are you staying in Bucharest?", others: ["de când", "cine", "care"] },
      { text: "___ e deschis magazinul?", english: "Until when is the shop open?", others: ["de când", "cine", "care"] },
      { text: "___ trebuie să termin tema?", english: "By when do I have to finish the homework?", others: ["de când", "cine", "cât"] },
    ],
  },
};

const connectionWords: WordSet = {
  slug: "connection-words",
  grammarPoint: "Connection words",
  words: {
    pe: [
      { text: "Îl aștept ___ Andrei în fața școlii.", english: "I'm waiting for Andrei in front of the school.", others: ["la", "cu", "de"] },
      { text: "Cartea este ___ masă.", english: "The book is on the table.", others: ["din", "de", "cu"] },
      { text: "O văd ___ Maria în fiecare zi.", english: "I see Maria every day.", others: ["la", "cu", "în"] },
    ],
    la: [
      { text: "Mâine merg ___ medic.", english: "Tomorrow I'm going to the doctor.", others: ["pe", "în", "cu"] },
      { text: "Copiii sunt ___ școală.", english: "The children are at school.", others: ["pe", "de", "cu"] },
      { text: "Ne vedem ___ ora opt.", english: "See you at eight o'clock.", others: ["pe", "în", "din"] },
    ],
    de: [
      { text: "Vreau o cană ___ ceai.", english: "I want a cup of tea.", others: ["la", "pe", "în"] },
      { text: "Mi-e dor ___ familia mea.", english: "I miss my family.", others: ["la", "pe", "cu"] },
      { text: "Am nevoie ___ ajutor.", english: "I need help.", others: ["la", "pe", "cu"] },
    ],
    în: [
      { text: "Locuiesc ___ București de doi ani.", english: "I have lived in Bucharest for two years.", others: ["pe", "de", "cu"] },
      { text: "Laptopul este ___ geantă.", english: "The laptop is in the bag.", others: ["pe", "la", "de"] },
      { text: "___ weekend mergem la munte.", english: "At the weekend we go to the mountains.", others: ["pe", "cu", "din"] },
    ],
    cu: [
      { text: "Beau cafea ___ lapte.", english: "I drink coffee with milk.", others: ["de", "la", "pe"] },
      { text: "Merg la cinema ___ prietenii mei.", english: "I'm going to the cinema with my friends.", others: ["pe", "de", "la"] },
      { text: "Vin la birou ___ autobuzul.", english: "I come to the office by bus.", others: ["pe", "de", "la"] },
    ],
    din: [
      { text: "Sunt ___ Israel.", english: "I am from Israel.", others: ["la", "pe", "cu"] },
      { text: "Am luat o carte ___ bibliotecă.", english: "I took a book from the library.", others: ["pe", "cu", "la"] },
      { text: "Iau o sticlă de apă ___ frigider.", english: "I take a bottle of water out of the fridge.", others: ["pe", "la", "cu"] },
    ],
    pentru: [
      { text: "Acest cadou este ___ tine.", english: "This gift is for you.", others: ["cu", "de", "din"] },
      { text: "Am o întrebare ___ tine.", english: "I have a question for you.", others: ["cu", "din", "lângă"] },
      { text: "Am cumpărat flori ___ mama.", english: "I bought flowers for my mother.", others: ["cu", "la", "din"] },
    ],
    până: [
      { text: "Lucrez ___ la ora cinci.", english: "I work until five o'clock.", others: ["pe", "cu", "din"] },
      { text: "Mergem pe jos ___ la parc.", english: "We walk as far as the park.", others: ["cu", "pe", "în"] },
      { text: "Rămân în Cluj ___ duminică.", english: "I'm staying in Cluj until Sunday.", others: ["cu", "la", "pe"] },
    ],
    despre: [
      { text: "Vorbim ___ vacanță.", english: "We're talking about the holiday.", others: ["lângă", "fără", "până"] },
      { text: "Citesc o carte ___ istoria României.", english: "I'm reading a book about the history of Romania.", others: ["lângă", "fără", "până"] },
      { text: "Ce crezi ___ noul tău coleg?", english: "What do you think about your new colleague?", others: ["lângă", "fără", "până"] },
    ],
    fără: [
      { text: "Beau cafea ___ zahăr.", english: "I drink coffee without sugar.", others: ["cu", "despre", "lângă"] },
      { text: "Nu pot trăi ___ tine.", english: "I can't live without you.", others: ["despre", "lângă", "după"] },
      { text: "Am plecat de acasă ___ umbrelă.", english: "I left home without an umbrella.", others: ["despre", "lângă", "după"] },
    ],
    lângă: [
      { text: "Farmacia este ___ bancă.", english: "The pharmacy is next to the bank.", others: ["despre", "fără", "după"] },
      { text: "Stai ___ mine!", english: "Sit next to me!", others: ["despre", "fără", "până"] },
      { text: "Locuim ___ parc.", english: "We live near the park.", others: ["despre", "fără", "până"] },
    ],
    după: [
      { text: "___ cină ne uităm la un film.", english: "After dinner we watch a film.", others: ["despre", "lângă", "fără"] },
      { text: "Te sun ___ ora șase.", english: "I'll call you after six o'clock.", others: ["despre", "lângă", "fără"] },
      { text: "___ școală, copiii merg în parc.", english: "After school, the children go to the park.", others: ["despre", "lângă", "fără"] },
    ],
    "înainte de": [
      { text: "Mă spăl pe mâini ___ masă.", english: "I wash my hands before the meal.", others: ["după", "lângă", "fără"] },
      { text: "Ajung acasă ___ ora opt.", english: "I'll get home before eight o'clock.", others: ["după", "lângă", "despre"] },
      { text: "Beau o cafea ___ serviciu.", english: "I drink a coffee before work.", others: ["după", "lângă", "despre"] },
    ],
    este: [
      { text: "Maria ___ profesoară de engleză.", english: "Maria is an English teacher.", others: ["și", "de", "la"] },
      { text: "Afară ___ frig astăzi.", english: "It is cold outside today.", others: ["și", "de", "pe"] },
      { text: "Cafeaua ___ prea fierbinte.", english: "The coffee is too hot.", others: ["și", "cu", "de"] },
    ],
    ce: [
      { text: "Nu știu ___ vrei de la mine.", english: "I don't know what you want from me.", others: ["pe", "la", "și"] },
      { text: "Spune-mi ___ ai mâncat azi.", english: "Tell me what you ate today.", others: ["pe", "la", "din"] },
      { text: "Am uitat ___ trebuie să cumpăr.", english: "I forgot what I need to buy.", others: ["pe", "la", "cu"] },
    ],
    care: [
      { text: "Omul ___ vorbește cu Ana este vecinul meu.", english: "The man who is talking to Ana is my neighbour.", others: ["că", "pe", "cu"] },
      { text: "Am găsit cartea pe ___ o căutam.", english: "I found the book I was looking for.", others: ["ce", "că", "la"] },
      { text: "Prietena ___ locuiește în Cluj vine azi.", english: "The friend who lives in Cluj is coming today.", others: ["că", "cu", "pe"] },
    ],
    și: [
      { text: "Am un frate ___ o soră.", english: "I have a brother and a sister.", others: ["dar", "sau", "că"] },
      { text: "Mănânc pâine ___ brânză la micul dejun.", english: "I eat bread and cheese for breakfast.", others: ["dar", "că", "pe"] },
      { text: "El vorbește română ___ engleză.", english: "He speaks Romanian and English.", others: ["dar", "că", "din"] },
    ],
    sau: [
      { text: "Vrei ceai ___ cafea?", english: "Do you want tea or coffee?", others: ["dar", "că", "pe"] },
      { text: "Mergem cu trenul ___ cu mașina?", english: "Are we going by train or by car?", others: ["dar", "că", "de"] },
      { text: "Vin mâine ___ poimâine.", english: "I'm coming tomorrow or the day after tomorrow.", others: ["dar", "că", "pe"] },
    ],
    dar: [
      { text: "Vreau să vin, ___ nu am timp.", english: "I want to come, but I don't have time.", others: ["pe", "sau", "că"], also: ["însă"] },
      { text: "Casa e mică, ___ frumoasă.", english: "The house is small but beautiful.", others: ["că", "la", "pe"], also: ["însă"] },
      { text: "Am sunat-o, ___ nu a răspuns.", english: "I called her, but she didn't answer.", others: ["că", "sau", "pe"], also: ["însă"] },
    ],
    însă: [
      { text: "Casa e veche, ___ foarte frumoasă.", english: "The house is old, but very beautiful.", others: ["deci", "ci", "nici"], also: ["dar"] },
      { text: "Vreau să vin, ___ nu pot.", english: "I want to come, however I can't.", others: ["deci", "ci", "dacă"], also: ["dar"] },
      { text: "Am învățat mult, ___ examenul a fost greu.", english: "I studied a lot, but the exam was hard.", others: ["deci", "ci", "dacă"], also: ["dar"] },
    ],
    ci: [
      { text: "Nu vreau ceai, ___ cafea.", english: "I don't want tea, but coffee.", others: ["dar", "sau", "și"] },
      { text: "Nu e luni, ___ marți.", english: "It isn't Monday, but Tuesday.", others: ["dar", "sau", "deci"] },
      { text: "Nu merg cu mașina, ___ cu trenul.", english: "I'm not going by car, but by train.", others: ["dar", "iar", "sau"] },
    ],
    că: [
      { text: "Știu ___ ești obosit.", english: "I know (that) you are tired.", others: ["ce", "pe", "de"] },
      { text: "Cred ___ va ploua mâine.", english: "I think (that) it will rain tomorrow.", others: ["ce", "care", "pe"] },
      { text: "Mi-a spus ___ nu poate veni.", english: "He told me (that) he can't come.", others: ["care", "pe", "la"] },
    ],
    ca: [
      { text: "Lucrez ___ profesor de matematică.", english: "I work as a maths teacher.", others: ["că", "decât", "iar"] },
      { text: "Ana e la fel de înaltă ___ mine.", english: "Ana is as tall as me.", others: ["că", "decât", "deci"] },
      { text: "Vorbește româna ___ un român adevărat.", english: "He speaks Romanian like a real Romanian.", others: ["că", "decât", "iar"] },
    ],
    să: [
      { text: "Vreau ___ merg la mare.", english: "I want to go to the seaside.", others: ["că", "ca", "iar"] },
      { text: "Trebuie ___ plec acum.", english: "I have to leave now.", others: ["că", "ca", "deci"] },
      { text: "Pot ___ te ajut?", english: "Can I help you?", others: ["că", "ca", "iar"] },
    ],
    dacă: [
      { text: "___ plouă, rămânem acasă.", english: "If it rains, we'll stay at home.", others: ["că", "ca", "deci"] },
      { text: "Nu știu ___ vine Maria.", english: "I don't know if Maria is coming.", others: ["că", "ca", "care"] },
      { text: "___ ai timp, sună-mă.", english: "If you have time, call me.", others: ["că", "ca", "iar"] },
    ],
    când: [
      { text: "Te sun ___ ajung acasă.", english: "I'll call you when I get home.", others: ["ci", "deci", "iar"] },
      { text: "___ plouă, citesc în casă.", english: "When it rains, I read indoors.", others: ["ci", "deci", "iar"] },
      { text: "Mă bucur ___ te văd.", english: "I'm happy when I see you.", others: ["ci", "deci", "iar"] },
    ],
    "pentru că": [
      { text: "Nu vin la petrecere ___ sunt bolnav.", english: "I'm not coming to the party because I'm ill.", others: ["deci", "dacă", "ci"], also: ["fiindcă", "deoarece"] },
      { text: "Am întârziat ___ autobuzul nu a venit.", english: "I was late because the bus didn't come.", others: ["deci", "dacă", "ci"], also: ["fiindcă", "deoarece"] },
      { text: "Învăț română ___ îmi place limba.", english: "I'm learning Romanian because I like the language.", others: ["deci", "dacă", "ci"], also: ["fiindcă", "deoarece"] },
    ],
    fiindcă: [
      { text: "Stau acasă ___ e frig afară.", english: "I'm staying at home because it's cold outside.", others: ["deci", "dacă", "iar"], also: ["deoarece", "pentru că"] },
      { text: "Mănânc acum ___ mi-e foame.", english: "I'm eating now because I'm hungry.", others: ["deci", "dacă", "iar"], also: ["deoarece", "pentru că"] },
      { text: "Nu am sunat ___ nu am avut timp.", english: "I didn't call because I didn't have time.", others: ["deci", "dacă", "iar"], also: ["deoarece", "pentru că"] },
    ],
    deci: [
      { text: "Plouă, ___ iau umbrela.", english: "It's raining, so I'm taking the umbrella.", others: ["ci", "dacă", "nici"] },
      { text: "Sunt obosit, ___ mă culc devreme.", english: "I'm tired, so I'm going to bed early.", others: ["ci", "dacă", "nici"] },
      { text: "Magazinul e închis, ___ mergem mâine.", english: "The shop is closed, so we'll go tomorrow.", others: ["ci", "dacă", "nici"] },
    ],
    iar: [
      { text: "Eu beau ceai, ___ el bea cafea.", english: "I drink tea, while he drinks coffee.", others: ["deci", "ci", "dacă"] },
      { text: "Ana locuiește în Cluj, ___ sora ei în Iași.", english: "Ana lives in Cluj, and her sister in Iași.", others: ["deci", "ci", "dacă"] },
      { text: "Azi lucrez, ___ mâine sunt liber.", english: "Today I'm working, and tomorrow I'm free.", others: ["deci", "ci", "dacă"] },
    ],
    decât: [
      { text: "Ana e mai înaltă ___ mine.", english: "Ana is taller than me.", others: ["că", "iar", "deci"] },
      { text: "Nu am ___ o oră liberă.", english: "I only have one free hour. (literally: I don't have but one free hour)", others: ["că", "iar", "ci"] },
      { text: "Prefer să merg pe jos ___ să iau autobuzul.", english: "I prefer walking to taking the bus.", others: ["că", "iar", "ci"] },
    ],
    numai: [
      { text: "Am ___ zece lei la mine.", english: "I only have ten lei on me.", others: ["chiar", "tot", "nici"], also: ["doar"] },
      { text: "___ Ana știe răspunsul.", english: "Only Ana knows the answer.", others: ["chiar", "nici", "apoi"], also: ["doar"] },
      { text: "Seara mănânc ___ legume.", english: "In the evening I only eat vegetables.", others: ["chiar", "tot", "apoi"], also: ["doar"] },
    ],
    doar: [
      { text: "Vreau ___ o cafea, mulțumesc.", english: "I only want a coffee, thank you.", others: ["nici", "ci", "decât"], also: ["numai"] },
      { text: "Am ___ cinci minute.", english: "I only have five minutes.", others: ["nici", "ci", "apoi"], also: ["numai"] },
      { text: "___ tu mă înțelegi.", english: "Only you understand me.", others: ["nici", "ci", "apoi"], also: ["numai"] },
    ],
    nici: [
      { text: "Nu am ___ timp să mănânc.", english: "I don't even have time to eat.", others: ["chiar", "ci", "tot"] },
      { text: "Eu nu înțeleg și ___ el nu înțelege.", english: "I don't understand, and neither does he.", others: ["chiar", "ci", "tot"] },
      { text: "___ eu nu știu unde e.", english: "I don't know where it is either.", others: ["chiar", "ci", "tot"] },
    ],
    chiar: [
      { text: "Filmul a fost ___ bun.", english: "The film was really good.", others: ["nici", "ci", "decât"] },
      { text: "Vin ___ acum.", english: "I'm coming right now.", others: ["nici", "ci", "decât"] },
      { text: "___ și copiii știu asta.", english: "Even children know this.", others: ["nici", "ci", "decât"] },
    ],
    tot: [
      { text: "Plouă, dar ___ ies la plimbare.", english: "It's raining, but I'm still going for a walk.", others: ["nici", "ci", "decât"] },
      { text: "Și eu locuiesc ___ în Cluj.", english: "I live in Cluj too.", others: ["nici", "ci", "decât"] },
      { text: "E ___ aici, nu a plecat.", english: "He's still here, he hasn't left.", others: ["chiar", "nici", "ci"] },
    ],
    apoi: [
      { text: "Mănânc, ___ mă uit la televizor.", english: "I eat, then I watch TV.", others: ["ci", "decât", "nici"] },
      { text: "Mergem la piață și ___ acasă.", english: "We go to the market and then home.", others: ["ci", "decât", "nici"] },
      { text: "Mai întâi citesc, ___ scriu.", english: "First I read, then I write.", others: ["ci", "decât", "nici"] },
    ],
    atunci: [
      { text: "Dacă ești obosit, ___ du-te la culcare.", english: "If you're tired, then go to bed.", others: ["ci", "decât", "nici"] },
      { text: "Ne-am cunoscut în 2015. ___ locuiam în Cluj.", english: "We met in 2015. At that time I lived in Cluj.", others: ["ci", "decât", "nici"] },
      { text: "Vin la ora cinci. Ne vedem ___!", english: "I'm coming at five o'clock. See you then!", others: ["ci", "decât", "nici"] },
    ],
  },
};

const aFi = {
  present: { eu: ["sunt"], tu: ["ești"], "el/ea": ["este", "e"], noi: ["suntem"], voi: ["sunteți"], "ei/ele": ["sunt"] },
  past: { eu: ["am fost"], tu: ["ai fost"], "el/ea": ["a fost"], noi: ["am fost"], voi: ["ați fost"], "ei/ele": ["au fost"] },
  imperfect: { eu: ["eram"], tu: ["erai"], "el/ea": ["era"], noi: ["eram"], voi: ["erați"], "ei/ele": ["erau"] },
  future: { eu: ["voi fi", "o să fiu", "am să fiu"], tu: ["vei fi", "o să fii", "ai să fii"], "el/ea": ["va fi", "o să fie", "are să fie"], noi: ["vom fi", "o să fim", "avem să fim"], voi: ["veți fi", "o să fiți", "aveți să fiți"], "ei/ele": ["vor fi", "o să fie", "au să fie"] },
} satisfies Record<string, Record<Person, Forms>>;

const aAvea = {
  present: { eu: ["am"], tu: ["ai"], "el/ea": ["are"], noi: ["avem"], voi: ["aveți"], "ei/ele": ["au"] },
  past: { eu: ["am avut"], tu: ["ai avut"], "el/ea": ["a avut"], noi: ["am avut"], voi: ["ați avut"], "ei/ele": ["au avut"] },
  imperfect: { eu: ["aveam"], tu: ["aveai"], "el/ea": ["avea"], noi: ["aveam"], voi: ["aveați"], "ei/ele": ["aveau"] },
  future: { eu: ["voi avea", "o să am"], tu: ["vei avea", "o să ai"], "el/ea": ["va avea", "o să aibă"], noi: ["vom avea", "o să avem"], voi: ["veți avea", "o să aveți"], "ei/ele": ["vor avea", "o să aibă"] },
} satisfies Record<string, Record<Person, Forms>>;

const verbSets: VerbSet[] = [
  {
    slug: "a-fi-present",
    grammarPoint: "a fi — present (sunt)",
    verb: "a fi",
    forms: aFi.present,
    sentences: {
      eu: [
        { text: "Eu ___ acasă acum.", english: "I am at home now." },
        { text: "Eu ___ student la universitate.", english: "I am a student at the university." },
        { text: "Eu ___ foarte obosit astăzi.", english: "I am very tired today." },
      ],
      tu: [
        { text: "Tu ___ prietenul meu cel mai bun.", english: "You are my best friend." },
        { text: "Tu ___ gata de plecare?", english: "Are you ready to leave?" },
        { text: "Unde ___ tu acum?", english: "Where are you now?" },
      ],
      "el/ea": [
        { text: "El ___ medic la spital.", english: "He is a doctor at the hospital." },
        { text: "Ea ___ în bucătărie.", english: "She is in the kitchen." },
        { text: "Cafeaua ___ pe masă.", english: "The coffee is on the table." },
      ],
      noi: [
        { text: "Noi ___ din Israel.", english: "We are from Israel." },
        { text: "Noi ___ în parc cu copiii.", english: "We are in the park with the children." },
        { text: "Noi ___ fericiți aici.", english: "We are happy here." },
      ],
      voi: [
        { text: "Voi ___ frați?", english: "Are you brothers?" },
        { text: "Voi ___ la birou azi?", english: "Are you at the office today?" },
        { text: "Voi ___ foarte amabili.", english: "You are very kind." },
      ],
      "ei/ele": [
        { text: "Ei ___ la mare în vacanță.", english: "They are at the seaside on holiday." },
        { text: "Ele ___ surori.", english: "They are sisters." },
        { text: "Copiii ___ la școală.", english: "The children are at school." },
      ],
    },
  },
  {
    slug: "a-fi-past",
    grammarPoint: "a fi — past (am fost)",
    verb: "a fi",
    forms: aFi.past,
    sentences: {
      eu: [
        { text: "Ieri eu ___ la cinema.", english: "Yesterday I was at the cinema." },
        { text: "Anul trecut eu ___ în Italia.", english: "Last year I was in Italy." },
        { text: "Eu ___ bolnav toată săptămâna trecută.", english: "I was ill all last week." },
      ],
      tu: [
        { text: "Tu ___ vreodată la Cluj?", english: "Have you ever been to Cluj?" },
        { text: "Tu ___ la petrecere aseară?", english: "Were you at the party last night?" },
        { text: "Tu ___ foarte curajos ieri.", english: "You were very brave yesterday." },
      ],
      "el/ea": [
        { text: "El ___ la doctor ieri.", english: "He was at the doctor's yesterday." },
        { text: "Ea ___ profesoară timp de zece ani.", english: "She was a teacher for ten years." },
        { text: "Mama ___ la piață azi-dimineață.", english: "Mum was at the market this morning." },
      ],
      noi: [
        { text: "Noi ___ la mare vara trecută.", english: "We were at the seaside last summer." },
        { text: "Noi ___ colegi timp de trei ani.", english: "We were colleagues for three years." },
        { text: "Noi ___ de două ori la Paris.", english: "We have been to Paris twice." },
      ],
      voi: [
        { text: "Voi ___ la meci duminică?", english: "Were you at the match on Sunday?" },
        { text: "Voi ___ vreodată în România?", english: "Have you ever been to Romania?" },
        { text: "Voi ___ acasă toată ziua ieri?", english: "Were you at home all day yesterday?" },
      ],
      "ei/ele": [
        { text: "Luna trecută ei ___ în vacanță în Grecia.", english: "Last month they were on holiday in Greece." },
        { text: "Ieri ele ___ la cumpărături.", english: "Yesterday they went shopping." },
        { text: "Copiii ___ cuminți azi.", english: "The children were good today." },
      ],
    },
  },
  {
    slug: "a-fi-imperfect",
    grammarPoint: "a fi — imperfect (eram)",
    verb: "a fi",
    forms: aFi.imperfect,
    sentences: {
      eu: [
        { text: "Când eu ___ mic, locuiam la țară.", english: "When I was little, I lived in the countryside." },
        { text: "Eu ___ acasă când ai sunat.", english: "I was at home when you called." },
        { text: "La școală eu ___ foarte timid.", english: "At school I used to be very shy." },
      ],
      tu: [
        { text: "Tu ___ la birou când a venit Ana?", english: "Were you at the office when Ana came?" },
        { text: "Când tu ___ copil, unde locuiai?", english: "When you were a child, where did you live?" },
        { text: "Tu ___ mereu primul la ore.", english: "You always used to be the first one in class." },
      ],
      "el/ea": [
        { text: "El ___ obosit, așa că a plecat devreme.", english: "He was tired, so he left early." },
        { text: "Ea ___ în bucătărie când am intrat.", english: "She was in the kitchen when I came in." },
        { text: "Bunica ___ mereu veselă.", english: "Grandma always used to be cheerful." },
      ],
      noi: [
        { text: "Noi ___ în parc când a început ploaia.", english: "We were in the park when the rain started." },
        { text: "Când noi ___ studenți, mergeam des la teatru.", english: "When we were students, we often went to the theatre." },
        { text: "Pe vremea aceea noi ___ foarte tineri.", english: "Back then we were very young." },
      ],
      voi: [
        { text: "Voi ___ acasă când a venit poștașul?", english: "Were you at home when the postman came?" },
        { text: "Când voi ___ mici, unde locuiați?", english: "When you were little, where did you live?" },
        { text: "Voi ___ mereu împreună la școală.", english: "At school you always used to be together." },
      ],
      "ei/ele": [
        { text: "Ei ___ la masă când am ajuns.", english: "They were at the table when I arrived." },
        { text: "Când ele ___ mici, mergeau des la bunici.", english: "When they were little, they often went to their grandparents'." },
        { text: "Magazinele ___ închise când am ajuns.", english: "The shops were closed when I arrived." },
      ],
    },
  },
  {
    slug: "a-fi-future",
    grammarPoint: "a fi — future (voi fi)",
    verb: "a fi",
    forms: aFi.future,
    sentences: {
      eu: [
        { text: "Mâine eu ___ la birou toată ziua.", english: "Tomorrow I will be at the office all day." },
        { text: "Eu ___ acasă după ora șase.", english: "I will be at home after six o'clock." },
        { text: "Eu ___ gata în zece minute.", english: "I will be ready in ten minutes." },
      ],
      tu: [
        { text: "Tu ___ obosit după drum.", english: "You will be tired after the journey." },
        { text: "Tu ___ la petrecere sâmbătă?", english: "Will you be at the party on Saturday?" },
        { text: "Tu ___ un profesor foarte bun.", english: "You will be a very good teacher." },
      ],
      "el/ea": [
        { text: "El ___ la Cluj săptămâna viitoare.", english: "He will be in Cluj next week." },
        { text: "Ea ___ fericită cu noul ei serviciu.", english: "She will be happy with her new job." },
        { text: "Mâine vremea ___ frumoasă.", english: "Tomorrow the weather will be nice." },
      ],
      noi: [
        { text: "Noi ___ acolo la ora opt.", english: "We will be there at eight o'clock." },
        { text: "Noi ___ în vacanță în august.", english: "We will be on holiday in August." },
        { text: "Din luna viitoare noi ___ vecini.", english: "From next month we will be neighbours." },
      ],
      voi: [
        { text: "Voi ___ acasă diseară?", english: "Will you be at home tonight?" },
        { text: "Voi ___ la mare de Paște?", english: "Will you be at the seaside at Easter?" },
        { text: "Voi ___ mereu bineveniți la noi.", english: "You will always be welcome at our place." },
      ],
      "ei/ele": [
        { text: "Ei ___ aici în cinci minute.", english: "They will be here in five minutes." },
        { text: "Ele ___ la școală până la ora două.", english: "They will be at school until two o'clock." },
        { text: "Copiii ___ foarte bucuroși de cadou.", english: "The children will be very happy with the gift." },
      ],
    },
  },
  {
    slug: "a-avea-present",
    grammarPoint: "a avea — present (am)",
    verb: "a avea",
    forms: aAvea.present,
    sentences: {
      eu: [
        { text: "Eu ___ o mașină roșie.", english: "I have a red car." },
        { text: "Eu ___ doi frați.", english: "I have two brothers." },
        { text: "Eu ___ foame acum.", english: "I am hungry now. (literally: I have hunger)" },
      ],
      tu: [
        { text: "Tu ___ timp mâine?", english: "Do you have time tomorrow?" },
        { text: "Tu ___ dreptate.", english: "You are right. (literally: You have right)" },
        { text: "Tu ___ o pisică?", english: "Do you have a cat?" },
      ],
      "el/ea": [
        { text: "El ___ un câine mare.", english: "He has a big dog." },
        { text: "Ea ___ treizeci de ani.", english: "She is thirty years old. (literally: She has thirty years)" },
        { text: "Apartamentul ___ trei camere.", english: "The flat has three rooms." },
      ],
      noi: [
        { text: "Noi ___ o casă la munte.", english: "We have a house in the mountains." },
        { text: "Noi ___ lecție de română marți.", english: "We have a Romanian lesson on Tuesday." },
        { text: "Noi ___ nevoie de ajutor.", english: "We need help. (literally: We have need of help)" },
      ],
      voi: [
        { text: "Voi ___ copii?", english: "Do you have children?" },
        { text: "Voi ___ bilete pentru concert?", english: "Do you have tickets for the concert?" },
        { text: "Voi ___ sete?", english: "Are you thirsty? (literally: Do you have thirst?)" },
      ],
      "ei/ele": [
        { text: "Ei ___ un apartament în centru.", english: "They have a flat in the centre." },
        { text: "Ele ___ multe prietene.", english: "They have many friends." },
        { text: "Vecinii noștri ___ o grădină frumoasă.", english: "Our neighbours have a beautiful garden." },
      ],
    },
  },
  {
    slug: "a-avea-past",
    grammarPoint: "a avea — past (am avut)",
    verb: "a avea",
    forms: aAvea.past,
    sentences: {
      eu: [
        { text: "Ieri eu ___ o zi grea.", english: "Yesterday I had a hard day." },
        { text: "Eu ___ febră toată noaptea.", english: "I had a fever all night." },
        { text: "Eu ___ noroc la examen.", english: "I was lucky in the exam. (literally: I had luck)" },
      ],
      tu: [
        { text: "Tu ___ o zi bună ieri?", english: "Did you have a good day yesterday?" },
        { text: "Tu ___ timp să citești cartea?", english: "Did you have time to read the book?" },
        { text: "Tu ___ o vacanță frumoasă?", english: "Did you have a nice holiday?" },
      ],
      "el/ea": [
        { text: "El ___ un accident cu bicicleta.", english: "He had an accident on his bike." },
        { text: "Ea ___ o idee foarte bună.", english: "She had a very good idea." },
        { text: "Ana ___ un copil luna trecută.", english: "Ana had a baby last month." },
      ],
      noi: [
        { text: "Noi ___ musafiri aseară.", english: "We had guests last night." },
        { text: "Noi ___ o problemă cu mașina.", english: "We had a problem with the car." },
        { text: "Noi ___ examen de română săptămâna trecută.", english: "We had a Romanian exam last week." },
      ],
      voi: [
        { text: "Voi ___ probleme la aeroport?", english: "Did you have problems at the airport?" },
        { text: "Voi ___ vreme bună în vacanță?", english: "Did you have good weather on holiday?" },
        { text: "Voi ___ o întâlnire ieri?", english: "Did you have a meeting yesterday?" },
      ],
      "ei/ele": [
        { text: "Ei ___ o nuntă mare.", english: "They had a big wedding." },
        { text: "Ele ___ multe teme weekendul trecut.", english: "They had a lot of homework last weekend." },
        { text: "Copiii ___ o zi minunată la grădina zoologică.", english: "The children had a wonderful day at the zoo." },
      ],
    },
  },
  {
    slug: "a-avea-imperfect",
    grammarPoint: "a avea — imperfect (aveam)",
    verb: "a avea",
    forms: aAvea.imperfect,
    sentences: {
      eu: [
        { text: "Când eu ___ zece ani, locuiam în Haifa.", english: "When I was ten, I lived in Haifa." },
        { text: "Eu ___ un câine când eram mic.", english: "I used to have a dog when I was little." },
        { text: "Pe vremea aceea eu ___ părul lung.", english: "Back then I had long hair." },
      ],
      tu: [
        { text: "Tu ___ bicicletă când erai copil?", english: "Did you use to have a bike when you were a child?" },
        { text: "Pe vremea aceea tu ___ mulți prieteni?", english: "Back then, did you have many friends?" },
        { text: "Tu ___ ochelari în liceu?", english: "Did you wear glasses in high school? (literally: have glasses)" },
      ],
      "el/ea": [
        { text: "Pe atunci el ___ o mașină veche.", english: "Back then he had an old car." },
        { text: "Ea ___ mereu o carte în geantă.", english: "She always had a book in her bag." },
        { text: "Casa bunicilor ___ o grădină mare.", english: "My grandparents' house had a big garden." },
      ],
      noi: [
        { text: "Când eram copii, noi ___ o pisică pe nume Mimi.", english: "When we were children, we had a cat called Mimi." },
        { text: "Noi ___ lecții în fiecare dimineață.", english: "We had lessons every morning." },
        { text: "Pe atunci noi ___ puțini bani.", english: "Back then we had little money." },
      ],
      voi: [
        { text: "Voi ___ televizor când erați mici?", english: "Did you use to have a TV when you were little?" },
        { text: "Pe vremea aceea voi ___ un cățel?", english: "Back then, did you have a puppy?" },
        { text: "Voi ___ mereu timp pentru familie.", english: "You always used to have time for family." },
      ],
      "ei/ele": [
        { text: "Pe atunci ei ___ un magazin mic în sat.", english: "Back then they had a small shop in the village." },
        { text: "La școală ele ___ aceeași profesoară.", english: "At school they had the same teacher." },
        { text: "Bunicii mei ___ o vacă și două capre.", english: "My grandparents used to have a cow and two goats." },
      ],
    },
  },
  {
    slug: "a-avea-future",
    grammarPoint: "a avea — future (voi avea)",
    verb: "a avea",
    forms: aAvea.future,
    sentences: {
      eu: [
        { text: "Mâine eu ___ mult de lucru.", english: "Tomorrow I will have a lot of work." },
        { text: "Eu ___ timp după ora cinci.", english: "I will have time after five o'clock." },
        { text: "Anul viitor eu ___ o mașină nouă.", english: "Next year I will have a new car." },
      ],
      tu: [
        { text: "Tu ___ nevoie de o umbrelă.", english: "You will need an umbrella." },
        { text: "Tu ___ o cameră doar pentru tine.", english: "You will have a room just for yourself." },
        { text: "Tu ___ timp să mă ajuți mâine?", english: "Will you have time to help me tomorrow?" },
      ],
      "el/ea": [
        { text: "El ___ un examen greu luni.", english: "He will have a hard exam on Monday." },
        { text: "Ea ___ un copil în martie.", english: "She will have a baby in March." },
        { text: "Noul apartament ___ un balcon mare.", english: "The new flat will have a big balcony." },
      ],
      noi: [
        { text: "Noi ___ musafiri sâmbătă.", english: "We will have guests on Saturday." },
        { text: "Noi ___ o lecție nouă joi.", english: "We will have a new lesson on Thursday." },
        { text: "Noi ___ destui bani pentru vacanță.", english: "We will have enough money for the holiday." },
      ],
      voi: [
        { text: "Voi ___ nevoie de pașapoarte.", english: "You will need passports." },
        { text: "Voi ___ o zi liberă vineri?", english: "Will you have a day off on Friday?" },
        { text: "Voi ___ timp de o cafea după film?", english: "Will you have time for a coffee after the film?" },
      ],
      "ei/ele": [
        { text: "Ei ___ o petrecere mare de ziua lui Dan.", english: "They will have a big party for Dan's birthday." },
        { text: "Ele ___ examene în iunie.", english: "They will have exams in June." },
        { text: "Copiii ___ vacanță toată vara.", english: "The children will have holidays all summer." },
      ],
    },
  },
];

const b1WordSets: WordSet[] = [
  conditionalWords,
  subjunctiveWords,
  relativeWords,
  supineWords,
  passiveWords,
  celWords,
  pluperfectWords,
  reportedWords,
  connectorWords,
];
const b1FormSets: FormSet[] = [conditionalForms, subjunctiveForms, pluperfectForms];

function slugOf(key: string): string {
  return key
    .replaceAll("ă", "aa")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
}

function idOf(set: string, key: string, index: number): string {
  return `${builtinIdPrefix}${set}-${String(index + 1).padStart(2, "0")}-${slugOf(key)}`;
}

const shared = {
  position: 0,
  skill: "language",
  topic: null,
  points: 0.4,
  source: "generated",
  teacherChecked: false,
  version: 1,
} as const;

function wordItems(set: WordSet) {
  return Object.entries(set.words).flatMap(([word, sentences]) =>
    sentences.map((sentence, index) => {
      const id = idOf(set.slug, word, index);
      return {
        ...shared,
        id,
        groupId: id,
        part: "E",
        grammarPoint: set.grammarPoint,
        itemType: "word_bank",
        payload: {
          instruction: recommendedInstruction.word_bank,
          text: sentence.text,
          english: sentence.english,
          bank: [word, ...(sentence.also ?? []), ...sentence.others].sort(
            (a, b) => a.localeCompare(b, "ro"),
          ),
        },
        answerKey: { accept: [word, ...(sentence.also ?? [])] },
      };
    }),
  );
}

function formItems(set: FormSet) {
  return persons.flatMap((person) =>
    set.sentences[person].map((sentence, index) => {
      const id = idOf(set.slug, person, index);
      return {
        ...shared,
        id,
        groupId: id,
        part: "B",
        grammarPoint: set.grammarPoint,
        itemType: "bracket_form",
        payload: {
          instruction: recommendedInstruction.bracket_form,
          text: sentence.text.replace("___", `___ (${sentence.verb})`),
          english: sentence.english,
          bracket: sentence.verb,
        },
        answerKey: { accept: sentence.forms },
      };
    }),
  );
}

function verbItems(set: VerbSet) {
  const sentences = Object.fromEntries(
    persons.map((person) => [
      person,
      set.sentences[person].map((sentence) => ({
        ...sentence,
        verb: set.verb,
        forms: set.forms[person],
      })),
    ]),
  ) as FormSet["sentences"];
  return formItems({ ...set, sentences });
}

export const grammarSetItems: readonly ExamItem[] = examItemSchema
  .array()
  .parse([
    ...wordItems(questionWords),
    ...wordItems(connectionWords),
    ...verbSets.flatMap(verbItems),
    ...b1WordSets.flatMap(wordItems),
    ...b1FormSets.flatMap(formItems),
  ]);
