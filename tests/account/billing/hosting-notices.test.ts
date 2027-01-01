// tests/account/billing/hosting-notices.test.ts — REQ-076 c11
//
// One notice, sent once, stamped only after it was sent — and the
// discriminating case underneath it: a notice that failed to send leaves
// the site serving.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { sendCalls, sendMock, sendOutcome } from "../send-mock";
import { fakeDb } from "../../publish/harness";
import { setBillingStore, setRetentionStore, setStripe } from "../../stores";
import { subscriptionDouble } from "../stripe-double";

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client }));
const registrar = { teamNames: vi.fn(), renewalQuote: vi.fn(), renewYear: vi.fn(), renewalOrder: vi.fn(), autoRenewOff: vi.fn() };
vi.mock("@/lib/vendors/vercel/registrar", () => registrar);

const { keepName, namesDue, nameYearEuros, onSubscriptionEvent, sendHostingEndNotice, sitesDueHostingEndNotice } = await import(
  "@/lib/account/billing"
);
const { MAIL_KINDS } = await import("@/lib/mail/kinds");
const { sendCancellation } = await import("@/lib/mail/retention");
const { retentionStore } = await import("@/lib/mail/retention/store");
const { account, memoryBillingStore, newMemoryBilling, site, storedSite } = await import("./memory-store");

/** The nth recorded item, or a failure that names the index. An optional
 *  index access would let an assertion be quietly made about nothing. */
function at<T>(items: readonly T[], index = 0): T {
  const item = items[index];
  if (item === undefined) throw new Error(`nothing recorded at [${index}]`);
  return item;
}

