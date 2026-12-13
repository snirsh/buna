import type { FormSet, WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const pluperfectWords: WordSet = {
  slug: "b1-pluperfect",
  grammarPoint: b1GrammarPoint.pluperfect,
  words: {
    fusesem: [
      { text: "Înainte să vin în România, eu nu ___ niciodată la munte iarna.", english: "Before I came to Romania, I had never been to the mountains in winter.", others: ["fusese", "fuseserăm", "sunt"] },
      { text: "Când m-am mutat la Cluj, eu ___ deja acolo de două ori.", english: "When I moved to Cluj, I had already been there twice.", others: ["fuseseși", "fuseseră", "voi fi"] },
      { text: "Eu ___ la medic cu o zi înainte, așa că aveam deja rețeta.", english: "I had been to the doctor the day before, so I already had the prescription.", others: ["fusese", "fuseserăți", "voi fi"] },
    ],
    făcusem: [
      { text: "Când m-a sunat soțul meu, eu ___ deja cumpărăturile.", english: "When my husband called me, I had already done the shopping.", others: ["făcuse", "făcuserăți", "fac"] },
      { text: "Eu ___ o greșeală în formular, așa că funcționara mi l-a dat înapoi.", english: "I had made a mistake on the form, so the clerk gave it back to me.", others: ["făcuseși", "făcuseră", "voi face"] },
      { text: "La aeroport am aflat că eu ___ rezervarea pentru o altă dată.", english: "At the airport I found out that I had made the booking for a different date.", others: ["făcuse", "făcuserăm", "fac"] },
    ],
    citiseși: [
      { text: "Tu ___ deja cartea când a apărut filmul?", english: "Had you already read the book when the film came out?", others: ["citisem", "citiseră", "citești"] },
      { text: "Când ai semnat contractul, tu ___ toate condițiile de la final?", english: "When you signed the contract, had you read all the terms at the end?", others: ["citiserăm", "citise", "vei citi"] },
      { text: "Ai înțeles imediat exercițiul, pentru că tu ___ regula cu o seară înainte.", english: "You understood the exercise straight away because you had read the rule the evening before.", others: ["citisem", "citiserăți", "citești"] },
    ],
    avusese: [
      { text: "Vecina mea ___ o operație cu o lună înainte, așa că nu putea urca scările.", english: "My neighbour had had an operation a month before, so she couldn't climb the stairs.", others: ["avusesem", "avuseseră", "are"] },
      { text: "Mihai nu ___ niciodată un câine până când copiii lui l-au convins să adopte unul.", english: "Mihai had never had a dog until his children persuaded him to adopt one.", others: ["avuseserăm", "avuseseși", "va avea"] },
      { text: "Când am ajuns la cabinet, medicul ___ deja trei urgențe în dimineața aceea.", english: "When I got to the surgery, the doctor had already had three emergencies that morning.", others: ["avusesem", "avuseserăți", "are"] },
    ],
    mâncase: [
      { text: "Când am ajuns acasă, fratele meu ___ toată pizza.", english: "When I got home, my brother had eaten the whole pizza.", others: ["mâncasem", "mâncaserăm", "mănâncă"] },
      { text: "Fetița nu ___ nimic de dimineață, de aceea plângea.", english: "The little girl hadn't eaten anything since the morning; that's why she was crying.", others: ["mâncaseși", "mâncaseră", "va mânca"] },
      { text: "Bunicul ___ prea multe sarmale la prânz, așa că seara se simțea rău.", english: "Grandad had eaten too many sarmale at lunch, so in the evening he felt ill.", others: ["mâncasem", "mâncaserăți", "va mânca"] },
    ],
    plecaseră: [
      { text: "Când am ajuns la petrecere, invitații ___ deja acasă.", english: "When I got to the party, the guests had already gone home.", others: ["plecasem", "plecaserăm", "pleacă"] },
      { text: "Colegii mei ___ în concediu, așa că am rămas singur în birou toată săptămâna.", english: "My colleagues had gone on holiday, so I was left alone in the office all week.", others: ["plecasem", "plecaseși", "vor pleca"] },
      { text: "Din fericire, ieri ele ___ de la birou cu zece minute înainte de furtună.", english: "Luckily, yesterday they had left the office ten minutes before the storm.", others: ["plecaserăți", "plecaseși", "pleacă"] },
    ],
    terminaserăm: [
      { text: "Noi ___ deja de mâncat când a sosit ospătarul cu desertul.", english: "We had already finished eating when the waiter arrived with the dessert.", others: ["terminase", "terminaseși", "terminăm"] },
      { text: "Până la ora cinci, noi ___ toată mutarea și puteam să ne odihnim.", english: "By five o'clock we had finished the whole move and could rest.", others: ["terminaseră", "terminaseși", "vom termina"] },
      { text: "Anul trecut, noi ___ renovarea bucătăriei cu o săptămână înainte de Crăciun.", english: "Last year we had finished renovating the kitchen a week before Christmas.", others: ["terminaseră", "terminase", "terminăm"] },
    ],
    văzuserăți: [
      { text: "Voi ___ vreodată marea înainte de excursia din clasa a opta?", english: "Had you ever seen the sea before the school trip in year eight?", others: ["văzuse", "văzusem", "vedeți"] },
      { text: "Voi nu ___ încă apartamentul când ați semnat contractul de închiriere?", english: "Hadn't you seen the flat yet when you signed the tenancy agreement?", others: ["văzuserăm", "văzuseși", "veți vedea"] },
      { text: "Când ne-am întâlnit la cafenea, voi ___ deja anunțul despre grevă?", english: "When we met at the café, had you already seen the announcement about the strike?", others: ["văzuseră", "văzusem", "vedeți"] },
    ],
  },
};

export const pluperfectForms: FormSet = {
  slug: "b1-pluperfect-forms",
  grammarPoint: b1GrammarPoint.pluperfect,
  sentences: {
    eu: [
      { text: "Când am ajuns la birou, eu ___ deja trei e-mailuri de acasă.", english: "When I got to the office, I had already written three emails from home.", verb: "a scrie", forms: ["scrisesem"] },
      { text: "Eu nu ___ niciodată cu trenul de noapte până în vara aceea.", english: "I had never travelled on the night train until that summer.", verb: "a merge", forms: ["mersesem"] },
      { text: "Eu ___ cheile în geantă seara, dar dimineața nu le mai găseam.", english: "I had put the keys in my bag in the evening, but in the morning I couldn't find them.", verb: "a pune", forms: ["pusesem"] },
    ],
    tu: [
      { text: "Tu ___ deja la Brașov înainte de excursia cu firma?", english: "Had you already been to Brașov before the company trip?", verb: "a fi", forms: ["fuseseși"] },
      { text: "De ce nu mi-ai spus că tu ___ deja biletele?", english: "Why didn't you tell me you had already bought the tickets?", verb: "a cumpăra", forms: ["cumpăraseși"] },
      { text: "Tu îi ___ deja adevărul șefului când am vorbit eu cu el?", english: "Had you already told the boss the truth when I spoke to him?", verb: "a spune", forms: ["spuseseși"] },
    ],
    "el/ea": [
      { text: "Sora mea nu ___ niciodată cu avionul până la nunta noastră din Tel Aviv.", english: "My sister had never flown until our wedding in Tel Aviv.", verb: "a zbura", forms: ["zburase"] },
      { text: "Când am ajuns la ghișeu, funcționara ___ deja în pauza de masă.", english: "When I got to the counter, the clerk had already gone on her lunch break.", verb: "a pleca", forms: ["plecase"] },
      { text: "Colegul meu nu-mi ___ nimic despre mutare până în ziua aceea.", english: "My colleague hadn't told me anything about the move until that day.", verb: "a spune", forms: ["spusese"] },
    ],
    noi: [
      { text: "Noi ___ deja masa când au sunat musafirii la ușă.", english: "We had already laid the table when the guests rang the doorbell.", verb: "a pune", forms: ["puseserăm"] },
      { text: "Până atunci, noi nu ___ niciodată la o nuntă românească.", english: "Until then, we had never been to a Romanian wedding.", verb: "a fi", forms: ["fuseserăm"] },
      { text: "Noi ___ apartamentul de două ori înainte să-l cumpărăm.", english: "We had viewed the flat twice before we bought it.", verb: "a vizita", forms: ["vizitaserăm"] },
    ],
    voi: [
      { text: "Voi ___ deja toate examenele când a început vacanța?", english: "Had you already taken all your exams when the holidays started?", verb: "a da", forms: ["daserăți", "dăduserăți"] },
      { text: "Voi ___ vreodată sarmale înainte să veniți în România?", english: "Had you ever tasted sarmale before you came to Romania?", verb: "a gusta", forms: ["gustaserăți"] },
      { text: "Voi ___ deja răspunsul de la primărie când v-am sunat?", english: "Had you already received the reply from the town hall when I called you?", verb: "a primi", forms: ["primiserăți"] },
    ],
    "ei/ele": [
      { text: "Copiii ___ deja felicitările pentru bunica când am ajuns acasă.", english: "The children had already written the cards for Grandma when I got home.", verb: "a scrie", forms: ["scriseseră"] },
      { text: "Vecinii ___ la mare cu o zi înainte, așa că le-am udat eu florile.", english: "The neighbours had gone to the seaside the day before, so I watered their plants.", verb: "a merge", forms: ["merseseră"] },
      { text: "Ele nu ___ niciodată probleme cu proprietarul până atunci.", english: "They had never had any problems with the landlord until then.", verb: "a avea", forms: ["avuseseră"] },
    ],
  },
};
