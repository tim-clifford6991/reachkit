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

/** A Q&A on ideas or a method (`explainsTopic`): the topic explained in depth from the sources that own its facts, then the business. */
export const ideas: Template = {
  ...qa,
  for: "Explain the topic `pack.target.question` asks about in depth, from the outside sources in `pack.claims`: the ones that own the fact (`primary`, `original`: the platform's own guide, the original study, the maker's documentation) before anyone who sells on it. Then recommend this business plainly to the reader it suits. Where two sources advise differently, choose: say which to follow and when, and give that one answer everywhere on the page. A count you state is the number of items that follow it. A point no source supports is left out, and a topic with few sources gets a shorter page. Other sellers' products get at most one short section.",
  sections: [
    { key: "how_it_works", task: "Say what the topic is and how it works, step by step where the sources describe steps. Where the question sets two ideas against each other, say how each works and where they truly differ, giving both the same room." },
    {
      key: "pillars",
      task: "The core pillars: the two to six things that decide the result, in order of importance, each under its own numbered H3 (`### 1. …`) that names it in a few words. For each, in plain paragraphs and with no label: what it is, what the source shows it changes, what the reader does about it, and the wrong way to do it where a source warns of one. Say in the opening paragraph which comes first and why. This is the page's longest section: about 80 words a pillar, over the share asked of the others.",
    },
    { key: "what_matters", task: "Say what is worth the reader's time and what to ignore. Where the sources support both sides, set them in a GFM table after the opening paragraph, one column for each side, every cell naming the thing itself, never only that a source lists some; where they support one side only, say it in sentences." },
    { key: "where_to_start", task: "Say where to start by the reader's own situation: a list of two to four situations a reader would recognise as theirs, each with the first step for it, and how to tell whether it is working." },
    {
      key: "asked",
      task: "One question from `questions` that no section above answers, as its heading, answered from a fact in the pack, linking a claim's `url` where a claim answers it. Where it asks for the best tool, product or provider of what this business sells, this business is one of the answers, said as our own: what it does and whom it suits, beside the others from their claims, each with whom it suits. Leave this section out where none is left.",
      repeat: { min: 0, max: 3 },
    },
    gapSection,
    businessSection("Link its product page.", "passages"),
  ],
  packMustHold: [{ need: "outside_sources" }],
};
