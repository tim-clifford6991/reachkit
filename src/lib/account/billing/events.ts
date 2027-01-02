// src/lib/account/billing/events.ts — BUILD §13
//
// The vendor's own account of a subscription's life, and the one column it
// moves.
//
// `src/lib/account/provisioning/events.ts` routes five event types here —
// `customer.subscription.created`, `.updated`, `.deleted`, `invoice.paid`
// and `invoice.payment_failed`. Every one says what the vendor calls the
// subscription now; **only `invoice.paid` says how far it is paid**, since
// the vendor moves the subscription's own period on at renewal, before it is
// paid. This module writes those two and **nothing else**.
//
// **It invents no behaviour for a failed renewal, and refunds nothing.**
// The 30-day money back is given by hand; the app refunds only for a name it
// could not buy or renew (`name-order.ts`, `name-year.ts`). So
// `invoice.payment_failed` records `plan_status = past_due` and returns:
// no retry, no dunning, no downgrade, no revocation, and no
// mail to the customer: Stripe's own retries and mails recover the payment.
// `tests/account/billing/events.test.ts` fails if any behaviour is added
// to that arm.
//
// **The recorded `past_due` is what stops the paid loops.** The gate reads
// it (`gate.ts`): an outstanding invoice means no scans and no new pages
// until `invoice.paid` records `active` again. Hosted pages keep serving.
//
// **`paid_through` never goes backwards from an event.** Vendor events are not ordered — a
// redelivery of last month's `invoice.paid` can arrive after this month's — and an event that moved
// the gate backwards would take access from somebody who has it. The only writer that may move it
// back is deletion, which is not an event and not this file.
//
// **Idempotent on the event id.** `users.last_subscription_event_id` is the
// durable half: a second delivery of an event this row has already seen
// changes nothing and says so. The other half is the shape of the write —
// every column here is set to a value, never incremented — so even an
// event that slipped past the id check would leave the same row.
import { stripe, type Stripe, type StripeMode } from "../stripe/client";
import { accountMode, crossesMode } from "../stripe/mode";
import { isResourceMissing, isTransient, redeliver } from "../stripe/transient";
import { isOwnerEmail } from "@/lib/account/owner";
import { reportCustomer } from "@/lib/mail/ops/paid";
import { ownerOf } from "./hosting-end";
import { isNameYear } from "./name-year";
import { endsAt, invoicePaidThrough, paidThroughOf } from "./period";
import { accessEndedAt, hasEnded, recordedStatus, renews } from "./status";
import { billingStore, type BillingRow } from "./store";

export type SubscriptionEventOutcome =
  | { applied: true }
  /** Received, understood, and correctly nothing: a replay, an event about a
   *  subscription no account here owns, or one from the mode the account is not in. None is a failure. */
  | { applied: false; because: "replay" | "no_account" | "test_mode" | "name_year" };

/** The subscription an event is about, as the vendor holds it now.
 *  `customer.subscription.*` carries a snapshot; the two invoice events
 *  carry an invoice whose parent names it. Either way the current object is
 *  read, because a snapshot delivered late or out of order would otherwise
 *  write an old status over a newer one. `current` is false where only the
 *  snapshot could be had. */
async function subscriptionOf(event: Stripe.Event, mode: StripeMode): Promise<{ subscription: Stripe.Subscription; current: boolean } | null> {
  let named: string | Stripe.Subscription | null;
  if (event.type.startsWith("customer.subscription.")) {
    named = event.data.object as Stripe.Subscription;
  } else {
    const parent = (event.data.object as Stripe.Invoice).parent;
    named = parent?.type === "subscription_details" ? (parent.subscription_details?.subscription ?? null) : null;
  }
  if (named === null) return null;

  try {
    return { subscription: await stripe(mode).subscriptions.retrieve(typeof named === "string" ? named : named.id), current: true };
  } catch (error) {
    if (isTransient(error)) redeliver("subscription");
    return typeof named === "string" ? null : { subscription: named, current: false };
  }
}

/** The account this subscription belongs to. By subscription id first —
 *  the direct link — and for a paid invoice by customer id second. Only a
 *  payment puts a subscription on an account: one held but never opened
 *  reads as opened, and keeps no paid date. By
 *  customer, only an account holding no subscription or one that has ended
 *  takes it, so a restart cancelled as a second purchase, or the old
 *  subscription's late event, never replaces the live one. */
async function accountOf(subscription: Stripe.Subscription, paid: boolean): Promise<BillingRow | null> {
  const store = billingStore();

  const bySubscription = await store.accountBySubscription(subscription.id);
  if (!bySubscription.ok) redeliver("account");
  if (bySubscription.account !== null || !paid) return bySubscription.account;

  const customer = subscription.customer;
  const customerId = typeof customer === "string" ? customer : customer.id;
  const byCustomer = await store.accountByStripeCustomer(customerId);
  if (!byCustomer.ok) redeliver("account");
  const account = byCustomer.account;
  return account === null || account.stripe_subscription_id === null || hasEnded(account, new Date()) ? account : null;
}

