// SPEC §1 No typed figure — every figure the public pages state
// about how the product works, read from the constants that run it.
//
// `/how-it-works`, `/about` and the landing's *What happens every day* fill
// their sentences' slots from here, so a figure is never typed into copy:
// change a constant and the page says the new number.
import { BATTERY, PACK, PRICE_BOOK, RESEARCH, SITE_PROFILE, TOO_EARLY_WEEKS, TRACKED_PROMPTS, TRACKED_QUESTIONS_MAX, VETO, WEEK_PLAN } from "@/lib/config/constants";
import { HARD_RULES } from "@/lib/generate/rules/types";

export const HOW_FACTS = Object.freeze({
  searches: BATTERY.QUESTIONS,
  shownSearches: PRICE_BOOK.RANKED_PAID_ROWS,
  prompts: TRACKED_QUESTIONS_MAX,
  answers: TRACKED_QUESTIONS_MAX * TRACKED_PROMPTS.ENGINES,
  pages: SITE_PROFILE.MAX_PAGES,
  rivals: BATTERY.COMPETITORS_MAX,
  weekPages: WEEK_PLAN.days,
  spares: WEEK_PLAN.spares,
  siteFacts: PACK.facts,
  marketFacts: RESEARCH.briefFacts,
  checks: HARD_RULES.length,
  windowHours: VETO.defaultHours,
  minDays: VETO.minDays,
  maxDays: VETO.maxDays,
  stallWeeks: TOO_EARLY_WEEKS,
});

/** ReachKit's own content site: pages it wrote and published for itself. */
export const OWN_PAGES_URL = "https://content.reachkit.app";
