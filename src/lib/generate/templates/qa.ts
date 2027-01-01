// SPEC §7 (5) — Q&A.
import { CITES_MARKET } from "@/lib/config/constants";
import { asked, business, CASES } from "./sections";
import type { Template } from "./types";

export const qa: Template = {
  type: "qa",
  does: "Answer the one question to the end, for the reader's own case: what makes it so, which case is theirs and how to tell, and what holds for it.",
  sections: [{ key: "in_full" }, CASES, asked(), business("passages")],
  // The further questions are the page's FAQ data; it stores no others.
  blocks: { faq: null },
  length: { floor: 900, ceiling: 2100, kept: 1400 },
  research: true,
  sources: CITES_MARKET.min,
  // A page with no business fact stands on research alone.
  packMustHold: [{ need: "outside_sources" }],
};

/** A Q&A on ideas or a method (`explainsTopic`): what decides the result, from the sources that own its facts. */
export const ideas: Template = {
  ...qa,
  does: "Explain what decides the result, in order of importance, what to do about each, and what to ignore. Where two sources advise differently, choose: say which to follow and when, and give that one answer everywhere on the page.",
  sections: [{ key: "how_it_works" }, CASES, { key: "pillars" }, { key: "what_matters" }, asked(), business("passages")],
};
