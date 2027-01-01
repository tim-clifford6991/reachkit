// SPEC §7 (4) — research: what ReachKit measured in this site's market.
import { business } from "./sections";
import type { Template } from "./types";

export const research: Template = {
  type: "research",
  does: "Publish what was measured in this business's market, from `measurements`: the findings with their figures, how and when it was measured and what was not, and what it means for a buyer. No other customer is named, and no other company's scan score.",
  sections: [{ key: "findings" }, { key: "method" }, { key: "data", block: "table" }, { key: "meaning" }, business()],
  blocks: { table: { rivals: 0 }, faq: { max: 6 } },
  length: { floor: 1000, ceiling: 1600 },
  research: false,
  sources: 2,
  packMustHold: [{ need: "measured_questions", min: 10 }, { need: "changed_figures" }],
};
