// tests/account/billing/events.test.ts — REQ-076 c8; REQ-097 c4
//
// The five subscription events, the one column they move, and the arm that
// must stay empty: **nothing is invented for a failed renewal**. REQ-076's
// non-goal defers refunds, chargebacks and `past_due` by owner ruling, and
// REQ-097 c4 says the same from the customer's side — ReachKit sends no
// mail on a billing event at all. The `past_due` case below fails if any
// behaviour is added to that branch.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { sendCalls, sendMock } from "../send-mock";
import { setBillingStore, setOfferStore, setStripe } from "../../stores";
import { fakeDb } from "../../publish/harness";

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client }));

const { hostingEndNoticesDue, onRefundOrDispute, onSubscriptionEvent, openSubscription, hasActiveAccess, renewalsAwaited, renewFromStripe, sendHostingEndNotice } =
  await import("@/lib/account/billing");
const { STRIPE_EVENTS } = await import("@/lib/account/provisioning/events");
const { POST } = await import("@/app/api/stripe/webhook/route");
const { memoryBillingStore, newMemoryBilling, account, site, storedUser } = await import("./memory-store");
const { invoiceLines, newStripeDouble, stripeDouble, stripeErrors, subscriptionDouble } = await import("../stripe-double");
const { placesTaken } = await import("@/lib/account/offer/places");

let state = newMemoryBilling();
let vendor = newStripeDouble();
const NOW = new Date("2026-09-06T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  db.reset();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  state = newMemoryBilling();
  vendor = newStripeDouble();
  setBillingStore(memoryBillingStore(state));
  setStripe(stripeDouble(vendor));
  sendCalls.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

/** The event through the real webhook route; its status is what Stripe reads. */
async function deliver(event: Parameters<typeof onSubscriptionEvent>[0]): Promise<number> {
  vendor.verifies = true;
  vendor.event = event as unknown as Record<string, unknown>;
  const response = await POST(
    new Request("https://reachkit.test/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": "sig" }, body: "{}" }),
    undefined as never
  );
  return response.status;
}

afterEach(() => {
  vi.useRealTimers();
  setBillingStore(null);
  setStripe(null);
  vi.restoreAllMocks();
});

/** A subscription event, in the shape the vendor delivers one. */
function subscriptionEvent(a: {
  id?: string;
  type?: string;
  periodEnd: Date;
  status?: string;
  cancelAtPeriodEnd?: boolean;
  cancelAt?: Date;
}): Parameters<typeof onSubscriptionEvent>[0] {
  return {
    id: a.id ?? "evt_1",
    type: a.type ?? "customer.subscription.updated",
    data: {
      object: subscriptionDouble({
        id: "sub_1",
        customer: "cus_u1",
        periodEnd: a.periodEnd,
        status: a.status,
        cancelAtPeriodEnd: a.cancelAtPeriodEnd,
        cancelAt: a.cancelAt,
      }),
    },
  } as unknown as Parameters<typeof onSubscriptionEvent>[0];
}

/** An invoice event, whose subscription is named by the invoice's parent. */
function invoiceEvent(a: { id?: string; type: string; paidTo?: Date }): Parameters<typeof onSubscriptionEvent>[0] {
  return {
    id: a.id ?? "evt_inv",
    type: a.type,
    data: {
      object: {
        id: "in_1",
        parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } },
        lines: { data: a.paidTo === undefined ? [] : [{ period: { end: a.paidTo.getTime() / 1000 } }] },
      },
    },
  } as unknown as Parameters<typeof onSubscriptionEvent>[0];
}

function paying(a: { paidThrough: Date; planStatus?: string }): void {
  state.users.push(
    account({
      id: "u1",
      paid_through: a.paidThrough.toISOString(),
      plan_status: a.planStatus ?? "active",
      stripe_customer_id: "cus_u1",
      stripe_subscription_id: "sub_1",
    })
  );
  state.sites.push(
    site({ id: "s1", user_id: "u1", owner_paid_through: a.paidThrough.toISOString() })
  );
}

describe("the five routed types are the five this module handles", () => {
  it("every `subscription` row in the closed event list reaches this handler", () => {
    const routed = Object.entries(STRIPE_EVENTS)
      .filter(([, route]) => route === "subscription")
      .map(([type]) => type)
      .sort();
    expect(routed).toEqual([
      "customer.subscription.created",
      "customer.subscription.deleted",
      "customer.subscription.updated",
      "invoice.paid",
      "invoice.payment_failed",
    ]);
  });
});

