// src/lib/account/offer/due.ts — which founder's extras the owner owes: the report video a day after paying, and each check-in on its day.
import { accessEndedAt } from "@/lib/account/billing";
import { OFFER_CHECKIN_DAYS, OFFER_VIDEO_DAYS } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** One promise due to a founder place's holder. `days` is the check-in's, or `null` for the video. */
export interface FounderDue {
  readonly place: number;
  readonly domain: string | null;
  readonly days: number | null;
  readonly by: Date;
}

const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/** What came due after the digest of `since` and up to `now`: a video once its place is taken, a check-in on its UTC day. */
function dueFor(takenAt: Date, since: Date, now: Date): Pick<FounderDue, "days" | "by">[] {
  const after = (days: number) => new Date(takenAt.getTime() + days * DAY_MS);
  const video = takenAt > since && takenAt <= now ? [{ days: null, by: after(OFFER_VIDEO_DAYS) }] : [];
  const checkIns = OFFER_CHECKIN_DAYS.map((days) => ({ days, by: after(days) })).filter(({ by }) => utcDay(by) > utcDay(since) && utcDay(by) <= utcDay(now));
  return [...video, ...checkIns];
}

/** Every promise that came due since the last digest, soonest first, to holders who still have access. Throws where it cannot be
 *  read, so the digest is retried and no promise is dropped. */
export async function founderDues(since: Date, now: Date): Promise<FounderDue[]> {
  const places = await dbAdmin().from("offer_spots").select("place, user_id, taken_at");
  if (places.error !== null) throw new Error(places.error.message);
  const owed = places.data.flatMap((row) => dueFor(new Date(row.taken_at), since, now).map((due) => ({ ...due, place: row.place, userId: row.user_id })));
  if (owed.length === 0) return [];
  const ids = [...new Set(owed.map((due) => due.userId))];
  const [users, sites] = await Promise.all([
    dbAdmin().from("users").select("id, email, plan_status, paid_through, cancelled_at, stripe_subscription_id, deleted_at").in("id", ids),
    dbAdmin().from("sites").select("user_id, domain").in("user_id", ids),
  ]);
  if (users.error !== null || sites.error !== null) throw new Error((users.error ?? sites.error)!.message);
  const paying = new Set(users.data.filter((user) => accessEndedAt(user, now) === null).map((user) => user.id));
  return owed
    .filter((due) => paying.has(due.userId))
    .map(({ userId, ...due }) => ({ ...due, domain: sites.data.find((site) => site.user_id === userId)?.domain ?? null }))
    .sort((a, b) => a.by.getTime() - b.by.getTime());
}
