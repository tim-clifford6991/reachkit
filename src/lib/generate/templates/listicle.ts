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
  for: "Help a buyer choose among options, with this business as an honest row: what the options are, what distinguishes them, and which case each one suits.",
  // A listicle, a comparison of named products, or an alternatives page.
  sections: [
    {
      key: "at_a_glance",
      task: "The options at a glance: one opening paragraph saying what `table` compares and how to read it, then what stands out between the options. Write no table — `table` is placed under your opening paragraph as it is.",
      block: "table",
    },
    { key: "what_to_look_for", task: "Say what a buyer should look for when choosing: the criteria in order of importance, what each is, why it counts and how to check it, from `pack.claims` where they hold it." },
    // The page says how it compared, and the line under `table` dates it.
    {
      key: "how_we_compared",
      task: "Say in a few sentences how these options were compared: from each option's own pricing and product pages, read on the dates the sources list gives, and on the criteria above. Say plainly, in one sentence naming this business, that it publishes this page and is one of the options compared, and that the other products were not tried or tested: never that none was, for one is its own. This section is short and may run under the length asked of the others.",
    },
    // On a page of alternatives to one product, that product is the baseline. It has this section
    // and no `option`.
    {
      key: "baseline",
      task: "Only where `alternativesTo` names a product: what that product offers, from at least one claim its own page gave, linked, so the reader knows what the options are measured against. On any other page leave this section out.",
      repeat: { min: 0, max: 1 },
      when: "alternatives",
    },
    {
      key: "option",
      task: "One of `options`: its heading names it and the reader it is for. One paragraph on what it does, then a list of three items that open in bold on who it suits, its price, and one limit — each from a fact about that product, and an item no fact holds left out.",
      repeat: { min: 3, max: 8 },
    },
    // The page's one recommendation, honest about where the business is not the pick.
    {
      key: "which_to_choose",
      task: "The verdict, and the page's one recommendation of this business. Name the reader this business suits better, from `pack.profile`, with the one reason that decides it, `pack.fitFact` where it is given, linked, and its price where the facts hold one, linked to its pricing page. Then name whom it does not suit, with at least one case where a rival among `options`, by its name, is the better pick, from a fact about that rival, and what this business does not promise where its facts say so. Repeat nothing else its `option` section said, never call it \"#1\" or the best, and leave the call to act to `closing`.",
    },
  ],
  blocks: { table: { rivals: 2 }, faq: { max: 6 } },
  length: { floor: 1800, target: 2600, ceiling: 3750, kept: 2500, keptAim: { floor: 1500, target: 2000 } },
  research: true,
  sources: 1,
  packMustHold: NEEDS,
};
