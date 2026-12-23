// src/lib/account/billing/period.ts — BUILD §13
//
// The instant a subscription is paid through, read in one place: from the
// subscription where it was just bought, from the paid invoice at a renewal.
//
// **`current_period_end` is on the subscription's items, not on the
// subscription.** It moved there in the vendor's API, and the shape is easy
// to get wrong in a way that type-checks nowhere and fails at runtime on a
// live subscription only. Reading it here, once, is what keeps
// `openSubscription` and `restartFromCheckout` from each holding their own version of that reading.
//
// There is one item on every subscription this product creates (one plan,
// quantity one — `src/lib/account/checkout/params.ts`), so the latest item
// period end is that item's. `Math.max` over the items rather than
// `items.data[0]` because a subscription that somehow carried two would be
// paid through the later of them, and the gate must never end access early.
import type { Stripe } from "../stripe/client";

/** The instant this subscription is paid through, or `null` where the
 *  vendor reported no period at all — which is not a date to guess at. */
export function paidThroughOf(subscription: Stripe.Subscription): Date | null {
  const ends = subscription.items.data
    .map((item) => item.current_period_end)
    .filter((end): end is number => typeof end === "number");
  if (ends.length === 0) return null;
  // A subscription ended early (an immediate cancel) is paid only to its end.
  const end = Math.max(...ends);
  const ended = subscription.ended_at;
  return new Date((typeof ended === "number" && ended < end ? ended : end) * 1000);
}

/** The instant Stripe has this subscription set to end, or `null` while it renews. Classic billing sets
 *  `cancel_at_period_end`; flexible billing, our API version's default, sets only `cancel_at`. */
export function endsAt(subscription: Stripe.Subscription): Date | null {
  if (subscription.cancel_at != null) return new Date(subscription.cancel_at * 1000);
  return subscription.cancel_at_period_end ? paidThroughOf(subscription) : null;
}

/** The end of the period this paid invoice bought, or `null` where it names
 *  none. Read from the invoice because the subscription's own period has
 *  already moved past it when a later renewal is unpaid. */
export function invoicePaidThrough(invoice: Stripe.Invoice): Date | null {
  const ends = invoice.lines.data.map((line) => line.period.end);
  return ends.length === 0 ? null : new Date(Math.max(...ends) * 1000);
}