/** What Stripe holds for sub_1 now: its period moves on at renewal, paid or not. */
function vendorHolds(periodEnd: Date, status = "active"): void {
  vendor.subscriptions.set("sub_1", subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd, status }));
}

describe("SPEC §3 — only a paid invoice moves paid_through", () => {
  const paidTo = new Date(NOW.getTime() + DAY);
  const nextEnd = new Date(NOW.getTime() + 31 * DAY);

  it("a paid renewal advances it to the period its invoice bought", async () => {
    paying({ paidThrough: paidTo });
    vendorHolds(nextEnd);
    expect(await onSubscriptionEvent(invoiceEvent({ type: "invoice.paid", paidTo: nextEnd }))).toEqual({ applied: true });
    expect(storedUser(state).paid_through).toBe(nextEnd.toISOString());
    expect(await hasActiveAccess("s1")).toBe(true);
  });

  it("a renewal that fails and is then cancelled leaves it at the last paid period's end, and access ends there", async () => {
    paying({ paidThrough: paidTo });
    vendorHolds(nextEnd);
    await onSubscriptionEvent(subscriptionEvent({ id: "evt_renewed", periodEnd: nextEnd }));
    vi.setSystemTime(new Date(paidTo.getTime() + 60 * 60 * 1000));
    // Stripe charges about an hour after the period ends: a paying customer is not cut off or mailed meanwhile.
    expect([await hasActiveAccess("s1"), await hostingEndNoticesDue(new Date())]).toEqual([true, []]);

    vendorHolds(nextEnd, "past_due");
    await onSubscriptionEvent(invoiceEvent({ id: "evt_failed", type: "invoice.payment_failed", paidTo: nextEnd }));
    expect([await hasActiveAccess("s1"), await hostingEndNoticesDue(new Date())]).toEqual([false, []]);

    vendorHolds(nextEnd, "canceled");
    await onSubscriptionEvent(subscriptionEvent({ id: "evt_ended", type: "customer.subscription.deleted", periodEnd: nextEnd, status: "canceled" }));
    expect(storedUser(state)).toMatchObject({ paid_through: paidTo.toISOString(), plan_status: "canceled" });
    expect([await hasActiveAccess("s1"), await hostingEndNoticesDue(new Date())]).toEqual([false, [{ siteId: "s1", which: "access_ended" }]]);
  });

  it("a status event never carries the date, so it cannot undo the payment that arrived beside it", async () => {
    paying({ paidThrough: paidTo });
    const store = memoryBillingStore(state);
    const written: unknown[] = [];
    setBillingStore({ ...store, writeSubscriptionFacts: async (id, facts) => (written.push(facts.paid_through), store.writeSubscriptionFacts(id, facts)) });
    await onSubscriptionEvent(subscriptionEvent({ periodEnd: nextEnd }));
    expect(written).toEqual([null]);
  });

  it("an account holding no subscription takes one from a paid invoice, never from a status event", async () => {
    state.users.push(account({ id: "u1", stripe_customer_id: "cus_u1", stripe_subscription_id: null, paid_through: NOW.toISOString() }));
    vendorHolds(nextEnd);
    expect(await onSubscriptionEvent(subscriptionEvent({ type: "customer.subscription.created", periodEnd: nextEnd }))).toEqual({ applied: false, because: "no_account" });
    expect(await onSubscriptionEvent(invoiceEvent({ type: "invoice.paid", paidTo: nextEnd }))).toEqual({ applied: true });
    expect(storedUser(state)).toMatchObject({ stripe_subscription_id: "sub_1", paid_through: nextEnd.toISOString() });
  });
});