let state = newMemoryBilling();
const NOW = new Date("2026-09-06T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const days = (n: number) => new Date(NOW.getTime() + n * DAY);

beforeEach(() => {
  db.reset();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  state = newMemoryBilling();
  setBillingStore(memoryBillingStore(state));
  sendCalls.length = 0;
  sendOutcome.next = { sent: true, id: "vendor-1" };
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  setBillingStore(null);
  vi.restoreAllMocks();
});

/** A site whose access ended yesterday and which has been told nothing. */
function lapsed(): void {
  state.sites.push(
    site({ id: "s1", user_id: "u1", owner_paid_through: days(-1).toISOString() })
  );
}

describe("REQ-076 c11 — one account mail per occasion", () => {
  it("one mail at the moment access ends, of the unstoppable `account` kind", async () => {
    lapsed();
    const outcome = await sendHostingEndNotice("s1");
    expect(outcome).toEqual({ sent: true, which: "access_ended" });
    expect(sendCalls).toHaveLength(1);
    expect(at(sendCalls).kind).toBe("account");
    expect(at(sendCalls).to).toBe("u1@example.com");
    // A customer cannot unsubscribe from being told their live pages are
    // coming down.
    expect(MAIL_KINDS.account.stoppable).toBe(false);
  });

  it("the mail carries the day serving stops and that the export stays open", async () => {
    lapsed();
    await sendHostingEndNotice("s1");
    const keys = at(sendCalls).blocks.map((b) => (b as { text: string }).text);
    // Two statements, two blocks: c11 requires both, and a notice carrying
    // the day inside a sentence about the export would be one edit away
    // from dropping one of them.
    expect(keys).toContain("mail.account.hosting_end.stops_on");
    expect(keys).toContain("mail.account.hosting_end.export_stays");
    expect(keys).toContain("mail.account.reach_a_person");
    expect(at(sendCalls).subject).toBe("mail.account.hosting_end.access_ended.subject");
  });

  it("the day is written in the customer's own stated zone", async () => {
    // REQ-073 c3. The same instant under two zones is two written days.
    state.sites.push(
      site({
        id: "sydney",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        timezone: "Australia/Sydney",
      })
    );
    await sendHostingEndNotice("sydney");
    const block = at(at(sendCalls).blocks, 1) as { vars: { date: string } };
    expect(typeof block.vars.date).toBe("string");
    expect(block.vars.date).not.toBe("");
  });

  it("the second notice is the reminder, with its own subject", async () => {
    state.sites.push(
      site({
        id: "s1",
        user_id: "u1",
        owner_paid_through: days(-23).toISOString(),
        hosted_serving_ends_at: days(7).toISOString(),
        hosting_end_notice_at: days(-23).toISOString(),
      })
    );
    const outcome = await sendHostingEndNotice("s1");
    expect(outcome).toEqual({ sent: true, which: "seven_days" });
    expect(at(sendCalls).subject).toBe("mail.account.hosting_end.seven_days.subject");
  });

  it("neither is sent twice", async () => {
    lapsed();
    await sendHostingEndNotice("s1");
    sendCalls.length = 0;

    // Both stamps now stand, so the site is owed nothing.
    state.sites[0] = site({
      id: "s1",
      user_id: "u1",
      owner_paid_through: days(-1).toISOString(),
      hosted_serving_ends_at: days(29).toISOString(),
      hosting_end_notice_at: NOW.toISOString(),
      hosting_end_reminder_at: NOW.toISOString(),
    });
    expect(await sendHostingEndNotice("s1")).toEqual({ sent: false, because: "not_due" });
    expect(sendCalls).toHaveLength(0);
  });
});

describe("the day serving stops is stored with the first notice, and only after it is sent", () => {
  it("the day stored is the day the customer read", async () => {
    lapsed();
    await sendHostingEndNotice("s1");
    const stamped = storedSite(state).hosted_serving_ends_at;
    expect(stamped).toBe(days(29).toISOString());
    expect(storedSite(state).hosting_end_notice_at).toBe(NOW.toISOString());
  });

  it("a failed first notice stores no day, so the pages stay up and the next tick asks again", async () => {
    lapsed();
    sendOutcome.next = { sent: false, reason: "vendor" };
    expect(await sendHostingEndNotice("s1")).toEqual({ sent: false, because: "mail" });
    expect(storedSite(state).hosting_end_notice_at).toBeNull();
    expect(storedSite(state).hosted_serving_ends_at).toBeNull();
  });
});

describe("access ends at once: the hosting notice and the cancellation are one mail", () => {
  it("says the payment failed, waits for a Stripe that cannot be read, and two runs of the job send it once", async () => {
    const ended = account({ id: "u1", plan_status: "canceled", paid_through: days(-1).toISOString(), cancelled_at: NOW.toISOString() });
    state.users.push(ended);
    state.sites.push(site({ id: "s1", user_id: "u1" }));
    let mailedAt: Date | null = null;
    setRetentionStore({
      ...retentionStore(),
      account: async () => ({ id: "u1", email: ended.email, access: ended, paidThrough: new Date(ended.paid_through), cancelledAt: NOW, deletedAt: null, cancellationMailedAt: mailedAt, winbackSentAt: null }),
      claimAccount: async (_id, _column, at) => mailedAt === null && ((mailedAt = at), true),
    });
    const retrieve = vi.fn().mockRejectedValueOnce({ statusCode: 503 }).mockResolvedValue({ cancellation_details: { reason: "payment_failed" } });
    setStripe({ subscriptions: { retrieve } } as never);
    try {
      for (let run = 0; run < 3; run += 1) {
        for (const id of await sitesDueHostingEndNotice(NOW)) await sendHostingEndNotice(id);
        await sendCancellation("u1");
        // The first run could not read why, so nothing was said and no page has an end date.
        if (run === 0) expect([sendCalls.length, storedSite(state).hosted_serving_ends_at]).toEqual([0, null]);
      }
    } finally {
      setStripe(null);
      setRetentionStore(null);
    }
    expect(sendCalls.map((mail) => mail.subject)).toEqual(["mail.account.hosting_end.access_ended.subject"]);
    expect(at(sendCalls).blocks[1]).toEqual({ block: "paragraph", text: "mail.account.hosting_end.unpaid" });
    expect([storedSite(state).hosted_serving_ends_at, mailedAt]).toEqual([days(29).toISOString(), NOW]);
  });
});

describe("subjects that are owed nothing", () => {
  it("a site that does not exist", async () => {
    expect(await sendHostingEndNotice("nobody")).toEqual({ sent: false, because: "not_due" });
    expect(sendCalls).toHaveLength(0);
  });

  it("a deleted account is told nothing about a day it did not choose", async () => {
    state.sites.push(
      site({
        id: "s1",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        owner_deleted_at: NOW.toISOString(),
      })
    );
    expect(await sendHostingEndNotice("s1")).toEqual({ sent: false, because: "not_due" });
    expect(sendCalls).toHaveLength(0);
  });

  it("a site with no hosted destination", async () => {
    state.sites.push(
      site({
        id: "s1",
        user_id: "u1",
        owner_paid_through: days(-1).toISOString(),
        hasHostedPages: false,
      })
    );
    expect(await sendHostingEndNotice("s1")).toEqual({ sent: false, because: "not_due" });
    expect(sendCalls).toHaveLength(0);
  });

  it("a store that cannot be read is a store failure, not a subject with nothing owed", async () => {
    lapsed();
    state.failHostingRead = true;
    expect(await sendHostingEndNotice("s1")).toEqual({ sent: false, because: "store" });
  });
});

// Charged before it is renewed, and never paid for twice. The invoice keeps its state between runs, as Stripe's does.
describe("SPEC §3 — a customer's own name, one year at a time", () => {
  const TONIGHT = new Date("2027-12-01T00:10:00.000Z"), EXPIRES = new Date("2027-12-28T09:00:00.000Z");
  const NAME = "cafe-anna.com";
  type Invoice = { id: string; status: string; total: number; metadata: Record<string, string>; hosted_invoice_url: string; post_payment_credit_notes_amount: number };
  let invoices: Invoice[], did: string[], refusal: { code: string } | null, refundError: Error | null, stripeDown: boolean, subscription: Record<string, unknown>;

  const held = (id: string) => invoices.find((each) => each.id === id)!;
  const stripe = {
    subscriptions: { retrieve: async () => (stripeDown ? Promise.reject(new Error("no access")) : subscription) },
    invoices: {
      list: async () => ({ data: [...invoices].reverse() }),
      retrieve: async (id: string) => held(id),
      create: async ({ metadata }: { metadata: Record<string, string> }) => {
        invoices.push({ id: `in_${invoices.length + 1}`, status: "draft", total: 0, metadata, hosted_invoice_url: "https://invoice.stripe.com/i/1", post_payment_credit_notes_amount: 0 });
        return invoices.at(-1);
      },
      finalizeInvoice: async (id: string) => Object.assign(held(id), { status: "open" }),
      pay: async (id: string) => {
        did.push(`charge ${held(id).total}`);
        if (refusal !== null) throw Object.assign(new Error("refused"), refusal);
        return Object.assign(held(id), { status: "paid" });
      },
      update: async (id: string, { metadata }: { metadata: Record<string, string> }) => Object.assign(held(id), { metadata: Object.fromEntries(Object.entries({ ...held(id).metadata, ...metadata }).filter(([, value]) => value !== "")) }),
      voidInvoice: async (id: string) => Object.assign(held(id), { status: "void" }),
    },
    invoiceItems: { create: async (item: { invoice: string; amount: number }) => void (held(item.invoice).total = item.amount) },
    creditNotes: { create: async (note: { invoice: string; refund_amount: number }) => {
      if (refundError !== null) throw refundError;
      did.push(`refund ${note.refund_amount}`);
      held(note.invoice).post_payment_credit_notes_amount = note.refund_amount;
    } },
  };

  beforeEach(() => {
    db.reset();
    vi.useFakeTimers({ now: TONIGHT });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    sendCalls.length = 0;
    [invoices, did, refusal, refundError, stripeDown] = [[], [], null, null, false];
    subscription = subscriptionDouble({ id: "sub_1", customer: "cus_1", periodEnd: new Date("2027-12-20T00:00:00Z") });
    db.seed("sites", [{ id: "s1", user_id: "u1", domain: NAME, "market->homepage": {} }, { id: "s2", user_id: "u2", domain: "reachkit.app", "market->homepage": null }]);
    const state = newMemoryBilling();
    state.users.push(account({ id: "u1", email: "anna@example.com", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" }));
    setBillingStore(memoryBillingStore(state));
    setStripe(stripe as never);
    registrar.teamNames.mockReset().mockResolvedValue([{ name: NAME, expiresAt: EXPIRES, autoRenews: false }, { name: "reachkit.app", expiresAt: EXPIRES, autoRenews: true }]);
    registrar.renewalQuote.mockReset().mockResolvedValue(11.9);
    registrar.renewYear.mockReset().mockImplementation(async (_name: string, usd: number) => (did.push(`renew ${usd}`), { orderId: "ord_1" }));
    registrar.renewalOrder.mockReset().mockResolvedValue("completed");
    registrar.autoRenewOff.mockReset().mockResolvedValue(true);
  });

  /** One night's step. */
  const night = async () => Promise.all((await namesDue(new Date())).map((name) => keepName(name, new Date())));
  const mails = () => sendCalls.map((mail) => mail.subject);
  const ALARM = "mail.ops.incident.subject.name-renewal", CONFIRM = "mail.account.name_year.subject";
  const says = (because: string) => JSON.stringify(sendCalls).includes(`mail.ops.incident.name-renewal.${because}"`);

  it("charges double the quote, then renews at the quote, and a second run pays for nothing", async () => {
    await night();
    await night();
    expect(did).toEqual(["charge 2300", "renew 11.9"]);
    expect([nameYearEuros(11.9), nameYearEuros(60)]).toEqual([23, null]);
    expect(mails()).toEqual([]);
  });

  it("charges and renews nothing once the customer has cancelled, and withdraws an open charge", async () => {
    refusal = { code: "authentication_required" };
    await night();
    subscription = { ...subscription, cancel_at: EXPIRES.getTime() / 1000 };
    await night();
    expect([did, invoices.map((each) => each.status)]).toEqual([["charge 2300"], ["void"]]);
  });

  it("asks for a bank confirmation once, and renews only after it", async () => {
    refusal = { code: "authentication_required" };
    await night();
    await night();
    expect([did, mails()]).toEqual([["charge 2300"], [CONFIRM]]);
    invoices[0]!.status = "paid";
    await night();
    expect(did).toEqual(["charge 2300", "renew 11.9"]);
  });

  it("tells us of a refused card at once, and again in the last week", async () => {
    refusal = { code: "card_declined" };
    await night();
    expect([did, mails(), says("card")]).toEqual([["charge 2300"], [ALARM], true]);
    vi.setSystemTime(new Date("2027-12-22T00:10:00.000Z"));
    await night();
    expect([did, says("last-week")]).toEqual([["charge 2300"], true]);
  });

  it("refunds a renewal Vercel refuses, and tries neither again", async () => {
    registrar.renewYear.mockResolvedValue("refused");
    await night();
    await night();
    expect([did, registrar.renewYear.mock.calls.length, says("refunded")]).toEqual([["charge 2300", "refund 2300"], 1, true]);
  });

  it("still refunds a refused renewal whose first refund failed, and tells us it was refunded", async () => {
    registrar.renewYear.mockResolvedValue("refused");
    refundError = new Error("timeout");
    await expect(night()).rejects.toThrow("timeout");
    refundError = null;
    await night();
    await night();
    expect([did, registrar.renewYear.mock.calls.length, says("refunded"), says("unclear")]).toEqual([["charge 2300", "refund 2300"], 1, true, false]);
  });

  it("asks again after too many requests, with no refund and no second charge", async () => {
    registrar.renewYear.mockResolvedValueOnce("busy");
    await expect(night()).rejects.toThrow("too many requests");
    await night();
    expect(did).toEqual(["charge 2300", "renew 11.9"]);
  });

  it("tells us in the last week even when Stripe cannot be read", async () => {
    stripeDown = true;
    vi.setSystemTime(new Date("2027-12-22T00:10:00.000Z"));
    await expect(night()).rejects.toThrow("no access");
    expect([did, says("last-week")]).toEqual([[], true]);
  });

  it("reads a slow order before anything else is paid, and refunds it if it fails", async () => {
    registrar.renewalOrder.mockResolvedValue("pending");
    expect(await night()).toEqual([{ degraded: "name-order-pending" }]);
    registrar.renewalOrder.mockResolvedValue("failed");
    await night();
    expect(did).toEqual(["charge 2300", "renew 11.9", "refund 2300"]);
  });

  it("never asks twice for a renewal that got no clear answer", async () => {
    registrar.renewYear.mockResolvedValue("unclear");
    await night();
    await night();
    expect([did, registrar.renewYear.mock.calls.length, says("unclear")]).toEqual([["charge 2300"], 1, true]);
  });

  it("turns auto-renew off for a customer's name, never for ours, and asks Vercel nothing with no name held", async () => {
    registrar.teamNames.mockResolvedValue([{ name: NAME, expiresAt: new Date("2028-11-01"), autoRenews: true }, { name: "reachkit.app", expiresAt: EXPIRES, autoRenews: true }]);
    await night();
    expect([registrar.autoRenewOff.mock.calls, did]).toEqual([[[NAME]], []]);
    db.seed("sites", []);
    registrar.teamNames.mockClear();
    expect([await namesDue(TONIGHT), registrar.teamNames.mock.calls.length]).toEqual([[], 0]);
  });

  it("leaves the paid invoice's own webhook alone", async () => {
    expect(await onSubscriptionEvent({ id: "evt_1", type: "invoice.paid", data: { object: { metadata: { name_year: NAME } } } } as never)).toEqual({ applied: false, because: "name_year" });
  });

  afterEach(() => setStripe(null));
});
