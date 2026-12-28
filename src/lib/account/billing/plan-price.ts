// A customer's own plan, read from their Stripe subscription: what they pay, whether it is the launch offer, and when it started.
import { LAUNCH_COUPON_ID } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { stripe, type StripeMode } from "../stripe/client";
import { accountMode } from "../stripe/mode";
import { billingStore } from "./store";

export type PlanPrice = { cents: number; launch: boolean; startedAt: Date };

/** One free read; `null` where it failed or carries no amount, so no screen or mail ever prints a guessed price. */
export async function planOf(subscriptionId: string | null, mode: StripeMode = "main", waitMs = 5000): Promise<PlanPrice | null> {
  if (subscriptionId === null) return null;
  try {
    // Bounded, so a slow Stripe drops the price line instead of holding the sign-in mail.
    const subscription = await stripe(mode).subscriptions.retrieve(subscriptionId, { expand: ["discounts.source.coupon"] }, { timeout: waitMs, maxNetworkRetries: 0 });
    const price = subscription.items.data[0]?.price;
    if (price?.unit_amount == null) return null;
    // Launch is either the old €49 Price or the list Price carrying the launch coupon; both are charged the discounted amount.
    const offer = (subscription.discounts ?? []).flatMap((d) => (typeof d === "object" && typeof d.source.coupon === "object" && d.source.coupon?.id === LAUNCH_COUPON_ID ? [d.source.coupon] : []))[0];
    const cents = price.unit_amount - (offer?.amount_off ?? 0);
    return { cents, launch: price.id === env.STRIPE_PRICE_ID || offer !== undefined, startedAt: new Date(subscription.start_date * 1000) };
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
