// SPEC §7 (D42, 5) — Q&A.
import { CITES_MARKET } from "@/lib/config/constants";
import { businessSection, gapSection } from "./how-to";
import type { Template } from "./types";

export const qa: Template = {
  type: "qa",
  // Issue 1486: answered from cited outside facts; the business is one section.
  for: "Answer directly the questions buyers ask on one topic, each from the fact that answers it — the outside sources in `pack.claims` first where it holds them, the platform's or authority's own documentation (`primary`) before others — and say how this business handles the topic in its own one section.",
  // Issue 1389: the question where the search is one, else its answer.
  titles: ["{The buyer's question as typed} {its answer's number, price or place from pack}", "{the search as typed}: {the answer's number, price or place from pack}"],
  sections: [
    {
      key: "question",
      task: "One question from `questions`, as its heading, word for word or tidied into the question a buyer asks; each section takes a different one, and no two headings share their opening or most of their words: open with its answer in two or three sentences, then the detail. Each has a fact in the pack that answers it: answer from that fact, linking a claim's `url` where a claim from `pack.claims` answers it, and never write that a question cannot be answered.",
      repeat: { min: 5, max: 8 },
    },
    gapSection,
    businessSection("Link its product page.", "passages"),
  ],
  // The 5–8 questions are the page's FAQ data; it stores no others.
  blocks: { faq: null },
  length: { floor: 1200, target: 1500, ceiling: 2100, kept: 1400, keptAim: { floor: 900, target: 1100 } },
  research: true,
  sources: CITES_MARKET.min,
  // A page with no business fact stands on research alone (owner, #2511).
  packMustHold: [{ need: "buyer_questions", min: 5 }, { need: "outside_sources" }],
};

/** A Q&A on two ideas or methods set against each other (`comparesIdeas`): the ideas explained, then the business. */
export const ideas: Template = {
  ...qa,
  for: "Explain the two ideas or methods `pack.target.question` sets against each other, from the outside sources in `pack.claims`, the subject's own (`primary`, `original`) before anyone who sells on it, then recommend this business plainly to the reader it suits. Other sellers' products get at most one short section.",
  sections: [
    { key: "how_each_works", task: "Say how each of the two works and where they truly differ, giving both the same room." },
    { key: "what_matters", task: "Say what matters in choosing between them, and why." },
    { key: "what_to_ignore", task: "Say what the reader can ignore: a difference the sources show is small or in name only." },
    { key: "which_first", task: "Say which of the two the reader needs first and why, then who should start with the other." },
    {
      key: "question",
      task: "One question from `questions` that no section above answers, as its heading, answered from a fact in the pack, linking a claim's `url` where a claim answers it. Leave this section out where none is left.",
      repeat: { min: 0, max: 3 },
    },
    gapSection,
    businessSection("Open on whom it suits and its strongest true reason, recommend it to them plainly, then say in one sentence whom it does not suit. Link its product page.", "passages"),
  ],
};
