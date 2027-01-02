// src/lib/account/checkout/record.ts — BUILD §13
//
// The facts a completed session carries, read from Stripe; nothing is written here.
import { stripe, type Stripe, type StripeMode } from "../stripe/client";
import { isTransient } from "../stripe/transient";
import type { CheckoutOrigin, SoldName } from "./origin";
import { checkoutEvent } from "./redaction";

export interface CheckoutFacts {
  readonly email: string;
  readonly stripeCustomerId: string;
  /** The subscription this session opened, where it opened one. Read here because provisioning
   * stamps `users.paid_through` from it and this is the one place the session is retrieved: the
   * two webhook deliveries are not ordered, so an account that waited for
   * `customer.subscription.created` to arrive could wait a month. */
  readonly subscriptionId: string | null;
  readonly origin: CheckoutOrigin;
  /** The first invoice, which a website's name is paid and refunded through. */
  readonly invoiceId: string | null;
  /** When Stripe opened the session, in its own unit (seconds). */
  readonly openedAt: number;
  /** False for a test-mode payment, which takes no offer spot. */
  readonly livemode: boolean;
}

export type RecordResult =
  | { ok: true; facts: CheckoutFacts }
  | { ok: false; reason: "session_not_complete" | "session_incomplete_facts" | "vendor"; transient?: boolean };

/** The `CheckoutOrigin` this session was opened with, read back out of the metadata
 * `createCheckoutSession` wrote. A session whose metadata carries no scan id is a scanless
 * purchase — the absence is the fact, and no other field of the session may supply one. In
 * particular the payer's email domain and their billing address are never read as a domain. */
function originFrom(metadata: Stripe.Metadata | null, customerId: string | null, email: string | null): CheckoutOrigin {
  const userId = metadata?.userId;
  if (metadata?.originKind === "restart" && typeof userId === "string" && userId.length > 0 && customerId !== null) return { kind: "restart", userId, customerId };
  if (metadata?.originKind === "site" && email !== null) return { kind: "site", email, name: soldNameIn(metadata) };
  const scanId = metadata?.scanId;
  return typeof scanId === "string" && scanId.length > 0
    ? { kind: "report", scanId }
    : { kind: "pricing" };
}

/** The name this session sold; `null` for one that sold the site alone. */
function soldNameIn({ start, name, first, later, usd, nextUsd }: Stripe.Metadata): SoldName | null {
  if (!start || !name) return null;
  return { start, name, first: Number(first), later: Number(later), usd: Number(usd), nextUsd: Number(nextUsd) };
}

/** The customer id, whether the session carries it expanded or as a
 *  reference. A subscription-mode session always creates one. */
function customerIdOf(session: Stripe.Checkout.Session): string | null {
  const customer = session.customer;
  if (customer === null || customer === undefined) return null;
  return typeof customer === "string" ? customer : customer.id;
}

/** The subscription the session opened, whether it carries it expanded or
 *  as a reference. A session in a mode that opens none reports `null`. */
function subscriptionIdOf(session: Stripe.Checkout.Session): string | null {
  const subscription = session.subscription;
  if (subscription === null || subscription === undefined) return null;
  return typeof subscription === "string" ? subscription : subscription.id;
}

/** The address the sign-in link and receipt go to. `customer_details.email`
 *  is what the buyer typed at checkout; `customer_email` is the pre-filled
 *  one where a surface supplied it. Neither is ever inferred from anything
 *  else. */
function emailOf(session: Stripe.Checkout.Session): string | null {
  return session.customer_details?.email ?? session.customer_email ?? null;
}

export async function recordCheckoutFacts(sessionId: string, mode: StripeMode = "main", options?: Stripe.RequestOptions): Promise<RecordResult> {
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe(mode).checkout.sessions.retrieve(sessionId, undefined, options);
  } catch (error) {
    checkoutEvent({ sessionId, originKind: "pricing", outcome: "vendor" });
    return { ok: false, reason: "vendor", transient: isTransient(error) };
  }

  const email = emailOf(session);
  const origin = originFrom(session.metadata, customerIdOf(session), email);

  // A session that did not complete has nothing to record and opens nothing. This is the second
  // place that is true — the first is the webhook, which only routes completed events — and both
  // are deliberate: neither trusts the other to have checked.
  if (session.status !== "complete") {
    checkoutEvent({ sessionId, originKind: origin.kind, outcome: "session_not_complete" });
    return { ok: false, reason: "session_not_complete" };
  }

  const stripeCustomerId = customerIdOf(session);
  if (email === null || stripeCustomerId === null) {
    checkoutEvent({ sessionId, originKind: origin.kind, outcome: "session_incomplete_facts" });
    return { ok: false, reason: "session_incomplete_facts" };
  }

  const facts: CheckoutFacts = {
    email,
    stripeCustomerId,
    subscriptionId: subscriptionIdOf(session),
    origin,
    invoiceId: typeof session.invoice === "string" ? session.invoice : (session.invoice?.id ?? null),
    openedAt: session.created,
    livemode: session.livemode === true,
  };

  checkoutEvent({ sessionId, originKind: origin.kind, outcome: "recorded" });
  return { ok: true, facts };
}
