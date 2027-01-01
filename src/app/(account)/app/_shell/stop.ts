// BUILD §6.5, §11 — §11's stop, for one account, read once.
//
// **A real stop is one of two facts, and neither is a pass's outcome**. The kill switch is engaged,
// or the product's spend for the day has reached its ceiling. The site's last `scans` row is not
// read here: a pass that found too little market is stored `degraded`, and a thin market is not a
// stop. That site is the market-too-small state, which the calendar's supply notice and the
// onboarding panel already state from their own reads.
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { now as clock } from "@/lib/config/now";
import type { SiteHold } from "@/lib/presentation/stopped";
import { inDemo, spare } from "../_session/demo";

/** Whether the day's product-wide spend has reached the day's ceiling, over the same ledger the
 * cost seam refuses calls from. A ledger that could not be read is not a stop the screen can
 * state: the paid path holds on it, but nothing is known to have been reached, and the founder is
 * not told a fact nobody has. */
async function dayCeilingReached(at: Date): Promise<boolean> {
  const { readDaySpendCents, readDayCeilingCents, ceilingReached } = await import("@/lib/costs/daily");
  const [spent, ceilingCents] = await Promise.all([readDaySpendCents(at), readDayCeilingCents(at)]);
  return spent !== null && ceilingReached(spent, ceilingCents);
}

// Product-wide, so one value serves every site; a minute late is nothing beside a spend read on every render. The minute
// is in the key, not in `revalidate`, which would cut the life of the demo's daily copy to a minute as well.
const cachedCeilingReached = unstable_cache(async (minute: number) => dayCeilingReached(new Date(minute * 60_000)), ["day-ceiling-reached"], { revalidate: false });

async function ceilingReachedNow(): Promise<boolean> {
  try {
    return await cachedCeilingReached(Math.floor(clock().getTime() / 60_000));
  } catch (error) {
    // Outside a Next request there is no data cache to hold it, so the read runs uncached.
    if (!(error instanceof Error && error.message.includes("incrementalCache missing"))) throw error;
    return dayCeilingReached(clock());
  }
}

/** Whether ReachKit stopped its own work. Both facts are product-wide, so it takes no site. */
export async function readStop(): Promise<boolean> {
  const { killSwitchEngaged } = await import("@/jobs/kill-switch");
  const [killSwitch, capHit] = await Promise.all([killSwitchEngaged(), ceilingReachedNow()]);
  return killSwitch || capHit;
}

/** What holds the site's pages, once per request: the shell, This Week and a page's screen all ask. */
export const readHold = cache(async (siteId: string): Promise<SiteHold | null> => {
  const { siteHold } = await import("@/lib/publish/publishable/goes-live");
  const hold = await siteHold(siteId);
  // The demo's copy is cached for the day, so it never keeps a failed read.
  if (hold === "unread" && inDemo()) throw new Error("hold: unread");
  return hold;
});

/** The site's own row, once per request: every page on a screen is judged against the one never-claim list. */
export const readSiteFacts = cache(async (siteId: string) => (await import("@/lib/generate/store")).generateStore().siteFacts(siteId));

/** The customer's never-claim list, or `null` where it could not be read. */
export const readNeverClaim = (siteId: string): Promise<readonly string[] | null> => readSiteFacts(siteId).then((site) => site?.doNotClaim ?? null).catch(spare(null));

/** The day of the site's earliest overdue page, once per request. */
export const readOverdue = cache(async (siteId: string): Promise<string | null> => {
  const [{ overdueDay }, { readPublishingSettings }] = await Promise.all([import("@/lib/publish/publishable/goes-live"), import("@/lib/publish/settings")]);
  const [settings, neverClaim] = await Promise.all([readPublishingSettings(siteId), readNeverClaim(siteId)]);
  const overdue = await overdueDay(siteId, settings, neverClaim, clock());
  if (overdue === "" && inDemo()) throw new Error("overdue: unread");
  return overdue;
});
