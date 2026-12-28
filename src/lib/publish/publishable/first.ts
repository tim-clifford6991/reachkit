// SPEC §7 *The first page*: a customer's first page goes live at its window's end, not at the publish time, as soon as
// the website is connected. Which page that is, how long it waits, and the one waiting now.
import { isOwnerSite } from "@/lib/account/owner";
import { dbAdmin } from "@/lib/db";
import { outsideOf } from "../ceilings";
import { WEBSITE_LEFT } from "../record/needs-you";
import { readPublishingSettings } from "../settings";
import { goesLive, neverClaimOf, overdueDay, siteHold, withChecks } from "./goes-live";
import { nextHour } from "./predicate";

const MS_PER_HOUR = 3_600_000;

/** Whether the site's next page to enter review is its first: none ever has, so a page the customer stopped used it up, and one left with a wrong website did not. The owner's own sites have none. */
export async function firstPageToCome(siteId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("drafts").select("id").eq("site_id", siteId).contains("transitions", JSON.stringify([{ to: "in_review" }])).not("transitions", "cs", JSON.stringify([{ reason: WEBSITE_LEFT }])).limit(1);
  if (error !== null) throw new Error(`publish/first: could not read the site's pages: ${error.message}`);
  return data.length === 0 && !(await isOwnerSite(siteId));
}

/** The least a customer has to edit or stop the free page before the tick that sends it. */
export const STOP_MS = 15 * 60_000;

/** When a first page's window ends: whole, or for the free page the buyer already read at the next hourly tick that leaves time to stop it. */
export const firstDeadline = (at: Date, hours: number, freePage: boolean): Date => (freePage ? nextHour(new Date(at.getTime() + STOP_MS - 1)) : new Date(at.getTime() + hours * MS_PER_HOUR));

/** The first page while it still waits to go live. */
export interface FirstWaiting {
  title: string;
  /** The day it was written for, which its row in a week's list keeps. */
  day: string | null;
  at: Date;
}

/** The site's first page and the moment it goes live, or `null` where none waits or something holds it. */
export async function firstWaiting(siteId: string, now: Date): Promise<FirstWaiting | null> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id, state, title, scheduled_for, veto_deadline, hard_rules_passed, claim_check, transitions, correction:meta->correction, first:meta->first_page")
    .eq("site_id", siteId)
    .in("state", ["in_review", "approved"]);
  if (error !== null) throw new Error(`publish/first: could not read the waiting page: ${error.message}`);
  const found = data.filter((row) => row.first === true && outsideOf(row) === undefined);
  if (found.length === 0) return null;
  const [neverClaim, settings, hold] = await Promise.all([neverClaimOf(siteId), readPublishingSettings(siteId), siteHold(siteId)]);
  const [row] = await withChecks(found, neverClaim);
  if (row === undefined) return null;
  const page = { state: row.state, vetoDeadline: row.veto_deadline === null ? null : new Date(row.veto_deadline), scheduledFor: row.scheduled_for, passed: row.passed, first: true };
  const { at } = goesLive(page, settings, hold, now, await overdueDay(siteId, settings, neverClaim, now));
  return at === null ? null : { title: row.title ?? "", day: row.scheduled_for, at };
}
