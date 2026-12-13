import type { WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const reportedWords: WordSet = {
  slug: "b1-reported",
  grammarPoint: b1GrammarPoint.reported,
  words: {
    că: [
      { text: "„Am pierdut ultimul autobuz.” → Soțul meu a sunat și a recunoscut ___ a pierdut ultimul autobuz.", english: "“I've missed the last bus.” → My husband called and admitted he had missed the last bus.", others: ["dacă", "să", "ce"] },
      { text: "„Farmacia de pe colț e închisă.” → Un vecin m-a avertizat ___ farmacia de pe colț e închisă.", english: "“The chemist's on the corner is closed.” → A neighbour warned me that the chemist's on the corner was closed.", others: ["dacă", "să", "unde"] },
      { text: "„Nu pot veni la ședință.” → Colegul meu ne-a anunțat ___ nu poate veni la ședință.", english: "“I can't come to the meeting.” → My colleague let us know that he couldn't come to the meeting.", others: ["dacă", "să", "ce"] },
    ],
    dacă: [
      { text: "„Ai terminat raportul?” → Șeful m-a întrebat ___ am terminat raportul.", english: "“Have you finished the report?” → The boss asked me if I had finished the report.", others: ["că", "să", "ce"] },
      { text: "„Aveți camere libere?” → Am sunat la hotel și am întrebat ___ au camere libere.", english: "“Do you have any rooms available?” → I called the hotel and asked if they had any rooms available.", others: ["că", "să", "încotro"] },
      { text: "„Te doare ceva?” → Medicul m-a întrebat ___ mă doare ceva.", english: "“Does anything hurt?” → The doctor asked me if anything hurt.", others: ["că", "să", "cine"] },
    ],
    să: [
      { text: "„Sună-mă când ajungi!” → Mama mi-a spus ___ o sun când ajung.", english: "“Call me when you get there!” → Mum told me to call her when I got there.", others: ["că", "dacă", "unde"] },
      { text: "„Nu uitați pașapoartele!” → Ghidul ne-a rugat ___ nu uităm pașapoartele.", english: "“Don't forget your passports!” → The guide asked us not to forget our passports.", others: ["că", "dacă", "când"] },
      { text: "„Luați câte o pastilă dimineața!” → Medicul i-a recomandat bunicii ___ ia câte o pastilă dimineața.", english: "“Take one tablet every morning!” → The doctor advised Grandma to take one tablet every morning.", others: ["că", "dacă", "unde"] },
    ],
    unde: [
      { text: "„Unde se află primăria?” → O doamnă în vârstă m-a întrebat ___ se află primăria.", english: "“Where is the town hall?” → An elderly lady asked me where the town hall was.", others: ["dacă", "că", "când"] },
      { text: "„Unde ai pus încărcătorul?” → Fiul meu m-a întrebat ___ am pus încărcătorul.", english: "“Where did you put the charger?” → My son asked me where I had put the charger.", others: ["că", "să", "cât"] },
      { text: "„Unde locuiește acum fiica dumneavoastră?” → Vecina m-a întrebat ___ locuiește acum fiica mea.", english: "“Where does your daughter live now?” → My neighbour asked me where my daughter lived now.", others: ["că", "să", "când"] },
    ],
    vine: [
      { text: "„Vin la tine după serviciu.” → Prietena mea a spus că ___ la mine după serviciu.", english: "“I'll come to your place after work.” → My friend said she would come to my place after work.", others: ["vin", "vii", "venim"] },
      { text: "„Nu vin la petrecere, sunt răcit.” → Vărul meu ne-a scris că nu ___ la petrecere, fiindcă e răcit.", english: "“I'm not coming to the party, I've got a cold.” → My cousin wrote to us that he wasn't coming to the party because he had a cold.", others: ["vin", "veniți", "vii"] },
      { text: "„Vin cu trenul de la Iași.” → Tata ne-a anunțat la telefon că ___ cu trenul de la Iași.", english: "“I'm coming on the train from Iași.” → Dad told us on the phone that he was coming on the train from Iași.", others: ["vin", "venim", "vii"] },
    ],
    acolo: [
      { text: "„Aici plouă de o săptămână.” → Prietenul meu din Londra mi-a spus la telefon că ___ plouă de o săptămână.", english: "“It's been raining here for a week.” → My friend in London told me on the phone that it had been raining there for a week.", others: ["aici", "încoace", "unde"] },
      { text: "„Locuiesc aici de cincizeci de ani.” → În vacanță, un bătrân din sat mi-a povestit că locuiește ___ de cincizeci de ani.", english: "“I've lived here for fifty years.” → On holiday, an old man in the village told me he had lived there for fifty years.", others: ["aici", "încolo", "dacă"] },
      { text: "„Aici mâncarea e foarte bună.” → Sora mea mi-a scris din Grecia că ___ mâncarea e foarte bună.", english: "“The food here is very good.” → My sister wrote to me from Greece that the food there was very good.", others: ["aici", "unde", "dacă"] },
    ],
    "a doua zi": [
      { text: "„Mâine am o programare la dentist.” → Săptămâna trecută, colega mea mi-a spus că are o programare la dentist ___.", english: "“I have a dentist's appointment tomorrow.” → Last week my colleague told me she had a dentist's appointment the next day.", others: ["mâine", "cu o zi înainte", "în ziua aceea"] },
      { text: "„Vă sun mâine dimineață.” → Lunea trecută, instalatorul ne-a promis că ne sună ___ dimineață.", english: "“I'll call you tomorrow morning.” → Last Monday the plumber promised to call us the next morning.", others: ["mâine", "ieri", "cu o zi înainte"] },
      { text: "„Mâine e ziua mea.” → Luna trecută, în tren, o doamnă mi-a spus că ___ e ziua ei.", english: "“Tomorrow is my birthday.” → Last month, on the train, a lady told me that the next day was her birthday.", others: ["mâine", "ieri", "în ziua aceea"] },
    ],
    "cu o zi înainte": [
      { text: "„Ieri am fost la nunta fratelui meu.” → La ședința de lunea trecută, șeful ne-a povestit că a fost ___ la nunta fratelui său.", english: "“Yesterday I was at my brother's wedding.” → At last Monday's meeting, the boss told us he had been at his brother's wedding the day before.", others: ["ieri", "a doua zi", "mâine"] },
      { text: "„Ieri mi-am pierdut portofelul în autobuz.” → Vinerea trecută, o prietenă mi-a povestit că și-a pierdut portofelul în autobuz ___.", english: "“I lost my wallet on the bus yesterday.” → Last Friday a friend told me she had lost her wallet on the bus the day before.", others: ["ieri", "a doua zi", "în ziua aceea"] },
      { text: "„Am trimis actele ieri.” → Săptămâna trecută, funcționara de la primărie mi-a spus că a trimis actele ___.", english: "“I sent the documents yesterday.” → Last week the clerk at the town hall told me she had sent the documents the day before.", others: ["ieri", "mâine", "a doua zi"] },
    ],
  },
};
