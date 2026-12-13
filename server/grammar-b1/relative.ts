import type { WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const relativeWords: WordSet = {
  slug: "b1-relative",
  grammarPoint: b1GrammarPoint.relative,
  words: {
    care: [
      { text: "Autobuzul ___ merge la aeroport pleacă din fața gării.", english: "The bus that goes to the airport leaves from in front of the station.", others: ["pe care", "cine", "al cărui"] },
      { text: "Medicul ___ m-a consultat ieri mi-a dat o rețetă nouă.", english: "The doctor who examined me yesterday gave me a new prescription.", others: ["pe care", "unde", "cine"] },
      { text: "Am o colegă ___ vorbește foarte bine ebraica.", english: "I have a colleague who speaks Hebrew very well.", others: ["pe care", "unde", "a cărei"] },
    ],
    "pe care": [
      { text: "Mașina ___ am cumpărat-o anul trecut consumă prea mult.", english: "The car we bought last year uses too much fuel.", others: ["care", "pe cine", "unde"] },
      { text: "Apartamentul ___ l-am vizitat ieri e prea departe de birou.", english: "The flat we viewed yesterday is too far from the office.", others: ["care", "pe cine", "cine"] },
      { text: "Colegii noi, ___ i-am cunoscut la ședința de luni, par foarte simpatici.", english: "The new colleagues, whom I met at Monday's meeting, seem very nice.", others: ["care", "pe cine", "cine"] },
    ],
    unde: [
      { text: "Orașul ___ m-am născut e la două ore de București.", english: "The town where I was born is two hours from Bucharest.", others: ["care", "pe care", "ce"] },
      { text: "Am găsit în sfârșit un magazin ___ se vând produse din Israel.", english: "I've finally found a shop where Israeli products are sold.", others: ["care", "cine", "ce"] },
      { text: "Ne-am întors la restaurantul ___ am sărbătorit nunta acum zece ani.", english: "We went back to the restaurant where we celebrated our wedding ten years ago.", others: ["care", "pe care", "cine"] },
    ],
    când: [
      { text: "Îmi amintesc bine ziua ___ am ajuns prima dată în România.", english: "I remember well the day I first arrived in Romania.", others: ["care", "pe care", "cine"] },
      { text: "Sunt zile ___ nu am chef să ies din casă.", english: "There are days when I don't feel like leaving the house.", others: ["care", "pe care", "ce"] },
      { text: "Vara e perioada ___ vin cei mai mulți turiști la mare.", english: "Summer is the time when most tourists come to the seaside.", others: ["care", "pe care", "cine"] },
    ],
    ce: [
      { text: "Tot ___ am cumpărat azi a costat peste două sute de lei.", english: "Everything I bought today cost over two hundred lei.", others: ["care", "pe care", "cine"] },
      { text: "N-am înțeles nimic din ___ mi-a explicat funcționarul.", english: "I didn't understand anything the clerk explained to me.", others: ["care", "pe care", "cine"] },
      { text: "Fă ___ crezi că e mai bine pentru tine.", english: "Do what you think is best for you.", others: ["pe care", "cine", "unde"] },
    ],
    "cel care": [
      { text: "___ a uitat umbrela în birou este colegul meu nou.", english: "The one who left the umbrella in the office is my new colleague.", others: ["cea care", "cei care", "cele care"] },
      { text: "Din cele două apartamente, ___ are balcon e mai scump.", english: "Of the two flats, the one with a balcony is more expensive.", others: ["cea care", "cei care", "cele care"] },
      { text: "Domnul de la recepție e ___ ți-a găsit portofelul.", english: "The man at reception is the one who found your wallet.", others: ["cea care", "cei care", "cele care"] },
    ],
    "al cărui": [
      { text: "Am un vecin ___ câine latră toată noaptea.", english: "I have a neighbour whose dog barks all night.", others: ["a cărui", "al cărei", "ai cărui"] },
      { text: "Hotelul ___ restaurant ne-a plăcut atât de mult s-a închis.", english: "The hotel whose restaurant we liked so much has closed.", others: ["a cărui", "al cărei", "al căror"] },
      { text: "Medicul ___ cabinet e lângă farmacie lucrează și sâmbăta.", english: "The doctor whose surgery is next to the pharmacy also works on Saturdays.", others: ["a cărei", "ai cărui", "al căror"] },
    ],
    "a cărei": [
      { text: "Colega mea, ___ fiică s-a născut luna trecută, e în concediu de maternitate.", english: "My colleague, whose daughter was born last month, is on maternity leave.", others: ["al cărei", "a cărui", "ale cărei"] },
      { text: "Am închiriat o cameră ___ fereastră dă spre parc.", english: "We rented a room whose window looks out onto the park.", others: ["al cărei", "a cărui", "a căror"] },
      { text: "Firma ___ ofertă a fost cea mai bună a primit contractul.", english: "The company whose offer was the best got the contract.", others: ["al cărui", "a căror", "ai cărei"] },
    ],
    "ai căror": [
      { text: "Vecinii ___ copii fac gălăgie seara sunt de fapt foarte drăguți.", english: "The neighbours whose children are noisy in the evening are actually very nice.", others: ["ale căror", "ai cărui", "al căror"] },
      { text: "Turiștii ___ bani au fost furați în tren au mers la poliție.", english: "The tourists whose money was stolen on the train went to the police.", others: ["ale căror", "ai cărui", "a căror"] },
      { text: "Sunt multe familii ___ copii nu au loc la grădiniță.", english: "There are many families whose children have no place at nursery.", others: ["ale căror", "ai cărei", "ale cărei"] },
    ],
    "ale căror": [
      { text: "Am vizitat două blocuri ___ apartamente au fost renovate recent.", english: "We visited two blocks of flats whose apartments were recently renovated.", others: ["ai căror", "ale cărui", "a căror"] },
      { text: "Profesorii ___ cursuri sunt online au mai mulți studenți.", english: "Teachers whose courses are online have more students.", others: ["ai căror", "al cărui", "ale cărei"] },
      { text: "Am câteva prietene ___ rude locuiesc în Israel.", english: "I have a few friends whose relatives live in Israel.", others: ["ai căror", "a cărei", "ale cărei"] },
    ],
  },
};
