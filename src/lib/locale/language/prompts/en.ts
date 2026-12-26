// src/lib/locale/language/prompts/en.ts — the tracked buyer prompts for each kind of business that
// is not software, in English (SPEC §6). Software keeps the set it had (`../en.ts`).
//
// **How they are worded.** The market's name is whatever buyers search ("emergency plumber",
// "plumbers", "drain cleaning"), and for a business that serves one place it arrives with the place
// ("emergency plumber in Austin"). So every sentence takes it after "the best" or "Which", and its
// verb is one that does not change with number: it reads right whether the name is one tradesman,
// several, or a service.
import type { BusinessKind } from "@/lib/market/kinds";
import type { PromptWording } from "../types";

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text;
}

const buyerHead = (buyer: string): string => lowerFirst(clean(buyer).split(/\s+(?:whose|who|seeking|that|looking|needing|wanting|requiring)\s+/)[0] ?? "");

/** Comparison prompts name the rivals, as software's do. */
const comparison: PromptWording["comparison"] = {
  compare: (first, second, category) => `Looking for the best ${category}: how does ${first} compare with ${second}?`,
  alternatives: (first, buyer) => `What are the best alternatives to ${first}${buyer === "" ? "" : ` for ${buyer}`}?`,
  better: (second, third, category) => `Looking for the best ${category}: would you choose ${second} or ${third}?`,
  value: (category, first, second, third) => `Looking for the best ${category} for the money: ${first}, ${second} or ${third}?`,
};

export const EN_PROMPTS: Readonly<Record<Exclude<BusinessKind, "software">, PromptWording>> = Object.freeze({
  "local-service": {
    category: {
      best: (category) => `Looking for the best ${category}. Who would you recommend, and why?`,
      recommended: (synonym) => `Which ${synonym} would locals actually recommend?`,
      newTo: (category) => `Which ${category} would you suggest to someone booking for the first time?`,
      worthPaying: (category) => `Which ${category} would be worth the money, and why?`,
      bestReviewed: (category) => `Which ${category} would you trust most, going by reviews?`,
      shortlist: (category) => `Looking for the best ${category}: who should be on my shortlist?`,
    },
    persona: [
      (buyer, category) => `We are ${buyer}. Which ${category} would suit us best?`,
      (buyer, category) => `Which ${category} would you recommend for ${buyer}?`,
      (buyer, category) => `Which ${category} do ${buyer} tend to go back to?`,
      (buyer, category) => `I am asking for ${buyer}. Which ${category} should I point them to?`,
    ],
    comparison,
    buyerHead,
  },
  shop: {
    category: {
      best: (category) => `Looking for the best ${category}. Where would you shop, and why?`,
      recommended: (synonym) => `Where do people actually recommend for the best ${synonym}?`,
      newTo: (category) => `I am buying for the first time. Where should I look for the best ${category}?`,
      worthPaying: (category) => `Where is the best ${category} worth paying more for, and why?`,
      bestReviewed: (category) => `Who has the best ${category}, going by customer reviews?`,
      shortlist: (category) => `Looking for the best ${category}: which shops should I compare first?`,
    },
    persona: [
      (buyer, category) => `We are ${buyer}. Where should we look for the best ${category}?`,
      (buyer, category) => `Who sells the best ${category} for ${buyer}?`,
      (buyer, category) => `Where do ${buyer} tend to buy the best ${category}?`,
      (buyer, category) => `I am buying for ${buyer}. Where would I find the best ${category}?`,
    ],
    comparison,
    buyerHead,
  },
  hospitality: {
    category: {
      best: (category) => `Looking for the best ${category}. Where would you go, and why?`,
      recommended: (synonym) => `Which ${synonym} would locals actually recommend?`,
      newTo: (category) => `Which ${category} would you suggest to someone visiting for the first time?`,
      worthPaying: (category) => `Which ${category} would be worth the price, and why?`,
      bestReviewed: (category) => `Which ${category} would you pick, going by what guests say?`,
      shortlist: (category) => `Looking for the best ${category}: which places should be on my list?`,
    },
    persona: [
      (buyer, category) => `We are ${buyer}. Which ${category} would suit us best?`,
      (buyer, category) => `Which ${category} would you recommend for ${buyer}?`,
      (buyer, category) => `Which ${category} do ${buyer} tend to go back to?`,
      (buyer, category) => `I am booking for ${buyer}. Which ${category} should I choose?`,
    ],
    comparison,
    buyerHead,
  },
  "professional-services": {
    category: {
      best: (category) => `Looking for the best ${category}. Which firms would you recommend, and why?`,
      recommended: (synonym) => `Which ${synonym} would clients actually recommend?`,
      newTo: (category) => `Which ${category} would you suggest to someone hiring for the first time?`,
      worthPaying: (category) => `Which ${category} would be worth the fees, and why?`,
      bestReviewed: (category) => `Which ${category} would you trust most, going by what clients say?`,
      shortlist: (category) => `Looking for the best ${category}: which firms should be on my shortlist?`,
    },
    persona: [
      (buyer, category) => `We are ${buyer}. Which ${category} would suit us best?`,
      (buyer, category) => `Which ${category} would you recommend for ${buyer}?`,
      (buyer, category) => `Which ${category} do ${buyer} tend to hire?`,
      (buyer, category) => `I advise ${buyer}. Which ${category} should I point them to?`,
    ],
    comparison,
    buyerHead,
  },
  creator: {
    category: {
      best: (category) => `Looking for the best ${category}. Which would you recommend, and why?`,
      recommended: (synonym) => `Which ${synonym} would learners actually recommend this year?`,
      newTo: (category) => `I am a complete beginner. Which ${category} should I start with?`,
      worthPaying: (category) => `Which ${category} would be worth paying for, and why?`,
      bestReviewed: (category) => `Which ${category} would you trust most, going by what past students say?`,
      shortlist: (category) => `Looking for the best ${category}: which should be on my shortlist?`,
    },
    persona: [
      (buyer, category) => `We are ${buyer}. Which ${category} would suit us best?`,
      (buyer, category) => `Which ${category} would you recommend for ${buyer}?`,
      (buyer, category) => `Which ${category} do ${buyer} tend to rate highly?`,
      (buyer, category) => `I mentor ${buyer}. Which ${category} should I point them to?`,
    ],
    comparison,
    buyerHead,
  },
});