describe("a renewal Stripe charged keeps access when its invoice.paid is lost", () => {
  const paidTo = new Date(NOW.getTime() - 2 * DAY);
  const nextEnd = new Date(NOW.getTime() + 29 * DAY);
  const invoiceTo = (end: Date) => ({ id: `in_${end.getTime()}`, lines: { data: [{ period: { end: end.getTime() / 1000 } }] } });
  const lapse = () => vi.setSystemTime(new Date(paidTo.getTime() + 8 * DAY));

  it("the tick applies the paid invoice, and the notice reads Stripe before it tells anyone", async () => {
    paying({ paidThrough: paidTo });
    vendorHolds(nextEnd);
    vendor.paidInvoices.set("sub_1", [invoiceTo(nextEnd)]);
    expect(await renewalsAwaited(NOW)).toEqual(["u1"]);
    lapse();
    expect([await sendHostingEndNotice("s1"), sendCalls.length]).toEqual([{ sent: false, because: "not_due" }, 0]);
    expect([storedUser(state).paid_through, await hasActiveAccess("s1")]).toEqual([nextEnd.toISOString(), true]);
  });

  it("a renewal truly unpaid still ends, and is told", async () => {
    paying({ paidThrough: paidTo });
    vendorHolds(nextEnd);
    vendor.paidInvoices.set("sub_1", [invoiceTo(paidTo)]);
    expect(await renewFromStripe("u1")).toBe(false);
    lapse();
    expect((await sendHostingEndNotice("s1")).sent).toBe(true);
    expect(storedUser(state).paid_through).toBe(paidTo.toISOString());
  });

  it("a cancelled plan is not asked of Stripe and keeps only what it paid for", async () => {
    paying({ paidThrough: paidTo });
    state.users[0] = { ...storedUser(state), cancelled_at: paidTo.toISOString() };
    vendor.subscriptionRetrieveError = stripeErrors.unavailable();
    expect([await renewalsAwaited(NOW), await renewFromStripe("u1"), await hasActiveAccess("s1")]).toEqual([[], false, false]);
  });

  it("a Stripe it cannot read ends nothing on that tick", async () => {
    paying({ paidThrough: paidTo });
    vendor.subscriptionRetrieveError = stripeErrors.unavailable();
    lapse();
    await expect(sendHostingEndNotice("s1")).rejects.toThrow();
    expect([sendCalls.length, state.sites[0]?.hosted_serving_ends_at]).toEqual([0, null]);
  });
});

describe("REQ-076 non-goal — nothing is invented for a failed renewal", () => {
  it("payment_failed records the status, moves paid_through by nothing, and sends no mail", async () => {
    // The mutation case: adding a mail, a retry, a downgrade or a
    // revocation to this branch fails here.
    const paidThrough = new Date(NOW.getTime() + 10 * DAY);
    paying({ paidThrough });
    vendor.subscriptions.set(
      "sub_1",
      subscriptionDouble({
        id: "sub_1",
        customer: "cus_u1",
        periodEnd: paidThrough,
        status: "past_due",
      })
    );

    await onSubscriptionEvent(invoiceEvent({ type: "invoice.payment_failed" }));

    expect(storedUser(state).paid_through).toBe(paidThrough.toISOString());
    expect(storedUser(state).plan_status).toBe("past_due");
    expect(sendCalls).toHaveLength(0);
    expect(vendor.subscriptionUpdates).toEqual([]);
    expect(vendor.cancelled).toEqual([]);
    expect(vendor.chargesCreated).toBe(0);
  });

  it("REQ-097 c4 — no ReachKit mail follows any of the five", async () => {
    const periodEnd = new Date(NOW.getTime() + 30 * DAY);
    paying({ paidThrough: NOW });
    for (const type of [
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
    ]) {
      await onSubscriptionEvent(
        subscriptionEvent({ id: `evt_${type}`, type, periodEnd })
      );
    }
    for (const type of ["invoice.paid", "invoice.payment_failed"]) {
      vendor.subscriptions.set(
        "sub_1",
        subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd })
      );
      await onSubscriptionEvent(invoiceEvent({ id: `evt_${type}`, type, paidTo: periodEnd }));
    }
    expect(sendCalls).toHaveLength(0);
  });
});

