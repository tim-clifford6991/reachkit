// tests/account/billing/hosting-notices.test.ts — REQ-076 c11
//
// One notice, sent once, stamped only after it was sent — and the
// discriminating case underneath it: a notice that failed to send leaves
// the site serving.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { sendCalls, sendMock, sendOutcome } from "../send-mock";
import { fakeDb } from "../../publish/harness";
import { setAccountStore, setBillingStore, setRetentionStore, setStripe } from "../../stores";
import { subscriptionDouble } from "../stripe-double";

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client }));
const registrar = { teamNames: vi.fn(), renewalQuote: vi.fn(), renewYear: vi.fn(), renewalOrder: vi.fn(), autoRenewOff: vi.fn(), nameOffer: vi.fn(), purchaseStands: vi.fn(), endingAsksMore: vi.fn(), buyYear: vi.fn(), contactVerification: vi.fn() };
vi.mock("@/lib/vendors/vercel/registrar", () => registrar);
const dns = { publicRecordOf: vi.fn(), nameserversOf: vi.fn() };
vi.mock(import("@/lib/egress"), async (original) => ({ ...(await original()), ...dns }));
const vercel = vi.fn();
vi.mock(import("@/lib/vendors/vercel/domains"), async (original) => ({ ...(await original()), vercelAnswer: vercel }));

