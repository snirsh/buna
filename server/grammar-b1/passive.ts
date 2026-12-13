import type { WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const passiveWords: WordSet = {
  slug: "b1-passive",
  grammarPoint: b1GrammarPoint.passive,
  words: {
    construită: [
      { text: "Școala din satul nostru a fost ___ acum cincizeci de ani.", english: "The school in our village was built fifty years ago.", others: ["construit", "construiți", "construite"] },
      { text: "Noua stație de metrou va fi ___ până în 2028.", english: "The new metro station will be built by 2028.", others: ["construit", "construiți", "construite"] },
      { text: "Casa bunicilor a fost ___ de bunicul meu cu mâinile lui.", english: "My grandparents' house was built by my grandfather with his own hands.", others: ["construit", "construiți", "construite"] },
    ],
    invitați: [
      { text: "Toți vecinii au fost ___ la botezul fetiței.", english: "All the neighbours were invited to the little girl's christening.", others: ["invitat", "invitată", "invitate"] },
      { text: "Părinții sunt ___ la ședința de la școală joi seara.", english: "Parents are invited to the school meeting on Thursday evening.", others: ["invitat", "invitată", "invitate"] },
      { text: "Colegii din Israel vor fi ___ la conferința de la Cluj.", english: "The colleagues from Israel will be invited to the conference in Cluj.", others: ["invitat", "invitată", "invitate"] },
    ],
    vândute: [
      { text: "Toate biletele pentru concert au fost ___ în două ore.", english: "All the tickets for the concert were sold in two hours.", others: ["vândut", "vândută", "vânduți"] },
      { text: "Apartamentele din blocul nou sunt deja ___.", english: "The flats in the new block have already been sold.", others: ["vândut", "vândută", "vânduți"] },
      { text: "Roșiile astea sunt ___ direct de producători din Buzău.", english: "These tomatoes are sold directly by growers from Buzău.", others: ["vândut", "vândută", "vânduți"] },
    ],
    "a fost": [
      { text: "Ieri, drumul spre munte ___ închis din cauza zăpezii.", english: "Yesterday the road to the mountains was closed because of the snow.", others: ["au fost", "va fi", "este"] },
      { text: "Contractul ___ semnat de ambele părți săptămâna trecută.", english: "The contract was signed by both parties last week.", others: ["au fost", "vor fi", "sunt"] },
      { text: "Pacientul ___ operat aseară și acum se simte bine.", english: "The patient was operated on last night and is feeling fine now.", others: ["au fost", "va fi", "este"] },
    ],
    "au fost": [
      { text: "Anul trecut, salariile ___ mărite cu zece la sută.", english: "Last year salaries were raised by ten per cent.", others: ["a fost", "vor fi", "sunt"] },
      { text: "Zborurile spre Tel Aviv ___ anulate ieri din cauza furtunii.", english: "The flights to Tel Aviv were cancelled yesterday because of the storm.", others: ["a fost", "va fi", "sunt"] },
      { text: "Copiii ___ vaccinați luna trecută la medicul de familie.", english: "The children were vaccinated last month at the family doctor's.", others: ["a fost", "vor fi", "este"] },
    ],
    "va fi": [
      { text: "Mâine, apa caldă ___ oprită între orele 9 și 14.", english: "Tomorrow the hot water will be cut off between 9 am and 2 pm.", others: ["vor fi", "a fost", "au fost"] },
      { text: "Rezultatul analizelor ___ trimis pe e-mail săptămâna viitoare.", english: "The test result will be sent by e-mail next week.", others: ["vor fi", "a fost", "au fost"] },
      { text: "Noul pod ___ deschis circulației anul viitor.", english: "The new bridge will be opened to traffic next year.", others: ["vor fi", "a fost", "au fost"] },
    ],
    "se vinde": [
      { text: "Apartamentul de la etajul doi ___ mobilat.", english: "The flat on the second floor is being sold furnished.", others: ["se vând", "s-au vândut", "se vor vinde"] },
      { text: "Aici nu ___ alcool după ora 22.", english: "No alcohol is sold here after 10 pm.", others: ["se vând", "s-au vândut", "se vor vinde"] },
      { text: "Brânza asta ___ doar la piață, nu și la supermarket.", english: "This cheese is only sold at the market, not at the supermarket.", others: ["se vând", "s-au vândut", "se vor vinde"] },
    ],
    "se vând": [
      { text: "La chioșcul din stație ___ și cartele de autobuz.", english: "Bus passes are also sold at the kiosk at the stop.", others: ["se vinde", "s-a vândut", "se va vinde"] },
      { text: "Casele din zona asta ___ foarte greu.", english: "Houses in this area are very hard to sell.", others: ["se vinde", "s-a vândut", "se va vinde"] },
      { text: "Biletele pentru meci ___ doar online.", english: "Tickets for the match are only sold online.", others: ["se vinde", "s-a vândut", "se va vinde"] },
    ],
    "de către": [
      { text: "Hoțul a fost arestat ___ poliție la două zile după furt.", english: "The thief was arrested by the police two days after the theft.", others: ["pentru", "cu", "din cauza"] },
      { text: "Proiectul a fost aprobat ___ consiliul local luna trecută.", english: "The project was approved by the local council last month.", others: ["cu", "din cauza", "datorită"] },
      { text: "Bolnavul a fost consultat ___ trei medici înainte de operație.", english: "The patient was examined by three doctors before the operation.", others: ["pentru", "din cauza", "datorită"] },
    ],
  },
};
