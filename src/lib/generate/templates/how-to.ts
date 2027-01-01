// SPEC §7 (2) — how-to.
import { CITES_MARKET } from "@/lib/config/constants";
import { asked, business } from "./sections";
import type { Template } from "./types";

export const howTo: Template = {
  type: "how_to",
  does: "Get the task done from this page alone: what it takes, each step with the exact button, setting, amount, time or words its source gives, what shows it worked, and what goes wrong with its fix. This business is offered after the task is done, never as one of its steps.",
  sections: [{ key: "what_you_need" }, { key: "steps" }, { key: "check" }, { key: "example", repeat: { min: 0, max: 1 } }, { key: "mistakes" }, asked(), business("fit"), { key: "next_step" }],
  blocks: { steps: { min: 3, max: 10 }, faq: { max: 6 } },
  length: { floor: 900, ceiling: 3000, kept: 2000 },
  research: true,
  sources: CITES_MARKET.min,
  // The steps are the outside sources'; a page with no business fact stands on them alone.
  packMustHold: [{ need: "outside_sources" }],
};
