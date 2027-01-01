// DESIGN *Your Business* — the lines a business stands behind, as pure functions: each thing it offers once, under the name the
// writer is given, and each buyers' question with the answer it has. Your Business and the homepage both draw these.
import type { BusinessEdits, BusinessProfile } from "../business/types";
import { confirmedProfile } from "../business/confirm";
import { knowledgeOf } from "./merge";
import { ownOffer, same, type OwnFacts } from "./own";
import { NO_KNOWLEDGE, type FounderAnswers, type KnowledgeBase, type KnowledgeSource } from "./types";

/** What the business is known by: what was read of it, with its own words over it. */
export interface BusinessRecord {
  readonly profile: BusinessProfile;
  /** SPEC §0: the knowledge base, the founder's answers in it. */
  readonly knowledge: KnowledgeBase;
  /** The answers as stored, which the fields open on. */
  readonly answers: FounderAnswers;
  /** What the business says of itself, which stands over what was read. */
  readonly own: OwnFacts;
}

/** The record of a business with no website: what it saved, and nothing read or concluded of it. */
export const savedRecord = (edits: BusinessEdits): BusinessRecord => ({
  profile: confirmedProfile({ profile: null, market: null, edits }),
  knowledge: knowledgeOf(NO_KNOWLEDGE, edits, true),
  answers: edits.answers,
  own: edits.own,
});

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
export function offerLines({ profile, knowledge, own }: Pick<BusinessRecord, "profile" | "knowledge" | "own">): OfferLine[] {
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
export function askLines({ knowledge, own, answers }: Pick<BusinessRecord, "knowledge" | "own" | "answers">): AskLine[] {
  const lines = knowledge.questions.filter((item) => item.source.kind === "page" || answers.asked === undefined || !same(item.text, answers.asked.replace(/\s+/g, " "))).map((item): AskLine => {
    const answer = own.asks?.find((ask) => same(ask.question, item.text))?.answer ?? "";
    return { question: item.text, answer, url: urlOf(item.source), yours: item.source.kind === "founder" };
  });
  return [...lines.filter((line) => line.answer !== ""), ...lines.filter((line) => line.answer === "")];
}
