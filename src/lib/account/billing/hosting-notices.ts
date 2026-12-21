// src/lib/account/billing/hosting-notices.ts — BUILD §13, §12
//
// One notice, sent once, stamped only after it was sent.
//
// REQ-076 criterion 11: "no customer's live pages go dark without both
// notices having been sent". `hosting-end.ts` refuses to stop a site
// missing either stamp, which makes the order below the whole guarantee:
//
//   1. open the retention window if it is not open yet — the day the
//      customer is about to be told is the day the column will hold;
//   2. send the mail;
//   3. stamp, **only** on `sent: true`.
//
// A send that failed leaves the stamp unset, so the next tick asks again
// until its tries are used, and the stop queue keeps excluding the site in the meantime. That is the
// failure direction BP-060 decision 3 chose: the site goes on serving until
// somebody has actually been told.
//
// **It writes no sentence.** The two lines are copy keys and the day is a
// slot; what a customer reads is the owner's, in the registry.
//
// The `account` kind is `stoppable: false` by its register row — a customer
// cannot unsubscribe from being told their live pages are coming down —
// and `sendEmail` consults no suppression store for it.
import { sendEmail } from "@/lib/mail/send";
import { formatMailDate } from "@/lib/mail/blocks/format";
import { mailStopped, noteUnsent } from "@/lib/mail/unsent";
import { buildHostingEnd } from "@/lib/mail/templates/account";
import { hostedServingEndsAt, hostingCanEnd } from "./hosting-end";
import { billingStore, type HostingNotice } from "./store";

export type HostingNoticeOutcome =
  | { sent: true; which: HostingNotice }
  /** `not_due` is not a failure: a subject the tick handed over that has
   *  since been sent, deleted or resumed is a subject with nothing owed. */
  | { sent: false; because: "not_due" | "stopped" | "store" | "mail" };

/** REQ-076 criterion 11 — one of the two notices, for one site.
 *
 *  `which` is re-derived here rather than trusted from the caller: the tick
 *  hands over a site id, and a site whose stamp landed between the queue
 *  and this call must not be told twice. */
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

  const stopsOn = hostedServingEndsAt(site);
  // The day in the key gives a later lapse its own tries. A stopped notice leaves its stamp unset, so the pages stay up.
  const tried = `hosting-${which}/${siteId}/${stopsOn.toISOString().slice(0, 10)}`;
  if (await mailStopped(tried)) return { sent: false, because: "stopped" };

  // The window is opened before the mail goes, never after: the day the
  // customer is about to read must be the day the column holds, and a
  // stamp written afterwards could be a different day if the tick were
  // interrupted between the two.
  if (site.hosted_serving_ends_at === null) {
    const opened = await store.stampHostedServingEndsAt(siteId, stopsOn);
    if (!opened.ok) return { sent: false, because: "store" };
  }

  const mail = buildHostingEnd({
    occasion: which,
    stopsOn: formatMailDate(stopsOn, site.timezone),
    daysLeft: Math.max(1, Math.ceil((stopsOn.getTime() - Date.now()) / 86_400_000)),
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

  // Only now. A stamp written before the send would let a mail that never
  // left take a customer's pages down on schedule.
  const stamped = await store.stampHostingNotice(siteId, which, new Date());
  if (!stamped.ok) {
    // The mail went and the stamp did not. Loud, because the next tick will
    // send a second copy of a notice the customer has already read — the
    // lesser of the two errors, and one an operator should still see.
    console.warn(JSON.stringify({ event: "hosting_notice_unstamped", siteId, which }));
    return { sent: false, because: "store" };
  }

  return { sent: true, which };
}
