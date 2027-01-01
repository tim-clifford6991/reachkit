// BUILD §4.7 — the Billing card's values, and why there are so few of them.
//
// A billing figure ReachKit renders is a second copy of a fact Stripe holds, and a second copy is
// what goes stale in front of a paying customer. No ReachKit surface states the next invoice, the
// card on file or past invoices — a screen or a mail alike — and Settings offers the billing
// control in their place.
//
// §4.7 names four things on this card — plan, next invoice, card, invoices link — and this card
// shows **the plan, the price and the control**, and nothing read from Stripe.
//
// What is left is three kinds of fact, and every one of them is ReachKit's
// own to state:
//   · **the plan and its price**, as copy keys. "€49/mo is a public product fact stated on every
//   price surface …
//     not a value Stripe holds about one customer". `PRICE_COPY_KEYS` is
//     the same three keys the report's pricing card and /pricing speak the
//     offer through, so the price cannot be stated two ways;
//   · **the date access ends** — `users.paid_through`, the product's own
//     access gate, which the customer must be told. No invoice, no amount and no card stands behind
//     it;
//   · **the one destination** — the billing surface,
//     which every billing control on this card leads to.
//
// **There is no number here that came from a vendor, and no formatter that could make one.**
import type { CopyKey } from "@/lib/presentation/copy";

/** Whether the plan is running or has been cancelled. It selects which of `cancel` / `resume` the
 * card offers. It is `users.cancelled_at` — the fact Stripe reported and this product recorded —
 * and never a comparison against the paid-through date: that date is the access gate, and a
 * cancelled customer inside their paid period still has access. */
export type PlanState = "active" | "cancelled" | "ended";

/** Whether Stripe last reported a failed payment: `null` where `plan_status`
 *  holds no word we know, so an unread status is never shown as paid. */
export function paymentFailedOf(planStatus: string): boolean | null {
  if (planStatus === "past_due") return true;
  return planStatus === "active" || planStatus === "canceled" ? false : null;
}

/** The answer when the billing surface cannot be produced: the customer is told "that billing
 * cannot be reached, that they may try again, and one way to reach a person".
 *
 * **Three keys and not one sentence.** They are three different facts —
 * what happened, what the customer may do about it, and who they can ask —
 * and a single key would let two of the three be dropped by writing the
 * first. The order is the criterion's own. Every one is the owner's to
 * write; the card renders whichever are written and nothing where they are
 * not. */
export const UNREACHABLE_BILLING_KEYS = Object.freeze([
  "settings.billing.unreachable",
  "settings.billing.try-again",
  "settings.billing.reach-a-person",
] as const satisfies CopyKey[]);

/**
 * The billing card, or the arm that says it could not be read.
 *
 * Three statements for a billing surface that cannot be reached: that it cannot, that they may try
 * again, and one way to reach a person. A read that fails owes the customer the same three, so the
 * unreadable arm carries no plan state and no date rather than the fixture's.
 */
export type BillingSummary = BillingCard | { readable: false; surfaceHref: string };

export interface BillingCard {
  readable: true;
  state: PlanState;
  /** The `{date}` of §4.7's "cancelling keeps everything running until {date}": the exact date
   * their access ends. Written in the customer's own stated zone by `assembleSettings` — this card
   * never formats one itself. */
  accessUntil: string;
  /** The cancelled or ended offline day, written in the customer’s zone, and whether it has passed; `null` without hosted pages. */
  pagesOffline: { on: string; past: boolean } | null;
  paymentFailed: boolean | null;
  /** The customer's own monthly amount from Stripe, "€49"; `null` where it could not be read, so no amount is drawn. */
  price: string | null;
  /** The site's line, "€29" a month, for a business whose website we host; `null` for anyone else and once ended. */
  site: string | null;
  /** What Start Again sells a month today, every line of the ended subscription; `null` unless ended, and where Stripe could not be read. */
  startPrice: string | null;
  /** A launch customer's start day and next check-in, written in the customer's zone; `null` for anyone else. */
  customerSince: string | null;
  /** The founder place held, or `null`; `late` where a launch customer started just after the last place went. */
  place: number | null;
  late: boolean;
  nextCheckIn: string | null;
  /** The one destination: Stripe's own billing surface, where the card, the invoices, the billing
   * address, the VAT number and cancelling are all done. Every billing control on the screen leads
   * here. */
  surfaceHref: string;
}
