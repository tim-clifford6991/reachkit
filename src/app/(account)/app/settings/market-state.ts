// BUILD §4.7 — what the market and competitors forms and their Server Functions share: a `"use server"` module may
// export only async functions.
import type { CopyKey } from "@/lib/presentation/copy";
import type { SaveDomainResult } from "@/lib/market/changes";
import type { RivalRefusal } from "@/lib/market/setup/rivals";

/** The native `name` on each field. Internal, not sentences: they are wire names a browser puts in
 * `FormData`, which is why `Input` takes a `name` prop at all. */
export const MARKET_DOMAIN_FIELD = "market_domain";
export const MARKET_CATEGORY_FIELD = "market_category";
export const RIVAL_FIELD = "rival_domain";
export const MARKET_LOCALE_FIELD = "market_locale";
export const MARKET_PLACE_FIELD = "market_place";

export type MarketChangeState =
  /** Written, or already the stored answer. */
  | {
      answer: "saved";
      /** What a changed website, market or country starts, as the card says it. Written on the server: Monday's check is dated in the site's own zone. */
      said?: string;
      /** Why nothing had to be measured: it is the answer already in force, or the field was cleared where the market is ReachKit's own. */
      note?: "unchanged" | "cleared";
    }
  /** Refused, and nothing was written. */
  | { answer: "refused"; lineKey: MarketRefusalKey };

/** What a press of *Read My Site Again Now* answered. */
export type ReadAgainState = { answer: "started"; said: string } | { answer: "refused"; line: string };

/** `saveDomain`'s refusals, a map for the reason the five below are one: a new refusal in the engine
 * is a compile error here rather than a refusal that says nothing. */
export const DOMAIN_REFUSAL_KEY = {
  unreachable: "settings.market.refused.unreachable",
  held: "setup.address.refused.held",
} as const satisfies Record<Extract<SaveDomainResult, { ok: false }>["because"], CopyKey>;

/** `addRival`'s own five ("the same rules"), each with this screen's own sentence. Total over
 * `RivalRefusal`, so a sixth refusal in `setup/rivals.ts` does not reach a customer as silence. */
export const RIVAL_REFUSAL_KEY = {
  not_a_domain: "settings.competitors.refused.not-a-domain",
  does_not_resolve: "settings.competitors.refused.does-not-resolve",
  own_domain: "settings.competitors.refused.own-domain",
  already_present: "settings.competitors.refused.already-present",
  set_full: "settings.competitors.refused.set-full",
} as const satisfies Record<RivalRefusal, CopyKey>;
type MarketRefusalKey = "settings.locale.refused" | "settings.market.place.refused" | (typeof DOMAIN_REFUSAL_KEY)[keyof typeof DOMAIN_REFUSAL_KEY] | (typeof RIVAL_REFUSAL_KEY)[RivalRefusal];
