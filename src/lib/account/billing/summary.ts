// src/lib/account/billing/summary.ts — BUILD §13, §4.7
//
// What the Settings billing card reads — and, as much as anything, what it
// does not.
//
// No ReachKit surface, screen or mail, states the next invoice, the card on file or past invoices;
// Settings offers the billing control in their place. So this summary carries no next-invoice date,
// no next-invoice amount, no card brand and no `last4`. It makes **no Stripe read at all**: there
// is nothing on it Stripe holds.
//
// Settings shows **the plan, the price and the control.**
//
// What is left here is exactly the two kinds of fact ReachKit legitimately
// holds:
//   · **`paidThrough`** — `users.paid_through`, this product's own access
//     gate. The customer must be told the exact date their access ends, and that date is this
//     column. It is not a billing value: no invoice, no amount and no card stands behind it;
//   · **whether the plan is cancelled** — `users.cancelled_at`, which
//     selects whether the card offers cancel or resume.
//
// **Instants, never formatted dates.** The customer's own stated time zone is applied at render,
// never here — a date formatted in this module would be formatted in the server's zone and would be
// wrong for every customer who is not in it.
//
// `state` is `ended` once the subscription is over and its paid-through day has passed
// (`hasEnded`), and otherwise `cancelled_at` decides; it never decides access.
import { hostedServingEndsAt } from "./hosting-end";
import { hasEnded } from "./status";
import { billingStore } from "./store";

/** Running, cancelled with days left (resume in the portal), or ended (Start Again). */
export type PlanState = "active" | "cancelled" | "ended";

export interface BillingSummary {
  readonly state: PlanState;
  /** The exact date their access ends, as an instant. */
  readonly paidThrough: Date;
  readonly cancelledAt: Date | null;
  /** The day the hosted pages go offline, the day the access-ended mail names; `null` unless cancelled or ended with hosted pages. */
  readonly pagesOfflineOn: Date | null;
  /** What Stripe last said about the subscription. Displayed here; the
   *  gate reads its `past_due` through the store. */
  readonly planStatus: string;
  /** The subscription the customer's own price is read from (`plan-price.ts`). */
  readonly subscriptionId: string | null;
}

export type BillingSummaryResult =
  | { ok: true; summary: BillingSummary }
  | { ok: false; reason: "no_account" | "store" };

/** What the Settings billing card reads. One indexed read of `users`; no vendor call. */
export async function billingSummary(userId: string): Promise<BillingSummaryResult> {
  const read = await billingStore().account(userId);
  if (!read.ok) return { ok: false, reason: "store" };
  if (read.account === null) return { ok: false, reason: "no_account" };

  const account = read.account;
  const ended = hasEnded(account, new Date());
  const offline = ended || account.cancelled_at !== null ? await pagesOfflineOn(userId) : null;
  return {
    ok: true,
    summary: {
      state: ended ? "ended" : account.cancelled_at === null ? "active" : "cancelled",
      paidThrough: new Date(account.paid_through),
      cancelledAt: account.cancelled_at === null ? null : new Date(account.cancelled_at),
      pagesOfflineOn: offline ?? null,
      planStatus: account.plan_status,
      subscriptionId: account.stripe_subscription_id,
    },
  };
}

/** The day the account's hosted pages go offline: `null` with none hosted, `undefined` where hosting could not be read. */
export async function pagesOfflineOn(userId: string): Promise<Date | null | undefined> {
  const sites = await billingStore().hostingForAccount(userId);
  if (!sites.ok) return undefined;
  const hosted = sites.sites.find((site) => site.hasHostedPages);
  return hosted === undefined ? null : hostedServingEndsAt(hosted);
}
