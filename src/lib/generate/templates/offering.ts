// SPEC §7 — offering: the business's own service or product page, for a search whose results are
// such pages. It has room only for what its stored facts support.
import type { Template } from "./types";

export const offering: Template = {
  type: "offering",
  // The business's own offer, so no outside source is required.
  does: "Say what this business offers for this search, from `ours`, `offers` and `knowledge` only, and each part only where they hold it: what it is, whom it suits and whom it does not; its price as its own pages state it, what changes the bill, and a saving always beside the price it comes off; what is included; where, each place word for word; how it works; why this business; what a reader can check before buying, each result, review or named customer as its page states it; and the terms, each with its limit and condition.",
  sections: [
    { key: "what" },
    { key: "included", onlyWith: { facts: "inclusions", min: 2 } },
    { key: "price" },
    { key: "where_when", onlyWith: { facts: "places", min: 1 } },
    { key: "how_it_works", repeat: { min: 0, max: 1 } },
    { key: "why", onlyWith: { facts: "difference", min: 1 } },
    { key: "proof", onlyWith: { facts: "proof", min: 1 } },
    { key: "terms", onlyWith: { facts: "terms", min: 1 }, repeat: { min: 0, max: 1 } },
  ],
  blocks: { faq: { max: 6 } },
  length: { floor: 600, ceiling: 1600 },
  // No outside read: its questions are the stored search's "People also ask".
  research: false,
  sources: 0,
  packMustHold: [{ need: "own_price" }, { need: "facts_on_topic", min: 4 }],
};
