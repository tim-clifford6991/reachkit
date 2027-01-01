// src/lib/account/billing/restart.ts — SPEC §3 Businesses only, month to month
//
// Starting again after access has ended: a Checkout on the account's own Stripe customer at the day's price, so
// Stripe takes the card and any 3-D Secure step, then that subscription applied to the same account.
//
// A payment made on a public page while the account has nothing running lands here too: provisioning finds the
// account by the address that paid. The subscription goes onto the account unless one Stripe still runs is there,
// and that one is asked of Stripe, since the stored status may be behind. One whose card failed is ended first, so
// two never run. A deleted account takes no payment: anyone can type its address at checkout.
//
// **`sites` keeps every setting.** The one write there clears the hosted countdown and its two notice stamps: it
// started because they left, and it stops because they came back.
import { invalidateHosted } from "@/lib/publish/destinations/hosted/cache";
import { stripe, type Stripe, type StripeMode } from "../stripe/client";
import { accountMode } from "../stripe/mode";
import { isTransient } from "../stripe/transient";
import { unlessMissing } from "./end-now";
import { endsAt, paidThroughOf } from "./period";
import { hasSiteLine } from "./plan-price";
import { hasEnded, recordedStatus } from "./status";
import { billingStore, type BillingRow } from "./store";

/** `refused` is a second purchase to cancel, and `closed` one on a deleted account; `retry` asks Stripe to deliver again; `over` is a payment whose own
 *  subscription has since ended, so it brings nothing back and owes nothing here. */
export type RestartOutcome = "applied" | "refused" | "closed" | "retry" | "over";

interface Restart {
  userId: string;
  /** The Stripe customer that paid. */
  customerId: string;
  subscriptionId: string;
  mode?: StripeMode;
}

export async function restartFromCheckout(a: Restart): Promise<RestartOutcome> {
  // A second look settles a race with another delivery or another payment; a third is Stripe's to ask for.
  const first = await applyRestart(a);
  const outcome = first === "raced" ? await applyRestart(a) : first;
  return outcome === "raced" ? "retry" : outcome;
}

async function applyRestart(a: Restart): Promise<RestartOutcome | "raced"> {
  const store = billingStore();
  const vendor = stripe(a.mode);
  const read = await store.account(a.userId);
  if (!read.ok || read.account === null) return "retry";
  const account = read.account;
  const from = account.stripe_subscription_id;
  const held = from === a.subscriptionId;
  if (account.deleted_at !== null) return held ? "over" : "closed";

  let subscription: Stripe.Subscription;
  try {
    if (!held && (await stillRuns(account, vendor))) return "refused";
    subscription = await vendor.subscriptions.retrieve(a.subscriptionId);
    // A subscription that has since ended (refunded, or run out) never brings access back on a replay.
    if (subscription.status === "canceled") return "over";
    // The old one is ended only for one that is paid.
    if (!held && subscription.status !== "active" && subscription.status !== "trialing") return "retry";
    if (!held && from !== null) await endOld(from, account.plan_status, vendor);
  } catch (error) {
    console.warn(JSON.stringify({ event: "billing_restart", outcome: isTransient(error) ? "vendor" : "unreadable" }));
    // Never refused on a failed read: refusing cancels a subscription the customer may have just paid for.
    return "retry";
  }
  const paidThrough = paidThroughOf(subscription);
  if (paidThrough === null) return "retry";

  // A cancel made since in the portal stays recorded.
  const taken = { from, subscriptionId: subscription.id, customerId: a.customerId, paidThrough, planStatus: recordedStatus(subscription.status) ?? "active", ends: endsAt(subscription) !== null };
  const written = await store.takeSubscription(a.userId, taken);
  if (!written.ok) return "retry";
  if (!written.taken) return "raced";
  const sites = await store.hostingForAccount(a.userId);
  if (!sites.ok) return "retry";
  for (const site of sites.sites) {
    // Every site, even one a render already un-stamped: a render cannot clear, and the webhook always runs this again.
    invalidateHosted({ siteId: site.id });
    if (site.hosted_serving_ends_at !== null && !(await store.clearHostingEnd(site.id)).ok) return "retry";
  }
  return "applied";
}

/** Whether Stripe still runs the subscription this account holds, paid. */
async function stillRuns(account: BillingRow, vendor: Stripe): Promise<boolean> {
  if (account.plan_status === "canceled") return false;
  // Its first payment is still being opened, so this one is the second.
  if (account.stripe_subscription_id === null) return true;
  try {
    const { status } = await vendor.subscriptions.retrieve(account.stripe_subscription_id);
    return status === "active" || status === "trialing" || status === "paused";
  } catch (error) {
    unlessMissing(error);
    return false;
  }
}

/** Ends a subscription whose card failed, then voids what it still asks for, so its old invoice is never paid beside the new one. */
async function endOld(id: string, planStatus: string, vendor: Stripe): Promise<void> {
  if (planStatus !== "canceled") await vendor.subscriptions.cancel(id).catch(unlessMissing);
  const open = await vendor.invoices.list({ subscription: id, status: "open", limit: 100 }).catch((error: unknown) => (unlessMissing(error), { data: [] }));
  for (const invoice of open.data) if (invoice.id !== undefined) await vendor.invoices.voidInvoice(invoice.id);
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
  // Both lines come back together; unread, nothing is sold rather than a plan without its site.
  const site = await hasSiteLine(read.account.stripe_subscription_id, "main");
  if (site === null) return { kind: "failed" };
  const { createCheckoutSession } = await import("../checkout/session");
  const started = await createCheckoutSession({ origin: { kind: "restart", userId, customerId, site }, returnTo });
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
