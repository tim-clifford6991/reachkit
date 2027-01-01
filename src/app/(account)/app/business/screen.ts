// DESIGN *Your Business* — what the five blocks draw, off stored reads, as pure functions: each thing the business offers
// once, under the name the writer is given, and each question with the answer it has.
import { isBusinessKind, type BusinessKind } from "@/lib/market/kinds";
import type { CopyKey } from "@/lib/presentation/copy";
import type { BusinessModel } from "../settings/business-provider";
import { ASKED, QUESTION_COPY } from "../settings/questions";
import { ownOffer, same } from "@/lib/site-profile/knowledge/own";
import { FOUNDER_QUESTIONS, type FounderQuestion, type KnowledgeSource } from "@/lib/site-profile/knowledge/types";

export interface OfferLine {
  name: string;
  price: string;
  /** The page it was read on; `null` where the business said it. */
  url: string | null;
  /** The business gave the line, its name or its price. */
  yours: boolean;
  /** The price is the business's own, so emptying it goes back to the site's. */
  ownPrice: boolean;
}

const urlOf = (source: KnowledgeSource): string | null => (source.kind === "page" ? source.url : null);

/** Everything it offers, once: what its pages say of it, then each product the pages only name. */
export function offerLines({ profile, knowledge, own }: Pick<BusinessModel, "profile" | "knowledge" | "own">): OfferLine[] {
  const line = (name: string, prices: readonly string[], url: string | null, said: boolean): OfferLine => {
    const mine = ownOffer(own, name);
    return { name, price: prices.join(", "), url, yours: said || mine !== undefined, ownPrice: mine?.price !== undefined };
  };
  const read = knowledge.offerings.map((offering) => line(offering.name, offering.prices, urlOf(offering.source), offering.source.kind === "founder"));
  const named = profile.lists.products.filter((item) => !read.some((held) => same(held.name, item.text))).map((item) => line(item.text, [ownOffer(own, item.text)?.price ?? ""], null, item.source === "yours"));
  return [...read, ...named];
}

export interface AskLine {
  question: string;
  answer: string;
  url: string | null;
  yours: boolean;
}

/** The buyers' questions, answered first. The founder's own answer to an older question is not one of them. */
export function askLines({ knowledge, own, answers }: Pick<BusinessModel, "knowledge" | "own" | "answers">): AskLine[] {
  const lines = knowledge.questions.filter((item) => item.source.kind === "page" || answers.asked === undefined || !same(item.text, answers.asked.replace(/\s+/g, " "))).map((item): AskLine => {
    const answer = own.asks?.find((ask) => same(ask.question, item.text))?.answer ?? "";
    return { question: item.text, answer, url: urlOf(item.source), yours: item.source.kind === "founder" };
  });
  return [...lines.filter((line) => line.answer !== ""), ...lines.filter((line) => line.answer === "")];
}

/** The questions only the founder can answer: those asked today, then any other that already has an answer. */
export const founderAsks = (answers: BusinessModel["answers"]): { id: FounderQuestion; key: CopyKey; answer: string }[] =>
  [...ASKED, ...FOUNDER_QUESTIONS.filter((id) => !ASKED.includes(id) && answers[id] !== undefined)].map((id) => ({ id, key: QUESTION_COPY[id], answer: answers[id] ?? "" }));

export interface OfferWords {
  title: CopyKey;
  lead: CopyKey | null;
  /** Whether a price is asked for; one already held is always shown. */
  asksPrice: boolean;
}

const SERVICE = { title: "business.offer.service", lead: null } as const;
const OTHER: OfferWords = { title: "business.offer.other", lead: null, asksPrice: true };
const OFFER_WORDS: Record<BusinessKind, OfferWords> = {
  shop: { title: "business.offer.shop", lead: "business.offer.lead.shop", asksPrice: true },
  hospitality: { title: "business.offer.hospitality", lead: "business.offer.lead.hospitality", asksPrice: false },
  "local-service": { ...SERVICE, asksPrice: true },
  "professional-services": { ...SERVICE, asksPrice: false },
  software: OTHER,
  creator: OTHER,
};

/** The kind of business decides the third block's name and whether a price is asked, and nothing else. */
export const offerWords = (kind: string | null): OfferWords => (isBusinessKind(kind) ? OFFER_WORDS[kind] : OTHER);
