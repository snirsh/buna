import type { FormSet, WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const conditionalWords: WordSet = {
  slug: "b1-conditional",
  grammarPoint: b1GrammarPoint.conditional,
  words: {
    "aș merge": [
      { text: "Dacă n-aș avea febră, ___ și eu la petrecerea de la birou.", english: "If I didn't have a fever, I would go to the office party too.", others: ["ai merge", "merg", "voi merge"] },
      { text: "Eu ___ cu trenul, dar e mult mai scump decât autobuzul.", english: "I would go by train, but it's much more expensive than the bus.", others: ["ai merge", "ar merge", "aș mers"] },
      { text: "Dacă firma mi-ar plăti drumul, eu ___ bucuros la conferința din Cluj.", english: "If the company paid for my travel, I would happily go to the conference in Cluj.", others: ["ar merge", "voi merge", "am mers"] },
    ],
    "ai putea": [
      { text: "Tu ___ să-mi împrumuți mașina sâmbătă dimineață?", english: "Could you lend me your car on Saturday morning?", others: ["aș putea", "ați putea", "ar putea"] },
      { text: "Dacă ai învăța puțin în fiecare zi, ___ să iei examenul fără probleme.", english: "If you studied a little every day, you could pass the exam without any problems.", others: ["aș putea", "poți", "vei putea"] },
      { text: "Dacă vrei să slăbești, ___ să mergi la sală de două ori pe săptămână.", english: "If you want to lose weight, you could go to the gym twice a week.", others: ["aș putea", "ați putea", "ai putut"] },
    ],
    "ar trebui": [
      { text: "Dacă ai fi șeful echipei, ce ___ să schimbi mai întâi?", english: "If you were the team leader, what would you need to change first?", others: ["trebuie", "va trebui", "a trebuit"] },
      { text: "Copiii ___ să rămână acasă, dacă ar ninge mâine.", english: "The children would have to stay at home if it snowed tomorrow.", others: ["trebuie", "va trebui", "a trebuit"] },
      { text: "Dacă vecinii n-ar face atâta gălăgie, nu ___ să ne mutăm.", english: "If the neighbours didn't make so much noise, we wouldn't have to move.", others: ["trebuie", "va trebui", "a trebuit"] },
    ],
    "ați putea": [
      { text: "Domnule doctor, ___ să-mi scrieți rețeta și pentru luna viitoare?", english: "Doctor, could you also write me the prescription for next month?", others: ["ai putea", "aș putea", "am putea"] },
      { text: "Dacă ați pleca mai devreme de acasă, ___ să prindeți autobuzul de șapte.", english: "If you left home earlier, you could catch the seven o'clock bus.", others: ["puteți", "veți putea", "ați putut"] },
      { text: "___ să închideți fereastra, vă rog? E cam frig aici.", english: "Could you close the window, please? It's rather cold in here.", others: ["ai putea", "aș putea", "ar putea"] },
    ],
    "am cumpăra": [
      { text: "Dacă am câștiga la loto, noi ___ o casă lângă mare.", english: "If we won the lottery, we would buy a house by the sea.", others: ["cumpărăm", "vom cumpăra", "am cumpărat"] },
      { text: "Noi ___ bucuroși o casă la țară, dar nu găsim nimic potrivit.", english: "We would gladly buy a house in the countryside, but we can't find anything suitable.", others: ["aș cumpăra", "ar cumpăra", "am cumpărat"] },
      { text: "Dacă magazinul ar avea reduceri azi, ___ și noi un frigider nou.", english: "If the shop had a sale on today, we would buy a new fridge too.", others: ["cumpărăm", "ar cumpăra", "am cumpărat"] },
    ],
    "aș fi venit": [
      { text: "Dacă m-ai fi anunțat ieri, eu ___ să te ajut la mutare.", english: "If you had told me yesterday, I would have come to help you with the move.", others: ["aș venit", "am venit", "ai fi venit"] },
      { text: "Eu ___ la nunta voastră, dar am avut febră toată săptămâna.", english: "I would have come to your wedding, but I had a fever all week.", others: ["aș venit", "ar fi venit", "ai fi venit"] },
      { text: "De ce nu m-ai sunat aseară? Eu ___ imediat să te iau cu mașina.", english: "Why didn't you call me last night? I would have come straight away to pick you up in the car.", others: ["aș venit", "ai fi venit", "ar fi venit"] },
    ],
    "ar fi fost": [
      { text: "Dacă ar fi plouat ieri, meciul ___ amânat.", english: "If it had rained yesterday, the match would have been postponed.", others: ["a fost", "ar fost", "aș fi fost"] },
      { text: "Excursia ___ perfectă, dacă nu s-ar fi stricat autocarul pe drum.", english: "The trip would have been perfect if the coach hadn't broken down on the way.", others: ["a fost", "va fi", "ai fi fost"] },
      { text: "Sora mea ___ o profesoară foarte bună, dar a ales să devină avocată.", english: "My sister would have made a very good teacher, but she chose to become a lawyer.", others: ["aș fi fost", "ai fi fost", "ar fost"] },
    ],
    "am fi plecat": [
      { text: "Dacă am fi știut de grevă, noi ___ cu o zi mai devreme.", english: "If we had known about the strike, we would have left a day earlier.", others: ["am plecat", "aș fi plecat", "ați fi plecat"] },
      { text: "Noi ___ la mare luna trecută, dar șeful nu ne-a dat concediu.", english: "We would have gone to the seaside last month, but the boss didn't give us any leave.", others: ["vom pleca", "ar fi plecat", "ați fi plecat"] },
      { text: "Dacă nu s-ar fi îmbolnăvit copilul, noi ___ în Grecia sâmbăta trecută.", english: "If our child hadn't fallen ill, we would have left for Greece last Saturday.", others: ["am plecat", "vom pleca", "aș fi plecat"] },
    ],
  },
};

export const conditionalForms: FormSet = {
  slug: "b1-conditional-forms",
  grammarPoint: b1GrammarPoint.conditional,
  sentences: {
    eu: [
      { text: "Dacă mâine aș avea o zi liberă, eu ___ toate geamurile din apartament.", english: "If I had a day off tomorrow, I would wash all the windows in the flat.", verb: "a spăla", forms: ["aș spăla"] },
      { text: "În locul tău, eu ___ mâine o mărire de salariu.", english: "If I were you, I would ask for a pay rise tomorrow.", verb: "a cere", forms: ["aș cere"] },
      { text: "Dacă aș fi plecat mai devreme de la birou, eu ___ ieri autobuzul de ora cinci.", english: "If I had left the office earlier, I would have caught the five o'clock bus yesterday.", verb: "a prinde", forms: ["aș fi prins"] },
    ],
    tu: [
      { text: "Dacă diseară te-ai culca devreme, tu ___ mâine mai puține greșeli la serviciu.", english: "If you went to bed early tonight, you would make fewer mistakes at work tomorrow.", verb: "a face", forms: ["ai face"] },
      { text: "Dacă ai avea mașină, tu ___ mâine bagajele la aeroport?", english: "If you had a car, would you take the luggage to the airport tomorrow?", verb: "a duce", forms: ["ai duce"] },
      { text: "Dacă ai fi învățat mai mult, tu ___ examenul de luna trecută.", english: "If you had studied more, you would have passed last month's exam.", verb: "a lua", forms: ["ai fi luat"] },
    ],
    "el/ea": [
      { text: "Fratele meu ___ mâine acasă, dacă n-ar avea o ședință importantă.", english: "My brother would stay at home tomorrow if he didn't have an important meeting.", verb: "a rămâne", forms: ["ar rămâne"] },
      { text: "Dacă firma ar avea bani, șeful ___ un programator nou chiar de luna viitoare.", english: "If the company had the money, the boss would hire a new programmer from next month.", verb: "a angaja", forms: ["ar angaja"] },
      { text: "Dacă n-ar fi fost ceață, avionul ___ aseară la timp.", english: "If it hadn't been foggy, the plane would have landed on time last night.", verb: "a ateriza", forms: ["ar fi aterizat"] },
    ],
    noi: [
      { text: "Dacă am avea o grădină, noi ___ la vară roșii și castraveți.", english: "If we had a garden, we would plant tomatoes and cucumbers next summer.", verb: "a planta", forms: ["am planta"] },
      { text: "Dacă mâine n-ar ploua, noi ___ la munte cu trenul de dimineață.", english: "If it didn't rain tomorrow, we would leave for the mountains on the morning train.", verb: "a pleca", forms: ["am pleca"] },
      { text: "Dacă am fi avut bilete, noi ___ aseară la concert.", english: "If we had had tickets, we would have gone to the concert last night.", verb: "a merge", forms: ["am fi mers"] },
    ],
    voi: [
      { text: "Dacă ați avea timp mâine, voi ___ cu noi la grădina zoologică?", english: "If you had time tomorrow, would you come to the zoo with us?", verb: "a veni", forms: ["ați veni"] },
      { text: "Voi ___ acum un apartament în Cluj, dacă prețurile ar fi mai mici?", english: "Would you buy a flat in Cluj now if prices were lower?", verb: "a cumpăra", forms: ["ați cumpăra"] },
      { text: "Dacă ați fi rezervat din timp, voi ___ vara trecută o cameră cu vedere la mare.", english: "If you had booked in advance, you would have got a room with a sea view last summer.", verb: "a primi", forms: ["ați fi primit"] },
    ],
    "ei/ele": [
      { text: "Dacă ar avea bani, părinții mei ___ la anul în Japonia.", english: "If they had the money, my parents would travel to Japan next year.", verb: "a călători", forms: ["ar călători"] },
      { text: "Copiii ___ mâine toată ziua în parc, dacă ar fi mai cald.", english: "The children would spend all day in the park tomorrow if it were warmer.", verb: "a sta", forms: ["ar sta"] },
      { text: "Dacă ar fi plecat la timp, prietenii noștri ___ ieri înainte de furtună.", english: "If they had left on time, our friends would have arrived yesterday before the storm.", verb: "a ajunge", forms: ["ar fi ajuns"] },
    ],
  },
};
