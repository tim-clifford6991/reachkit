// src/lib/account/billing/hosting-notices.ts — BUILD §13, §12
//
// One notice, sent once, stamped only after it was sent.
//
// The day serving stops is stored in the same write as the notice's stamp, so no page goes dark on a day the customer
// was never told. A first notice that failed stores neither: the pages stay up and the next tick asks again until its
// tries are used. Once the day is stored it alone decides, whether or not the reminder goes.
//
// **It writes no sentence.** The two lines are copy keys and the day is a
// slot; what a customer reads is the owner's, in the registry.
//
// The `account` kind is `stoppable: false` by its register row — a customer
// cannot unsubscribe from being told their live pages are coming down —
// and `sendEmail` consults no suppression store for it.
import { sendEmail } from "@/lib/mail/send";
import { formatMailDate } from "@/lib/mail/blocks/format";
import { mailWaits, noteUnsent } from "@/lib/mail/unsent";
import { buildHostingEnd } from "@/lib/mail/templates/account";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { renewFromStripe } from "./events";
import { endedUnpaid } from "./plan-price";
import { hostedServingEndsAt, hostingCanEnd, ownerOf } from "./hosting-end";
import { renews } from "./status";
import { billingStore, type HostingNotice } from "./store";

export type HostingNoticeOutcome =
  | { sent: true; which: HostingNotice }
  /** `not_due` is not a failure: a subject the tick handed over that has
   *  since been sent, deleted or resumed is a subject with nothing owed. */
  | { sent: false; because: "not_due" | "stopped" | "store" | "mail" };

/** One of the two notices, for one site.
 *
 * `which` is re-derived here rather than trusted from the caller: the tick
 * hands over a site id, and a site whose stamp landed between the queue
 * and this call must not be told twice. */
export async function sendHostingEndNotice(siteId: string): Promise<HostingNoticeOutcome> {
  const store = billingStore();

  const read = await store.hosting(siteId);
  if (!read.ok) return { sent: false, because: "store" };
  const site = read.site;
  if (site === null) return { sent: false, because: "not_due" };

  if (!hostingCanEnd(site)) return { sent: false, because: "not_due" };

  const which: HostingNotice | null =
    site.hosting_end_notice_at === null
      ? "access_ended"
      : site.hosting_end_reminder_at === null
        ? "seven_days"
        : null;
  if (which === null) return { sent: false, because: "not_due" };
  // A renewal Stripe charged but whose event was lost is applied before anyone is told it lapsed; an unread Stripe throws.
  if (which === "access_ended" && renews(ownerOf(site)) && (await renewFromStripe(site.user_id))) return { sent: false, because: "not_due" };

  const stopsOn = hostedServingEndsAt(site);
  // The day in the key gives a later lapse its own tries. A stopped first notice stores no day, so the pages stay up.
  const tried = `hosting-${which}/${siteId}/${stopsOn.toISOString().slice(0, 10)}`;
  if ((await mailWaits(tried)) !== null) return { sent: false, because: "stopped" };

  const unpaid = which === "access_ended" && (await endedUnpaid(site.user_id));
  if (unpaid === null) {
    await noteUnsent(tried, "reason-unread");
    return { sent: false, because: "mail" };
  }
  const mail = buildHostingEnd({
    occasion: which,
    stopsOn: formatMailDate(stopsOn, site.timezone),
    ...(which === "seven_days" ? { daysLeft: Math.max(1, Math.ceil((stopsOn.getTime() - Date.now()) / DAY_MS)) } : {}),
    unpaid,
  });

  const result = await sendEmail({
    kind: "account",
    to: site.owner_email,
    event: `hosting-${which}/${siteId}`,
    subject: mail.subject,
    preheader: mail.preheader,
    blocks: mail.blocks,
  });
  if (!result.sent) {
    await noteUnsent(tried, result.reason);
    return { sent: false, because: "mail" };
  }

  // A customer who started again while the mail went keeps their pages: storing the day now would end them.
  const after = await store.hosting(siteId);
  if (after.ok && after.site?.owner_paid_through !== site.owner_paid_through) return { sent: true, which };

  const stamped = await store.stampHostingNotice(siteId, which, new Date(), stopsOn);
  if (!stamped.ok) {
    // The mail went and the stamp did not. Loud, because the next tick will
    // send a second copy of a notice the customer has already read — the
    // lesser of the two errors, and one an operator should still see.
    console.warn(JSON.stringify({ event: "hosting_notice_unstamped", siteId, which }));
    return { sent: false, because: "store" };
  }

  return { sent: true, which };
}
