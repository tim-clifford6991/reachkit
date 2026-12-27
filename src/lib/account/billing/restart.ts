// src/lib/account/billing/restart.ts — SPEC §3 Businesses only, month to month
//
// Starting again after access has ended: a Checkout on the account's own Stripe customer at the day's price, so
// Stripe takes the card and any 3-D Secure step, then that subscription applied to the same account.
//
// **Told apart from a second purchase by the account, never by the address.** A restart session's subscription
// goes onto the account named in its metadata only where the session's customer is that account's and the account
// has ended, or already holds this very subscription (a replay, or its `customer.subscription.created` landed
// first). Anything else is refused, and provisioning cancels it as a second purchase.
//
// **`sites` keeps every setting.** The one write there clears the hosted countdown and its two notice stamps: it
// started because they left, and it stops because they came back.
import { invalidateHosted } from "@/lib/publish/destinations/hosted/cache";
import { stripe, type Stripe } from "../stripe/client";
import { accountMode } from "../stripe/mode";
import { isTransient } from "../stripe/transient";
import { endsAt, paidThroughOf } from "./period";
import { hasEnded, recordedStatus } from "./status";
import { billingStore } from "./store";

/** `refused` is a second purchase to cancel; `retry` asks Stripe to deliver again. */
export type RestartOutcome = "applied" | "refused" | "retry";

export async function restartFromCheckout(a: { userId: string; customerId: string; subscriptionId: string }): Promise<RestartOutcome> {
  const store = billingStore();
  const read = await store.account(a.userId);
  if (!read.ok) return "retry";
  const account = read.account;
  if (account === null || account.deleted_at !== null || account.stripe_customer_id !== a.customerId) return "refused";
  const held = account.stripe_subscription_id === a.subscriptionId;
  if (!held && !hasEnded(account, new Date())) return "refused";

  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe().subscriptions.retrieve(a.subscriptionId);
  } catch (error) {
    console.warn(JSON.stringify({ event: "billing_restart", outcome: isTransient(error) ? "vendor" : "unreadable" }));
    // Never refused on a failed read: refusing cancels a subscription the customer may have just paid for.
    return "retry";
  }
  // A subscription that has since ended (refunded, or run out) never brings access back on a replay.
  if (subscription.status === "canceled") return held ? "applied" : "refused";
  const paidThrough = paidThroughOf(subscription);
  if (paidThrough === null) return "retry";

  const written = await store.writeSubscriptionFacts(a.userId, {
    stripe_subscription_id: subscription.id,
    paid_through: paidThrough,
    plan_status: recordedStatus(subscription.status) ?? "active",
    // Not an event: the last event id stays, so a replayed event is still recognised.
    eventId: null,
  });
  if (!written.ok) return "retry";
  // A cancel made since in the portal stays recorded.
  if (endsAt(subscription) === null && !(await store.stampCancelled(a.userId, null)).ok) return "retry";
  const sites = await store.hostingForAccount(a.userId);
  if (!sites.ok) return "retry";
  for (const site of sites.sites) {
    // Every site, even one a render already un-stamped: a render cannot clear, and the webhook always runs this again.
    invalidateHosted({ siteId: site.id });
    if (site.hosted_serving_ends_at !== null && !(await store.clearHostingEnd(site.id)).ok) return "retry";
  }
  return "applied";
}

export type StartAgain = { kind: "checkout"; url: string } | { kind: "applied" } | { kind: "not_ended" } | { kind: "failed" };

/** Settings' Start Again. A subscription already paid on the customer is applied, so a press made before the
 *  webhook lands buys nothing twice; otherwise the restart Checkout opens. */
export async function startAgain(userId: string, returnTo: string): Promise<StartAgain> {
  const read = await billingStore().account(userId);
  if (!read.ok || read.account === null) return { kind: "failed" };
  if (!hasEnded(read.account, new Date())) return { kind: "not_ended" };
  const customerId = read.account.stripe_customer_id;
  // Only the owner's page starts a test payment, so the test customer starts none of its own.
  if (customerId === null || accountMode(read.account) === "test") return { kind: "failed" };
  const paid = await paidRestartOn(userId, customerId);
  if (paid !== "none") return { kind: paid };
  const { createCheckoutSession } = await import("../checkout/session");
  const started = await createCheckoutSession({ origin: { kind: "restart", userId, customerId }, returnTo });
  return started.ok ? { kind: "checkout", url: started.url } : { kind: "failed" };
}

/** Back on Settings from a paid restart: the same "already paid" step, on the signed-in account's own customer only,
 *  so the card never reads Ended after paying. It trusts nothing from the address it was reached by. */
export async function applyPaidRestart(userId: string): Promise<void> {
  const read = await billingStore().account(userId);
  if (!read.ok || read.account === null || read.account.stripe_customer_id === null || accountMode(read.account) === "test" || !hasEnded(read.account, new Date())) return;
  await paidRestartOn(userId, read.account.stripe_customer_id);
}

/** An active subscription on the customer of an ended account, applied to it; `none` where there is none. */
async function paidRestartOn(userId: string, customerId: string): Promise<"applied" | "none" | "failed"> {
  let paid: Stripe.Subscription | undefined;
  try {
    paid = (await stripe().subscriptions.list({ customer: customerId, status: "active", limit: 1 }, { timeout: 10_000 })).data[0];
  } catch {
    return "failed";
  }
  if (paid === undefined) return "none";
  return (await restartFromCheckout({ userId, customerId, subscriptionId: paid.id })) === "applied" ? "applied" : "failed";
}