describe("idempotence, and the direction the gate may move", () => {
  it("a second delivery of the same event id changes nothing and says `replay`", async () => {
    const periodEnd = new Date(NOW.getTime() + 30 * DAY);
    paying({ paidThrough: NOW });

    vendorHolds(periodEnd);
    const event = invoiceEvent({ id: "evt_once", type: "invoice.paid", paidTo: periodEnd });
    expect(await onSubscriptionEvent(event)).toEqual({ applied: true });
    expect(storedUser(state).last_subscription_event_id).toBe("evt_once");

    expect(await onSubscriptionEvent(event)).toEqual({ applied: false, because: "replay" });
    expect(storedUser(state).paid_through).toBe(periodEnd.toISOString());
  });

  it("an out-of-order redelivery never moves paid_through backwards", async () => {
    // Vendor events are not ordered. An event that moved the gate back
    // would take access from somebody who has it.
    const later = new Date(NOW.getTime() + 31 * DAY);
    paying({ paidThrough: NOW });
    vendorHolds(later);
    await onSubscriptionEvent(invoiceEvent({ id: "evt_new", type: "invoice.paid", paidTo: later }));
    expect(storedUser(state).paid_through).toBe(later.toISOString());

    const earlier = new Date(NOW.getTime() + DAY);
    await onSubscriptionEvent(invoiceEvent({ id: "evt_old", type: "invoice.paid", paidTo: earlier }));
    expect(storedUser(state).paid_through).toBe(later.toISOString());
  });

  it("a late snapshot saying unpaid leaves a paid account paid: the vendor's current subscription decides", async () => {
    const periodEnd = new Date(NOW.getTime() + 30 * DAY);
    paying({ paidThrough: periodEnd });
    vendor.subscriptions.set("sub_1", subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd }));
    const late = subscriptionEvent({ id: "evt_late", type: "customer.subscription.created", periodEnd, status: "incomplete" });

    expect(await deliver(late)).toBe(200);
    expect(storedUser(state).plan_status).toBe("active");

    vendor.subscriptionRetrieveError = stripeErrors.disputed();
    expect(await deliver({ ...late, id: "evt_late_2" })).toBe(200);
    expect(storedUser(state).plan_status).toBe("active");
  });

  it("a store failure on invoice.paid answers 500 and the redelivery advances the gate", async () => {
    const was = new Date(NOW.getTime() + DAY);
    const periodEnd = new Date(NOW.getTime() + 31 * DAY);
    paying({ paidThrough: was });
    vendor.subscriptions.set("sub_1", subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd }));
    const event = invoiceEvent({ type: "invoice.paid", paidTo: periodEnd });
    state.failWrite = true;

    expect(await deliver(event)).toBe(500);
    expect(storedUser(state).paid_through).toBe(was.toISOString());

    state.failWrite = false;
    expect(await deliver(event)).toBe(200);
    expect(storedUser(state).paid_through).toBe(periodEnd.toISOString());
  });

  it("a subscription Stripe cannot read for now answers 500, and the redelivery advances the gate", async () => {
    const periodEnd = new Date(NOW.getTime() + 31 * DAY);
    paying({ paidThrough: NOW });
    vendor.subscriptions.set("sub_1", subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd }));
    const event = invoiceEvent({ type: "invoice.paid", paidTo: periodEnd });
    vendor.subscriptionRetrieveError = stripeErrors.connection();

    expect(await deliver(event)).toBe(500);
    expect(storedUser(state).paid_through).toBe(NOW.toISOString());

    vendor.subscriptionRetrieveError = null;
    expect(await deliver(event)).toBe(200);
    expect(storedUser(state).paid_through).toBe(periodEnd.toISOString());
  });

  it("a subscription Stripe does not hold answers 500, so it is delivered again, and writes nothing", async () => {
    paying({ paidThrough: NOW });
    const event = invoiceEvent({ type: "invoice.paid" });

    expect(await deliver(event)).toBe(500);
    expect(storedUser(state).paid_through).toBe(NOW.toISOString());
  });

  it("an account that cannot be read answers 500, and the redelivery advances the gate", async () => {
    const periodEnd = new Date(NOW.getTime() + 31 * DAY);
    paying({ paidThrough: NOW });
    vendorHolds(periodEnd);
    const event = invoiceEvent({ type: "invoice.paid", paidTo: periodEnd });
    state.failAccountRead = true;

    expect(await deliver(event)).toBe(500);

    state.failAccountRead = false;
    expect(await deliver(event)).toBe(200);
    expect(storedUser(state).paid_through).toBe(periodEnd.toISOString());
  });

  it("a cancellation stamp that fails after the event id was written answers 500, and the redelivery stamps it", async () => {
    const periodEnd = new Date(NOW.getTime() + 20 * DAY);
    paying({ paidThrough: periodEnd });
    const event = subscriptionEvent({ id: "evt_cancel", periodEnd, cancelAtPeriodEnd: true });
    state.failMethod = "stampCancelled";

    expect(await deliver(event)).toBe(500);
    expect(storedUser(state).last_subscription_event_id).toBe("evt_cancel");
    expect(storedUser(state).cancelled_at).toBeNull();

    state.failMethod = null;
    expect(await deliver(event)).toBe(200);
    expect(storedUser(state).cancelled_at).not.toBeNull();
  });

  it("a cancel in either billing mode or on a set date is mirrored at once, is not the gate, and taking it back clears it", async () => {
    const periodEnd = new Date(NOW.getTime() + 20 * DAY);
    paying({ paidThrough: periodEnd });
    // Stripe's billing-mode comparison: a classic cancel sets the flag and `cancel_at`, a flexible one `cancel_at` alone.
    for (const [i, cancel] of [{ cancelAtPeriodEnd: true }, { cancelAt: periodEnd }, { cancelAt: new Date(NOW.getTime() + 5 * DAY) }].entries()) {
      await onSubscriptionEvent(subscriptionEvent({ id: `evt_cancel_${i}`, periodEnd, ...cancel }));
      expect(storedUser(state).cancelled_at).not.toBeNull();
      // ADR-050: a cancelled account keeps access until the date passes.
      expect(await hasActiveAccess("s1")).toBe(true);
      await onSubscriptionEvent(subscriptionEvent({ id: `evt_resume_${i}`, periodEnd }));
      expect(storedUser(state).cancelled_at).toBeNull();
    }
  });
});

