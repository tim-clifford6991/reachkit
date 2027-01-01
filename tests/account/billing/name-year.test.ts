// A customer's own name: charged before it is renewed, and never paid for twice. Stripe, the registrar, the mail vendor and the
// database are doubled; the invoice keeps its state between runs, as Stripe's does.
import { beforeEach, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { fakeDb } from "../../publish/harness";
import { setBillingStore, setStripe } from "../../stores";
import { sendCalls, sendMock } from "../send-mock";
import { subscriptionDouble } from "../stripe-double";

applyEnvFixture();
vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client }));
const registrar = {
  teamNames: vi.fn(),
  renewalQuote: vi.fn(),
  renewYear: vi.fn(),
  renewalOrder: vi.fn(),
  autoRenewOff: vi.fn(),
};
vi.mock("@/lib/vendors/vercel/registrar", () => registrar);

const { keepName, namesDue, nameYearEuros, onSubscriptionEvent } = await import("@/lib/account/billing");
const { account, memoryBillingStore, newMemoryBilling } = await import("./memory-store");

const NOW = new Date("2027-12-01T00:10:00.000Z"), EXPIRES = new Date("2027-12-28T09:00:00.000Z");
const NAME = "cafe-anna.com";
type Invoice = { id: string; status: string; total: number; metadata: Record<string, string>; hosted_invoice_url: string; post_payment_credit_notes_amount: number };
let invoices: Invoice[], did: string[], refusal: { code: string } | null, subscription: Record<string, unknown>;

const held = (id: string) => invoices.find((each) => each.id === id)!;
const stripe = {
  subscriptions: { retrieve: async () => subscription },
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
    update: async (id: string, { metadata }: { metadata: Record<string, string> }) => Object.assign(held(id), { metadata: { ...held(id).metadata, ...metadata } }),
    voidInvoice: async (id: string) => Object.assign(held(id), { status: "void" }),
  },
  invoiceItems: { create: async (item: { invoice: string; amount: number }) => void (held(item.invoice).total = item.amount) },
  creditNotes: { create: async (note: { invoice: string; refund_amount: number }) => (did.push(`refund ${note.refund_amount}`), void (held(note.invoice).post_payment_credit_notes_amount = note.refund_amount)) },
};

beforeEach(() => {
  db.reset();
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  sendCalls.length = 0;
  [invoices, did, refusal] = [[], [], null];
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
  expect([await namesDue(NOW), registrar.teamNames.mock.calls.length]).toEqual([[], 0]);
});

it("leaves the paid invoice's own webhook alone", async () => {
  expect(await onSubscriptionEvent({ id: "evt_1", type: "invoice.paid", data: { object: { metadata: { name_year: NAME } } } } as never)).toEqual({ applied: false, because: "name_year" });
});
