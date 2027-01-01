// SPEC §7 (3) — what a page on the business itself is written to: a Q&A whose question names it (`asksOfOwn`), and a page stored as documentation.
import { asked, business, CASES } from "./sections";
import type { Template } from "./types";

export const documentation: Template = {
  type: "documentation",
  does: "Be the reference page on one feature or idea of this business: what it is, how it works, and what holds in each case a reader may be in.",
  sections: [{ key: "what_it_is" }, { key: "how_it_works" }, CASES, asked(), business("fit")],
  blocks: { faq: { max: 6 } },
  length: { floor: 800, ceiling: 1500 },
  research: false,
  sources: 0,
  packMustHold: [{ need: "facts_on_topic", min: 4 }],
};
