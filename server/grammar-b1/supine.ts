import type { WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const supineWords: WordSet = {
  slug: "b1-supine",
  grammarPoint: b1GrammarPoint.supine,
  words: {
    "de făcut": [
      { text: "Azi am ___ curățenie în tot apartamentul.", english: "Today I have to clean the whole flat.", others: ["să facă", "de spălat", "de scris"] },
      { text: "Ce e ___ dacă îți pierzi pașaportul în străinătate?", english: "What should you do if you lose your passport abroad?", others: ["a face", "de a face", "să facă"] },
      { text: "Medicul a spus că, din păcate, nu mai era nimic ___.", english: "The doctor said that, unfortunately, there was nothing more to be done.", others: ["de a face", "a face", "făcând"] },
    ],
    "de citit": [
      { text: "Pentru examen mai am ___ trei capitole din manual.", english: "For the exam I still have three chapters of the textbook to read.", others: ["de mâncat", "a citi", "să citească"] },
      { text: "Scrisul medicului e aproape imposibil ___.", english: "The doctor's handwriting is almost impossible to read.", others: ["de a citi", "să citească", "de mâncat"] },
      { text: "Am luat o carte ___ în avion, ca să treacă timpul mai repede.", english: "I took a book to read on the plane, to make the time pass faster.", others: ["de a citi", "a citi", "de mâncat"] },
    ],
    "de înțeles": [
      { text: "Manualul ăsta de gramatică e foarte ușor ___.", english: "This grammar textbook is very easy to understand.", others: ["de a înțelege", "să înțeleagă", "a înțelege"] },
      { text: "Formularul de la bancă e greu ___ fără ajutor.", english: "The bank form is hard to understand without help.", others: ["de a înțelege", "să înțeleagă", "de mâncat"] },
      { text: "E ___ că ești supărat, dar nu țipa la copii.", english: "It's understandable that you're upset, but don't shout at the children.", others: ["a înțelege", "de a înțelege", "să înțeleagă"] },
    ],
    "de crezut": [
      { text: "Explicația lui pentru întârziere e greu ___.", english: "His explanation for being late is hard to believe.", others: ["de a crede", "să creadă", "de mâncat"] },
      { text: "Nu tot ce scrie pe internet e ___.", english: "Not everything written on the internet is to be believed.", others: ["a crede", "să creadă", "de a crede"] },
      { text: "Vecina mi-a povestit o întâmplare greu ___.", english: "The neighbour told me a story that's hard to believe.", others: ["de a crede", "a crede", "de spălat"] },
    ],
    "de spălat": [
      { text: "Ne-am cumpărat o mașină ___ nouă, pentru că cea veche s-a stricat.", english: "We bought a new washing machine because the old one broke down.", others: ["de a spăla", "a spăla", "de mâncat"] },
      { text: "Mai am ___ vasele de la cină.", english: "I still have the dishes from dinner to wash.", others: ["să spele", "de scris", "a spăla"] },
      { text: "Haina asta e greu ___ acasă, trebuie dusă la curățătorie.", english: "This coat is hard to wash at home; it has to go to the dry cleaner's.", others: ["de a spăla", "să spele", "de citit"] },
    ],
    "de scris": [
      { text: "Mai am ___ două e-mailuri importante și apoi plecăm.", english: "I still have two important e-mails to write and then we're off.", others: ["să scrie", "a scrie", "de mâncat"] },
      { text: "Ai un pix? Nu am nimic ___.", english: "Have you got a pen? I've got nothing to write with.", others: ["de a scrie", "să scrie", "de crezut"] },
      { text: "Ne trebuie o masă ___ pentru camera copilului.", english: "We need a writing desk for the child's room.", others: ["de a scrie", "a scrie", "scriind"] },
    ],
    "de mâncat": [
      { text: "Mai e ceva ___ în frigider sau mergem la cumpărături?", english: "Is there anything left to eat in the fridge, or shall we go shopping?", others: ["de a mânca", "să mănânce", "de citit"] },
      { text: "Ce avem ___ diseară? Mi-e o foame de lup.", english: "What's for dinner tonight? I'm starving. (literally: I'm as hungry as a wolf)", others: ["să mănânce", "a mânca", "de crezut"] },
      { text: "Am luat apă și ceva ___ pentru drumul lung cu mașina.", english: "I brought water and something to eat for the long car journey.", others: ["de a mânca", "a mânca", "de crezut"] },
    ],
    "de rezolvat": [
      { text: "Mâine am ___ câteva probleme la bancă.", english: "Tomorrow I have a few things to sort out at the bank.", others: ["să rezolve", "a rezolva", "de mâncat"] },
      { text: "Exercițiul ăsta de matematică e imposibil ___ fără calculator.", english: "This maths exercise is impossible to solve without a calculator.", others: ["de a rezolva", "să rezolve", "de crezut"] },
      { text: "Șeful ne-a dat o listă lungă de sarcini ___ până la sfârșitul lunii.", english: "The boss gave us a long list of tasks to finish by the end of the month.", others: ["de a rezolva", "a rezolva", "de spălat"] },
    ],
  },
};
