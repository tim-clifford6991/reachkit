// The test customer's payment, in Stripe's test mode: whether it can start, the checkout its free page opens, and its end.
// Every checkout is kept by its session's id, which is all that makes a test payment one of ours (`src/lib/account/stripe/mode.ts`).
import { LaunchCouponWrong, PriceObjectMismatch, PriceObjectUnknown, assertTestPriceMatchesSpec } from "@/lib/account/checkout/price-object";
import { isResourceMissing } from "@/lib/account/stripe/transient";
import { createCheckoutSession, offerAt } from "@/lib/account/checkout/session";
import { BACK_MARKER } from "@/lib/account/identity/addresses";
import { ownerAlias } from "@/lib/account/owner";
import { stripe, testValuesMissing } from "@/lib/account/stripe/client";
import { env } from "@/lib/config/env";
import { dropOpsEvents, opsEvents, writeOpsEvents } from "@/lib/ops/events";

/** `price` and `coupon` are the test-mode ones missing or not as the real ones are, so no checkout opens at another price. */
export type TestPayment = { readonly state: "ready" | "paid" | "price" | "coupon" | "unread" } | { readonly state: "open"; readonly url: string };

/** A checkout as Stripe holds it, `null` where Stripe says there is no such one: it can take no payment. Any other failure is thrown. */
const heldCheckout = (sessionId: string) =>
  stripe("test").checkout.sessions.retrieve(sessionId, { expand: ["subscription"] }).catch((error: unknown) => {
    if (isResourceMissing(error)) return null;
    throw error;
  });

export async function testPayment(domain: string, now: Date): Promise<TestPayment> {
  try {
    const last = (await opsEvents("test_checkout", { code: domain }, { newest: true, limit: 1 }))[0];
    if (last !== undefined) {
      const session = await heldCheckout(last.read);
      if (session?.status === "complete") return { state: "paid" };
      if (session?.status === "open" && session.url) return { state: "open", url: session.url };
    }
    await assertTestPriceMatchesSpec(now);
    return { state: "ready" };
  } catch (error) {
    const state = error instanceof LaunchCouponWrong ? "coupon" : error instanceof PriceObjectMismatch || error instanceof PriceObjectUnknown ? "price" : "unread";
    console.warn(JSON.stringify({ event: "test_checkout", outcome: state }));
    return { state };
  }
}

/** The checkout the free page's button opens for the test customer: the one still open, else a new one. `null` where none can be. */
export async function testCheckout(a: { scanId: string; domain: string; title: string; back: string }, now: Date): Promise<string | null> {
  if (testValuesMissing().length > 0) return null;
  const standing = await testPayment(a.domain, now);
  if (standing.state !== "ready") return standing.state === "open" ? standing.url : null;
  const started = await createCheckoutSession({
    origin: { kind: "test", scanId: a.scanId, email: ownerAlias(a.domain), title: a.title },
    returnTo: new URL(offerAt(a.back, BACK_MARKER, "offer"), env.NEXT_PUBLIC_APP_URL).toString(),
  });
  if (!started.ok) return null;
  // Before anybody is shown its address: a payment on a checkout not kept here opens nothing.
  await writeOpsEvents("test_checkout", { code: a.domain, read: started.sessionId });
  return started.url;
}

/** Closes every checkout still open and ends every subscription one began, paid just now or not, so none renews with no account. */
export async function endTestPayments(domain: string): Promise<void> {
  for (const { read: sessionId } of await opsEvents("test_checkout", { code: domain })) {
    const session = await heldCheckout(sessionId), subscription = session?.subscription ?? null;
    if (session?.status === "open") await stripe("test").checkout.sessions.expire(sessionId);
    if (subscription !== null && typeof subscription === "object" && subscription.status !== "canceled") await stripe("test").subscriptions.cancel(subscription.id);
    await dropOpsEvents("test_checkout", sessionId);
  }
}
