// SPEC §7 (1) — a comparison of this business and one competitor.
import { listicle } from "./listicle";
import type { Template } from "./types";

export const pair: Template = {
  ...listicle,
  does: "Help a buyer choose between this business and the one competitor in `options`: what sets the two apart, whom each one suits, what using each is like, and what to check before paying either. `answer` says who should choose which. Say as plainly where the competitor is the better pick. A customer's review is said as one customer's, with the site and its date where given; a rating with how many reviews it rests on.",
  sections: [{ key: "at_a_glance", block: "table" }, { key: "option", repeat: { min: 2, max: 2 } }, { key: "using_each" }, { key: "before_you_pay" }, { key: "how_we_compared" }, { key: "which_to_choose" }],
  blocks: { ...listicle.blocks, table: { rivals: 1 } },
  length: { floor: 900, ceiling: 2000 },
  packMustHold: listicle.packMustHold.map((each) => (each.need === "options" ? { ...each, min: 2 } : each)),
};
