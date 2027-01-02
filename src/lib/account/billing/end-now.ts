// src/lib/account/billing/end-now.ts — BUILD §13
//
// Ending a subscription **at once**, which is a different act from
// cancelling.
//
// Cancelling in Stripe's portal cuts nothing off now: the portal keeps everything running to the
// paid-through date. Deleting an account needs the opposite, once: the subscription ends at once
// with no further charge and no remaining paid access.
//
// Two writes, in this order: the vendor stops billing, then the stored gate moves. `paid_through =
// now()` is what makes `hasActiveAccess` false at once (the gate needs that column after now), and
// it is also what stops the hosted retention window ever beginning: the window runs from the
// paid-through date, and a deletion ends serving at the moment of deletion instead, which
// `servingStateOf` reads from the tombstone and not from a second switch.
//
// **The vendor first.** A store write that landed before the vendor call
// failed would leave a customer with no access and a live subscription
// still charging them.
import { reportIncident, tellOnce } from "@/lib/mail/ops/incident";
import { reportCustomer } from "@/lib/mail/ops/paid";
import { stripe, type Stripe, type StripeMode } from "../stripe/client";
import { accountMode, crossesMode } from "../stripe/mode";
import { isTransient, redeliver, unlessMissing } from "../stripe/transient";
import { isNameYear } from "./name-year";
import { invoicePaidThrough } from "./period";
import { hasEnded } from "./status";
import { billingStore } from "./store";

export type EndSubscriptionNow =
  | { ok: true; endedAt: Date }
  /** `transient`: the vendor failure will pass, so a webhook caller fails for redelivery. */
  | { ok: false; reason: "store" | "vendor"; transient?: true };

/** `which`: the subscription the account holds, `every` one its Stripe customer has, or the one named here, only while it is still held. */
export async function endSubscriptionNow(
  userId: string,
  now?: Date,
  which: "held" | "every" | { subscription: string } = "held"
): Promise<EndSubscriptionNow> {
  const at = now ?? new Date();
  const store = billingStore();

  const read = await store.account(userId);
  if (!read.ok || read.account === null) return { ok: false, reason: "store" };
  const account = read.account;
  // A restart since the caller looked holds another subscription, which nobody asked to end.
  if (typeof which === "object" && which.subscription !== account.stripe_subscription_id) return { ok: false, reason: "store" };
  const mode = accountMode(account);

  // A subscription the vendor already reports cancelled has nothing left to stop.
  const held = account.stripe_subscription_id !== null && account.plan_status !== "canceled" ? [account.stripe_subscription_id] : [];
  try {
    // Listed before anything ends, and the held one last, so a failure on the way leaves the account as it was.
    const others = which === "every" && account.stripe_customer_id !== null ? await liveOn(account.stripe_customer_id, mode) : [];
    for (const id of [...others.filter((other) => !held.includes(other)), ...held]) {
      await stripe(mode).subscriptions.cancel(id).catch(unlessMissing);
    }
  } catch (error) {
    console.warn(JSON.stringify({ event: "billing_end_now", outcome: "vendor" }));
    return isTransient(error) ? { ok: false, reason: "vendor", transient: true } : { ok: false, reason: "vendor" };
  }

  // An account with no subscription still has its gate closed: there is nothing at the vendor to
  // stop, and paid access is what a deletion ends.
  const written = await store.writeSubscriptionFacts(userId, {
    stripe_subscription_id: null,
    paid_through: at,
    plan_status: "canceled",
    eventId: null,
  }, account.stripe_subscription_id);
  if (!written.ok) return { ok: false, reason: "store" };

  const stamped = await store.stampCancelled(userId, at, account.stripe_subscription_id);
  if (!stamped.ok) return { ok: false, reason: "store" };
  if (held.length > 0 && account.cancelled_at === null && account.stripe_customer_id !== null && mode === "main") await reportCustomer("cancelled", account.stripe_customer_id);

  return { ok: true, endedAt: at };
}

/** Every subscription on this customer that has not ended; with no status asked, Stripe leaves out the cancelled ones alone. */
async function liveOn(customer: string, mode: StripeMode): Promise<string[]> {
  const live: string[] = [];
  try {
    for await (const each of stripe(mode).subscriptions.list({ customer, limit: 100 }, { timeout: 10_000 })) {
      if (each.status !== "incomplete_expired") live.push(each.id);
    }
  } catch (error) {
    unlessMissing(error);
  }
  return live;
}

