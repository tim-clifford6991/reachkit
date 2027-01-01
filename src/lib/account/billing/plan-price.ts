// A customer's own plan, read from their Stripe subscription: what they pay, whether it is the launch offer, when it started, and the site's line where they have one.
import { LAUNCH_COUPON_ID } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { SITE_LINE } from "../checkout/params";
import { stripe, type Stripe, type StripeMode } from "../stripe/client";
import { accountMode } from "../stripe/mode";
import { isTransient } from "../stripe/transient";
import { billingStore } from "./store";

/** `cents` is the pages plan alone; `siteCents` is the site's line, only on a subscription that has one. */
export type PlanPrice = { cents: number; launch: boolean; startedAt: Date; siteCents?: number };

const PRODUCTS = "items.data.price.product";

/** Stripe keeps a subscription's lines in no promised order, so the site's is known by its product's mark. */
function isSite({ price }: Stripe.SubscriptionItem): boolean {
  const product = price?.product;
  return typeof product === "object" && "metadata" in product && product.metadata?.line === SITE_LINE.line;
}

/** One free read; `null` where it failed or carries no amount, so no screen or mail ever prints a guessed price. */
export async function planOf(subscriptionId: string | null, mode: StripeMode = "main"): Promise<PlanPrice | null> {
  if (subscriptionId === null) return null;
  try {
    // Bounded, so a slow Stripe drops the price line instead of holding the sign-in mail.
    const subscription = await stripe(mode).subscriptions.retrieve(subscriptionId, { expand: ["discounts.source.coupon", PRODUCTS] }, { timeout: 5000, maxNetworkRetries: 0 });
    const items = subscription.items.data, site = items.find(isSite)?.price.unit_amount;
    const price = items.find((item) => !isSite(item))?.price;
    if (price?.unit_amount == null) return null;
    // Launch is either the old €49 Price or the list Price carrying the launch coupon; both are charged the discounted amount.
    const offer = (subscription.discounts ?? []).flatMap((d) => (typeof d === "object" && typeof d.source.coupon === "object" && d.source.coupon?.id === LAUNCH_COUPON_ID ? [d.source.coupon] : []))[0];
    const cents = price.unit_amount - (offer?.amount_off ?? 0);
    return { cents, launch: price.id === env.STRIPE_PRICE_ID || offer !== undefined, startedAt: new Date(subscription.start_date * 1000), ...(site != null && { siteCents: site }) };
  } catch {
    return null;
  }
}

/** The account's own plan, through its stored subscription; `null` wherever either read failed. */
export async function planOfUser(userId: string): Promise<PlanPrice | null> {
  const read = await billingStore()
    .account(userId)
    .catch(() => null);
  return read?.ok === true && read.account !== null ? planOf(read.account.stripe_subscription_id, accountMode(read.account)) : null;
}

/** Whether a subscription, running or ended, has the site's line; `null` where Stripe did not say. Only a subscription it no longer holds is a no. */
export async function hasSiteLine(subscriptionId: string | null, mode: StripeMode): Promise<boolean | null> {
  if (subscriptionId === null) return false;
  try {
    return (await stripe(mode).subscriptions.retrieve(subscriptionId, { expand: [PRODUCTS] }, { timeout: 5000, maxNetworkRetries: 0 })).items.data.some(isSite);
  } catch (error) {
    return (error as { code?: unknown }).code === "resource_missing" ? false : null;
  }
}

/** Whether Stripe ended the account's plan because its payment failed; `null` where a read failed that a later one may answer. */
export async function endedUnpaid(userId: string): Promise<boolean | null> {
  const read = await billingStore().account(userId);
  if (!read.ok) return null;
  const account = read.account;
  if (account === null || account.stripe_subscription_id === null || account.plan_status !== "canceled") return false;
  try {
    const { cancellation_details: details } = await stripe(accountMode(account)).subscriptions.retrieve(account.stripe_subscription_id, {}, { timeout: 5000, maxNetworkRetries: 0 });
    return details?.reason === "payment_failed";
  } catch (error) {
    return isTransient(error) ? null : false;
  }
}
