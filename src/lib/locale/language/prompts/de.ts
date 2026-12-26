// src/lib/locale/language/prompts/de.ts — the tracked buyer prompts for each kind of business that
// is not software, in German (SPEC §6). Software keeps the set it had (`../de.ts`).
//
// The same split and the same subjects as `./en.ts`.
//
// **How they are worded.** A German question word takes the noun's gender ("welcher Klempner",
// "welche Bäckerei", "welches Restaurant"), and the market's name is whatever buyers search. So the
// name stands first, before a colon, and the question follows it: "Bäckerei in Düsseldorf: Wer hat
// die besten Bewertungen?" reads right for any noun. "Sie" throughout.
import type { BusinessKind } from "@/lib/market/kinds";
import type { PromptWording } from "../types";

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
}

/** Nouns keep their capital in German, so the head is never lower-cased. */
const buyerHead = (buyer: string): string => clean(buyer).split(/\s*,\s*|\s+(?:die|welche|deren|denen)\s+/)[0] ?? "";

/** A market's name opens the sentence, and it is a noun. */
const named = (text: string): string => (text === "" ? text : text[0]!.toUpperCase() + text.slice(1));

const comparison: PromptWording["comparison"] = {
  compare: (first, second, category) => `${category}: Wie schneidet ${first} im Vergleich zu ${second} ab?`,
  alternatives: (first, buyer) => `Was sind die besten Alternativen zu ${first}${buyer === "" ? "" : ` für ${buyer}`}?`,
  better: (second, third, category) => `${category}: ${second} oder ${third} – wen würden Sie wählen?`,
  value: (category, first, second, third) => `${category}: Wer bietet das bessere Preis-Leistungs-Verhältnis – ${first}, ${second} oder ${third}?`,
};

export const DE_PROMPTS: Readonly<Record<Exclude<BusinessKind, "software">, PromptWording>> = Object.freeze({
  "local-service": {
    category: {
      best: (category) => `${category}: Wen können Sie empfehlen, und warum?`,
      recommended: (synonym) => `${synonym}: Wen empfehlen Kunden vor Ort wirklich?`,
      newTo: (category) => `${category}: Worauf sollte ich achten, wenn ich zum ersten Mal jemanden beauftrage?`,
      worthPaying: (category) => `${category}: Wer ist sein Geld wert, und warum?`,
      bestReviewed: (category) => `${category}: Wer hat die besten Bewertungen?`,
      shortlist: (category) => `${category}: Wen sollte ich in die engere Wahl nehmen?`,
    },
    persona: [
      (buyer, category) => `Wir sind ${buyer}. ${category}: Wer passt am besten zu uns?`,
      (buyer, category) => `${category}: Wen empfehlen Sie für ${buyer}?`,
      (buyer, category) => `${category}: Zu wem gehen ${buyer} immer wieder?`,
      (buyer, category) => `Ich frage für ${buyer}. ${category}: An wen sollten sie sich wenden?`,
    ],
    comparison,
    buyerHead,
    named,
  },
  shop: {
    category: {
      best: (category) => `${category}: Wo kaufen Sie am liebsten, und warum?`,
      recommended: (synonym) => `${synonym}: Welche Adressen werden wirklich empfohlen?`,
      newTo: (category) => `Ich kaufe zum ersten Mal. ${category}: Wo sollte ich anfangen?`,
      worthPaying: (category) => `${category}: Wo lohnt es sich, etwas mehr zu bezahlen, und warum?`,
      bestReviewed: (category) => `${category}: Wer hat die besten Kundenbewertungen?`,
      shortlist: (category) => `${category}: Welche Geschäfte sollte ich zuerst vergleichen?`,
    },
    persona: [
      (buyer, category) => `Wir sind ${buyer}. ${category}: Wo sollten wir kaufen?`,
      (buyer, category) => `${category}: Was empfehlen Sie für ${buyer}?`,
      (buyer, category) => `${category}: Wo kaufen ${buyer} am liebsten?`,
      (buyer, category) => `Ich kaufe für ${buyer}. ${category}: Wo werde ich fündig?`,
    ],
    comparison,
    buyerHead,
    named,
  },
  hospitality: {
    category: {
      best: (category) => `${category}: Wohin würden Sie gehen, und warum?`,
      recommended: (synonym) => `${synonym}: Was empfehlen Einheimische wirklich?`,
      newTo: (category) => `${category}: Was empfehlen Sie für den ersten Besuch?`,
      worthPaying: (category) => `${category}: Was ist seinen Preis wert, und warum?`,
      bestReviewed: (category) => `${category}: Was loben Gäste am meisten?`,
      shortlist: (category) => `${category}: Welche Adressen gehören auf meine Liste?`,
    },
    persona: [
      (buyer, category) => `Wir sind ${buyer}. ${category}: Was passt am besten zu uns?`,
      (buyer, category) => `${category}: Was empfehlen Sie für ${buyer}?`,
      (buyer, category) => `${category}: Wohin gehen ${buyer} immer wieder?`,
      (buyer, category) => `Ich buche für ${buyer}. ${category}: Was sollte ich wählen?`,
    ],
    comparison,
    buyerHead,
    named,
  },
  "professional-services": {
    category: {
      best: (category) => `${category}: Wen können Sie empfehlen, und warum?`,
      recommended: (synonym) => `${synonym}: Wen empfehlen Mandanten und Kunden wirklich?`,
      newTo: (category) => `${category}: Worauf sollte ich achten, wenn ich zum ersten Mal jemanden beauftrage?`,
      worthPaying: (category) => `${category}: Wer ist sein Honorar wert, und warum?`,
      bestReviewed: (category) => `${category}: Wer hat den besten Ruf bei seinen Kunden?`,
      shortlist: (category) => `${category}: Wen sollte ich in die engere Wahl nehmen?`,
    },
    persona: [
      (buyer, category) => `Wir sind ${buyer}. ${category}: Wer passt am besten zu uns?`,
      (buyer, category) => `${category}: Wen empfehlen Sie für ${buyer}?`,
      (buyer, category) => `${category}: Wen beauftragen ${buyer} üblicherweise?`,
      (buyer, category) => `Ich berate ${buyer}. ${category}: An wen sollten sie sich wenden?`,
    ],
    comparison,
    buyerHead,
    named,
  },
  creator: {
    category: {
      best: (category) => `${category}: Was können Sie empfehlen, und warum?`,
      recommended: (synonym) => `${synonym}: Was empfehlen Lernende dieses Jahr wirklich?`,
      newTo: (category) => `Ich fange bei null an. ${category}: Womit sollte ich beginnen?`,
      worthPaying: (category) => `${category}: Was ist sein Geld wert, und warum?`,
      bestReviewed: (category) => `${category}: Was bewerten ehemalige Teilnehmer am besten?`,
      shortlist: (category) => `${category}: Was sollte ich in die engere Wahl nehmen?`,
    },
    persona: [
      (buyer, category) => `Wir sind ${buyer}. ${category}: Was passt am besten zu uns?`,
      (buyer, category) => `${category}: Was empfehlen Sie für ${buyer}?`,
      (buyer, category) => `${category}: Was bewerten ${buyer} besonders gut?`,
      (buyer, category) => `Ich betreue ${buyer}. ${category}: Was sollte ich ihnen empfehlen?`,
    ],
    comparison,
    buyerHead,
    named,
  },
});
