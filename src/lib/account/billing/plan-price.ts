// A customer's own plan, read from their Stripe subscription: what they pay, whether it is the launch Price, and when it started.
import { env } from "@/lib/config/env";
import { stripe } from "../stripe/client";
import { billingStore } from "./store";

export type PlanPrice = { cents: number; launch: boolean; startedAt: Date };

/** One free read; `null` where it failed or carries no amount, so no screen or mail ever prints a guessed price. */
export async function planOf(subscriptionId: string | null): Promise<PlanPrice | null> {
  if (subscriptionId === null) return null;
  try {
    // Bounded, so a slow Stripe drops the price line instead of holding the sign-in mail.
    const subscription = await stripe().subscriptions.retrieve(subscriptionId, {}, { timeout: 5000, maxNetworkRetries: 0 });
    const price = subscription.items.data[0]?.price;
    if (price?.unit_amount == null) return null;
    return { cents: price.unit_amount, launch: price.id === env.STRIPE_PRICE_ID, startedAt: new Date(subscription.start_date * 1000) };
  } catch {
    return null;
  }
}

/** The account's own plan, through its stored subscription; `null` wherever either read failed. */
export async function planOfUser(userId: string): Promise<PlanPrice | null> {
  const read = await billingStore()
    .account(userId)
    .catch(() => null);
  return read?.ok === true ? planOf(read.account?.stripe_subscription_id ?? null) : null;
}
