// SPEC §7 (1) — a comparison of this business and one competitor.
import { listicle } from "./listicle";
import type { Template } from "./types";

export const pair: Template = {
  ...listicle,
  for: "Help a buyer choose between this business and the one competitor `options` names: how the two differ on what a buyer chooses on, which reader each one suits, and what to check before paying either. Say as plainly where the competitor is the better pick as where this business is.",
  sections: [
    { key: "at_a_glance", task: "The two side by side: one opening paragraph naming the difference that decides most buyers. Write no table — `table` is placed under your opening paragraph as it is.", block: "table" },
    {
      key: "option",
      task: "Who should pick this one of `options`: one paragraph on the reader it suits and why, then a list of two to four situations a reader would recognise as theirs in which it is the better choice, then one sentence on whom it does not suit. Each point is from a fact about that option, the competitor's from its own claims, linked.",
      repeat: { min: 2, max: 2 },
    },
    { key: "using_each", task: "What using or buying from each one is like, from first contact to the result: a short list of steps for each under its own H3 (###), saying who does the work at each step. Only what `pack` states." },
    { key: "before_you_pay", task: "What to check before paying either: a short list for each under its own H3 (###), of the limits, conditions, terms or extra costs `pack` states, each with what it means for the reader. State only terms a fact holds, in its own words. A refund or a trial is explained here and in no other section." },
    { key: "how_we_compared", task: "Say in two or three sentences that this business publishes this page and is one of the two compared, that both were read on their own pages on the dates the sources list gives, and, naming the competitor, that its product was not tried. Never say it of both: one is this business's own. This section is short." },
    {
      key: "which_to_choose",
      task: "The verdict: one opening sentence on what the choice turns on, then two list items, always both: the reader who should choose the competitor, by its name, then the reader who should choose this business, by its name, each with the one reason that decides it, also where the page has given it before. Where `pack` supports using both, say when. Never call either \"#1\" or the best, and leave the call to act to `closing`.",
    },
  ],
  blocks: { ...listicle.blocks, table: { rivals: 1 } },
  length: { floor: 900, target: 1300, ceiling: 2000 },
  packMustHold: listicle.packMustHold.map((each) => (each.need === "options" ? { ...each, min: 2 } : each)),
};
