// SPEC §7 (6) — current insights: one change in depth, dated by the event and linked to whoever made it.
import { businessSection } from "./how-to";
import type { Template } from "./types";

export const insights: Template = {
  type: "insights",
  for: "Tell the reader about one change in this market: what it was before, what it is now, whom it touches and what to do about it.",
  sections: [
    {
      key: "change",
      task:
        "The one change this page is about: of what `pack.claims` report, the event that answers `pack.target.question`. Tell it once, however many claims report it, and leave every other event out of the page. Say what it was before and what it is now, in a GFM table where the claims state two or more points of each: one row a point, a column for before and a column for now, and only rows whose two cells differ and are both stated. Where the claims state fewer, say it in a sentence and lay no table. Say when it happened or takes effect, and who made the change or ran the study. Link that party's own page where a claim was read from it, else the report, naming its `source`.",
    },
    {
      key: "affected",
      task: "Say who is affected and who is not, each kind of reader in a line of its own where the claims tell them apart: by place, size, kind of business or product, or date. Name a reader as left out only where a claim says so.",
    },
    {
      key: "background",
      task: "Give what helps the reader judge the change and one report of it alone leaves out: an earlier figure beside the new one, a second source that agrees or differs, or the change worked through for one typical reader with the claims' own figures. Leave this section out where the claims hold none of these.",
      repeat: { min: 0, max: 1 },
    },
    { key: "what_to_do", task: "Say what the reader should do now, the first thing first, and by when: the day or deadline a claim states, beside the step it is for. Say what an affected reader does and what an unaffected one can leave alone." },
    businessSection("Say how it responds to this change, linking its product page."),
  ],
  blocks: { faq: { max: 6 }, dated: "change" },
  length: { floor: 700, target: 950, ceiling: 1200 },
  research: true,
  sources: 2,
  packMustHold: [{ need: "recent_results", min: 1, days: 30 }],
};
