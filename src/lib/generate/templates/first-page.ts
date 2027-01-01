// SPEC §2 — the free first page: one question a customer asks this business, answered by the business on its own website.
import type { Template } from "./types";

/** Words of body text for each word of the pages it is written from, between a short page and a full one: a business that says
 *  little gets a short page, never a padded one. */
const SHARE = 0.5;
const WORDS = { least: 110, most: 420 };

export function firstPage(pages: readonly { text: string }[]): Template {
  const said = pages.reduce((sum, page) => sum + (page.text.match(/\S+/g) ?? []).length, 0);
  const target = Math.round(Math.min(WORDS.most, Math.max(WORDS.least, said * SHARE)));
  return {
    type: "offering",
    does: "This page goes on this business's own website. A customer asks `search`, and this business answers for itself: yes, here, this is what you get, what it costs, where, when and what to do next. The reader is choosing whether to come, call or sign up. It is never a guide to choosing a business of this kind, never advice that would hold for any other in the trade, and never a tour of everything the business sells: only what bears on this one question. One to five short sections: what the customer gets, each with its price or detail; what it costs and what changes it; how they do it, in order; what a stranger can check, where `knowledge.proof` holds it; the one thing they would ask next. Leave out each one the pages state too little for.",
    sections: [{ key: "what" }, ...["price", "visit", "proof", "next"].map((key) => ({ key, repeat: { min: 0, max: 1 } }))],
    blocks: { faq: { max: 0 }, takeaways: { min: 1 } },
    length: { floor: Math.round(target * 0.6), ceiling: Math.round(target * 1.8) },
    research: false,
    sources: 0,
    packMustHold: [],
  };
}
