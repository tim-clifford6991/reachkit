// src/lib/account/billing/events.ts — BUILD §13
//
// The vendor's own account of a subscription's life, and the one column it
// moves.
//
// `src/lib/account/provisioning/events.ts` routes five event types here —
// `customer.subscription.created`, `.updated`, `.deleted`, `invoice.paid`
// and `invoice.payment_failed`. Each of them says the same two things about
// one subscription: how far it is paid, and what the vendor calls it. This
// module writes those two and **nothing else**.
//
// **It invents no behaviour for a failed renewal, and refunds nothing.**
// The plan is month to month with no money-back guarantee
// (`docs/SPEC.md §3 Nothing refunded by itself`). So
// `invoice.payment_failed` records `plan_status = past_due` and returns:
// no retry, no dunning, no downgrade, no revocation. The payment-failed
// mail is not sent here; it is the retention rule's (`paymentFailedDue`,
// `src/lib/mail/retention/rules.ts`), which reads the recorded status.
// `tests/account/billing/events.test.ts` fails if any behaviour is added
// to that arm.
//
// **The recorded `past_due` is what stops the paid loops.** The gate reads
// it (`gate.ts`): an outstanding invoice means no scans and no new pages
// until `invoice.paid` records `active` again. Hosted pages keep serving.
//
// **`paid_through` never goes backwards from an event.** Vendor events are
// not ordered — a redelivery of last month's `invoice.paid` can arrive
// after this month's — and an event that moved the gate backwards would
// take access from somebody who has it. The only writer that may move it
// back is deletion (REQ-079 c6), which is not an event and not this file.
//
// **Idempotent on the event id.** `users.last_subscription_event_id` is the
// durable half: a second delivery of an event this row has already seen
// changes nothing and says so. The other half is the shape of the write —
// every column here is set to a value, never incremented — so even an
// event that slipped past the id check would leave the same row.
import { stripe, type Stripe } from "../stripe/client";
import { isTransient, redeliver } from "../stripe/transient";
import { paidThroughOf } from "./period";
import { hasEnded, recordedStatus } from "./status";
import { billingStore, type BillingRow } from "./store";

export type SubscriptionEventOutcome =
  | { applied: true }
  /** Received, understood, and correctly nothing: a replay, an event about
   *  a subscription no account here owns, or one carrying no period to
   *  advance to. None of the three is a failure. */
  | { applied: false; because: "replay" | "no_account" | "no_period" };

/** The subscription an event is about, as the vendor holds it now.
 *  `customer.subscription.*` carries a snapshot; the two invoice events
 *  carry an invoice whose parent names it. Either way the current object is
 *  read, because a snapshot delivered late or out of order would otherwise
 *  write an old status over a newer one. `current` is false where only the
 *  snapshot could be had. */
async function subscriptionOf(event: Stripe.Event): Promise<{ subscription: Stripe.Subscription; current: boolean } | null> {
  let named: string | Stripe.Subscription | null;
  if (event.type.startsWith("customer.subscription.")) {
    named = event.data.object as Stripe.Subscription;
  } else {
    const parent = (event.data.object as Stripe.Invoice).parent;
    named = parent?.type === "subscription_details" ? (parent.subscription_details?.subscription ?? null) : null;
  }
  if (named === null) return null;

  try {
    return { subscription: await stripe().subscriptions.retrieve(typeof named === "string" ? named : named.id), current: true };
  } catch (error) {
    if (isTransient(error)) redeliver("subscription");
    return typeof named === "string" ? null : { subscription: named, current: false };
  }
}

/** The account this subscription belongs to. By subscription id first —
 *  the direct link — and by customer id second, which is the one that works
 *  for the very first event, before any row names the subscription. By
 *  customer, only an account holding no subscription or one that has ended
 *  takes it, so a restart cancelled as a second purchase, or the old
 *  subscription's late event, never replaces the live one. */
async function accountOf(subscription: Stripe.Subscription): Promise<BillingRow | null> {
  const store = billingStore();

  const bySubscription = await store.accountBySubscription(subscription.id);
  if (!bySubscription.ok) redeliver("account");
  if (bySubscription.account !== null) return bySubscription.account;

  const customer = subscription.customer;
  const customerId = typeof customer === "string" ? customer : customer.id;
  const byCustomer = await store.accountByStripeCustomer(customerId);
  if (!byCustomer.ok) redeliver("account");
  const account = byCustomer.account;
  return account === null || account.stripe_subscription_id === null || hasEnded(account, new Date()) ? account : null;
}

