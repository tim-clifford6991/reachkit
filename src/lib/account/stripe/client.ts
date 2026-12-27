// src/lib/account/stripe/client.ts — BUILD §13, §15
//
// The one file that names the payment vendor's SDK. Every Stripe call this
// module makes goes through `stripe()`, so swapping the vendor is this file
// and the four call sites' argument shapes, not a search for `new Stripe`.
//
// **Not `safeFetch()`, and not the cost seam.** The guard exists for URLs a *customer* or a dataset
// supplied — it resolves the host, checks it against a policy and refuses private space, and it is
// a GET-only reader besides. The Stripe API host is one we wrote down. The cost seam
// (`src/lib/costs/`) ledgers what a scan *spends* against its cap; a payment is money arriving, not
// vendor spend a cap could stop, and putting it through `withCostContext` would make a customer's
// purchase cancellable by a scan's budget. The mail seam's own vendor client records the same
// reasoning for the same shape (`src/lib/mail/vendor/resend.ts`).
//
// The SDK is constructed lazily and memoised: importing this module must
// not read `env.STRIPE_SECRET_KEY`, so a client bundle that reaches a file
// which merely *type*-imports from here does not throw at load.
import Stripe from "stripe";
import { env } from "@/lib/config/env";

/** `main` is the deployment's own keys; `test` is Stripe's test mode, for the owner's test customer alone. Whoever leaves the
 *  mode out gets `main`, which finds nothing of the test customer's. `./mode.ts` says which mode a payment or an account is in. */
export type StripeMode = "main" | "test";

export type KeyMode = "live" | "test" | "unrecognised";

/** Which mode a secret key belongs to, read off its prefix, which secret and restricted keys both carry; one wearing
 *  neither is `unrecognised` rather than guessed at. */
export function keyModeOf(secretKey: string): KeyMode {
  if (/^[a-z]+_live_/.test(secretKey)) return "live";
  if (/^[a-z]+_test_/.test(secretKey)) return "test";
  return "unrecognised";
}

const TEST_VALUES = ["STRIPE_TEST_SECRET_KEY", "STRIPE_TEST_LIST_PRICE_ID", "STRIPE_TEST_WEBHOOK_SECRET"] as const;
export type TestValue = (typeof TEST_VALUES)[number];

/** The names of the test values that are unset, or whose key is not a test-mode one; empty where a test payment can run. */
export function testValuesMissing(): readonly TestValue[] {
  return TEST_VALUES.filter((name) => (name === "STRIPE_TEST_SECRET_KEY" ? keyModeOf(env[name] ?? "") !== "test" : !env[name]));
}

/** A mode's own key, list Price and webhook secret. Throws where the test ones are not all there, so none stands in for another. */
export function stripeValues(mode: StripeMode): { key: string; listPrice: string; webhookSecret: string } {
  if (mode === "main") return { key: env.STRIPE_SECRET_KEY, listPrice: env.STRIPE_LIST_PRICE_ID, webhookSecret: env.STRIPE_WEBHOOK_SECRET };
  const missing = testValuesMissing();
  if (missing.length > 0) throw new Error(`Stripe's test mode is not set up: ${missing.join(", ")}`);
  return { key: env.STRIPE_TEST_SECRET_KEY!, listPrice: env.STRIPE_TEST_LIST_PRICE_ID!, webhookSecret: env.STRIPE_TEST_WEBHOOK_SECRET! };
}

const clients: Partial<Record<StripeMode, Stripe>> = {};

/** The vendor SDK, server-only. The keys are bindings `src/lib/config/env.ts` marks server-only, so reading one from a
 *  client bundle throws there rather than leaking a key here. */
export function stripe(mode: StripeMode = "main"): Stripe {
  // The live webhook endpoint's version, so API reads and delivered events share one shape (docs/RUNBOOK.md › Stripe dashboard).
  // @ts-expect-error the SDK types only its own latest version.
  return (clients[mode] ??= new Stripe(stripeValues(mode).key, { apiVersion: "2026-05-27.dahlia" }));
}

export type { Stripe };
