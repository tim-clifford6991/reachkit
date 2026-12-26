// SPEC §7 (2) — how-to.
import { CITES_MARKET, HEADING_GAPS, REGISTER_FLOOR } from "@/lib/config/constants";
import type { SectionFacts, Template, TemplateSection } from "./types";

/** Owner Q9/D: a section on what two of the top results cover, from its claims. */
export const gapSection: TemplateSection = {
  key: "gap",
  task: "One of `pack.gaps`, a subtopic the pages ranked for this search cover: headed by that gap's `heading` worded as a reader asks it, written only from the `pack.claims` whose `url` is in that gap's `claims`, and linking at least one of them. Leave this section out where `pack.gaps` holds none, or where those claims give nothing to say about it.",
  repeat: { min: 0, max: HEADING_GAPS.sectionsMax },
  when: "gaps",
};

/** The page's one section on this business, last: a plain recommendation from its own passages. */
export const businessSection = (also: string, onlyWith?: SectionFacts): TemplateSection => ({
  key: "business",
  task: `Recommend this business plainly to the reader it suits, as its own advice and never as an outside fact, under a heading in the search's own words that names the business. Open on whom it suits and why, going straight to the reason itself; then what it does about the points this page made, its price, how it differs from the other kind of product or service that reader would weigh, whom it does not suit, and what it does not promise. State these from \`pack.fitFact\` and the business's passages in \`pack.facts\` and \`pack.profile\` only, and leave out each one they do not hold. Where \`pack.fitFact\` is given, state it, linked to its \`url\`. ${also}`,
  ...(onlyWith === undefined ? {} : { onlyWith: { facts: onlyWith, min: 1 } }),
});

export const howTo: Template = {
  type: "how_to",
  // The task's own steps, from cited outside facts — the platform's or authority's documentation
  // first — with the business in the closing sections only.
  for: "Get the reader through one task, step by step, so that they can finish it from this page alone, as the outside sources in `pack.claims` describe it — the platform's or authority's own documentation (`primary`) first — with this business offered after the task is done, never as one of its steps.",
  // The specific is a result, a number or a price the pack holds.
  sections: [
    {
      key: "what_you_need",
      task: "Say what the reader needs before they start: each tool, account, material and amount by name. Where the task uses words the reader types, says or sends, write them out in full, ready to copy.",
    },
    {
      key: "steps",
      task: "The steps: after the opening paragraph, a numbered list, each step one action and its result, drawn from `pack.claims` and linking the claim's `url` in the step. Give each the exact button, setting, amount, time, temperature, place or words its claim gives, never \"adjust\" or \"set it up\" alone; where two claims give the same step, use the one of the best `tier`, whose page owns it. Every step is something the reader does to get the task done: never an offer, an alternative to doing it, or a mention of this business, which stand in the page's last sections only. Where the claims hold no step, say what the reader needs and never invent one.",
      block: "steps",
    },
    { key: "check", task: "Say what the reader sees, hears or measures when it has worked, as signs they can check one by one, from the steps and what the outside sources say." },
    // What the reader makes or keeps while doing the task, filled in once.
    {
      key: "example",
      task: `What the reader fills in, keeps or sends while doing these steps, filled in once from start to end as a table: a log, a plan, a schedule, a measured batch or a message. This section alone may hold what \`pack\` does not: invent its entries and results to show how the steps are done, with made-up names, never the name of a real company, product, customer or person, and never this business. Code prints above the table that it is made up: do not say so again. Under it, say what the reader does because of what it shows, in numbers under ${REGISTER_FLOOR}. Leave this section out where the steps leave the reader nothing to fill in, keep or send.`,
      repeat: { min: 0, max: 1 },
    },
    {
      key: "mistakes",
      task: "What goes wrong and what to do, the likeliest first, as a table with one row for each sign: what the reader sees, what it means, and the fix. Take each row from `pack.claims`, linked in its cell, or from what plainly follows when a step above is missed; state no other cause or fix. Under the table say when to stop trying and who to ask instead, only as `pack.claims` give it.",
    },
    gapSection,
    // What buyers were seen to ask beside the target, where the pack holds a question no other
    // section answers.
    {
      key: "asked",
      task: "One question from `pack.questions` that no other section of this page answers and its reader would ask while doing the task, as its heading in the buyer's words: answer it in two or three sentences from the facts, then the detail. Leave this section out where `pack.questions` holds no such question.",
      repeat: { min: 0, max: 3 },
    },
    businessSection("Link its product page.", "fit"),
    { key: "next_step", task: "Say what the reader does next, linking the product page." },
  ],
  blocks: { steps: { min: 3, max: 10, own: 0 }, faq: { max: 6 } },
  length: { floor: 1400, target: 1900, ceiling: 3000, kept: 2000, keptAim: { floor: 1200, target: 1600 } },
  research: true,
  sources: CITES_MARKET.min,
  // The steps are the outside sources'; a page with no business fact stands on them alone.
  packMustHold: [{ need: "outside_sources" }],
};
