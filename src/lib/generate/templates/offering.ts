// SPEC §7 — offering: the business's own service or product page, for a search whose results are
// such pages. E10: it carries, in this order, only the sections its stored facts support; the short
// answer leads, the questions and the guides follow.
import type { Template } from "./types";

const SEARCH_WORDS = "Each heading is one plain question with one main verb, in the search's words used as the search uses them: a search that is a noun phrase stays one noun phrase, never split around a verb.";

/** What a reader can check before buying, on every page that sells: the offering page and the free first page. */
export const PROOF_TASK = "Say what a reader can check before buying: each result, review or named customer in `profile.knowledge.proof` read from the business's own pages, as that page states it, with its date where given, and each in a sentence that links the page in its own `from`: a certificate, a count and a named person or customer each carry one, and one whose page this section has already linked shares that sentence. Never sum up, round or add to it, and never call it proof of what another buyer will get.";

export const offering: Template = {
  type: "offering",
  // The business's own offer, so no outside source is required.
  for: `Say what this business offers for this search, from its own facts in \`facts\` and \`profile.knowledge\` only — what it is and who it is for, its price or how it is priced, and each other section \`template.sections\` holds — and point the reader to the one action. ${SEARCH_WORDS}`,
  sections: [
    { key: "what", task: `Say what the offering is and who it is for, and who it does not suit where the facts say so. End on one sentence linking the page in \`pack.links\` where the reader buys, books or asks. ${SEARCH_WORDS}` },
    {
      key: "included",
      task: `List what the offering includes, from the offerings' features in \`profile.knowledge\` only. ${SEARCH_WORDS}`,
      onlyWith: { facts: "inclusions", min: 2 },
    },
    {
      key: "price",
      task: `State the price as the business's own pages state it, linking that page, or how it is priced where they give no figure. Then say what changes the bill, as the facts state it: size, quantity, plan, date, an extra charge, tax or delivery; as a list where there are three or more. Where a saving is held too, never leave its price to be guessed: where one fact states the price and that the saving comes off it, give the price, the saving and the price after it; where the facts state them apart, say once, beside the prices, that these are the listed prices, that the saving is stated separately, and that the reader should check the total before paying, and work out no figure from it. Never estimate a price or add one up. ${SEARCH_WORDS}`,
    },
    {
      key: "where_when",
      task: `Say where the business offers it: open with one sentence that it serves the places below; then a bulleted list of the places in \`profile.knowledge.places\` read from its own pages, one place an item, word for word, and no other. Its heading asks where only. ${SEARCH_WORDS}`,
      onlyWith: { facts: "places", min: 1 },
    },
    {
      key: "how_it_works",
      task: `How it works: after the opening paragraph, a numbered list of what the buyer does and what the business then does, each step stated by the business's facts, with how long it takes where they say. Leave this section out where the facts state fewer than three steps. ${SEARCH_WORDS}`,
      block: "steps",
      repeat: { min: 0, max: 1 },
    },
    {
      key: "why",
      task: `Say why this business, from its stated differences in \`profile.knowledge\` and its \`profile.promises\` only: no reviews, ratings, awards or counts its own pages do not state. ${SEARCH_WORDS}`,
      onlyWith: { facts: "difference", min: 1 },
    },
    {
      key: "proof",
      task: `${PROOF_TASK} ${SEARCH_WORDS}`,
      onlyWith: { facts: "proof", min: 1 },
    },
    {
      key: "terms",
      task: `State the buying terms the facts hold, and no other: what is not included, any minimum or deposit, how to cancel or move a booking, and the refund, replacement or guarantee, each with its time limit and condition exactly as stated and linked to its page. Leave this section out where the facts state none of these about buying from this business. ${SEARCH_WORDS}`,
      onlyWith: { facts: "terms", min: 1 },
      repeat: { min: 0, max: 1 },
    },
  ],
  blocks: { steps: { min: 3, max: 6 }, faq: { max: 6 } },
  length: { floor: 600, target: 900, ceiling: 1600 },
  // No outside read: its questions are the stored search's "People also ask".
  research: false,
  sources: 0,
  packMustHold: [{ need: "own_price" }, { need: "facts_on_topic", min: 4 }],
};
