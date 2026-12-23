// src/lib/account/billing/status.ts — BUILD §13
//
// The vendor's subscription status, mapped onto the three words §10's
// `users.plan_status` check constraint admits.
//
// The gate reads the result: `past_due` (an outstanding invoice) is not
// paid (`gate.ts`). The map exists because the column has a check constraint
// and the vendor has more statuses than three, so a write of the vendor's
// own word would fail the constraint and lose the row's other columns with
// it.
//
// It is written as a total map over the vendor's union rather than a switch
// with a default arm: a status the vendor adds tomorrow lands on
// `undefined` and is recorded as what we last knew, instead of being
// silently filed under one of the three by a fallback nobody chose.
//
// `onSubscriptionEvent` records the status and returns: no retry, no
// dunning, no refund.
import { addDays } from "date-fns";
import { isOwnerEmail } from "@/lib/account/owner";
import { RENEWAL_COLLECT_DAYS } from "@/lib/config/constants";
import type { Stripe } from "../stripe/client";

/** §10, verbatim: `plan_status(active/past_due/canceled)`. The American
 *  spelling is the schema's. */
export type PlanStatusRecord = "active" | "past_due" | "canceled";

const RECORDED: Readonly<Partial<Record<Stripe.Subscription.Status, PlanStatusRecord>>> =
  Object.freeze({
    active: "active",
    trialing: "active",
    paused: "active",
    incomplete: "past_due",
    incomplete_expired: "past_due",
    past_due: "past_due",
    unpaid: "past_due",
    canceled: "canceled",
  });

/** What to record for a vendor status. `null` where the vendor said
 *  something this schema has no word for — the caller leaves the column as
 *  it was, because "we do not know what this means" is not one of the three
 *  things the column may say. */
export function recordedStatus(status: Stripe.Subscription.Status): PlanStatusRecord | null {
  return RECORDED[status] ?? null;
}

/** The `users` columns that decide access. */
export interface AccessAccount {
  readonly email: string;
  readonly plan_status: string;
  readonly paid_through: string;
  readonly cancelled_at: string | null;
  readonly stripe_subscription_id: string | null;
  readonly deleted_at: string | null;
}

/** THE access rule (SPEC §3): the instant this account's access ended, or `null` while it has access at `at`.
 *  An outstanding invoice ends it at once; a renewal Stripe is still collecting keeps it `RENEWAL_COLLECT_DAYS` longer;
 *  the owner's own account keeps it until it is deleted. */
export function accessEndedAt(account: AccessAccount, at: Date): Date | null {
  if (account.deleted_at === null && isOwnerEmail(account.email)) return null;
  const paidThrough = new Date(account.paid_through);
  if (account.plan_status === "past_due") return paidThrough < at ? paidThrough : at;
  const ends = renews(account) ? addDays(paidThrough, RENEWAL_COLLECT_DAYS) : paidThrough;
  return ends > at ? null : ends;
}

/** A running plan Stripe renews on its own: active, uncancelled and subscribed. */
export function renews(account: AccessAccount): boolean {
  return account.plan_status === "active" && account.cancelled_at === null && account.stripe_subscription_id !== null;
}

/** Test mode writes to the same database, and only the id of the checkout session that opened an account says which mode that was. */
export function testOnLiveAccount(livemode: boolean, account: { readonly checkout_session_id: string | null } | null): boolean {
  return !livemode && account?.checkout_session_id?.startsWith("cs_live_") === true;
}

/** Access has ended and Stripe holds nothing live, so a new subscription may take this one's place. A `past_due` one
 *  is still being charged: replacing it would bill the customer twice. */
export function hasEnded(account: AccessAccount, at: Date): boolean {
  return account.plan_status === "canceled" && accessEndedAt(account, at) !== null;
}
