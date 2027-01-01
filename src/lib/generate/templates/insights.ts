// SPEC §7 (6) — current insights: one change in depth, dated by the event and linked to whoever made it.
import { business } from "./sections";
import type { Template } from "./types";

export const insights: Template = {
  type: "insights",
  does: "Tell the reader about the one change `search` asks about and no other: in the first sentence what it is, from what to what, for whom and when; then whom it touches and whom it does not, and what to do about it, the first thing first and by which day. Link whoever made the change or ran the study.",
  sections: [{ key: "change" }, { key: "affected" }, { key: "background", repeat: { min: 0, max: 1 } }, { key: "what_to_do" }, business()],
  blocks: { faq: { max: 6 } },
  length: { floor: 700, ceiling: 1200 },
  research: true,
  sources: 2,
  packMustHold: [{ need: "recent_results", min: 1, days: 30 }],
};
