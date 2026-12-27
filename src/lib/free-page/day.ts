// Whether a new free page is written today, and which day a kept one is promised for: only a day the queue surely fits.
import { isRunningTest } from "@/lib/test-customer/running";
import { isDated, nextDay, standingOf } from "./standing";
import { keptBefore, pageRowFor } from "./store";
import { dayIsFull } from "./write";

/** `null` while today has room, or the website's page is there or under way; `day` is `null` where none can be promised. */
export async function fullDay(visit: { id: string; domain: string }, now: Date): Promise<{ day: string | null } | null> {
  const row = await pageRowFor(visit);
  if (row !== null && (row.claimedAt !== null || standingOf(row).kind === "page")) return null;
  if ((await isRunningTest(visit.domain)) || !(await dayIsFull(now))) return null;
  return { day: isDated(await keptBefore(now.toISOString(), now)) ? nextDay(now).slice(0, 10) : null };
}

/** The day a kept request is written on, or `null` where its turn is further off than one day's share. */
export async function keptDay(a: { createdAt: string; notBefore: string }, now: Date): Promise<string | null> {
  if (a.notBefore <= now.toISOString()) return null;
  return isDated(await keptBefore(a.createdAt, now)) ? a.notBefore.slice(0, 10) : null;
}