/** SPEC §3: a refund of the last paid month, whole or all but its name's price, or an opened dispute ends access and paid generation at once; any other refund changes nothing. */
export async function onRefundOrDispute(event: Stripe.Event, mode: StripeMode = "main"): Promise<{ ended: boolean }> {
  let charge: Stripe.Charge;
  if (event.type === "charge.refunded") {
    charge = event.data.object as Stripe.Charge;
  } else {
    const dispute = event.data.object as Stripe.Dispute, named = dispute.charge;
    // Before anything that can fail: the deadline runs whether or not the account is found.
    if (mode === "main" && event.livemode !== false) {
      const due = dispute.evidence_details?.due_by ?? null;
      await tellOnce("payment-dispute", dispute.id, () => reportIncident({ occasion: "payment-dispute", disputeId: dispute.id, dueBy: due === null ? null : new Date(due * 1000).toISOString() }));
    }
    try {
      charge = typeof named === "string" ? await stripe(mode).charges.retrieve(named) : named;
    } catch (error) {
      // Only a passing failure is worth Stripe's redelivery; a charge Stripe cannot find is logged and answered 200.
      if (isTransient(error)) redeliver("dispute_charge");
      console.warn(JSON.stringify({ event: "billing_dispute_charge", outcome: "unreadable" }));
      return { ended: false };
    }
  }
  if (charge.customer === null) return { ended: false };

  const read = await billingStore().accountByStripeCustomer(typeof charge.customer === "string" ? charge.customer : charge.customer.id);
  if (!read.ok) redeliver("account");
  const account = read.account;
  if (await crossesMode(mode, event.livemode, account)) {
    console.warn(JSON.stringify({ event: "billing_test_mode_refused", type: event.type }));
    return { ended: false };
  }
  // Already ended, so a redelivery calls Stripe for nothing and moves no date.
  if (account === null || hasEnded(account, new Date())) return { ended: false };
  // A restart shares the customer with its old charges and any cancelled duplicate: only the held subscription's charge ends it.
  const paid = await invoiceOfCharge(charge, mode);
  const paidFor = paid?.subscription ?? null;
  // The daily check gives a name's year back itself and tells us there, so nothing is left to do by hand.
  if (event.type === "charge.refunded" && paid !== null && isNameYear(paid.invoice)) return { ended: false };
  if (event.type === "charge.refunded" && !charge.refunded) {
    // Imported lazily: `name-order.ts` ends plans through this file.
    const { allButNameBack } = await import("./name-order");
    if (paid === null || !(await allButNameBack(paid.invoice.id, account))) return { ended: false };
  }
  if (paid === null || paidFor === null || paidFor !== account.stripe_subscription_id) {
    // Unresolved is never taken for the held subscription: a person decides, and access stays on meanwhile.
    console.warn(JSON.stringify({ event: "billing_refund_not_held", resolved: paidFor !== null, needsPerson: paidFor === null }));
    const customerId = account.stripe_customer_id;
    if (paidFor === null && mode === "main" && customerId !== null) await tellOnce("refund-by-hand", charge.id, () => reportIncident({ occasion: "refund-by-hand", because: "unmatched", customerId }));
    return { ended: false };
  }
  if (event.type === "charge.refunded" && (await laterMonthPaid(paid.invoice, paidFor, mode))) {
    console.log(JSON.stringify({ event: "billing_refund_earlier_month" }));
    return { ended: false };
  }
  const ended = await endSubscriptionNow(account.id, undefined, { subscription: paidFor });
  if (!ended.ok) redeliver(`end_now_${ended.reason}`);
  return { ended: true };
}

interface PaidInvoice { invoice: Stripe.Invoice; subscription: string | null }

/** The invoice a charge paid and the subscription it is for; `null` where Stripe names none. A passing failure redelivers. */
async function invoiceOfCharge(charge: Stripe.Charge, mode: StripeMode): Promise<PaidInvoice | null> {
  const intent = charge.payment_intent;
  if (intent === null) return null;
  try {
    const payment = { type: "payment_intent", payment_intent: typeof intent === "string" ? intent : intent.id };
    const paid = await stripe(mode).invoicePayments.list({ payment, expand: ["data.invoice"], limit: 1 }, { timeout: 10_000 });
    const invoice = paid.data[0]?.invoice;
    if (typeof invoice !== "object" || invoice === null || !("parent" in invoice)) return null;
    const subscription = invoice.parent?.type === "subscription_details" ? (invoice.parent.subscription_details?.subscription ?? null) : null;
    return { invoice, subscription: typeof subscription === "string" ? subscription : (subscription?.id ?? null) };
  } catch (error) {
    if (isTransient(error)) redeliver("refund_subscription");
    return null;
  }
}

/** Whether Stripe holds a paid invoice for a later period than this one's. Periods are compared, not invoices: a renewal
 *  still open or failed is no paid month, and a second invoice in the same period is no later one. */
async function laterMonthPaid(invoice: Stripe.Invoice, subscription: string, mode: StripeMode): Promise<boolean> {
  const end = invoicePaidThrough(invoice);
  if (end === null) redeliver("refund_period");
  const paid = await stripe(mode).invoices.list({ subscription, status: "paid", limit: 100 }, { timeout: 10_000 }).catch(() => redeliver("refund_period"));
  return paid.data.some((each) => (invoicePaidThrough(each) ?? end) > end);
}
