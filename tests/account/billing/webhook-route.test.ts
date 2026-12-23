// tests/account/billing/webhook-route.test.ts — BUILD §13
//
// The join: a verified `subscription` event arriving at the webhook
// reaches `onSubscriptionEvent` and moves the gate.
//
// `tests/account/provisioning/webhook.test.ts` mocks the two handlers and
// asserts the routing; this suite asserts the wiring underneath it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { setBillingStore, setStripe } from "../../stores";

applyEnvFixture();

const { handleStripeWebhook } = await import("@/lib/account/provisioning/webhook");
const { hasActiveAccess } = await import("@/lib/account/billing");
const { memoryBillingStore, newMemoryBilling, account, site, storedUser } = await import("./memory-store");
const { newStripeDouble, stripeDouble, subscriptionDouble } = await import("../stripe-double");

let state = newMemoryBilling();
let vendor = newStripeDouble();
const NOW = new Date("2026-09-06T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  state = newMemoryBilling();
  vendor = newStripeDouble();
  vendor.verifies = true;
  setBillingStore(memoryBillingStore(state));
  setStripe(stripeDouble(vendor));
  // The production state: nothing registered.
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  setBillingStore(null);
  setStripe(null);
  vi.restoreAllMocks();
});

describe("a subscription event with no handler registered still reaches billing", () => {
  it("the renewal advances paid_through and the gate turns true", async () => {
    const periodEnd = new Date(NOW.getTime() + 30 * DAY);
    state.users.push(
      account({
        id: "u1",
        plan_status: "past_due",
        paid_through: NOW.toISOString(),
        stripe_customer_id: "cus_u1",
        stripe_subscription_id: "sub_1",
      })
    );
    state.sites.push(site({ id: "s1", user_id: "u1", owner_paid_through: NOW.toISOString() }));
    expect(await hasActiveAccess("s1")).toBe(false);

    vendor.event = {
      id: "evt_live",
      type: "invoice.paid",
      data: {
        object: {
          lines: { data: [{ period: { end: periodEnd.getTime() / 1000 } }] },
          parent: { type: "subscription_details", subscription_details: { subscription: subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd }) } },
        },
      },
    };
    vendor.subscriptions.set("sub_1", subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd }));

    const result = await handleStripeWebhook(Buffer.from("{}"), "sig");
    expect(result).toEqual({
      handled: true,
      event: "invoice.paid",
      route: "subscription",
    });
    expect(storedUser(state).paid_through).toBe(periodEnd.toISOString());
    expect(await hasActiveAccess("s1")).toBe(true);
  });

  it("a test-mode event for a live-mode customer writes nothing", async () => {
    const live = account({ id: "u1", checkout_session_id: "cs_live_1", stripe_customer_id: "cus_u1", stripe_subscription_id: "sub_1" });
    state.users.push(live);
    const ended = subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd: NOW, status: "canceled" });
    vendor.subscriptions.set("sub_1", ended);
    for (const [type, object] of [["customer.subscription.deleted", ended], ["charge.refunded", { id: "ch_1", refunded: true, customer: "cus_u1", payment_intent: "pi_ch_1" }]] as const) {
      vendor.event = { id: `evt_${type}`, type, livemode: false, data: { object } };
      expect(await handleStripeWebhook(Buffer.from("{}"), "sig")).toMatchObject({ handled: true });
    }
    expect(storedUser(state)).toEqual(live);
    expect(vendor.cancelled).toEqual([]);
  });

  it("an unverified body reaches nothing at all", async () => {
    vendor.verifies = false;
    state.users.push(account({ id: "u1", paid_through: NOW.toISOString() }));
    const result = await handleStripeWebhook(Buffer.from("{}"), "sig");
    expect(result).toEqual({ handled: false, reason: "signature" });
    expect(storedUser(state).paid_through).toBe(NOW.toISOString());
  });
});
