// SPEC §6 — the choice a thin market offers the founder: two or three broader categories from the
// site's own profile, and their own words, each of which measures the market again now.
//
// `readCategoryChoice` is the one request-cached read behind the choice, on
// whichever screen draws it — the side panel's notice, Overview and Calendar.
// The suggestions are `broaderCategories`' (pure, over the stored brief's profile);
// nothing is bought to make one.
import { cache } from "react";
import type { CopyKey } from "@/lib/presentation/copy";
import { requireSetUpAccount } from "../_session/account";
import { remeasureRefusal } from "./written";

/** The release notice whose arm carries the choice. */
export const MARKET_TOO_SMALL: CopyKey = "setup.release.market-too-small";

export interface CategoryChoiceModel {
  suggestions: readonly string[];
}

export const readCategoryChoice = cache(async function readCategoryChoice(): Promise<CategoryChoiceModel> {
  const account = await requireSetUpAccount();

  // Imported at the call: each reaches `@/lib/db`.
  const [{ readSiteMarket }, { broaderCategories }] = await Promise.all([import("@/lib/market/infer/stored"), import("@/lib/market/questions/broader")]);
  const market = await readSiteMarket(account.siteId);
  return { suggestions: broaderCategories({ category: market?.category ?? null, profile: market?.stored.brief?.profile ?? null }) };
});

/** What the too-small notice says in place of its request while a market, website, country or area saved since the last check waits for Monday; `null` where none does.
 *  The notice is drawn only while no check runs. */
export const readSavedChange = cache(async function readSavedChange(): Promise<string | null> {
  const { siteId, timeZone } = await requireSetUpAccount();
  const { declaredAnswers, measuredAnswers, pendingChanges } = await import("@/lib/market/changes");
  const [declared, measured] = await Promise.all([declaredAnswers(siteId), measuredAnswers(siteId)]);
  return pendingChanges({ declared, measured }).some((change) => change.kind !== "rivals") ? remeasureRefusal({ started: false, because: "weekly_limit" }, timeZone, "save") : null;
});