export async function onSubscriptionEvent(event: Stripe.Event): Promise<SubscriptionEventOutcome> {
  const read = await subscriptionOf(event);
  // Every invoice here is a subscription's, so one naming none is a payload shape or read gone wrong, not an answer.
  if (read === null) redeliver("invoice_subscription");
  const { subscription, current } = read;

  const account = await accountOf(subscription);
  if (account === null) {
    // An event for a customer this database does not know. Not an error:
    // `checkout.session.completed` may simply not have been processed yet,
    // and provisioning stamps the first period end itself when it is
    // (`openSubscription`). Nothing is retried and nothing is stored.
    return { applied: false, because: "no_account" };
  }

  if (account.last_subscription_event_id === event.id) {
    // A redelivery finishes what a failed first delivery left after its event id was written.
    await mirrorCancellation(account, subscription);
    return { applied: false, because: "replay" };
  }

  const vendorPaidThrough = paidThroughOf(subscription);
  if (vendorPaidThrough === null) return { applied: false, because: "no_period" };

  // Never backwards. An out-of-order redelivery records the status it
  // carries and leaves the gate where the later event already put it.
  const stored = new Date(account.paid_through);
  // An ended subscription never extends access: one ended at once stays ended until the owner restores it.
  const paidThrough =
    vendorPaidThrough.getTime() > stored.getTime() && subscription.status !== "canceled" ? vendorPaidThrough : stored;

  const written = await billingStore().writeSubscriptionFacts(account.id, {
    stripe_subscription_id: subscription.id,
    paid_through: paidThrough,
    // A snapshot may be older than the stored status, so only a current read moves it.
    plan_status: (current ? recordedStatus(subscription.status) : null) ?? account.plan_status,
    eventId: event.id,
  });
  if (!written.ok) redeliver("subscription_facts");

  await mirrorCancellation(account, subscription);
  return { applied: true };
}

/** The vendor's own record of the cancellation, mirrored onto the column
 *  the Settings card reads. It is a record and not a gate: a cancelled
 *  account keeps access until `paid_through` passes (REQ-076 c3). */
async function mirrorCancellation(account: BillingRow, subscription: Stripe.Subscription): Promise<void> {
  const cancelledNow = subscription.cancel_at_period_end || subscription.status === "canceled";
  const cancelledHere = account.cancelled_at !== null;
  if (cancelledNow === cancelledHere) return;
  const stamped = await billingStore().stampCancelled(account.id, cancelledNow ? new Date() : null);
  if (!stamped.ok) redeliver("cancelled_at");
}

/** REQ-024 / §13 — the first period end, stamped by provisioning.
 *
 *  Called once, from `provisionFromPayment`, with the completed session's
 *  own subscription. It exists because the two deliveries are not ordered:
 *  `customer.subscription.created` can arrive before the account it belongs
 *  to has been opened, and `onSubscriptionEvent` correctly does nothing
 *  with it. Without this, an account opened in that order would sit on the
 *  column's default until its first renewal a month later — a paying
 *  customer with no access.
 *
 *  It writes the same two columns `onSubscriptionEvent` writes, through the
 *  same store method, and carries no event id: it is not an event. */
export async function openSubscription(a: {
  userId: string;
  subscriptionId: string;
}): Promise<{ ok: boolean; transient: boolean }> {
  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe().subscriptions.retrieve(a.subscriptionId);
  } catch (error) {
    console.warn(JSON.stringify({ event: "billing_open_subscription", outcome: "vendor" }));
    return { ok: false, transient: isTransient(error) };
  }

  const paidThrough = paidThroughOf(subscription);
  if (paidThrough === null) {
    console.warn(JSON.stringify({ event: "billing_open_subscription", outcome: "no_period" }));
    return { ok: false, transient: false };
  }

  const written = await billingStore().writeSubscriptionFacts(a.userId, {
    stripe_subscription_id: subscription.id,
    paid_through: paidThrough,
    plan_status: recordedStatus(subscription.status) ?? "active",
    eventId: null,
  });
  return { ok: written.ok, transient: !written.ok };
}
