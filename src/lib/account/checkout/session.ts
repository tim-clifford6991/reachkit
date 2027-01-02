// src/lib/account/checkout/session.ts — BUILD §13
//
// The one Checkout Session the product opens.
//
// §13: "Stripe Checkout from the report (scan id in metadata) or any price
// surface (scanless — no fabricated scan id)." Both surfaces build the
// *same* session: `CHECKOUT_PARAMS` is one object, and the only difference
// between a report purchase and a scanless one is a metadata entry that is
// present or absent. A `pricing` origin cannot carry a scan id because
// `CheckoutOrigin`'s scanless arm has no field to put one in, and this file
// writes `metadata.scanId` only from what `resolveOrigin` read off a real
// scan row.
//
// **This function takes no session and reads none.** Payment is the next thing asked of them: no
// account creation, password, questionnaire or product configuration comes first. An account is
// created by the payment, in `provisionFromPayment`, never here.
//
// **It writes no row.** A founder who leaves checkout without paying has no account, no site and no
// subscription — which is true here by construction, because nothing on this path touches a table.
// The store is read for the scan's status and nothing else.
//
// **No VAT registry is consulted, here or anywhere in this module.** No check against VIES or any
// other registry stands between a buyer and their purchase.
// `tests/account/checkout/no-vies.test.ts` asserts it over the whole directory.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { stripe, type Stripe } from "../stripe/client";
import {
  BACK_MARKER,
  CHECKOUT_RETURN_PATH,
  CHECKOUT_SESSION_PLACEHOLDER,
  CHECKOUT_SESSION_QUERY_KEY,
  CHECKOUT_QUERY_KEY,
  LIMITED_MARKER,
  REFUSED_MARKER,
  RESTARTED_QUERY_KEY,
  SOLD_MARKER,
} from "../identity/addresses";
import { env } from "@/lib/config/env";
import { now } from "@/lib/config/now";
import { checkoutParams, type CheckoutParams } from "./params";
import { resolveOrigin, type CheckoutOrigin } from "./origin";
import { checkoutEvent } from "./redaction";
import { takeLimits } from "@/lib/limits";
import { networkKeyOf } from "@/lib/scan/admission";
import { checkReturnTo } from "./return-to";

export type { CheckoutOrigin } from "./origin";

export type CheckoutResult =
  | { ok: true; url: string; sessionId: string }
  | { ok: false; reason: "origin_scan_incomplete" | "sold" | "return_to_not_ours" | "vendor" };

/** `CHECKOUT_PARAMS` frozen, as the vendor SDK's mutable parameter type.
 *  A copy, never a mutation: the asserted object stays frozen, and the two
 *  arrays are re-materialised because the SDK's signature wants arrays it
 *  could write to. Nothing is added, dropped or renamed here —
 *  `params.test.ts` asserts the key set on the frozen original and this
 *  spreads it whole. */
function toVendorParams({ discounts, ...p }: CheckoutParams): Stripe.Checkout.SessionCreateParams {
  return { ...p, line_items: [...p.line_items], custom_fields: [...p.custom_fields], ...(discounts && { discounts: [...discounts] }) };
}

/** What Stripe is told to come back to. Cancel returns the buyer exactly
 *  where they were reading. Success is always this deployment's
 *  `/auth/checkout`, with Stripe's session-id placeholder — paying lands
 *  them in setup, not back on the offer, and never on a host this process
 *  does not name. */
function returnUrls(returnTo: URL): { success_url: string; cancel_url: string } {
  const origin = new URL(env.NEXT_PUBLIC_APP_URL).origin;
  return {
    success_url: `${origin}${CHECKOUT_RETURN_PATH}?${CHECKOUT_SESSION_QUERY_KEY}=${CHECKOUT_SESSION_PLACEHOLDER}`,
    cancel_url: returnTo.href,
  };
}

/** A paid restart's way back: the same page with the marker that applies what was just paid before billing is read. */
function restartedUrl(returnTo: URL): string {
  const back = new URL(returnTo);
  back.searchParams.set(RESTARTED_QUERY_KEY, "1");
  return back.href;
}

/**
 * Begins Stripe Checkout for `origin`, returning the URL to send the buyer
 * to. `returnTo` is an absolute ReachKit URL, allow-listed against
 * `NEXT_PUBLIC_APP_URL`.
 */