describe("events with nothing to apply", () => {
  it("an event for a customer this database does not know is `no_account`, not an error", async () => {
    // `checkout.session.completed` may simply not have been processed yet;
    // provisioning stamps the first period end itself when it is.
    const event = subscriptionEvent({ periodEnd: new Date(NOW.getTime() + DAY) });
    expect(await onSubscriptionEvent(event)).toEqual({ applied: false, because: "no_account" });
    expect(await deliver(event)).toBe(200);
  });

  it("an invoice with no subscription parent is redelivered, and writes nothing", async () => {
    paying({ paidThrough: NOW });
    const orphan = {
      id: "evt_x",
      type: "invoice.paid",
      data: { object: { id: "in_1", parent: null } },
    } as unknown as Parameters<typeof onSubscriptionEvent>[0];
    await expect(onSubscriptionEvent(orphan)).rejects.toThrow("redelivered");
    expect(storedUser(state).paid_through).toBe(NOW.toISOString());
  });

  it("a paid invoice naming no period is redelivered, and writes nothing", async () => {
    paying({ paidThrough: NOW });
    vendorHolds(new Date(NOW.getTime() + 30 * DAY));
    await expect(onSubscriptionEvent(invoiceEvent({ type: "invoice.paid" }))).rejects.toThrow("redelivered");
    expect(storedUser(state).paid_through).toBe(NOW.toISOString());
  });
});

describe("openSubscription — provisioning's own stamp", () => {
  it("stamps the first period end, so a paid account has access at once", async () => {
    const periodEnd = new Date(NOW.getTime() + 30 * DAY);
    state.users.push(
      account({ id: "u1", paid_through: NOW.toISOString(), stripe_subscription_id: null })
    );
    state.sites.push(site({ id: "s1", user_id: "u1", owner_paid_through: NOW.toISOString() }));
    vendor.subscriptions.set(
      "sub_1",
      subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd })
    );

    expect(await openSubscription({ userId: "u1", subscriptionId: "sub_1", mode: "main" })).toEqual({ ok: true, transient: false });
    expect(storedUser(state).paid_through).toBe(periodEnd.toISOString());
    expect(storedUser(state).stripe_subscription_id).toBe("sub_1");
  });

  it("carries no event id — it is not an event", async () => {
    const periodEnd = new Date(NOW.getTime() + 30 * DAY);
    state.users.push(
      account({ id: "u1", last_subscription_event_id: null, stripe_subscription_id: null })
    );
    vendor.subscriptions.set(
      "sub_1",
      subscriptionDouble({ id: "sub_1", customer: "cus_u1", periodEnd })
    );
    await openSubscription({ userId: "u1", subscriptionId: "sub_1", mode: "main" });
    expect(storedUser(state).last_subscription_event_id).toBeNull();
  });

  it("a vendor that cannot be read leaves the account open on the column's default", async () => {
    state.users.push(account({ id: "u1", paid_through: NOW.toISOString() }));
    vendor.subscriptionRetrieveError = new Error("stripe is down");
    expect(await openSubscription({ userId: "u1", subscriptionId: "sub_1", mode: "main" })).toEqual({
      ok: false,
      transient: false,
    });
    expect(storedUser(state).paid_through).toBe(NOW.toISOString());
  });
});