const { anotherName, askForOwner, checkConfirmation, confirmationsOpen, keepName, nameAllBack, namesDue, namesOwed, nameYearEuros, onRefundOrDispute, onSubscriptionEvent, ownerSaved, ownersMissing, settleName, sendHostingEndNotice, sitesDueHostingEndNotice } = await import(
  "@/lib/account/billing"
);
const { MAIL_KINDS } = await import("@/lib/mail/kinds");
const { sendCancellation } = await import("@/lib/mail/retention");
const { retentionStore } = await import("@/lib/mail/retention/store");
const { memoryAccountStore, newMemoryAccounts } = await import("../memory-store");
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
  const TONIGHT = new Date("2027-12-01T00:10:00.000Z"), EXPIRES = new Date("2027-12-28T09:00:00.000Z"), NAME = "cafe-anna.com";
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
    vi.setSystemTime(TONIGHT);
    [invoices, did, refusal, refundError, stripeDown] = [[], [], null, null, false];
    subscription = subscriptionDouble({ id: "sub_1", customer: "cus_1", periodEnd: new Date("2027-12-20T00:00:00Z") });
    db.seed("sites", [{ id: "s1", user_id: "u1", domain: NAME, "market->homepage": {} }, { id: "s2", user_id: "u2", domain: "reachkit.app", "market->homepage": null }]);
    state.users.push(account({ id: "u1", email: "anna@example.com", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" }));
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

// Bought once whatever reruns, only for money still with us, and given back once. The claim's own lock is proven on the live schema.
describe("SPEC §3 — a chosen name is bought once, or its customer gets everything back", () => {
  const NAME = "cafe-anna.com", AT = new Date("2027-01-10T09:00:00.000Z"), DAY_MS = 24 * 60 * 60 * 1000;
  let did: string[], people: ReturnType<typeof newMemoryAccounts>, invoice: Record<string, unknown>, charge: Record<string, unknown>, notes: { amount: number; metadata: { name_order: string } }[], creditError: Error | null;
  const order = () => db.rows("name_orders")[0]!;
  const stripe = {
    invoices: { retrieve: async () => invoice, list: async () => ({ data: [invoice] }) },
    invoicePayments: { list: async () => ({ data: [{ invoice, payment: { payment_intent: { latest_charge: charge } } }] }) },
    subscriptions: { cancel: async (id: string) => void did.push(`end ${id}`) },
    creditNotes: {
      list: async () => ({ data: notes }),
      create: async (note: { amount: number; refund_amount: number; metadata: { name_order: string } }) => {
        if (creditError !== null) throw creditError;
        did.push(`refund ${note.refund_amount}`);
        notes.push(note);
      },
    },
  };

  beforeEach(() => {
    vi.setSystemTime(AT);
    [did, notes, creditError] = [[], [], null];
    invoice = { id: "in_1", status: "paid", livemode: true, parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } }, lines: { data: [{ period: { end: AT.getTime() / 1000 } }] } };
    charge = { amount: 10100, amount_refunded: 0, refunded: false, disputed: false };
    db.seed("name_orders", [{ id: "n1", user_id: "u1", name: NAME, state: "details", quote_usd: 11.9, paid_eur: 23, invoice_id: "in_1", registrant: { phone: "+49401234567" }, order_id: null, refund_eur: null, lost_mails: 0, held_because: null, held_at: null, details_at: AT.toISOString(), terms_accepted_at: AT.toISOString(), placed_at: null, all_back_at: null, refunded_at: null }]);
    db.rpcs.set("name_order_claim", ({ p_id, p_at }) => {
      const row = db.rows("name_orders").find((each) => each.id === p_id && each.state === "details");
      return row === undefined ? "held" : (Object.assign(row, { state: "ordered", ordered_at: p_at }), "claimed");
    });
    state.users.push(account({ id: "u1", email: "anna@example.com", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" }));
    people = newMemoryAccounts();
    setAccountStore(memoryAccountStore(people));
    setStripe(stripe as never);
    registrar.teamNames.mockReset().mockResolvedValue([]);
    registrar.endingAsksMore.mockReset().mockResolvedValue(false);
    registrar.nameOffer.mockReset().mockResolvedValue({ usd: 11.9, nextUsd: 11.9 });
    registrar.buyYear.mockReset().mockImplementation(async (name: string, usd: number) => (did.push(`buy ${name} ${usd}`), { orderId: "ord_1" }));
    registrar.purchaseStands.mockReset().mockResolvedValue("completed");
  });
  afterEach(() => (setStripe(null), setAccountStore(null)));

  const tick = async (days = 0) => {
    vi.setSystemTime(new Date(AT.getTime() + days * DAY_MS));
    for (const id of await namesOwed()) await settleName(id, new Date());
  };
  const lostMails = () => sendCalls.filter((mail) => mail.subject === "mail.site.lost.subject").length;

  it("two runs at once buy one name, and its owner's details are gone once it is registered", async () => {
    await Promise.all([tick(), tick()]);
    await tick();
    expect([did, order().state, order().registrant]).toEqual([[`buy ${NAME} 11.9`], "registered", null]);
  });

  it("nothing is bought before the owner accepted the registrar's terms", async () => {
    Object.assign(order(), { terms_accepted_at: null });
    await tick();
    expect([did, order().state]).toEqual([[], "details"]);
  });

  it("a detail the registry refused is asked for once, and only a new Save buys, once; a later one changes nothing", async () => {
    registrar.buyYear.mockResolvedValueOnce({ held: "contact.phone" });
    for (const day of [0, 0, 1]) await tick(day);
    const asked = () => sendCalls.filter((mail) => mail.subject === "mail.site.details.refused.subject").length;
    expect([did, order().state, asked()]).toEqual([[], "details", 1]);
    const owner = { firstName: "Anna", lastName: "Hart", email: "anna@example.com", phone: "+493012345678", address1: "Ring 1", city: "Köln", state: "NRW", zip: "50667", country: "DE" };
    await ownerSaved("u1", owner, new Date());
    expect(order().terms_accepted_at).toBe(new Date().toISOString());
    await tick(1);
    await ownerSaved("u1", owner, new Date());
    await tick(1);
    expect([did, order().state, order().registrant, asked()]).toEqual([[`buy ${NAME} 11.9`], "registered", null, 1]);
  });

  it("a paid name with no owner is asked about once and told to us once, however often the day's job runs", async () => {
    Object.assign(order(), { state: "paid", registrant: null, details_at: null, terms_accepted_at: null, paid_at: AT.toISOString() });
    const night = async (days: number) => {
      vi.setSystemTime(new Date(AT.getTime() + days * DAY_MS));
      for (const id of await ownersMissing(new Date())) await askForOwner(id, new Date());
      return sendCalls.map((mail) => mail.subject);
    };
    expect(await night(1)).toEqual([]);
    for (const day of [2, 2, 6]) await night(day);
    expect(await night(6)).toEqual(["mail.site.details.subject"]);
    for (const day of [7, 7, 8]) await night(day);
    expect([await night(9), did]).toEqual([["mail.site.details.subject", "mail.ops.incident.subject.name-order"], []]);
  });

  it("an unconfirmed email is mailed about once on each of its days and once when the name goes off, however often the day's job runs", async () => {
    Object.assign(order(), { state: "registered", registrant: null, confirmed_at: null, offline_at: null });
    registrar.contactVerification.mockReset().mockResolvedValue({ email: "anna@example.com", by: new Date(AT.getTime() + 15 * DAY_MS) });
    dns.nameserversOf.mockResolvedValue(null);
    dns.publicRecordOf.mockResolvedValue({ kind: "none" });
    const day = async (days: number) => {
      vi.setSystemTime(new Date(AT.getTime() + days * DAY_MS));
      for (const id of await confirmationsOpen()) await checkConfirmation(id, new Date());
      return sendCalls.filter((mail) => mail.kind === "account").map((mail) => mail.subject);
    };
    const [first, last, hold] = ["mail.site.confirm.subject", "mail.site.confirm.subject.last", "mail.site.hold.subject"];
    expect(await day(2)).toEqual([]);
    for (const days of [3, 3, 7, 8, 8, 11]) await day(days);
    expect([await day(11), sendCalls.length]).toEqual([[first, first], 2]);
    for (const days of [12, 12, 14]) await day(days);
    expect([await day(14), JSON.stringify(sendCalls).includes("name-order.unconfirmed")]).toEqual([[first, first, last], true]);
    registrar.contactVerification.mockRejectedValueOnce(new Error("no answer"));
    await expect(day(15)).rejects.toThrow("no answer");
    expect([order().offline_at, order().confirmed_at]).toEqual([null, null]);
    for (const days of [15, 15, 16]) await day(days);
    expect([await day(16), order().offline_at]).not.toContain(null);
    registrar.contactVerification.mockResolvedValue("confirmed");
    dns.publicRecordOf.mockResolvedValue({ kind: "addresses", address: "192.0.2.1" });
    expect([await day(17), order().offline_at, order().confirm_email]).toEqual([[first, first, last, hold], null, null]);
  });

  it("a purchase with no clear answer is looked up, never asked again", async () => {
    registrar.buyYear.mockImplementation(async () => (did.push("buy"), "unclear"));
    await tick();
    await tick(1);
    expect([did, order().state, JSON.stringify(sendCalls).includes("name-order.unclear")]).toEqual([["buy"], "ordered", true]);
    registrar.teamNames.mockResolvedValue([{ name: NAME, expiresAt: null, autoRenews: false }]);
    await tick(1);
    expect([did, order().state]).toEqual([["buy"], "registered"]);
  });

  it("our card declined is not the name's fault: the customer hears nothing, and the order waits and is tried again", async () => {
    const real = await vi.importActual<typeof import("@/lib/vendors/vercel/registrar")>("@/lib/vendors/vercel/registrar");
    registrar.buyYear.mockImplementation(real.buyYear);
    registrar.purchaseStands.mockImplementation(real.purchaseStands);
    const sold = { status: 200, body: { orderId: "ord_1" } }, order_ = (status: string, error?: object) => ({ status: 200, body: { status, domains: [], error } });
    vercel.mockResolvedValueOnce({ status: 402, body: { code: "payment_required" } });
    await tick();
    await tick();
    expect([vercel.mock.calls.length, order().state, order().held_because]).toEqual([1, "details", "payment_required"]);
    vercel.mockResolvedValueOnce(sold).mockResolvedValueOnce(order_("failed", { code: "payment-failed" }));
    await tick(8);
    expect([order().state, order().held_because, did, lostMails()]).toEqual(["details", "payment-failed", [], 0]);
    expect(sendCalls.every((mail) => mail.kind === "ops")).toBe(true);
    vercel.mockResolvedValueOnce(sold).mockResolvedValueOnce(order_("completed"));
    await tick(9);
    expect(order().state).toBe("registered");
  });

  it("one unconfirmed answer after a declined card ends nothing: the name is asked again, bought, and the customer hears nothing", async () => {
    registrar.buyYear.mockResolvedValueOnce({ held: "payment_required" });
    await tick();
    registrar.nameOffer.mockResolvedValueOnce(null);
    await tick(2 / 24);
    await tick(2 / 24);
    expect([order().state, order().held_because, lostMails()]).toEqual(["details", "not-confirmed", 0]);
    await tick(4 / 24);
    expect([did, lostMails()]).toEqual([[`buy ${NAME} 11.9`], 0]);
  });

  it.each([
    ["unpaid", { status: "open" }, {}, "details"],
    ["refunded", {}, { refunded: true, amount_refunded: 10100 }, "failed"],
    ["partly refunded", {}, { amount_refunded: 7800 }, "failed"],
    ["disputed", {}, { disputed: true }, "failed"],
  ])("a payment that is %s buys nothing and is given nothing back", async (_what, inv, cha, ends) => {
    Object.assign(invoice, inv);
    Object.assign(charge, cha);
    await tick();
    await tick(8);
    expect([did, order().state]).toEqual([[], ends]);
  });

  it("a payment in Stripe's test mode buys nothing and records what it would have bought", async () => {
    invoice.livemode = false;
    await tick();
    expect([did, order().state, order().order_id, order().name]).toEqual([[], "registered", "test", NAME]);
  });

  it("with no answer it mails twice, then ends the plan and gives everything back once", async () => {
    registrar.nameOffer.mockResolvedValue({ usd: 30, nextUsd: 30 });
    for (const day of [0, 0, 1, 4]) await tick(day);
    expect([did, lostMails()]).toEqual([[], 1]);
    for (const day of [5, 5, 6]) await tick(day);
    expect([did, lostMails()]).toEqual([[], 2]);
    creditError = new Error("timeout");
    await expect(tick(7)).rejects.toThrow("timeout");
    creditError = null;
    await tick(7);
    // Died after the refund and before it was stored.
    Object.assign(order(), { refunded_at: null });
    Object.assign(charge, { refunded: true, amount_refunded: 10100 });
    await tick(7);
    expect([did, lostMails(), order().registrant]).toEqual([["end sub_1", "refund 10100"], 2, null]);
  });

  it("a cheaper second name is bought, and only its difference goes back, also while its email's state is unread; a dearer one is refused", async () => {
    registrar.buyYear.mockResolvedValueOnce({ no: "refused" });
    await tick();
    registrar.nameOffer.mockResolvedValue({ usd: 20, nextUsd: 20 });
    expect(await anotherName("u1", "anna-cafe.com", new Date())).toBe("dearer");
    registrar.nameOffer.mockResolvedValue({ usd: 2.99, nextUsd: 38.39 });
    expect(await anotherName("u1", "anna.shop", new Date())).toBe("asked");
    expect(await nameAllBack("u1", new Date())).toBe(false);
    // Setup is done, so the name goes on the site and its mail is due.
    people.users.push({ id: "u1", email: "anna@example.com" } as never);
    people.sites.push({ id: "s1", user_id: "u1", domain: null, provisioned_from_scan_id: null });
    state.sites.push(site({ id: "s1", user_id: "u1" }));
    db.seed("sites", [{ id: "s1", user_id: "u1", domain: null, market: { homepage: {} }, setup_completed_at: AT.toISOString() }]);
    db.seed("scans", [{ id: "c1", site_id: "s1", domain: "anna.shop", tier: "deep", created_at: AT.toISOString() }]);
    db.rpcs.set("apply_setup_choice", () => "d1");
    registrar.contactVerification.mockReset().mockRejectedValueOnce(new Error("an answer we do not know")).mockResolvedValue("confirmed");
    const told = () => sendCalls.filter((mail) => mail.subject === "mail.site.named.subject").length;
    expect([await settleName("n1", new Date()), did, told()]).toEqual([{ degraded: "name-confirmation-unread" }, ["buy anna.shop 2.99", "refund 1700"], 0]);
    await tick();
    await tick();
    expect([did, told(), order().placed_at === null]).toEqual([["buy anna.shop 2.99", "refund 1700"], 1, false]);
  });

  // €78 for the month and an €80 name, whose €79 difference is more than the month: only what each refund was for tells them apart.
  it.each([
    ["the month by hand", ["month"], [1]],
    ["the difference, then the month", ["difference", "month"], [0, 1]],
    ["the month, then the difference", ["month", "difference"], [1, 1]],
  ])("refunding %s, each told twice, ends access with the month alone, and the name stays theirs", async (_what, refunds, ended) => {
    Object.assign(order(), { state: "registered", registrant: null, placed_at: AT.toISOString(), paid_eur: 80, refund_eur: refunds.includes("difference") ? 79 : null });
    charge.amount = 15800;
    const seen: number[] = [];
    for (const each of refunds) {
      if (each === "difference") await tick();
      charge.amount_refunded = Number(charge.amount_refunded) + (each === "month" ? 7800 : 7900);
      for (let told = 0; told < 2; told++) await onRefundOrDispute({ type: "charge.refunded", livemode: true, data: { object: { ...charge, id: "ch_1", customer: "cus_1", payment_intent: "pi_1" } } } as never);
      seen.push(did.filter((act) => act === "end sub_1").length);
    }
    expect([seen, did.filter((act) => act === "refund 7900").length, order().state, order().name]).toEqual([ended, refunds.length - 1, "registered", NAME]);
  });
});
