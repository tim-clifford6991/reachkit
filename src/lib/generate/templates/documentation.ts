// SPEC §7 (3) — documentation. No research call.
import { businessSection } from "./how-to";
import { casesSection } from "./qa";
import type { Template } from "./types";

export const documentation: Template = {
  type: "documentation",
  for: "Be the reference page on one feature or concept this business's knowledge base covers.",
  // A statement that answers; the question only where the search is one.
  sections: [
    { key: "what_it_is", task: "Say what it is." },
    { key: "how_it_works", task: "Say how it works." },
    casesSection,
    // What buyers were seen to ask beside the target, where the pack holds a question no other
    // section answers.
    {
      key: "asked",
      task: "One question from `pack.questions` that no other section of this page answers, as its heading in the buyer's words: answer it in two or three sentences from the facts, then the detail. Leave this section out where `pack.questions` holds no such question.",
      repeat: { min: 0, max: 3 },
    },
    businessSection("Link its product page.", "fit"),
  ],
  blocks: { faq: { max: 6 } },
  length: { floor: 800, target: 1100, ceiling: 1500 },
  research: false,
  sources: 0,
  packMustHold: [{ need: "facts_on_topic", min: 4 }],
};
