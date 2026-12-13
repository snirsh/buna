import type { WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const connectorWords: WordSet = {
  slug: "b1-connectors",
  grammarPoint: b1GrammarPoint.connectors,
  words: {
    deși: [
      { text: "___ obosită după tura de noapte, asistenta a mai rămas o oră la spital.", english: "Although tired after the night shift, the nurse stayed on at the hospital for another hour.", others: ["în ciuda", "prin urmare", "imediat ce"] },
      { text: "___ apartamentul e mic, ne place mult, pentru că e aproape de mare.", english: "Although the flat is small, we like it a lot because it's close to the sea.", others: ["din cauza", "în loc să", "în plus"] },
      { text: "Am mers la serviciu ___ aveam febră, iar seara mi-a fost și mai rău.", english: "I went to work although I had a fever, and in the evening I felt even worse.", others: ["întrucât", "ca să", "pe de altă parte"] },
    ],
    totuși: [
      { text: "Biletele de avion erau foarte scumpe, dar ___ le-am cumpărat.", english: "The plane tickets were very expensive, but I bought them anyway.", others: ["deși", "prin urmare", "întrucât"] },
      { text: "Medicul i-a interzis tatălui meu dulciurile. ___, el mănâncă o prăjitură în fiecare seară.", english: "The doctor has told my father not to eat sweets. Even so, he has a cake every evening.", others: ["prin urmare", "în concluzie", "imediat ce"] },
      { text: "Am învățat o lună pentru examenul de permis și ___ am picat.", english: "I studied for a month for my driving test and still failed.", others: ["deși", "în timp ce", "ca să"] },
    ],
    "chiar dacă": [
      { text: "___ aș câștiga la loto, tot n-aș renunța la serviciu.", english: "Even if I won the lottery, I still wouldn't give up my job.", others: ["deși", "întrucât", "în timp ce"] },
      { text: "Nu i-aș împrumuta mașina vecinului, ___ m-ar ruga frumos.", english: "I wouldn't lend my car to the neighbour, even if he asked me nicely.", others: ["întrucât", "imediat ce", "prin urmare"] },
      { text: "___ ai pleca acum cu taxiul, tot ai pierde trenul.", english: "Even if you left now by taxi, you would still miss the train.", others: ["întrucât", "în loc să", "din cauza"] },
    ],
    "în ciuda": [
      { text: "___ febrei, fiul meu a vrut să meargă la școală.", english: "Despite his temperature, my son wanted to go to school.", others: ["din cauza", "deși", "prin urmare"] },
      { text: "Am terminat proiectul la timp, ___ problemelor cu calculatorul.", english: "We finished the project on time despite the problems with the computer.", others: ["din cauza", "deși", "în timp ce"] },
      { text: "___ durerii de spate, vecina mea merge zilnic pe jos la piață.", english: "Despite her back pain, my neighbour walks to the market every day.", others: ["întrucât", "chiar dacă", "ca să"] },
    ],
    "din cauza": [
      { text: "Trenul de Constanța a întârziat o oră ___ zăpezii.", english: "The Constanța train was an hour late because of the snow.", others: ["în ciuda", "întrucât", "în loc să"] },
      { text: "___ grevei de la metrou, mulți angajați au lucrat de acasă.", english: "Because of the metro strike, many employees worked from home.", others: ["în ciuda", "deși", "imediat ce"] },
      { text: "Nu am putut dormi toată noaptea ___ zgomotului de la vecini.", english: "I couldn't sleep all night because of the noise from the neighbours.", others: ["în ciuda", "prin urmare", "cu condiția să"] },
    ],
    întrucât: [
      { text: "Ședința a fost amânată, ___ directorul este bolnav.", english: "The meeting has been postponed, as the director is ill.", others: ["din cauza", "deși", "prin urmare"] },
      { text: "___ nu ați plătit factura la timp, veți primi o penalizare.", english: "Since you did not pay the bill on time, you will receive a penalty.", others: ["în ciuda", "chiar dacă", "în concluzie"] },
      { text: "Am decis să ne mutăm la țară, ___ chiria în oraș a devenit prea mare.", english: "We decided to move to the countryside, as the rent in town had become too high.", others: ["totuși", "în ciuda", "ca să"] },
    ],
    "prin urmare": [
      { text: "Autobuzul nu a mai venit, ___ am luat un taxi până la aeroport.", english: "The bus never came, so we took a taxi to the airport.", others: ["întrucât", "deși", "în ciuda"] },
      { text: "Magazinul se închide în zece minute, ___ trebuie să ne grăbim.", english: "The shop closes in ten minutes, so we have to hurry.", others: ["chiar dacă", "în timp ce", "pe de altă parte"] },
      { text: "Contractul de închiriere expiră în martie. ___, căutăm deja alt apartament.", english: "Our tenancy agreement runs out in March. As a result, we're already looking for another flat.", others: ["în ciuda", "întrucât", "imediat ce"] },
    ],
    "ca să": [
      { text: "Fiul meu se trezește la cinci ___ prindă primul autobuz spre școală.", english: "My son gets up at five to catch the first bus to school.", others: ["întrucât", "deși", "imediat ce"] },
      { text: "Vecina a venit la noi ___ ne ceară niște zahăr.", english: "The neighbour came round to ask us for some sugar.", others: ["în ciuda", "întrucât", "totuși"] },
      { text: "Părinții mei economisesc ___ poată merge în vacanță în Israel.", english: "My parents are saving so that they can go on holiday to Israel.", others: ["deși", "din cauza", "în timp ce"] },
    ],
    "în loc să": [
      { text: "___ se odihnească în weekend, șeful meu răspunde la e-mailuri.", english: "Instead of resting at the weekend, my boss answers emails.", others: ["deși", "în timp ce", "întrucât"] },
      { text: "Copiii stau pe telefon toată ziua ___ iasă afară la joacă.", english: "The children are on their phones all day instead of going outside to play.", others: ["ca să", "imediat ce", "prin urmare"] },
      { text: "___ plătim chirie, am putea să cumpărăm un apartament cu credit.", english: "Instead of paying rent, we could buy a flat with a mortgage.", others: ["din cauza", "în ciuda", "pe de altă parte"] },
    ],
    "în timp ce": [
      { text: "Am ascultat un podcast ___ găteam cina.", english: "I listened to a podcast while I was cooking dinner.", others: ["în loc să", "în ciuda", "prin urmare"] },
      { text: "Sora mea adoră iarna, ___ eu abia aștept vara.", english: "My sister loves winter, whereas I can't wait for summer.", others: ["prin urmare", "ca să", "din cauza"] },
      { text: "Nu vorbiți niciodată la telefon ___ conduceți pe autostradă!", english: "Never talk on the phone while you're driving on the motorway!", others: ["totuși", "în concluzie", "din cauza"] },
    ],
    "în plus": [
      { text: "Apartamentul are două balcoane. ___, e la doar cinci minute de metrou.", english: "The flat has two balconies. What's more, it's only five minutes from the metro.", others: ["chiar dacă", "în ciuda", "întrucât"] },
      { text: "Noul meu coleg e foarte amabil și, ___, gătește excelent.", english: "My new colleague is very kind and, on top of that, he's an excellent cook.", others: ["prin urmare", "în timp ce", "deși"] },
      { text: "Ieri am pierdut trenul. ___, mi-am uitat și telefonul acasă.", english: "Yesterday I missed the train. On top of that, I left my phone at home.", others: ["ca să", "în loc să", "imediat ce"] },
    ],
    "cu condiția să": [
      { text: "Proprietarul acceptă un câine în apartament, ___ nu facă zgomot.", english: "The landlord will allow a dog in the flat, provided it doesn't make any noise.", others: ["în timp ce", "deși", "prin urmare"] },
      { text: "Fiica mea poate ieși cu prietenii diseară, ___ se întoarcă până la miezul nopții.", english: "My daughter can go out with her friends tonight, provided she's back by midnight.", others: ["întrucât", "în plus", "imediat ce"] },
      { text: "Medicul a spus că bunica poate pleca acasă mâine, ___ aibă pe cineva lângă ea.", english: "The doctor said Grandma can go home tomorrow, provided she has someone with her.", others: ["chiar dacă", "din cauza", "totuși"] },
    ],
    "pe de altă parte": [
      { text: "Pe de o parte, salariul e mai mare la Cluj. ___, chiriile sunt mult mai scumpe acolo.", english: "On the one hand, the pay is better in Cluj. On the other hand, rents are much higher there.", others: ["în ciuda", "deși", "imediat ce"] },
      { text: "Mi-ar plăcea, pe de o parte, să avem un câine. ___, lucrăm amândoi zece ore pe zi.", english: "On the one hand, I'd like us to have a dog. On the other hand, we both work ten hours a day.", others: ["în plus", "ca să", "din cauza"] },
      { text: "Munca de acasă e comodă, pe de o parte. ___, îmi lipsesc colegii.", english: "Working from home is comfortable, on the one hand. On the other hand, I miss my colleagues.", others: ["prin urmare", "în loc să", "cu condiția să"] },
    ],
    "în concluzie": [
      { text: "Hotelul e curat, personalul e amabil și micul dejun e bogat. ___, vi-l recomand cu căldură.", english: "The hotel is clean, the staff are friendly and the breakfast is generous. In conclusion, I warmly recommend it.", others: ["în timp ce", "deși", "în loc să"] },
      { text: "Am comparat toate ofertele. ___, varianta cea mai ieftină nu este și cea mai bună.", english: "We compared all the offers. In conclusion, the cheapest option is not the best one.", others: ["ca să", "din cauza", "imediat ce"] },
      { text: "Am terminat la timp și sub buget. ___, proiectul a fost un succes.", english: "We finished on time and under budget. In conclusion, the project was a success.", others: ["în ciuda", "chiar dacă", "în loc să"] },
    ],
    "imediat ce": [
      { text: "Te sun ___ aterizează avionul la Tel Aviv.", english: "I'll call you as soon as the plane lands in Tel Aviv.", others: ["în loc să", "deși", "în plus"] },
      { text: "___ am primit rezultatele analizelor, le-am trimis medicului de familie.", english: "As soon as I got the test results, I sent them to my GP.", others: ["în ciuda", "ca să", "pe de altă parte"] },
      { text: "Copiii au adormit ___ s-au urcat în mașină.", english: "The children fell asleep as soon as they got into the car.", others: ["prin urmare", "cu condiția să", "totuși"] },
    ],
  },
};
