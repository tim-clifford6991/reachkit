// The public report's and the /scans listing's cache tags, and the one call every writer of them makes after its write.
// Named here because the writers are in `src/lib/`, which may not import `src/app/` (ARCHITECTURE rule 6).
// `{ expire: 0 }`, as the hosted surface clears: a rewritten or removed report is not served stale.
// The middleware imports this file, so the boundary read loads its database and rules at the call.
import { revalidateTag, unstable_cache } from "next/cache";
import { CACHE_CEILING_S } from "@/lib/config/constants/scan";

export const tags = Object.freeze({
  /** One domain's report page, its share image and its logo. */
  // Kept exactly: a clear reaches every deployment of the environment, so older deployments are cleared only by this string.
  report: (domain: string): string => `report:${domain}`,
  /** The /scans listing, which any report's change may reorder or empty. */
  gallery: "gallery",
  /** The founder offer's price and places left, on every report. */
  offer: "offer",
});

/** The hour a cached copy belongs to, put in its key: an expired entry is still served once while it refreshes, so the
 *  hour must change the key for the first request after it to be a blocking miss. */
export function ceilingHour(at: number = Date.now()): number {
  return Math.floor(at / (CACHE_CEILING_S * 1000));
}

/** Puts the domain's report tag and the offer's on the render that awaits this, so either clear re-renders it. It holds
 *  `null`: the rendered page is the cache. */
export async function taggedForReport(domain: string): Promise<void> {
  await unstable_cache(async () => null, ["report-tag", domain], { tags: [tags.report(domain), tags.offer] })();
}

/** Puts the domain's report tag alone on the logo render that awaits this: an offer clear must not empty every logo. */
export async function taggedForLogo(domain: string): Promise<void> {
  await unstable_cache(async () => null, ["logo-tag", domain], { tags: [tags.report(domain)] })();
}

/** One offer fact, kept until a place is taken or the deadline passes, and at most the hour. A read that throws is not kept. */
export function offerCached<T>(key: string, read: () => Promise<T>): Promise<T> {
  return unstable_cache(read, ["offer", key], { tags: [tags.offer], revalidate: CACHE_CEILING_S })();
}

/** Never throws: outside a request there is no cache to reach, and a stored write must not read as failed because of it. */
function clear(list: readonly string[], logged: Record<string, unknown>): void {
  let outcome: "cleared" | "no_scope" = "cleared";
  for (const tag of list) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      outcome = "no_scope";
    }
  }
  console.log(JSON.stringify({ event: "report_cache", outcome, ...logged }));
}

/** Clears each domain's report and the listing once. */
export function invalidateReport(domains: string | readonly string[]): void {
  const each = [...new Set(typeof domains === "string" ? [domains] : domains)];
  clear([...each.map(tags.report), tags.gallery], { domains: each.length });
}

/** Clears the founder offer on every report: a place was taken, or the price deadline passed. */
export function invalidateOffer(): void {
  clear([tags.offer], { offer: true });
}

/** The instant two maintenance ticks before `now`: one late or missed tick loses no boundary, and a repeated one only clears again. */
async function lookback(now: Date): Promise<Date> {
  const { MAINTENANCE_TICK_MINUTES } = await import("@/lib/config/constants");
  return new Date(now.getTime() - 2 * MAINTENANCE_TICK_MINUTES * 60_000);
}

/** Whether the founder price's deadline fell in the last two ticks. */
export async function offerDeadlineCrossed(now: Date): Promise<boolean> {
  const { launchState } = await import("@/lib/account/offer/launch");
  return launchState(now).arm !== launchState(await lookback(now)).arm;
}
