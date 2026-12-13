import type { WordSet } from "../grammar-sets.ts";
import { b1GrammarPoint } from "../../src/grammar-rules.ts";

export const celWords: WordSet = {
  slug: "b1-cel",
  grammarPoint: b1GrammarPoint.cel,
  words: {
    cel: [
      { text: "Brașovul e ___ mai frumos oraș pe care l-am vizitat în România.", english: "Brașov is the most beautiful town I've visited in Romania.", others: ["cea", "cei", "cele"] },
      { text: "Am luat trenul ___ mai rapid, chiar dacă biletul a fost mai scump.", english: "We took the fastest train, even though the ticket was more expensive.", others: ["cea", "cei", "cele"] },
      { text: "Ăsta e ___ mai bun sfat pe care mi l-a dat cineva vreodată.", english: "This is the best advice anyone has ever given me.", others: ["cea", "cei", "cele"] },
      { text: "Fratele meu ___ mare lucrează ca inginer în Haifa.", english: "My older brother works as an engineer in Haifa.", others: ["cea", "cei", "cele"] },
      { text: "Telefonul nou e prea mare, așa că îl folosesc tot pe ___ vechi.", english: "The new phone is too big, so I'm still using the old one.", others: ["cea", "cei", "cele"] },
      { text: "___ de-al doilea copil al lor s-a născut la Ierusalim.", english: "Their second child was born in Jerusalem.", others: ["cea", "cei", "cele"] },
    ],
    cea: [
      { text: "Ianuarie este luna ___ mai rece din an.", english: "January is the coldest month of the year.", others: ["cel", "cei", "cele"] },
      { text: "Bunica face ___ mai bună ciorbă de perișoare din familie.", english: "Grandma makes the best meatball soup in the family.", others: ["cel", "cei", "cele"] },
      { text: "Unde e ___ mai apropiată farmacie deschisă non-stop?", english: "Where is the nearest pharmacy that's open around the clock?", others: ["cel", "cei", "cele"] },
      { text: "Geaca neagră e prea mică, așa că o încerc pe ___ gri.", english: "The black jacket is too small, so I'll try the grey one.", others: ["cel", "cei", "cele"] },
      { text: "Sora mea ___ mică merge încă la grădiniță.", english: "My little sister still goes to nursery.", others: ["cel", "cei", "cele"] },
      { text: "___ de-a doua programare la dentist a durat doar zece minute.", english: "The second appointment at the dentist only took ten minutes.", others: ["cel", "cei", "cele"] },
    ],
    cei: [
      { text: "Copiii vecinilor sunt ___ mai gălăgioși din tot blocul.", english: "The neighbours' children are the noisiest in the whole block.", others: ["cel", "cea", "cele"] },
      { text: "În august, ___ mai mulți colegi sunt în concediu.", english: "In August, most colleagues are on holiday.", others: ["cel", "cea", "cele"] },
      { text: "Medicii de familie sunt ___ mai ocupați luni dimineața.", english: "Family doctors are at their busiest on Monday mornings.", others: ["cel", "cea", "cele"] },
      { text: "Pantofii negri sunt eleganți, dar ___ maro sunt mai comozi.", english: "The black shoes are smart, but the brown ones are more comfortable.", others: ["cel", "cea", "cele"] },
      { text: "___ doi frați ai mei locuiesc în Tel Aviv.", english: "My two brothers live in Tel Aviv.", others: ["cel", "cea", "cele"] },
      { text: "Bunicii din partea tatălui stau la Iași, iar ___ din partea mamei stau la Cluj.", english: "My grandparents on my father's side live in Iași, and the ones on my mother's side live in Cluj.", others: ["cel", "cea", "cele"] },
    ],
    cele: [
      { text: "Chiriile din Cluj sunt printre ___ mai mari din țară.", english: "Rents in Cluj are among the highest in the country.", others: ["cel", "cea", "cei"] },
      { text: "În Maramureș am vizitat ___ mai vechi biserici de lemn.", english: "In Maramureș we visited the oldest wooden churches.", others: ["cel", "cea", "cei"] },
      { text: "Unde găsesc ___ mai bune restaurante din cartier?", english: "Where can I find the best restaurants in the neighbourhood?", others: ["cel", "cea", "cei"] },
      { text: "___ două examene de săptămâna viitoare mă stresează mult.", english: "The two exams next week are stressing me out a lot.", others: ["cel", "cea", "cei"] },
      { text: "Roșiile de la piață sunt mai gustoase decât ___ din supermarket.", english: "The tomatoes from the market are tastier than the ones from the supermarket.", others: ["cel", "cea", "cei"] },
      { text: "Hainele de iarnă sunt în dulap, iar ___ de vară sunt în pod.", english: "The winter clothes are in the wardrobe, and the summer ones are in the attic.", others: ["cel", "cea", "cei"] },
    ],
  },
};
