// tests/account/billing/restart.test.ts — SPEC §3: an ended account starts again at the day's price, and only it.
//
// Money moves here (PROCESS rule 6): one restart applies once to the same account whatever order its webhook
// deliveries land in, and anything that is not that restart stays a second purchase, cancelled and told.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { claimsOnce, fakeDb } from "../../scan/run/harness";
import { sendCalls, sendMock } from "../send-mock";
import { setAccountStore, setBillingStore, setOfferStore, setStripe } from "../../stores";

applyEnvFixture();
vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { applyPaidRestart, onRefundOrDispute, onSubscriptionEvent, startAgain } = await import("@/lib/account/billing");
const { provisionFromPayment } = await import("@/lib/account/provisioning/provision");
const { env } = await import("@/lib/config/env");
const { memoryBillingStore, newMemoryBilling, account, site, storedUser, storedSite } = await import("./memory-store");
const { memoryAccountStore, newMemoryAccounts } = await import("../memory-store");
const { newStripeDouble, stripeDouble, stripeErrors, subscriptionDouble } = await import("../stripe-double");

const NOW = new Date("2026-12-20T12:00:00.000Z");
const DAY = 86_400_000;
const NEXT_MONTH = new Date(NOW.getTime() + 30 * DAY);
let billing = newMemoryBilling();
let accounts = newMemoryAccounts();
let vendor = newStripeDouble();
let placesTaken = 0;

/** A completed restart session for u1 on `customer`, paying for `subscription`. */
function paid(id: string, subscription: string, customer = "cus_u1"): void {
  vendor.sessions.set(id, { id, status: "complete", customer, subscription, livemode: true, created: NOW.getTime() / 1000, customer_details: { email: "u1@example.com" }, metadata: { originKind: "restart", userId: "u1" } });
  vendor.subscriptions.set(subscription, subscriptionDouble({ id: subscription, customer, periodEnd: NEXT_MONTH }));
}

const created = (subscription: string) => ({ id: `evt_${subscription}`, type: "customer.subscription.created", data: { object: vendor.subscriptions.get(subscription) } }) as never;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  db.reset();
  db.answer = claimsOnce();
  sendCalls.length = 0;
  placesTaken = 0;
  billing = newMemoryBilling();
  // Refunded ten days ago: ended, with the hosted countdown and both notices running.
  billing.users.push(account({ id: "u1", stripe_customer_id: "cus_u1", stripe_subscription_id: "sub_old", plan_status: "canceled", paid_through: new Date(NOW.getTime() - 10 * DAY).toISOString(), cancelled_at: new Date(NOW.getTime() - 10 * DAY).toISOString() }));
  billing.sites.push(site({ id: "s1", user_id: "u1", hosted_serving_ends_at: new Date(NOW.getTime() + 20 * DAY).toISOString(), hosting_end_notice_at: NOW.toISOString(), hosting_end_reminder_at: NOW.toISOString(), timezone: "Europe/Berlin" }));
  setBillingStore(memoryBillingStore(billing));
  accounts = newMemoryAccounts();
  setAccountStore(memoryAccountStore(accounts));
  setOfferStore({ heldPlaces: async () => [], insert: async () => ((placesTaken += 1), "taken"), heldBy: async () => null });
  vendor = newStripeDouble();
  setStripe(stripeDouble(vendor));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setBillingStore(null);
  setStripe(null);
  setOfferStore(null);
});

describe("a paid restart goes onto the ended account that opened it", () => {
  it("the same account runs again: new period, no cancel stamp, no countdown; nothing cancelled, mailed, placed or opened", async () => {
    paid("cs_restart", "sub_new");
    const before = storedSite(billing);
    expect(await provisionFromPayment("cs_restart")).toMatchObject({ userId: "u1", created: false, retry: false });
    expect(storedUser(billing)).toMatchObject({ stripe_subscription_id: "sub_new", paid_through: NEXT_MONTH.toISOString(), plan_status: "active", cancelled_at: null });
    expect(storedSite(billing)).toEqual({ ...before, hosted_serving_ends_at: null, hosting_end_notice_at: null, hosting_end_reminder_at: null });
    expect({ cancelled: vendor.cancelled, mails: sendCalls.length, places: placesTaken, accounts: accounts.users.length, charges: vendor.chargesCreated }).toEqual({ cancelled: [], mails: 0, places: 0, accounts: 0, charges: 0 });
  });

  it("in any delivery order, and replayed, one subscription stays live; a second restart paid meanwhile is cancelled and told", async () => {
    paid("cs_restart", "sub_new");
    await onSubscriptionEvent(created("sub_new"));
    await provisionFromPayment("cs_restart");
    await provisionFromPayment("cs_restart");
    // A second tab's Checkout, paid after the first applied: its event is not adopted and its session is a second purchase.
    paid("cs_twice", "sub_twice");
    await onSubscriptionEvent(created("sub_twice"));
    expect(await provisionFromPayment("cs_twice")).toMatchObject({ duplicate: "second_purchase" });
    expect({ held: storedUser(billing).stripe_subscription_id, cancelled: vendor.cancelled, mails: sendCalls.length }).toEqual({ held: "sub_new", cancelled: ["sub_twice"], mails: 2 });
  });

  it("a restart paid on a customer the account has since left still brings it back, on that customer", async () => {
    paid("cs_other", "sub_other", "cus_other");
    expect(await provisionFromPayment("cs_other")).toMatchObject({ userId: "u1", created: false, retry: false });
    expect({ held: storedUser(billing).stripe_subscription_id, customer: storedUser(billing).stripe_customer_id, cancelled: vendor.cancelled, mails: sendCalls.length, accounts: accounts.users.length }).toEqual({ held: "sub_other", customer: "cus_other", cancelled: [], mails: 0, accounts: 0 });
  });

  it("the old subscription's own event, read before the new one was applied, never puts the old one back", async () => {
    paid("cs_restart", "sub_new");
    vendor.subscriptions.set("sub_old", subscriptionDouble({ id: "sub_old", customer: "cus_u1", periodEnd: NOW, status: "canceled" }));
    const store = memoryBillingStore(billing);
    setBillingStore({ ...store, accountBySubscription: async (id) => { const read = await store.accountBySubscription(id); setBillingStore(store); await provisionFromPayment("cs_restart"); return read; } });
    await expect(onSubscriptionEvent(created("sub_old"))).rejects.toThrow();
    expect(storedUser(billing)).toMatchObject({ stripe_subscription_id: "sub_new", plan_status: "active", cancelled_at: null });
  });
});

