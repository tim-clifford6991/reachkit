// src/lib/account/offer/due.ts — which founder's extras the owner owes: the video a day after paying or, once the free page is open, after setup, and each check-in on its day.
import { accountsWithAccess } from "@/lib/account/billing";
import { OFFER_CHECKIN_DAYS, OFFER_VIDEO_DAYS } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { flowOpen } from "@/lib/free-page/turn";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** One promise due to a founder place's holder. `days` is the check-in's, or `null` for the video. */
export interface FounderDue {
  readonly place: number;
  readonly domain: string | null;
  readonly days: number | null;
  readonly by: Date;
}

const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/** What came due after the digest of `since` and up to `now`: a video once `videoFrom` has come, a check-in on its UTC day. */
function dueFor(takenAt: Date, videoFrom: Date | null, since: Date, now: Date): Pick<FounderDue, "days" | "by">[] {
  const after = (from: Date, days: number) => new Date(from.getTime() + days * DAY_MS);
  const video = videoFrom !== null && videoFrom > since && videoFrom <= now ? [{ days: null, by: after(videoFrom, OFFER_VIDEO_DAYS) }] : [];
  const checkIns = OFFER_CHECKIN_DAYS.map((days) => ({ days, by: after(takenAt, days) })).filter(({ by }) => utcDay(by) > utcDay(since) && utcDay(by) <= utcDay(now));
  return [...video, ...checkIns];
}

/** Every promise that came due since the last digest, soonest first, to holders who still have access. Throws where it cannot be
 *  read, so the digest is retried and no promise is dropped. */
export async function founderDues(since: Date, now: Date): Promise<FounderDue[]> {
  const places = await dbAdmin().from("offer_spots").select("place, user_id, taken_at");
  if (places.error !== null) throw new Error(places.error.message);
  if (places.data.length === 0) return [];
  const sites = await dbAdmin().from("sites").select("user_id, domain, setup_completed_at").in("user_id", places.data.map((row) => row.user_id));
  if (sites.error !== null) throw new Error(sites.error.message);
  const owed = places.data.flatMap((row) => {
    const site = sites.data.find((each) => each.user_id === row.user_id), from = flowOpen() ? site?.setup_completed_at : row.taken_at;
    return dueFor(new Date(row.taken_at), from == null ? null : new Date(from), since, now).map((due) => ({ ...due, place: row.place, domain: site?.domain ?? null, userId: row.user_id }));
  });
  if (owed.length === 0) return [];
  const paying = await accountsWithAccess([...new Set(owed.map((due) => due.userId))], now);
  return owed
    .filter((due) => paying.has(due.userId))
    .map(({ place, domain, days, by }) => ({ place, domain, days, by }))
    .sort((a, b) => a.by.getTime() - b.by.getTime());
}
