// tests/account/billing/end-now.test.ts — REQ-079 c6
//
// "the subscription ends at once with no further charge and no remaining
// paid access."
//
// A cancellation in Stripe's portal keeps access to the paid-through date
// (REQ-076 c3); after `endSubscriptionNow` it is **false** immediately.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { setBillingStore, setStripe } from "../../stores";

applyEnvFixture();

const { endSubscriptionNow, hasActiveAccess } = await import(
  "@/lib/account/billing"
);
const { memoryBillingStore, newMemoryBilling, account, site, storedUser } = await import(
  "./memory-store"
);
const { newStripeDouble, stripeDouble, stripeErrors, subscriptionDouble } = await import("../stripe-double");

let state = newMemoryBilling();
let vendor = newStripeDouble();
const NOW = new Date("2026-09-06T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const PAID_THROUGH = new Date(NOW.getTime() + 20 * DAY);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  state = newMemoryBilling();
  vendor = newStripeDouble();
  setBillingStore(memoryBillingStore(state));
  setStripe(stripeDouble(vendor));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  setBillingStore(null);
  setStripe(null);
  vi.restoreAllMocks();
});

function given(a: { subscription?: string | null } = {}): void {
  const subscriptionId = a.subscription === undefined ? "sub_1" : a.subscription;
  state.users.push(
    account({
      id: "u-1",
      stripe_customer_id: "cus_1",
      stripe_subscription_id: subscriptionId,
      paid_through: PAID_THROUGH.toISOString(),
      plan_status: "active",
    })
  );
  state.sites.push(site({ id: "site-1", user_id: "u-1", owner_paid_through: PAID_THROUGH.toISOString() }));
  if (subscriptionId !== null) {
    vendor.subscriptions.set(
      subscriptionId,
      subscriptionDouble({ id: subscriptionId, customer: "cus_1", periodEnd: PAID_THROUGH })
    );
  }
}

describe("REQ-079 c6 — the subscription ends at once", () => {
  it("the vendor subscription is cancelled outright, not at period end", async () => {
    given();
    expect(await endSubscriptionNow("u-1", NOW)).toEqual({ ok: true, endedAt: NOW });
    expect(vendor.cancelled).toEqual(["sub_1"]);
    expect(vendor.subscriptionUpdates).toEqual([]);
  });

  it("paid_through moves to now, so hasActiveAccess is false immediately", async () => {
    given();
    expect(await hasActiveAccess("site-1")).toBe(true);
    await endSubscriptionNow("u-1", NOW);
    expect(new Date(storedUser(state).paid_through).getTime()).toBe(NOW.getTime());
    expect(await hasActiveAccess("site-1")).toBe(false);
  });

  it("the plan status is recorded as cancelled and the cancellation is stamped", async () => {
    given();
    await endSubscriptionNow("u-1", NOW);
    expect(storedUser(state).plan_status).toBe("canceled");
    expect(storedUser(state).cancelled_at).toBe(NOW.toISOString());
  });

  it("an account with no subscription still has its gate closed — there is nothing at the vendor to stop", async () => {
    given({ subscription: null });
    expect(await endSubscriptionNow("u-1", NOW)).toEqual({ ok: true, endedAt: NOW });
    expect(vendor.cancelled).toEqual([]);
    expect(await hasActiveAccess("site-1")).toBe(false);
  });
});

describe("REQ-079 c6 — the vendor first, so no customer is left paying with no access", () => {
  it("a vendor that refuses leaves the stored gate exactly where it was", async () => {
    given();
    vendor.cancelError = new Error("stripe is down");
    expect(await endSubscriptionNow("u-1", NOW)).toEqual({ ok: false, reason: "vendor" });
    expect(new Date(storedUser(state).paid_through).getTime()).toBe(PAID_THROUGH.getTime());
    expect(await hasActiveAccess("site-1")).toBe(true);
  });

  it("a subscription Stripe has already ended counts as ended, so the deletion goes on", async () => {
    given();
    vendor.cancelError = Object.assign(new Error("No such subscription"), { code: "resource_missing", statusCode: 404 });
    expect(await endSubscriptionNow("u-1", NOW)).toEqual({ ok: true, endedAt: NOW });
    expect(await hasActiveAccess("site-1")).toBe(false);
  });

  it("a deletion ends every live subscription on the customer, also where the held one is already cancelled", async () => {
    given();
    for (const [id, status] of [["sub_2", "past_due"], ["sub_3", "canceled"], ["sub_4", "incomplete_expired"]] as const)
      vendor.subscriptions.set(id, subscriptionDouble({ id, customer: "cus_1", periodEnd: PAID_THROUGH, status }));
    vendor.subscriptions.set("sub_5", subscriptionDouble({ id: "sub_5", customer: "cus_other", periodEnd: PAID_THROUGH }));
    expect(await endSubscriptionNow("u-1", NOW, "every")).toEqual({ ok: true, endedAt: NOW });
    expect(vendor.cancelled).toEqual(["sub_2", "sub_1"]);
    vendor.subscriptions.delete("sub_1");
    vendor.subscriptions.set("sub_2", subscriptionDouble({ id: "sub_2", customer: "cus_1", periodEnd: PAID_THROUGH }));
    expect(await endSubscriptionNow("u-1", NOW, "every")).toEqual({ ok: true, endedAt: NOW });
    expect(vendor.cancelled).toEqual(["sub_2", "sub_1", "sub_2"]);
  });

  it("a deletion reads past the first page of the list", async () => {
    given();
    for (let n = 2; n <= 121; n++) vendor.subscriptions.set(`sub_${n}`, subscriptionDouble({ id: `sub_${n}`, customer: "cus_1", periodEnd: PAID_THROUGH }));
    await endSubscriptionNow("u-1", NOW, "every");
    expect([vendor.cancelled.length, vendor.cancelled.at(-1)]).toEqual([121, "sub_1"]);
  });

  it("a Stripe that cannot list them ends nothing and changes nothing", async () => {
    given();
    vendor.subscriptionListError = stripeErrors.unavailable();
    expect(await endSubscriptionNow("u-1", NOW, "every")).toEqual({ ok: false, reason: "vendor", transient: true });
    expect([vendor.cancelled, storedUser(state).plan_status, await hasActiveAccess("site-1")]).toEqual([[], "active", true]);
  });

  it("a restart that lands before, or during, the end keeps its access", async () => {
    given();
    const restart = () => (state.users[0] = { ...storedUser(state), stripe_subscription_id: "sub_new" });
    const store = memoryBillingStore(state);
    setBillingStore({ ...store, writeSubscriptionFacts: async (...write) => (restart(), store.writeSubscriptionFacts(...write)) });
    expect(await endSubscriptionNow("u-1", NOW)).toEqual({ ok: false, reason: "store" });
    expect(await endSubscriptionNow("u-1", NOW, { subscription: "sub_1" })).toEqual({ ok: false, reason: "store" });
    expect([vendor.cancelled, storedUser(state).cancelled_at, await hasActiveAccess("site-1")]).toEqual([["sub_1"], null, true]);
  });

  it("an account that cannot be read is refused rather than half-ended", async () => {
    expect(await endSubscriptionNow("u-1", NOW)).toEqual({ ok: false, reason: "store" });
    expect(vendor.cancelled).toEqual([]);
  });
});
