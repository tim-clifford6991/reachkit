// src/lib/scan/pass/tier.ts — the tier's parameters: one frozen table, so the pass never branches on tier.
import { BATTERY, CACHE_WINDOWS_D, PAID_SERP_FANOUT, SELECTION, TIMING, PRICING_RESERVE_C, VENDOR, WEEKLY_RIVAL_RESIZES, WEEK_AFTER_C } from "@/lib/config/constants";
import type { CapName } from "@/lib/costs";
import type { Tier } from "../report";

// ── Tier as a parameter ─────────────────────────────────────────────────

export interface TierParameters {
  /** Which cap the pass spends against (§6.1). */
  cap: CapName;
  /** §6.4: live mode only where a human is waiting; everything scheduled runs on the standard queue. It is AI Mode's surface: Google organic reads are all queued. */
  serpMode: "live" | "std";
  /** The pass's time ceiling in seconds: `paidPassCeilingS`, which fits its job invocation. */
  ceilingS: number;
  /** How many of the twelve are bought at once: one wave at every tier, since a queued read costs its wait whether one task is posted or twelve. */
  serpFanout: number;
  /** A first pass adopts the row `claimOnboardingPass` holds for the site, and never inserts a second. */
  adoptsClaim: boolean;
  /** How many tracked rivals one pass of this tier sizes again when their 30 days are up; `null` sizes every one due. */
  rivalResizes: number | null;
  /** §6.4's SERP window for this tier's target SERPs: "SERPs 30d (except the weekly target re-check)". A tier's fact, passed down to `serpOrganic`.
   *  At 30 days a weekly pass would be served a cached SERP wearing this week's date (`CACHE_WINDOWS_D.serpWeeklyRecheck`); passes a human waits for buy at 30. */
  serpWindowDays: number;
  /** Thin markets: how many `keyword_suggestions` beyond the first seed a pass short of twelve may buy, at most `SELECTION.maxExtraSeeds`, inside its cap and only while `affordsSeed`. */
  extraSeeds: number;
  /** How the owner hears of a pass that found too little market: `immediate` mails at once (a site's first pass), `digest` joins the Monday digest
   *  (`./weekly/market-digest`). */
  marketTooSmallAlert: "immediate" | "digest";
  /** The wall clock one question's SERP request may hold, carried per call so each tier can have its own figure.
   *  `VENDOR.paidSerpAbortMs`, never past the pass's ceiling (`serpAbortFor`). */
  serpAbortMs: number;
  /** Whether the pass asks the published pages' own questions beside the twelve: the weekly pass alone, since the rule is stated in weeks
   *  ("8 weeks without a mention") and a second pass in a week would spend a week of a question's life. */
  pageQuestions: boolean;
  /** How long before the ceiling this tier's asks stop waiting, so a slow queue costs one engine's cell and never the pass's scoring. */
  askReserveS: number;
  /** How many of the market's buyer prompts this tier asks AI Mode beside the twelve: a first pass's, which concludes a new market's rivals at once. */
  marketPrompts: number;
  /** Whether the pass asks §6.2's two engines for each of the twelve: a first pass does; the weekly pass's AI measure is the tracked prompts,
   *  its twelve keeping their Google searches and AI Overviews. A page's own question still asks both engines. */
  batteryOnTheTwelve: boolean;
  /** Whether the pass asks the site's tracked buyer prompts (`TRACKED_PROMPTS.ENGINES` × `RUNS`): the weekly pass alone, since the measure is a weekly rate. */
  trackedPrompts: boolean;
  /** The cents of the cap the stages leave for the typing after the stored report. */
  pricingReserveC: number;
  /** The cents of the cap the pass and the spend on its stored report leave for the week's steps after them (`WEEK_AFTER_C`). */
  afterC: number;
}

/** The one tier a pass runs at: a site's first pass is the weekly pass with `first`, so the stored `deep` label names no parameters, and `free` is only on stored reports. */
export type PassTier = Exclude<Tier, "deep" | "free">;

export const TIER_PARAMETERS: Readonly<Record<PassTier, TierParameters>> = Object.freeze({
  weekly: Object.freeze({
    cap: "WEEK",
    serpMode: "std",
    ceilingS: TIMING.paidPassCeilingS,
    serpFanout: PAID_SERP_FANOUT,
    adoptsClaim: false,
    rivalResizes: WEEKLY_RIVAL_RESIZES,
    serpWindowDays: CACHE_WINDOWS_D.serpWeeklyRecheck,
    extraSeeds: SELECTION.maxExtraSeeds,
    marketTooSmallAlert: "digest",
    serpAbortMs: VENDOR.paidSerpAbortMs,
    pageQuestions: true,
    askReserveS: TIMING.paidPassAskReserveS,
    marketPrompts: 0,
    batteryOnTheTwelve: false,
    trackedPrompts: true,
    pricingReserveC: PRICING_RESERVE_C,
    afterC: WEEK_AFTER_C,
  }),
} as const);

/** Where a site's first weekly pass differs from Monday's: no pages or panel yet, so the twelve and the market's prompts are asked of both engines, live,
 *  on the purse setup's claimed row spends against, and too little market is told at once. */
const FIRST_PASS: Readonly<Partial<TierParameters>> = Object.freeze({
  cap: "DEEP",
  // eslint-disable-next-line local/serp-normal-queue -- AI Mode: none of 149 live answers since 31 Oct cites a wrapped link.
  serpMode: "live",
  adoptsClaim: true,
  rivalResizes: null,
  serpWindowDays: CACHE_WINDOWS_D.serp,
  marketTooSmallAlert: "immediate",
  pageQuestions: false,
  marketPrompts: BATTERY.MARKET_PROMPTS,
  batteryOnTheTwelve: true,
  trackedPrompts: false,
  afterC: 0,
});

/** The parameters one pass runs with: its tier's, and a first pass's differences over the weekly row. */
export function passParameters(tier: PassTier, first = false): TierParameters {
  return first ? { ...TIER_PARAMETERS[tier], ...FIRST_PASS } : TIER_PARAMETERS[tier];
}