describe("after a restart, only the live subscription's own charge ends it", () => {
  const refund = (intent: string) => onRefundOrDispute({ id: `evt_${intent}`, type: "charge.refunded", data: { object: { id: `ch_${intent}`, customer: "cus_u1", payment_intent: intent, refunded: true } } } as never);

  beforeEach(async () => {
    paid("cs_restart", "sub_new");
    await provisionFromPayment("cs_restart");
    paid("cs_twice", "sub_twice");
    await provisionFromPayment("cs_twice");
    for (const [intent, subscription] of [["pi_old", "sub_old"], ["pi_twice", "sub_twice"], ["pi_new", "sub_new"]] as const) vendor.paidFor.set(intent, subscription);
  });

  it("refunding the old subscription's charge, the cancelled duplicate's, or one Stripe names no subscription for leaves sub_new running", async () => {
    for (const intent of ["pi_old", "pi_twice", "pi_unknown"]) expect(await refund(intent)).toEqual({ ended: false });
    vendor.invoicePaymentsError = stripeErrors.connection();
    await expect(refund("pi_new")).rejects.toThrow();
    // The second payment told the customer and the owner, and the refund without a subscription the owner.
    expect({ user: storedUser(billing), cancelled: vendor.cancelled, mails: sendCalls.length }).toEqual({ user: expect.objectContaining({ stripe_subscription_id: "sub_new", plan_status: "active", cancelled_at: null, paid_through: NEXT_MONTH.toISOString() }), cancelled: ["sub_twice"], mails: 3 });
  });

  it("refunding sub_new's own charge still ends it at once", async () => {
    expect(await refund("pi_new")).toEqual({ ended: true });
    expect({ cancelled: vendor.cancelled, status: storedUser(billing).plan_status }).toEqual({ cancelled: ["sub_twice", "sub_new"], status: "canceled" });
  });
});

describe("Start Again opens one Checkout on the account's customer at the day's price", () => {
  const back = () => new URL("/app/settings/account", env.NEXT_PUBLIC_APP_URL).toString();
  beforeEach(() => void vendor.subscriptions.set("sub_old", subscriptionDouble({ id: "sub_old", customer: "cus_u1", periodEnd: NOW, status: "canceled" })));

  it.each([
    ["launch", NOW, [{ coupon: "launch-offer" }]],
    ["standing", new Date("2027-01-16T00:00:00.000Z"), undefined],
  ] as const)("in the %s phase", async (_, at, discounts) => {
    vi.setSystemTime(at);
    expect((await startAgain("u1", back())).kind).toBe("checkout");
    expect(vendor.created).toEqual([expect.objectContaining({ customer: "cus_u1", line_items: [{ price: env.STRIPE_LIST_PRICE_ID, quantity: 1 }], metadata: { originKind: "restart", userId: "u1" }, success_url: `${back()}?restarted=1`, cancel_url: back() })]);
    expect((vendor.created[0] as { discounts?: unknown }).discounts).toEqual(discounts);
  });

  it("brings both lines back where the ended subscription had the site, and sells nothing while Stripe cannot say", async () => {
    vendor.subscriptions.set("sub_old", { ...subscriptionDouble({ id: "sub_old", customer: "cus_u1", periodEnd: NOW, status: "canceled" }), items: { data: [{ price: { product: { metadata: { line: "site" } } } }, { price: { product: { metadata: {} } } }] } });
    expect((await startAgain("u1", back())).kind).toBe("checkout");
    expect(vendor.created).toEqual([expect.objectContaining({ line_items: [{ price: env.STRIPE_LIST_PRICE_ID, quantity: 1 }, expect.objectContaining({ price_data: expect.objectContaining({ unit_amount: 2900 }) })] })]);
    vendor.subscriptionRetrieveError = stripeErrors.refused();
    expect(await startAgain("u1", back())).toEqual({ kind: "failed" });
    expect(vendor.created).toHaveLength(1);
  });

  it("back on Settings after paying, the paid restart is applied on the account's own customer, and only there", async () => {
    paid("cs_other", "sub_other", "cus_other");
    await applyPaidRestart("u1");
    expect(storedUser(billing).stripe_subscription_id).toBe("sub_old");
    paid("cs_restart", "sub_new");
    await applyPaidRestart("u1");
    expect({ held: storedUser(billing).stripe_subscription_id, sessions: vendor.created.length, cancelled: vendor.cancelled, mails: sendCalls.length }).toEqual({ held: "sub_new", sessions: 0, cancelled: [], mails: 0 });
  });

  it("a restart already paid is applied, not sold again; an account not ended opens none", async () => {
    paid("cs_restart", "sub_new");
    expect(await startAgain("u1", back())).toEqual({ kind: "applied" });
    expect(await startAgain("u1", back())).toEqual({ kind: "not_ended" });
    expect({ sessions: vendor.created.length, held: storedUser(billing).stripe_subscription_id }).toEqual({ sessions: 0, held: "sub_new" });
  });
});
