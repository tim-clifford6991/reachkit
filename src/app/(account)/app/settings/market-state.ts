// BUILD §4.7 — the shape the market and competitors forms carry between a
// submit and the answer they get back.
//
// A file of its own for the reason `./account-state.ts` is one: a
// `"use server"` module may export only async functions, so the state, its
// initial value, the fields' wire names and the two refusal maps cannot
// live beside the Server Functions that produce them. Both this file's
// importers — `./change-actions.ts` and the two panels — need all of them.
//
// **One state for all four forms.** Website, market, add-a-rival and
// remove-a-rival answer the same three things: nothing yet, saved, or
// refused with a line and the value kept.
import type { CopyKey } from "@/lib/presentation/copy";
import type { SaveDomainResult, savePlace } from "@/lib/market/changes";
import type { RivalRefusal } from "@/lib/market/setup/rivals";

/** The native `name` on each field. Internal, not sentences: they are wire names a browser puts in
 * `FormData`, which is why `Input` takes a `name` prop at all. */
export const MARKET_DOMAIN_FIELD = "market_domain";
export const MARKET_CATEGORY_FIELD = "market_category";
export const RIVAL_FIELD = "rival_domain";
export const MARKET_LOCALE_FIELD = "market_locale";
export const MARKET_PLACE_FIELD = "market_place";

export type MarketChangeState =
  /** Nothing submitted yet in this render. */
  | { answer: "idle" }
  /** Written, or already the stored answer. */
  | {
      answer: "saved";
      /** What a changed website, market or country starts, as the card says it. Written on the server: the daily bound names a time in the site's own zone. */
      said?: string;
      /** Why nothing had to be measured: it is the answer already in force, or the field was cleared where the market is ReachKit's own. */
      note?: "unchanged" | "cleared";
    }
  /** Refused, and nothing was written. `value` is what they typed, kept
   *  intact — `Input`'s contract ("the invalid value stays intact"): a
   *  customer told a domain is already in the set must not also have to
   *  retype it. */
  | { answer: "refused"; lineKey: MarketRefusalKey; value: string };

/** The standalone control: the plain way to measure again, with no answer to change first. Its
 * refusals are the same two the thin-market choice is refused with, because the bound is the same
 * one. */
export type MarketRemeasureState =
  | { answer: "idle" }
  | { answer: "started" }
  | { answer: "refused"; line: string };

export const MARKET_REMEASURE_INITIAL: MarketRemeasureState = { answer: "idle" };

/** `saveDomain`'s refusals, a map for the reason the five below are one: a new refusal in the engine
 * is a compile error here rather than a refusal that says nothing. */
export const DOMAIN_REFUSAL_KEY = {
  unreachable: "settings.market.refused.unreachable",
  held: "setup.address.refused.held",
} as const satisfies Record<Extract<SaveDomainResult, { ok: false }>["because"], CopyKey>;

/** `savePlace`'s refusals: nothing was written, so neither may read as a success. */
export const PLACE_REFUSAL_KEY = {
  not_a_place: "settings.market.place.refused",
  unread: "settings.market.place.unread",
} as const satisfies Record<Extract<Awaited<ReturnType<typeof savePlace>>, { ok: false }>["because"], CopyKey>;

/** `addRival`'s own five ("the same rules"), each with this screen's own sentence. Total over
 * `RivalRefusal`, so a sixth refusal in `setup/rivals.ts` does not reach a customer as silence. */
export const RIVAL_REFUSAL_KEY = {
  not_a_domain: "settings.competitors.refused.not-a-domain",
  does_not_resolve: "settings.competitors.refused.does-not-resolve",
  own_domain: "settings.competitors.refused.own-domain",
  already_present: "settings.competitors.refused.already-present",
  set_full: "settings.competitors.refused.set-full",
} as const satisfies Record<RivalRefusal, CopyKey>;
type MarketRefusalKey = "settings.locale.refused" | (typeof PLACE_REFUSAL_KEY)[keyof typeof PLACE_REFUSAL_KEY] | (typeof DOMAIN_REFUSAL_KEY)[keyof typeof DOMAIN_REFUSAL_KEY] | (typeof RIVAL_REFUSAL_KEY)[RivalRefusal];
