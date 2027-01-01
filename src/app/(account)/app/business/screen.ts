// DESIGN *Your Business* — the founder's own questions, and what the kind of business changes.
import { isBusinessKind, type BusinessKind } from "@/lib/market/kinds";
import type { CopyKey } from "@/lib/presentation/copy";
import type { BusinessModel } from "../settings/business-provider";
import { ASKED, QUESTION_COPY } from "../settings/questions";
import { FOUNDER_QUESTIONS, type FounderQuestion } from "@/lib/site-profile/knowledge/types";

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
