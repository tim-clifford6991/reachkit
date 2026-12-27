// The test customer's payment, in Stripe's test mode: whether it can start, the checkout the owner opens, and its end.
// Every checkout is kept by its session's id, which is all that makes a test payment one of ours (`src/lib/account/stripe/mode.ts`).
import { LaunchCouponWrong, PriceObjectMismatch, PriceObjectUnknown, assertTestPriceMatchesSpec, isResourceMissing } from "@/lib/account/checkout/price-object";
import { createCheckoutSession } from "@/lib/account/checkout/session";
import { ownerAlias } from "@/lib/account/owner";
import { stripe } from "@/lib/account/stripe/client";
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

/** Opens the test customer's checkout, where nothing stands in its way. Trusts its caller to have asked `isOwner`. */
export async function startTestCheckout(scan: { id: string; domain: string }, now: Date): Promise<void> {
  if ((await testPayment(scan.domain, now)).state !== "ready") return;
  const started = await createCheckoutSession({
    origin: { kind: "test", scanId: scan.id, email: ownerAlias(scan.domain) },
    returnTo: new URL(`/scan/${scan.domain}`, env.NEXT_PUBLIC_APP_URL).toString(),
  });
  if (!started.ok) throw new Error(`test customer: could not open the checkout (${started.reason})`);
  // Before anybody is shown its address: a payment on a checkout not kept here opens nothing.
  await writeOpsEvents("test_checkout", { code: scan.domain, read: started.sessionId });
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
