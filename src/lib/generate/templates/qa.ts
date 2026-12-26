// SPEC §7 (5) — Q&A.
import { CITES_MARKET } from "@/lib/config/constants";
import { businessSection, gapSection } from "./how-to";
import type { Template, TemplateSection } from "./types";

/** The answer by the reader's own case: which one is theirs, how to tell, and what holds for it. */
export const casesSection: TemplateSection = {
  key: "cases",
  task: "Help the reader find their own case. After the opening paragraph, a GFM table of the cases the facts tell apart on this one question (a cause, a condition, a size, a level or a situation), the likeliest or the quickest to check first, one row a case: what that reader sees, has or needs, and what holds for them, with its figure or limit where a fact states one. Then each case that needs more than its row, under its own H3 (`###`): how to tell it is theirs, by something they can check themselves, and what to do, in the exact words, figures, limits or settings the fact gives, from the source that owns it. A price, a limit or a practice of this business's own stands here where it is a case's answer, said as ours. Where the facts tell no cases apart, set out instead the conditions and limits the answer holds under. Never invent a case, a check or a figure.",
};

/** At most three further questions, each one the answer itself raises. */
const askedSection: TemplateSection = {
  key: "asked",
  task: "One question from `questions` that no section above answers, as its heading, answered from a fact in the pack, linking a claim's `url` where a claim answers it. Where it asks for the best tool, product or provider of what this business sells, this business is one of the answers, said as our own: what it does and whom it suits, beside the others from their claims, each with whom it suits. It stays on the page's question and is not a neighbouring subject. Leave this section out where none is left.",
  repeat: { min: 0, max: 3 },
};

export const qa: Template = {
  type: "qa",
  // One question, answered to the end from cited outside facts; the business is one section.
  for: "Answer the one question `pack.target.question` asks, to the end and for the reader's own case, from the facts that answer it — the outside sources in `pack.claims` first where it holds them, the platform's or authority's own documentation (`primary`) before others. Every section stays on that question, and a neighbouring one is another page's. A point no fact supports is left out, and a question with few facts gets a shorter page. Then offer this business once, in its own section.",
  sections: [
    { key: "in_full", task: "The answer in full: what makes it so, with the figure, date or limit that holds and the source that owns it, and how the reader makes sure it is true of them, step by step where a source says how. Add to the short answer, never say it again." },
    casesSection,
    askedSection,
    businessSection("Link its product page.", "passages"),
  ],
  // The further questions are the page's FAQ data; it stores no others.
  blocks: { faq: null },
  length: { floor: 900, target: 1500, ceiling: 2100, kept: 1400, keptAim: { floor: 900, target: 1100 } },
  research: true,
  sources: CITES_MARKET.min,
  // A page with no business fact stands on research alone.
  packMustHold: [{ need: "outside_sources" }],
};

/** A Q&A on ideas or a method (`explainsTopic`): the topic explained in depth from the sources that own its facts, then the business. */
export const ideas: Template = {
  ...qa,
  for: "Explain the topic `pack.target.question` asks about in depth, from the outside sources in `pack.claims`: the ones that own the fact (`primary`, `original`: the platform's own guide, the original study, the maker's documentation) before anyone who sells on it. Then recommend this business plainly to the reader it suits. Where two sources advise differently, choose: say which to follow and when, and give that one answer everywhere on the page. A count you state is the number of items that follow it. A point no source supports is left out, and a topic with few sources gets a shorter page. Other sellers' products get at most one short section.",
  sections: [
    { key: "how_it_works", task: "Say what the topic is and how it works, step by step where the sources describe steps. Where the question sets two ideas against each other, say how each works and where they truly differ, giving both the same room." },
    casesSection,
    {
      key: "pillars",
      task: "The core pillars: the two to six things that decide the result, in order of importance, each under its own numbered H3 (`### 1. …`) that names it in a few words. For each, in plain paragraphs and with no label: what it is, what the source shows it changes, what the reader does about it, and the wrong way to do it where a source warns of one. Say in the opening paragraph which comes first and why. This is the page's longest section: about 80 words a pillar, over the share asked of the others.",
    },
    { key: "what_matters", task: "Say what is worth the reader's time and what to ignore. Where the sources support both sides, set them in a GFM table after the opening paragraph, one column for each side, every cell naming the thing itself, never only that a source lists some; where they support one side only, say it in sentences." },
    askedSection,
    gapSection,
    businessSection("Link its product page.", "passages"),
  ],
};
