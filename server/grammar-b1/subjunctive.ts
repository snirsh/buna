import type { FormSet, WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const subjunctiveWords: WordSet = {
  slug: "b1-subjunctive",
  grammarPoint: b1GrammarPoint.subjunctive,
  words: {
    "să fie": [
      { text: "Directorul vrea ca raportul ___ gata până vineri.", english: "The director wants the report to be ready by Friday.", others: ["să fii", "să este", "este"] },
      { text: "Cineva trebuie ___ acasă când vine instalatorul.", english: "Someone has to be at home when the plumber comes.", others: ["să fiu", "e", "a fi"] },
      { text: "Sper ca vremea ___ frumoasă la nunta surorii mele.", english: "I hope the weather will be nice at my sister's wedding.", others: ["să fim", "să este", "a fi"] },
    ],
    "să aibă": [
      { text: "Fiecare student trebuie ___ buletinul la el în ziua examenului.", english: "Every student must have their ID card on them on the day of the exam.", others: ["să ai", "să are", "a avea"] },
      { text: "Vrem ca apartamentul ___ cel puțin două dormitoare și un balcon.", english: "We want the flat to have at least two bedrooms and a balcony.", others: ["are", "să are", "să avem"] },
      { text: "Medicul vrea ca bunica ___ pe cineva lângă ea noaptea.", english: "The doctor wants Grandma to have someone with her at night.", others: ["are", "să ai", "a avea"] },
    ],
    "să facă": [
      { text: "Profesoara vrea ca elevii ___ tema până mâine dimineață.", english: "The teacher wants the pupils to do their homework by tomorrow morning.", others: ["să face", "să faceți", "fac"] },
      { text: "Colegul meu de apartament trebuie ___ curat în bucătărie săptămâna asta.", english: "My flatmate has to clean the kitchen this week.", others: ["face", "să fac", "să face"] },
      { text: "Mama vrea ca tata ___ grătarul duminică la țară.", english: "Mum wants Dad to do the barbecue on Sunday in the countryside.", others: ["să faci", "a face", "fac"] },
    ],
    "să meargă": [
      { text: "Bunicul trebuie ___ la control o dată pe lună.", english: "Grandad has to go for a check-up once a month.", others: ["să merge", "merge", "să mergi"] },
      { text: "Vrem ca băiatul nostru ___ la o școală aproape de casă.", english: "We want our son to go to a school near home.", others: ["merge", "să mergem", "să merge"] },
      { text: "Ana nu vrea ca fiica ei ___ singură noaptea cu autobuzul.", english: "Ana doesn't want her daughter to go alone by bus at night.", others: ["să merge", "a merge", "să mergi"] },
    ],
    "să vină": [
      { text: "Vreau ca electricianul ___ mâine dimineață, nu după-amiază.", english: "I want the electrician to come tomorrow morning, not in the afternoon.", others: ["vine", "să vine", "să vii"] },
      { text: "Copiii trebuie ___ acasă înainte de ora nouă.", english: "The children have to come home before nine o'clock.", others: ["vin", "să vin", "să veniți"] },
      { text: "Sora mea vrea ca prietenul ei ___ cu noi în vacanță.", english: "My sister wants her boyfriend to come on holiday with us.", others: ["vine", "să vine", "a veni"] },
    ],
    "să ia": [
      { text: "Pacientul trebuie ___ pastilele de două ori pe zi.", english: "The patient has to take the tablets twice a day.", others: ["să iei", "ia", "a lua"] },
      { text: "Șeful vrea ca toți angajații ___ concediu în august.", english: "The boss wants all the employees to take their leave in August.", others: ["iau", "să iau", "să luăm"] },
      { text: "Vreau ca soțul meu ___ umbrela, pentru că o să plouă.", english: "I want my husband to take the umbrella, because it's going to rain.", others: ["ia", "să iau", "a lua"] },
    ],
    "să fii": [
      { text: "Vreau ca tu ___ primul care află vestea.", english: "I want you to be the first to hear the news.", others: ["să fie", "ești", "să ești"] },
      { text: "Tu trebuie ___ atent când traversezi strada cu copilul.", english: "You have to be careful when you cross the street with the child.", others: ["să fie", "să fiu", "ești"] },
      { text: "Poți ___ puțin mai răbdător cu fratele tău mai mic?", english: "Can you be a bit more patient with your little brother?", others: ["să fie", "să ești", "să fiu"] },
    ],
    "să poată": [
      { text: "Vreau ca fiica mea ___ studia în străinătate.", english: "I want my daughter to be able to study abroad.", others: ["poate", "să poate", "să poți"] },
      { text: "Ne-am mutat lângă școală ca cei mici ___ merge pe jos.", english: "We moved next to the school so that the little ones can walk there.", others: ["să poate", "să putem", "să pot"] },
      { text: "Sala trebuie ___ primi cel puțin o sută de invitați.", english: "The hall has to be able to hold at least a hundred guests.", others: ["poate", "să poți", "a putea"] },
    ],
  },
};

export const subjunctiveForms: FormSet = {
  slug: "b1-subjunctive-forms",
  grammarPoint: b1GrammarPoint.subjunctive,
  sentences: {
    eu: [
      { text: "Eu trebuie să ___ la medic mâine dimineață.", english: "I have to go to the doctor tomorrow morning.", verb: "a merge", forms: ["merg"] },
      { text: "Pot și eu să ___ o întrebare despre factura de gaz?", english: "Can I ask a question about the gas bill too?", verb: "a pune", forms: ["pun"] },
      { text: "Ca să ___ sincer, nu-mi place deloc noul apartament.", english: "To be honest, I don't like the new flat at all.", verb: "a fi", forms: ["fiu"] },
    ],
    tu: [
      { text: "Tata vrea ca tu să ___ acasă înainte de miezul nopții.", english: "Dad wants you to be home before midnight.", verb: "a fi", forms: ["fii"] },
      { text: "Poți să ___ pâine când vii de la serviciu?", english: "Can you buy bread on your way home from work?", verb: "a cumpăra", forms: ["cumperi"] },
      { text: "Tu trebuie să ___ formularul și să-l semnezi.", english: "You have to fill in the form and sign it.", verb: "a completa", forms: ["completezi"] },
    ],
    "el/ea": [
      { text: "Vecina vrea ca fiul ei să ___ la facultate în București.", english: "The neighbour wants her son to go to university in Bucharest.", verb: "a merge", forms: ["meargă"] },
      { text: "Proprietarul vrea ca apartamentul să ___ curat când plecăm.", english: "The landlord wants the flat to be clean when we leave.", verb: "a fi", forms: ["fie"] },
      { text: "Vreau ca meșterul să ___ reparația până sâmbătă.", english: "I want the repairman to do the repair by Saturday.", verb: "a face", forms: ["facă"] },
    ],
    noi: [
      { text: "Ghidul vrea ca noi să ___ în autocar la șapte fix.", english: "The guide wants us to be on the coach at seven sharp.", verb: "a fi", forms: ["fim"] },
      { text: "Putem să ___ cu cardul sau doar în numerar?", english: "Can we pay by card, or only in cash?", verb: "a plăti", forms: ["plătim"] },
      { text: "Noi trebuie să ___ o soluție până la sfârșitul lunii.", english: "We have to find a solution by the end of the month.", verb: "a găsi", forms: ["găsim"] },
    ],
    voi: [
      { text: "Profesorul vrea ca voi să ___ mai atenți la ore.", english: "The teacher wants you to pay more attention in class.", verb: "a fi", forms: ["fiți"] },
      { text: "Puteți să ___ puțin mai încet? Copilul doarme.", english: "Could you talk a bit more quietly? The baby is asleep.", verb: "a vorbi", forms: ["vorbiți"] },
      { text: "Voi trebuie să ___ cheile la recepție înainte de plecare.", english: "You have to leave the keys at reception before you go.", verb: "a lăsa", forms: ["lăsați"] },
    ],
    "ei/ele": [
      { text: "Părinții mei pot să ___ la noi abia de Crăciun.", english: "My parents can't come to us until Christmas.", verb: "a veni", forms: ["vină"] },
      { text: "Bunicii vor ca nepoții să ___ o copilărie fericită la țară.", english: "The grandparents want their grandchildren to have a happy childhood in the countryside.", verb: "a avea", forms: ["aibă"] },
      { text: "Colegii mei trebuie să ___ până mâine dacă vin la petrecere.", english: "My colleagues have to say by tomorrow whether they're coming to the party.", verb: "a spune", forms: ["spună"] },
    ],
  },
};