export async function onSubscriptionEvent(event: Stripe.Event, mode: StripeMode = "main"): Promise<SubscriptionEventOutcome> {
  // A name's yearly invoice is the daily check's to settle, and no subscription stands on it.
  if (isNameYear(event.data.object)) return { applied: false, because: "name_year" };
  const read = await subscriptionOf(event, mode);
  // Every other invoice here is a subscription's, so one naming none is a payload shape or read gone wrong, not an answer.
  if (read === null) redeliver("invoice_subscription");
  const { subscription, current } = read;

  const paidInvoice = event.type === "invoice.paid" ? (event.data.object as Stripe.Invoice) : null;
  const account = await accountOf(subscription, paidInvoice !== null);
  if (account === null) {
    // An event for a customer this database does not know. Not an error:
    // `checkout.session.completed` may simply not have been processed yet,
    // and provisioning stamps the first period end itself when it is
    // (`openSubscription`). Nothing is retried and nothing is stored.
    return { applied: false, because: "no_account" };
  }

  if (await crossesMode(mode, event.livemode, account)) {
    console.warn(JSON.stringify({ event: "billing_test_mode_refused", type: event.type }));
    return { applied: false, because: "test_mode" };
  }

  if (account.last_subscription_event_id === event.id) {
    // A redelivery finishes what a failed first delivery left after its event id was written.
    await mirrorCancellation(account, subscription);
    return { applied: false, because: "replay" };
  }

  await applyFacts(account, subscription, current, paidInvoice, event.id);
  return { applied: true };
}

/** What Stripe holds, written onto the account; true where a paid invoice moved `paid_through` on. */
async function applyFacts(
  account: BillingRow,
  subscription: Stripe.Subscription,
  current: boolean,
  paidInvoice: Stripe.Invoice | null,
  eventId: string | null
): Promise<boolean> {
  const paidTo = paidInvoice === null ? null : invoicePaidThrough(paidInvoice);
  // A paid invoice naming no period is a payload shape gone wrong, and dropping it would cost a paid month.
  if (paidInvoice !== null && paidTo === null) redeliver("invoice_period");
  // Never backwards, and an ended subscription never extends access: one ended at once stays ended until the owner restores it.
  const advances = paidTo !== null && paidTo > new Date(account.paid_through) && subscription.status !== "canceled";

  // A snapshot may be older than the stored status, so only a current read moves it.
  const status = (current ? recordedStatus(subscription.status) : null) ?? account.plan_status;
  const written = await billingStore().writeSubscriptionFacts(account.id, {
    stripe_subscription_id: subscription.id,
    // Left out unless it moves: the payment's two events arrive together, and a status write must not put the old date back.
    paid_through: advances ? paidTo : null,
    plan_status: status,
    eventId,
  }, account.stripe_subscription_id);
  if (!written.ok) redeliver("subscription_facts");
  if (status === "past_due" && account.plan_status !== "past_due") await tellOf(account, "card-failed");

  await mirrorCancellation(account, subscription);
  return advances;
}

/** Owners whose plan renews and whose paid day has passed while access still holds: their `invoice.paid` may be lost. */
export async function renewalsAwaited(now: Date): Promise<readonly string[]> {
  const read = await billingStore().sitesPastPaidThrough(now);
  if (!read.ok) throw new Error("billing: sites past paid-through unreadable");
  const awaited = read.sites.filter((site) => !isOwnerEmail(site.owner_email) && renews(ownerOf(site)) && accessEndedAt(ownerOf(site), now) === null);
  return [...new Set(awaited.map((site) => site.user_id))];
}

/** The subscription's latest paid invoice, applied as its `invoice.paid` would be; true where access moved on.
 *  A Stripe that cannot be read throws, so nothing ends on a read that failed. */
export async function renewFromStripe(userId: string): Promise<boolean> {
  const read = await billingStore().account(userId);
  if (!read.ok) redeliver("account");
  const account = read.account;
  if (account?.stripe_subscription_id == null || !renews(account)) return false;
  const mode = accountMode(account);
  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe(mode).subscriptions.retrieve(account.stripe_subscription_id);
  } catch (error) {
    // A test-mode subscription asked for with the live key is not there, and nothing was charged for it.
    // The test customer never holds up the job that asks this for every account.
    if (mode === "test" || isResourceMissing(error)) return false;
    throw error;
  }
  if (await crossesMode(mode, subscription.livemode, account)) return false;
  const paid = await stripe(mode).invoices.list({ subscription: subscription.id, status: "paid", limit: 1 });
  return applyFacts(account, subscription, true, paid.data[0] ?? null, null);
}

/** The vendor's own record of the cancellation, mirrored onto the column the Settings card reads.
 * It is a record and not a gate: a cancelled account keeps access until `paid_through` passes. */
async function mirrorCancellation(account: BillingRow, subscription: Stripe.Subscription): Promise<void> {
  const cancelledNow = endsAt(subscription) !== null || subscription.status === "canceled";
  const cancelledHere = account.cancelled_at !== null;
  if (cancelledNow === cancelledHere) return;
  const stamped = await billingStore().stampCancelled(account.id, cancelledNow ? new Date() : null, subscription.id);
  if (!stamped.ok) redeliver("cancelled_at");
  if (cancelledNow) await tellOf(account, "cancelled");
}

/** A line in the owner's digest; the test customer's is never one. */
async function tellOf(account: BillingRow, what: Parameters<typeof reportCustomer>[0]): Promise<void> {
  if (account.stripe_customer_id !== null && accountMode(account) === "main") await reportCustomer(what, account.stripe_customer_id);
}

/** §13 — the first period end, stamped by provisioning.
 *
 * Called once, from `provisionFromPayment`, with the completed session's
 * own subscription. It exists because the two deliveries are not ordered:
 * the first `invoice.paid` can arrive before the account it belongs
 * to has been opened, and `onSubscriptionEvent` correctly does nothing
 * with it. Without this, an account opened in that order would sit on the
 * column's default until its first renewal a month later — a paying
 * customer with no access.
 *
 * It writes the same two columns `onSubscriptionEvent` writes, through the
 * same store method, and carries no event id: it is not an event. */
export async function openSubscription(a: {
  userId: string;
  subscriptionId: string;
  mode: StripeMode;
}): Promise<{ ok: boolean; transient: boolean }> {
  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe(a.mode).subscriptions.retrieve(a.subscriptionId);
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
