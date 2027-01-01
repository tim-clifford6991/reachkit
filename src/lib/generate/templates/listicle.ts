// SPEC §7 (1) — listicle / comparison.
import { RESEARCH } from "@/lib/config/constants";
import type { PromptProfile } from "../voice/profile-block";
import { PRICE_OR_FREE_RE } from "../price";
import type { Template } from "./types";

/** What a listicle's needs are judged from: the rivals in force, the
 *  confirmed profile, and the passages of the site's own pages. */
export interface ListicleHeld {
  rivals: readonly string[];
  profile: Pick<PromptProfile, "promises" | "knowledge"> | null;
  passages: readonly string[];
}

/** A price of the business's own: a priced offering, or a passage stating one. */
export function ownPriceHeld(held: Pick<ListicleHeld, "profile" | "passages">): boolean {
  return (held.profile?.knowledge?.offerings ?? []).some((offering) => offering.prices.length > 0) || held.passages.some((passage) => PRICE_OR_FREE_RE.test(passage));
}

/** One point of difference: a differentiator in the knowledge base, or a promise. */
export function differenceHeld(profile: ListicleHeld["profile"]): boolean {
  return (profile?.knowledge?.differentiators.length ?? 0) > 0 || (profile?.promises.length ?? 0) > 0;
}

// At least four counted options, the business among them.
const NEEDS = [{ need: "options", min: RESEARCH.optionsMin }, { need: "own_price" }, { need: "difference" }] as const;

export const listicle: Template = {
  type: "listicle",
  does: "Help a buyer choose among the options, this business as an honest one of them: what to look for first and how to check it, each option with what it does and whom it suits, and a verdict by reader. `answer` names the pick for each need. Say as plainly where another option is the better pick.",
  sections: [
    { key: "at_a_glance", block: "table" },
    { key: "what_to_look_for" },
    { key: "how_we_compared" },
    { key: "baseline", repeat: { min: 0, max: 1 } },
    { key: "option", repeat: { min: 3, max: 8 } },
    { key: "which_to_choose" },
  ],
  blocks: { table: { rivals: 2 }, faq: { max: 6 } },
  length: { floor: 900, ceiling: 3750, kept: 2500 },
  research: true,
  sources: 1,
  packMustHold: NEEDS,
};