describe("SPEC §3 — a full refund or an opened dispute ends access at once", () => {
  const charge = (type: string, object: object) => ({ id: `evt_${type}`, type, created: NOW.getTime() / 1000, data: { object } }) as unknown as Parameters<typeof deliver>[0];
  const FULL = charge("charge.refunded", { id: "ch_1", customer: "cus_u1", payment_intent: "pi_ch_1", refunded: true });
  const later = new Date(NOW.getTime() + 20 * DAY);

  it.each([FULL, charge("charge.dispute.created", { id: "dp_1", charge: "ch_1" })])("$type cancels at Stripe and closes the gate; nothing later reopens it", async (event) => {
    paying({ paidThrough: later });
    for (const e of [event, event, subscriptionEvent({ type: "customer.subscription.deleted", periodEnd: later, status: "canceled" })]) expect(await deliver(e)).toBe(200);
    expect({ cancelled: vendor.cancelled, refunds: vendor.refundsCreated.length, access: await hasActiveAccess("s1") }).toEqual({ cancelled: ["sub_1"], refunds: 0, access: false });
    expect(storedUser(state)).toMatchObject({ paid_through: NOW.toISOString(), plan_status: "canceled" });
  });

  const [month1, month2] = [new Date(NOW.getTime() - 10 * DAY), later];
  const refundOf = (intent: string) => charge("charge.refunded", { id: `ch_${intent}`, customer: "cus_u1", payment_intent: intent, refunded: true });
  /** sub_1's paid invoices, oldest first, each by its payment intent. */
  const paidMonths = (...months: [string, Date][]) => {
    for (const [intent, end] of months) {
      vendor.paidFor.set(intent, "sub_1");
      vendor.paidTo.set(intent, end);
    }
    vendor.paidInvoices.set("sub_1", months.map(([, end]) => ({ lines: invoiceLines(end) })).reverse());
  };

  it("an earlier month's refund, repeated, leaves a paid month running; the paid month's own ends it, in either order", async () => {
    for (const [order, after] of [[["pi_1", "pi_1", "pi_2"], [0, 0, 1]], [["pi_2", "pi_1"], [1, 1]]] as const) {
      [state.users.length, state.sites.length, vendor.cancelled.length] = [0, 0, 0];
      paying({ paidThrough: month2 });
      paidMonths(["pi_1", month1], ["pi_2", month2]);
      const seen: number[] = [];
      for (const intent of order) {
        expect(await deliver(refundOf(intent))).toBe(200);
        seen.push(vendor.cancelled.length);
      }
      expect({ seen, access: await hasActiveAccess("s1") }).toEqual({ seen: after, access: false });
    }
  });

  it("an open or failed renewal is no paid month: the last paid month's refund ends the plan, one before it does not", async () => {
    for (const status of ["active", "past_due"]) {
      [state.users.length, state.sites.length, vendor.cancelled.length] = [0, 0, 0];
      paying({ paidThrough: month1, planStatus: status });
      vendorHolds(month2, status);
      paidMonths(["pi_0", new Date(month1.getTime() - 30 * DAY)], ["pi_1", month1]);
      await deliver(refundOf("pi_0"));
      expect([vendor.cancelled, storedUser(state).plan_status]).toEqual([[], status]);
      await deliver(refundOf("pi_1"));
      expect([vendor.cancelled, storedUser(state).plan_status]).toEqual([["sub_1"], "canceled"]);
    }
  });

  it("a second invoice in the paid month does not make the month's own payment an earlier one; an earlier month's dispute still ends access", async () => {
    paying({ paidThrough: month2 });
    paidMonths(["pi_2", month2], ["pi_extra", month2], ["pi_once", NOW]);
    await deliver(refundOf("pi_once"));
    expect(vendor.cancelled).toEqual([]);
    await deliver(refundOf("pi_2"));
    expect(vendor.cancelled).toEqual(["sub_1"]);
    [state.users.length, state.sites.length, vendor.cancelled.length] = [0, 0, 0];
    paying({ paidThrough: month2 });
    paidMonths(["pi_ch_1", month1], ["pi_2", month2]);
    await deliver(charge("charge.dispute.created", { id: "dp_1", charge: "ch_1" }));
    expect(vendor.cancelled).toEqual(["sub_1"]);
  });

  it("paid months Stripe cannot give answer 500 and change nothing", async () => {
    paying({ paidThrough: month2 });
    vendor.invoiceListError = stripeErrors.connection();
    expect(await deliver(FULL)).toBe(500);
    expect([vendor.cancelled, storedUser(state).plan_status]).toEqual([[], "active"]);
  });

  it("a partial refund and a dispute on a charge Stripe cannot find change nothing; a vendor that cannot cancel for now answers 500", async () => {
    paying({ paidThrough: later });
    vendor.cancelError = stripeErrors.connection();
    const missing = charge("charge.dispute.created", { id: "dp_2", charge: "ch_missing" });
    expect([await deliver(charge("charge.refunded", { id: "ch_1", customer: "cus_u1", refunded: false })), await deliver(missing), await deliver(FULL)]).toEqual([200, 200, 500]);
    expect(storedUser(state)).toMatchObject({ paid_through: later.toISOString(), plan_status: "active", cancelled_at: null });
  });

  it("the owner is mailed a dispute and a refund no subscription is found for once a day; a failed card and a cancel are one digest line each; the test customer is none", async () => {
    paying({ paidThrough: later });
    vendorHolds(later, "past_due");
    const dispute = charge("charge.dispute.created", { id: "dp_1", charge: "ch_other", evidence_details: { due_by: later.getTime() / 1000 } });
    const unmatched = charge("charge.refunded", { id: "ch_2", customer: "cus_u1", payment_intent: null, refunded: true });
    for (const e of [dispute, dispute, unmatched, invoiceEvent({ type: "invoice.payment_failed" }), FULL]) await deliver(e);
    await onRefundOrDispute(dispute, "test");
    expect(sendCalls.map((mail) => mail.subject)).toEqual(["mail.ops.incident.subject.payment-dispute", "mail.ops.incident.subject.refund-by-hand"]);
    expect(JSON.stringify(sendCalls[0]!.blocks)).toContain("2026-09-26 12:00 UTC");
    expect(db.rows("ops_events").map((row) => [row.read, row.code])).toEqual([["card-failed", "cus_u1"], ["cancelled", "cus_u1"]]);
  });

  it("a name's year given back mails nobody and leaves the plan running", async () => {
    paying({ paidThrough: later });
    vendor.nameYears.add("pi_name");
    await deliver(refundOf("pi_name"));
    expect([sendCalls, vendor.cancelled, storedUser(state).plan_status]).toEqual([[], [], "active"]);
  });

  it("a full refund, a dispute and a cancel never free a founder place", async () => {
    const [rows, other, sent] = [[{ place: 1, takenAt: NOW }], [] as string[], [] as number[]];
    const store = { heldPlaces: async () => rows.map((r) => ({ ...r })), insert: async () => "failed" as const, heldBy: async () => null };
    setOfferStore(new Proxy(store, { get: (t, k) => (k in t ? t[k as keyof typeof t] : (other.push(String(k)), async () => undefined)) }));
    paying({ paidThrough: later });
    for (const e of [FULL, charge("charge.dispute.created", { id: "dp_1", charge: "ch_1" }), subscriptionEvent({ type: "customer.subscription.deleted", periodEnd: later, status: "canceled" })]) sent.push(await deliver(e));
    expect({ sent, rows, other, count: await placesTaken().finally(() => setOfferStore(null)) }).toEqual({ sent: [200, 200, 200], rows: [{ place: 1, takenAt: NOW }], other: [], count: { taken: 1, left: 19, of: 20 } });
  });
});
