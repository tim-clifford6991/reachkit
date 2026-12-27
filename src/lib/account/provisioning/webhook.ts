// src/lib/account/provisioning/webhook.ts — BUILD §13
//
// **The signature is the whole of the trust boundary.** §13: the webhook is
// "signature-verified, the only provisioning path". A request that arrives
// here is a stranger's bytes claiming a payment completed; the one thing
// that makes it ours is the signature, and this file is where that is
// decided. `POST /api/stripe/webhook` verifies nothing — it hands the raw
// bytes over — so there is exactly one place the check lives and exactly
// one place to look for it.
//
// **Verification strictly precedes parsing.** The vendor SDK's own
// constructor is given the raw body; nothing here calls `JSON.parse` first,
// nothing normalises line endings, and nothing re-encodes. A signature is
// over bytes: a round-trip through a string would make every live webhook
// fail while every test that stubs the verifier passed.
//
// **An unknown event is a 200, never a refusal.** A verified event whose
// type is not in `STRIPE_EVENTS` is logged as `unknown_event` and answered
// like an ignored one: Stripe retries any non-2xx, and disables an endpoint
// that keeps refusing.
//
// This module creates no table and writes no row of its own. The durable
// record that lets a replayed delivery be recognised is the `users` row's
// `checkout_session_id`, which the provisioning branch writes.
import { stripe, stripeValues, type Stripe, type StripeMode } from "../stripe/client";
import { redeliver } from "../stripe/transient";
import { STRIPE_EVENTS, type StripeEventRoute } from "./events";

export type WebhookResult =
  | { handled: true; event: string; route: StripeEventRoute }
  | { handled: false; reason: "signature" };

function log(fields: { outcome: string; type: string | null }): void {
  // No raw body, no signature header, no secret, no session URL, no
  // address. The event type and the outcome, which is what a person
  // debugging a webhook needs and the whole of what they may have.
  console.log(JSON.stringify({ event: "stripe_webhook", ...fields }));
}

export async function handleStripeWebhook(
  rawBody: Buffer,
  signature: string,
  /** Which address it arrived at: each mode has its own, with its own secret. */
  mode: StripeMode = "main"
): Promise<WebhookResult> {
  let event: Stripe.Event;
  try {
    event = stripe(mode).webhooks.constructEvent(rawBody, signature, stripeValues(mode).webhookSecret);
  } catch {
    // Nothing has been parsed, nothing has been read and no other module
    // has been called. A tampered body, a wrong secret, a stale timestamp
    // and an absent signature are the same answer, on purpose: telling
    // them apart tells a prober which one they got right.
    log({ outcome: "signature", type: null });
    return { handled: false, reason: "signature" };
  }

  const route = STRIPE_EVENTS[event.type];
  if (route === undefined) {
    log({ outcome: "unknown_event", type: event.type });
    return { handled: true, event: event.type, route: "ignore" };
  }

  // Only an event Stripe itself calls a test one, about a checkout the owner started, gets further than this at the test address.
  if (mode === "test" && (event.livemode !== false || (route === "provision" && (await (await import("../stripe/mode")).sessionMode((event.data.object as Stripe.Checkout.Session).id)) !== "test"))) {
    log({ outcome: "wrong_mode", type: event.type });
    return { handled: true, event: event.type, route: "ignore" };
  }

  if (route === "provision") {
    const session = event.data.object as Stripe.Checkout.Session;
    // Imported lazily, so this module and `provision.ts` form no load-time cycle through the store.
    const { provisionFromPayment } = await import("./provision");
    // A non-2xx is what makes Stripe deliver again, which finishes the payment.
    // The event's own time is when the buyer paid, however late it is delivered.
    if ((await provisionFromPayment(session.id))?.retry === true) redeliver("provision");
  } else if (route === "subscription") {
    const { onSubscriptionEvent } = await import("../billing");
    await onSubscriptionEvent(event, mode);
  } else if (route === "end") {
    const { onRefundOrDispute } = await import("../billing");
    await onRefundOrDispute(event, mode);
  }

  log({ outcome: route, type: event.type });
  return { handled: true, event: event.type, route };
}
