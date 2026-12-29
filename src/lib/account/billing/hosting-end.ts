// src/lib/account/billing/hosting-end.ts — BUILD §13, §9
//
// Who is owed a notice that hosted serving ends, and the day it does. The `account/maintenance` tick owns the
// schedule; this module owns the rule. Only a site with a hosted page live is asked: without one there is nothing
// to lose.
//
// The two notices fall due the instant access ends, however it ends, and `HOSTING_END_REMINDER_DAYS` before the day
// serving stops. Each is guarded by its own stamp. A renewal Stripe is still retrying waits, unpaid as it is.
//
// No job stops the pages: `servingStateOf` compares the stored day with the clock, and that day is stored only once
// the first notice is sent. A deleted account is never asked, since deletion already took its pages down.
import { addDays } from "date-fns";
import { isOwnerEmail } from "@/lib/account/owner";
import { HOSTED_RETENTION_DAYS, HOSTING_END_REMINDER_DAYS } from "@/lib/config/constants";
import { accessEndedAt, type AccessAccount } from "./status";
import { billingStore, type HostingRow, type HostingNotice } from "./store";

/** One subject of the notice queue: which site, and which of the two
 *  notices it is due. The tick hands the id back to `sendHostingEndNotice`,
 *  which asks this module again rather than being told — so a subject that
 *  stopped being due between the two calls sends nothing. */
export interface HostingNoticeDue {
  readonly siteId: string;
  readonly which: HostingNotice;
}

/** Whether hosting can end for this site: it has a hosted page live, its account is not deleted, and it is not the owner's own. */
export function hostingCanEnd(site: HostingRow): boolean {
  return site.hasHostedPages && site.owner_deleted_at === null && !isOwnerEmail(site.owner_email);
}

/** The site's owner, as the access rule reads an account. */
export function ownerOf(site: HostingRow): AccessAccount {
  return {
    email: site.owner_email,
    plan_status: site.owner_plan_status,
    paid_through: site.owner_paid_through,
    cancelled_at: site.owner_cancelled_at,
    stripe_subscription_id: site.owner_stripe_subscription_id,
    deleted_at: site.owner_deleted_at,
  };
}

/** The two occasions, as one queue. Sites are returned with the notice each is due, and a site due
 * neither is absent. */
export async function hostingEndNoticesDue(now: Date): Promise<readonly HostingNoticeDue[]> {
  const store = billingStore();
  const due: HostingNoticeDue[] = [];

  // Occasion one: access has ended and its notice has not gone.
  const ended = await store.sitesPastPaidThrough(now);
  if (!ended.ok) throw new Error("sites unreadable: access ended");
  for (const site of ended.sites) {
    if (!hostingCanEnd(site)) continue;
    // No notice while Stripe retries: once it is paid, nothing would clear the countdown.
    if (site.owner_plan_status === "past_due") continue;
    // A paid retry stores its status before its date, so a cancelled plan has ended only once Stripe says so.
    if (site.owner_plan_status === "active" && site.owner_cancelled_at !== null) continue;
    if (accessEndedAt(ownerOf(site), now) === null) continue;
    if (site.hosting_end_notice_at !== null) continue;
    due.push({ siteId: site.id, which: "access_ended" });
  }

  // Occasion two: the reminder, `HOSTING_END_REMINDER_DAYS` before the day
  // serving stops. Asked of the window rather than of the paid-through
  // date, because the window is what the customer was told.
  const approaching = await store.sitesServingEndingBy(addDays(now, HOSTING_END_REMINDER_DAYS));
  if (!approaching.ok) throw new Error("sites unreadable: serving ends");
  for (const site of approaching.sites) {
    if (!hostingCanEnd(site)) continue;
    if (site.hosting_end_reminder_at !== null) continue;
    due.push({ siteId: site.id, which: "seven_days" });
  }

  return due;
}

/** The tick's own signature: site ids alone. The notice each is due is
 *  re-derived by `sendHostingEndNotice`, so the queue and the send cannot
 *  disagree about which mail a site is owed. */
export async function sitesDueHostingEndNotice(now: Date): Promise<readonly string[]> {
  const due = await hostingEndNoticesDue(now);
  return [...new Set(due.map((d) => d.siteId))];
}

/** The day this site's serving stops, whether or not it has been stamped
 *  yet: `paid_through + HOSTED_RETENTION_DAYS`. Stamped with the first notice
 *  and read back afterwards, so the day the customer was told is the day
 *  that is enforced. */
export function hostedServingEndsAt(site: HostingRow): Date {
  return site.hosted_serving_ends_at !== null
    ? new Date(site.hosted_serving_ends_at)
    : addDays(new Date(site.owner_paid_through), HOSTED_RETENTION_DAYS);
}
