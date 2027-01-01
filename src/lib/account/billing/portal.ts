// src/lib/account/billing/portal.ts — BUILD §13
//
// **The portal is the only surface for five things, and ReachKit offers a
// control to it and nothing else.**
//
// The card, the invoices, the billing address, the VAT number and cancelling are all done on
// Stripe's own billing surface, and "given a customer anywhere else in ReachKit, when they look for
// any of the five, then the only thing ReachKit offers for it is a control to that same one
// destination: ReachKit offers no separate control per item and presents no field, form, stepper,
// cancellation control, confirmation step or consequence screen for any of them."
//
// `PORTAL_FEATURES` is exported so a test can assert that against the
// object rather than against a screenshot of Stripe's dashboard, and the
// configuration is **created from it** rather than left to whoever last
// clicked in that dashboard. A capability the requirement promises the
// customer is a capability this repository declares.
//
// `subscription_update` is `false` because there is one plan: no upgrades, downgrades, annual
// billing or seats, and the site's line is never dropped alone: cancelling ends both. It is stated rather than omitted so that a reader meets the decision
// instead of an absence.
//
// **`returnTo` is parsed, never prefix-matched.** `checkReturnTo` is
// checkout's, and it is imported rather than re-written for the reason it
// records: a prefix match on our own address admits a lookalike host, and
// the consequence here is a customer sent to somebody else's page from a
// link that came out of their billing settings.
//
// Not `safeFetch()` and not the cost seam, for the reasons `src/lib/account/stripe/client.ts`
// records at the one place the vendor SDK is named: the guard is for URLs a customer or a dataset
// supplied, and the cost seam ledgers what a scan spends. A portal session is neither.
import { checkReturnTo } from "../checkout/return-to";
import { stripe, type StripeMode } from "../stripe/client";
import { accountMode } from "../stripe/mode";
import { billingStore } from "./store";

/** The portal configuration, declared here and applied to the vendor. The email is not offered: it
 * lives in the app, which writes it to Stripe. Every other customer-owned change is enabled, and
 * cancelling (the fifth) is `at_period_end`: measurement, generation and publishing continue
 * unchanged until that date because of that mode, not a rule applied afterwards. */
export const PORTAL_FEATURES = Object.freeze({
  payment_method_update: { enabled: true },
  customer_update: {
    enabled: true,
    allowed_updates: ["address", "tax_id"],
  },
  invoice_history: { enabled: true },
  subscription_cancel: { enabled: true, mode: "at_period_end" },
  subscription_update: { enabled: false },
} as const);

export type PortalLinkResult =
  | { ok: true; url: string }
  | { ok: false; reason: "no_customer" | "return_to_not_ours" | "vendor" };

/** Stripe's one active configuration for these features, created only where none exists. The tag is the
 *  features themselves, so a change to them is never served by the configuration made before it. */
async function portalConfiguration(mode: StripeMode): Promise<string> {
  const tag = JSON.stringify(PORTAL_FEATURES);
  const { configurations } = stripe(mode).billingPortal;
  for await (const held of configurations.list({ active: true, limit: 100 })) {
    if (held.metadata?.reachkit === tag) return held.id;
  }
  const created = await configurations.create({
    business_profile: {},
    metadata: { reachkit: tag },
    // Copied because Stripe's parameter type wants a mutable array.
    features: {
      ...PORTAL_FEATURES,
      customer_update: {
        ...PORTAL_FEATURES.customer_update,
        allowed_updates: [...PORTAL_FEATURES.customer_update.allowed_updates],
      },
    },
  });
  return created.id;
}

/** One portal session.
 *
 * The customer comes back to `returnTo` still signed in: the session is a
 * cookie this module never touches, so there is nothing here that could
 * drop it.
 *
 * `no_customer` is its own answer and not a vendor failure: an account
 * with no Stripe customer has nothing to show on a billing surface, and
 * the screen says so rather than reporting that Stripe is down. */
export async function portalLink(userId: string, returnTo: string): Promise<PortalLinkResult> {
  const checked = checkReturnTo(returnTo);
  if (!checked.ok) return { ok: false, reason: "return_to_not_ours" };

  const read = await billingStore().account(userId);
  if (!read.ok) return { ok: false, reason: "vendor" };
  const account = read.account;
  if (account === null || account.stripe_customer_id === null) return { ok: false, reason: "no_customer" };

  try {
    const mode = accountMode(account);
    const session = await stripe(mode).billingPortal.sessions.create({
      customer: account.stripe_customer_id,
      return_url: checked.url.toString(),
      configuration: await portalConfiguration(mode),
    });
    return { ok: true, url: session.url };
  } catch {
    // No vendor string, no session URL, no customer id. The answer to an unreachable billing
    // surface is written on the screen the customer was on, and nothing about their plan or account
    // changes.
    console.warn(JSON.stringify({ event: "billing_portal", outcome: "vendor" }));
    return { ok: false, reason: "vendor" };
  }
}
