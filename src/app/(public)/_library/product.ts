// Issue 1458 — what ReachKit does today, as the figures the articles quote.
//
// No figure is typed into an article (docs/SPEC.md §1 No typed figure). Each one is read
// here from the constants the product runs on, so a comparison written today
// cannot outlive a change to the product.
import { SITE_PROFILE } from "@/lib/config/constants";
import { priceAt } from "@/lib/account/offer/launch";
import { now } from "@/lib/config/now";
import { HOW_FACTS } from "../_how/facts";

export const PRODUCT = Object.freeze({
  /** The price a checkout started at build is sold: "€49". */
  price: priceAt(now()),
  /** Google searches measured per site: "12". */
  searches: String(HOW_FACTS.searches),
  /** Questions put to AI each Monday: "24". */
  prompts: String(HOW_FACTS.prompts),
  /** The AI answers asked. */
  engines: "ChatGPT and Google AI Mode",
  /** Competitors tracked: "5". */
  competitors: String(HOW_FACTS.rivals),
  /** Pages in a week at most, new or updated: "7". */
  weekPages: String(HOW_FACTS.weekPages),
  /** Checks a page passes before it goes live: "20". */
  checks: String(HOW_FACTS.checks),
  /** Hours before a written page goes live on its own: "24". */
  windowHours: String(HOW_FACTS.windowHours),
  /** Pages of a site a paid pass reads at most: "100". */
  pages: String(SITE_PROFILE.MAX_PAGES),
  /** Pages of a site the free scan reads at most: "20". */
  freePages: String(SITE_PROFILE.FREE_MAX_PAGES),
});