export async function createCheckoutSession(a: {
  origin: CheckoutOrigin;
  returnTo: string;
}): Promise<CheckoutResult> {
  // The address is checked first: a refused return address must not cost a
  // database read, and must certainly not reach the vendor.
  const returnTo = checkReturnTo(a.returnTo);
  if (!returnTo.ok) {
    checkoutEvent({ sessionId: "", originKind: a.origin.kind, outcome: returnTo.reason });
    return { ok: false, reason: returnTo.reason };
  }

  const resolved = await resolveOrigin(a.origin);
  if (!resolved.ok) {
    checkoutEvent({ sessionId: "", originKind: a.origin.kind, outcome: resolved.reason });
    return { ok: false, reason: resolved.reason };
  }

  // The metadata entry exists only where a real scan row supplied it. There
  // is no branch that writes a scan id from anything else.
  const metadata: Record<string, string> =
    resolved.scanId === null ? { originKind: a.origin.kind } : { originKind: a.origin.kind, scanId: resolved.scanId };
  // A restart pays on the account's own customer, which locks its email, and comes back to Settings either way.
  const restart = a.origin.kind === "restart" ? a.origin : null;
  const mode = a.origin.kind === "test" ? "test" : "main";
  const name = a.origin.kind === "site" ? a.origin.name : null;
  // The payment carries what was sold, so a start deleted or changed since cannot alter it.
  if (name !== null) for (const [key, value] of Object.entries(name)) metadata[key] = String(value);

  try {
    const session = await stripe(mode).checkout.sessions.create({
      ...toVendorParams(checkoutParams(now(), restart !== null, mode, a.origin.kind === "first-page" || a.origin.kind === "test" ? a.origin.title : null, name ?? restart?.site === true)),
      ...(restart === null ? returnUrls(returnTo.url) : { success_url: restartedUrl(returnTo.url), cancel_url: returnTo.url.href }),
      ...(restart === null ? { metadata } : { metadata: { ...metadata, userId: restart.userId }, customer: restart.customerId }),
      // Given here, Stripe lets nobody change it, so every mail reaches the owner.
      ...((a.origin.kind === "test" || a.origin.kind === "site") && { customer_email: a.origin.email }),
      ...(a.origin.kind === "first-page" && a.origin.email !== null && { customer_email: a.origin.email }),
    });
    if (session.url === null || session.url === undefined) {
      // A session with no URL is a session nobody can pay through. It is
      // the vendor arm, not a half-success handed to a surface.
      checkoutEvent({ sessionId: session.id, originKind: a.origin.kind, outcome: "vendor" });
      return { ok: false, reason: "vendor" };
    }
    checkoutEvent({ sessionId: session.id, originKind: a.origin.kind, outcome: "created" });
    return { ok: true, url: session.url, sessionId: session.id };
  } catch {
    // The vendor's own error text never reaches a caller: a surface renders
    // a written line from the arm, and a vendor payload is not a sentence
    // this product speaks.
    checkoutEvent({ sessionId: "", originKind: a.origin.kind, outcome: "vendor" });
    return { ok: false, reason: "vendor" };
  }
}

/** A page's price card, with what became of its checkout. */
export function offerAt(path: string, marker: string, card: string): string {
  const back = new URL(path, env.NEXT_PUBLIC_APP_URL);
  back.searchParams.set(CHECKOUT_QUERY_KEY, marker);
  return `${back.pathname}${back.search}#${card}`;
}

/** Every surface's Start: the per-network limit, then the session, landing on the vendor or back on `returnPath`'s price card with a marker. */
export async function startCheckoutFrom(origin: CheckoutOrigin, returnPath: string, card: string): Promise<never> {
  const marked = (marker: string): string => offerAt(returnPath, marker, card);
  // Outside any `try`: `redirect` throws its own control-flow error, which a catch would swallow.
  if (!(await takeLimits("checkout", { network: networkKeyOf(await headers()) }))) redirect(marked(LIMITED_MARKER));
  // A free page says so when its buyer comes back unpaid.
  const returnTo = origin.kind === "first-page" ? marked(BACK_MARKER) : returnPath;
  const result = await createCheckoutSession({ origin, returnTo: new URL(returnTo, env.NEXT_PUBLIC_APP_URL).toString() });
  redirect(result.ok ? result.url : marked(result.reason === "sold" ? SOLD_MARKER : REFUSED_MARKER));
}
