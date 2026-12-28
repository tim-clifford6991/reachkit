// src/lib/account/provisioning/duplicates.ts — BUILD §13
//
// The two ways a completed payment can arrive at an address that already
// has an account, and what each one does. They are different situations and
// they get different answers.
//
// **Replay** — the same session delivered twice. An at-least-once webhook
// does this routinely. Nothing was bought twice, so: no mail, no sign-in
// link, no write. The `users_checkout_session_id_key`
// constraint is what noticed, and the right response to it is to do
// nothing at all.
//
// **Second purchase** — a *different* session from an address whose account has a subscription running. One whose
// account has nothing running gets it back instead (`../billing/restart.ts`). Money left somebody's bank for a
// subscription they already have. The order is fixed:
//
//   1. Cancel the subscription the second payment just created. Not
//      optional. Leaving it running means the customer is billed twice
//      every month from here on, and the first month's charge is the least
//      of it.
//   2. Send exactly one `account` mail saying it bought no second
//      subscription, naming one way to reach a person — the person who
//      refunds it.
//   3. Send no sign-in link. They have one already.
//
// Cancelling is deliberately attempted before the mail: a mail that says
// "this bought you nothing" while a second subscription quietly renews is
// the one outcome worse than saying nothing.
import { sendEmail } from "@/lib/mail/send";
import { reportIncident, tellOnce } from "@/lib/mail/ops/incident";
import { formatMailDate } from "@/lib/mail/blocks/format";
import { buildClosedPayment, buildSecondPurchase } from "@/lib/mail/templates/account";
import { siteZone } from "@/lib/scan/weekly/week";
import { stripe, type StripeMode } from "../stripe/client";
import { oncePerCheckout } from "./once";

/** Only "not cancelled" is worth a redelivery; the other two are final. */
export type SecondCancel = "cancelled" | "not cancelled" | "no subscription";

/** Cancels the subscription the second payment created. Immediately, not at
 *  period end: a subscription that runs to period end is a second month of
 *  access nobody asked for and a second invoice to refund. One already ended,
 *  by an earlier delivery or by hand, counts as cancelled so it stops retrying. */
async function cancelSecondSubscription(sessionId: string, mode: StripeMode): Promise<SecondCancel> {
  try {
    const { subscription } = await stripe(mode).checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
    if (subscription === null || subscription === undefined) return "no subscription";
    if (typeof subscription !== "string" && subscription.status === "canceled") return "cancelled";
    await stripe(mode).subscriptions.cancel(typeof subscription === "string" ? subscription : subscription.id);
    return "cancelled";
  } catch {
    return "not cancelled";
  }
}

export async function handleSecondPurchase(a: {
  sessionId: string;
  email: string;
  customerId: string;
  /** The account that already has a subscription, where there is one. */
  userId: string | null;
  /** That account is deleted, so nothing is running beside this payment. */
  closed: boolean;
  mode: StripeMode;
}): Promise<SecondCancel> {
  const cancelled = await cancelSecondSubscription(a.sessionId, a.mode);

  await oncePerCheckout("payment/second-purchase", a.sessionId, async () => {
    const mail = a.closed ? buildClosedPayment() : buildSecondPurchase(a.userId === null ? null : await endsOn(a.userId));
    return (await sendEmail({ kind: "account", to: a.email, event: `second-purchase/${a.sessionId}`, subject: mail.subject, preheader: mail.preheader, blocks: mail.blocks })).sent;
  });

  // The owner refunds by hand, so each second payment is told at once with the id Stripe finds it by.
  if (a.mode === "main") await tellOnce("refund-by-hand", a.sessionId, () => reportIncident({ occasion: "refund-by-hand", because: "second-payment", customerId: a.customerId, subscription: cancelled }));
  return cancelled;
}

/** The day the running subscription ends, in the customer's zone, or `null` while it renews. */
async function endsOn(userId: string): Promise<string | null> {
  const { billingStore, billingSummary } = await import("@/lib/account/billing");
  const [read, sites] = await Promise.all([billingSummary(userId), billingStore().hostingForAccount(userId)]);
  if (!read.ok || read.summary.state !== "cancelled") return null;
  return formatMailDate(read.summary.paidThrough, siteZone(sites.ok ? sites.sites[0]?.timezone : null));
}
