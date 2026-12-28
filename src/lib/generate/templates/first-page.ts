// SPEC §2 — the free first page: one question a customer asks this business, answered by the business on its own website.
import { PROOF_TASK } from "./offering";
import type { Template } from "./types";

const ONLY = "Leave the section out where the pages state too little for it, or where another part of this page has said it.";

/** Words of body text for each word of the pages it is written from, between a short page and a full one: a business that says
 *  little gets a short page, never a padded one. */
const SHARE = 0.5;
const WORDS = { least: 110, most: 420 };

/** `proof`: whether the pages hold something a stranger can check; with none, the page has no such section and says nothing of it. */
export function firstPage(pages: readonly { text: string }[], proof: boolean): Template {
  const said = pages.reduce((sum, page) => sum + (page.text.match(/\S+/g) ?? []).length, 0);
  const target = Math.round(Math.min(WORDS.most, Math.max(WORDS.least, said * SHARE)));
  return {
    type: "offering",
    for: "This page goes on this business's own website. A customer asks `pack.target.question`, and this business answers for itself: yes, here, this is what you get, what it costs, where, when and what to do next. The reader is choosing whether to come, call or sign up. It is never a guide to choosing a business of this kind, never advice that would hold for any other in the trade, and never a tour of everything the business sells: only what bears on this one question.",
    sections: [
      { key: "what", task: "What the customer gets for exactly this question: the dishes, jobs, features or options by name, each with its price or detail as the pages state it, as a short list where there are three or more. Name those that fit the question and leave the others out." },
      { key: "price", task: `What it costs, as the pages state it, and what changes it. ${ONLY}`, repeat: { min: 0, max: 1 } },
      { key: "visit", task: `How the customer does it, in the order they do it: where it is or where the business comes to, when, whether to book, and how to reach it. ${ONLY}`, repeat: { min: 0, max: 1 } },
      ...(proof ? [{ key: "proof", task: `${PROOF_TASK} A membership, a certificate, an award and where its reviews stand bear on every question; a finished job, a named customer or one customer's words only on a question about that kind of work, and of those leave out the ones that do not fit.`, repeat: { min: 0, max: 1 } }] : []),
      { key: "next", task: `The one thing this same customer would ask next before deciding, where the pages answer it. ${ONLY}`, repeat: { min: 0, max: 1 } },
    ],
    blocks: { faq: { max: 0 }, takeaways: { min: 1 } },
    length: { floor: Math.round(target * 0.6), target, ceiling: Math.round(target * 1.8) },
    research: false,
    sources: 0,
    packMustHold: [],
  };
}
