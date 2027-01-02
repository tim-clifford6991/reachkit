// A website's name and its money: what is offered, what one checkout sells, and what a payment leaves, however often it is delivered.
import dns from "node:dns";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../mail/env-fixture";
import { fakeDb } from "../publish/harness";
import { setAccountStore, setBillingStore, setLeadStore, setStripe } from "../stores";
import { sendCalls, sendMock } from "./send-mock";

applyEnvFixture();
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
type Offer = { usd: number; nextUsd: number } | "taken" | "dear";
const offers = new Map<string, Offer>();
const asked = vi.fn(async (names: readonly string[]) => new Map(names.map((name) => [name, offers.get(name) ?? "taken"])));
const verification = vi.fn();
vi.mock(import("@/lib/vendors/vercel/registrar"), async (original) => ({ ...(await original()), nameOffers: asked as never, contactVerification: verification }));

const { SearchesUsed, checkTyped, forgetStarts, mailStart, namesOf, openStart, payFor, readStart, takeInstead } = await import("@/lib/site-start");
const { checkConfirmation, confirmationsOpen, nameChosen, nameToConfirm } = await import("@/lib/account/billing");
const { turnStarts } = await import("@/lib/site-start/switch");
const { provisionFromPayment } = await import("@/lib/account/provisioning/provision");
const { issuingLinks, resetLinks } = await import("./identity/issuing");
const { memoryAccountStore, newMemoryAccounts } = await import("./memory-store");
const { memoryStore, newMemoryState } = await import("../mail/leads/memory-store");
const { newStripeDouble, stripeDouble, subscriptionDouble } = await import("./stripe-double");
const { account, memoryBillingStore, newMemoryBilling } = await import("./billing/memory-store");

const NOW = new Date("2027-01-04T10:00:00Z"), SHOP = "baeckereihart.shop", STEADY = "baeckereihart.com";
let accounts = newMemoryAccounts(), vendor = newStripeDouble(), billing = newMemoryBilling();
const order = () => db.rows("name_orders")[0];
const start = () => db.rows("site_starts")[0]!;
const shown = { name: STEADY, first: 23, later: 23 };
let id = "";
const pay = (of: string, name = shown, now = NOW) => payFor({ id: of, shown: name, pagesCents: 4900 }, now);
const typed = (name: string) => checkTyped(id, name, NOW);
const HART = { email: "Hart@Example.com", business: "Bäckerei Hart GmbH", locale: { country: "DE", language: "de" }, place: "Köln" } as const;

beforeEach(async () => {
  db.reset();
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  [accounts, vendor, billing] = [newMemoryAccounts(), newStripeDouble(), newMemoryBilling()];
  const store = memoryAccountStore(accounts);
  setAccountStore({ ...store, insertAccount: async (a) => { const made = await store.insertAccount(a); if (made.ok) billing.users.push(account({ id: made.id, email: a.email, checkout_session_id: a.checkoutSessionId, stripe_subscription_id: null })); return made; } });
  setBillingStore(memoryBillingStore(billing));
  setLeadStore(memoryStore(newMemoryState()));
  setStripe(stripeDouble(vendor));
  issuingLinks((email) => accounts.users.find((user) => user.email === email)?.id ?? null, () => undefined);
  sendCalls.length = 0;
  offers.clear();
  offers.set(STEADY, { usd: 11.9, nextUsd: 11.9 }).set(SHOP, { usd: 2.99, nextUsd: 38.39 }).set("baeckereihart.net", "dear").set("baeckereihart-koeln.com", { usd: 11.9, nextUsd: 55 });
  db.rpcs.set("take_rate_limits", () => true);
  await turnStarts(true);
  await openStart(HART);
  id = "0b2f8a52-6d0e-4c1b-9f33-5a2f6c1d7e90";
  Object.assign(start(), { id, user_id: null, checkout_id: null, created_at: NOW.toISOString() });
});
afterEach(() => {
  resetLinks();
  vi.useRealTimers();
  setBillingStore(null);
  setLeadStore(null);
});

it("offers only names we can buy and renew, the steady price first, each at its price today and later", async () => {
  expect(await namesOf((await readStart(id, NOW))!)).toEqual({ names: [shown, { name: SHOP, first: 6, later: 72 }], back: null });
  expect(asked).toHaveBeenCalledTimes(1);
  // Somebody else's name from the moment it is paid for.
  db.seed("name_orders", [{ id: "other", name: STEADY, state: "paid", user_id: "u9" }]);
  expect(await typed(" https://www.Bäckerei Hart.com/start ")).toEqual({ no: "taken", name: STEADY });
  expect([await typed("hart.de"), await typed("hart.studio"), await typed("h@rt"), await typed("baeckereihart.net")]).toEqual([{ ending: ".de" }, { ending: ".studio" }, "letters", { no: "dear", name: "baeckereihart.net" }]);
});

it("one checkout sells the pages, the site and the name; choosing again closes the one before", async () => {
  expect(await pay(id)).toEqual({ url: "https://checkout.stripe.com/cs_created_1" });
  const [first] = vendor.created as [{ line_items: { price_data?: unknown }[] }];
  expect(first).toMatchObject({ mode: "subscription", customer_email: "hart@example.com", expires_at: NOW.getTime() / 1000 + 3600, discounts: [{ coupon: "launch-offer" }], cancel_url: expect.stringContaining(`/website-setup/${id}`), metadata: { originKind: "site", start: id, name: STEADY } });
  expect(first.line_items).toHaveLength(3);
  // No `recurring`: billed monthly, a name would cost twelve times its price.
  expect(first.line_items[2]).toEqual({ quantity: 1, price_data: { currency: "eur", unit_amount: 2300, tax_behavior: "inclusive", product_data: { name: expect.stringContaining(STEADY), description: expect.stringContaining("€23"), metadata: { line: "name" } } } });
  expect(await pay(id, { name: SHOP, first: 6, later: 72 })).toMatchObject({ url: expect.any(String) });
  expect([vendor.sessions.get("cs_created_1")?.status, vendor.sessions.get("cs_created_2")?.status, start().checkout_id, order()?.name, order()?.state]).toEqual(["expired", "open", "cs_created_2", SHOP, "chosen"]);
});

it("opens none for a dearer or taken name, a paid checkout, a running plan, or a start past its days", async () => {
  expect(await pay(id, { ...shown, first: 20 })).toEqual({ price: shown });
  offers.set(STEADY, "taken");
  expect(await pay(id)).toEqual({ no: "taken" });
  offers.set(STEADY, { usd: 11.9, nextUsd: 11.9 });
  expect(await pay(id, { ...shown, name: "hart.studio" })).toEqual({ no: "none" });
  vendor.sessions.set("cs_paid", { id: "cs_paid", status: "complete" });
  start().checkout_id = "cs_paid";
  expect(await pay(id)).toEqual({ no: "paid" });
  start().checkout_id = null;
  await memoryAccountStore(accounts).insertAccount({ email: "hart@example.com", checkoutSessionId: "cs_old", stripeCustomerId: "cus_old" });
  billing.users.push(account({ id: accounts.users[0]!.id, email: "hart@example.com" }));
  expect(await pay(id)).toEqual({ no: "account" });
  // Said in the mailbox alone.
  await mailStart({ id, email: "hart@example.com" });
  expect(sendCalls.map((mail) => mail.subject)).toEqual(["mail.site.have.subject"]);
  expect(vendor.created).toEqual([]);
  expect(await readStart(id, new Date(NOW.getTime() + 31 * 86_400_000))).toBeNull();
});

it("a payment closes the checkout of its address's other start, and stands where that fails", async () => {
  const second = "7c1d3a10-2f4b-4a6e-8d55-91b0e4c2a7f6", lost = "0f6b1c9e-3d27-4b58-a1c4-6e2d9f7a8b35";
  await openStart(HART);
  await openStart(HART);
  Object.assign(db.rows("site_starts")[1]!, { id: second, user_id: null, checkout_id: null, created_at: NOW.toISOString() });
  // Stripe holds no such checkout, so closing it fails.
  Object.assign(db.rows("site_starts")[2]!, { id: lost, user_id: null, checkout_id: "cs_gone", created_at: NOW.toISOString() });
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await pay(id);
  await pay(second, { name: SHOP, first: 6, later: 72 });
  const states = () => [1, 2].map((n) => vendor.sessions.get(`cs_created_${n}`)?.status);
  // Before a payment neither start touches the other's.
  expect(states()).toEqual(["open", "open"]);
  vendor.sessions.set("cs_created_1", { ...vendor.sessions.get("cs_created_1"), status: "complete", livemode: true, customer: "cus_1", subscription: "sub_1", customer_details: { email: "hart@example.com" }, invoice: "in_1" });
  vendor.subscriptions.set("sub_1", subscriptionDouble({ id: "sub_1", customer: "cus_1", periodEnd: new Date("2099-01-01") }));
  expect(await provisionFromPayment("cs_created_1")).toMatchObject({ created: true });
  expect(states()).toEqual(["complete", "expired"]);
  expect(db.rows("name_orders").find((row) => row.id === id)).toMatchObject({ state: "paid", invoice_id: "in_1" });
  expect(logged.mock.calls.flat().join()).toContain("site_checkout_not_closed");
});

it("the pages' price that rose since the screen was opened is said before Stripe", async () => {
  const after = new Date("2027-01-16T00:00:00Z");
  expect(await pay(id, shown, after)).toEqual({ pages: 7900 });
  expect(vendor.created).toEqual([]);
  expect(await payFor({ id, shown, pagesCents: 7900 }, after)).toMatchObject({ url: expect.any(String) });
});

it("a busy hour is said as such, and a start we opened goes on", async () => {
  db.rpcs.set("take_rate_limits", () => false);
  await expect(typed("hart.com")).rejects.toThrow(SearchesUsed);
  expect(await pay(id)).toEqual({ no: "busy" });
  start().ours = true;
  expect([await typed(STEADY), await pay(id)]).toEqual([{ free: [shown] }, { url: expect.any(String) }]);
});

it("while starts are closed only one we opened goes on, and an address is mailed for its first starts alone", async () => {
  await turnStarts(false);
  asked.mockClear();
  expect([await pay(id), await typed("hart.com"), asked.mock.calls.length]).toEqual([{ no: "closed" }, "gone", 0]);
  start().ours = true;
  expect(await pay(id)).toMatchObject({ url: expect.any(String) });
  for (let n = 1; n <= 4; n += 1) {
    await openStart(HART);
    await mailStart({ id: String(n), email: "hart@example.com" });
  }
  expect(sendCalls).toHaveLength(3);
});

it.each(["kept", "deleted meanwhile"])("a payment leaves one paid name on its account, however often it is delivered, with the start %s", async (kept) => {
  await pay(id);
  if (kept !== "kept") {
    await forgetStarts(new Date(NOW.getTime() + 31 * 86_400_000));
    expect([db.rows("site_starts"), db.rows("name_orders")]).toEqual([[], []]);
  }
  const session = vendor.sessions.get("cs_created_1")!;
  vendor.sessions.set("cs_created_1", { ...session, status: "complete", livemode: true, customer: "cus_1", subscription: "sub_1", customer_details: { email: "hart@example.com" }, invoice: null });
  vendor.subscriptions.set("sub_1", subscriptionDouble({ id: "sub_1", customer: "cus_1", periodEnd: new Date("2099-01-01") }));
  // Stripe had not named the invoice yet: asked again, never lost.
  expect(await provisionFromPayment("cs_created_1")).toMatchObject({ created: true, retry: true });
  Object.assign(vendor.sessions.get("cs_created_1")!, { invoice: "in_1" });
  await provisionFromPayment("cs_created_1");
  await provisionFromPayment("cs_created_1");
  const userId = accounts.users[0]!.id;
  expect(db.rows("name_orders")).toEqual([expect.objectContaining({ id, state: "paid", user_id: userId, invoice_id: "in_1", paid_eur: 23, name: STEADY, quote_usd: 11.9, next_usd: 11.9 })]);
  if (kept === "kept") expect([start().user_id, await pay(id)]).toEqual([userId, { no: "paid" }]);
});

it("another name is looked up only for a customer whose name was not bought", async () => {
  await nameChosen({ email: "hart@example.com", name: { start: id, ...shown, usd: 11.9, nextUsd: 11.9 } });
  Object.assign(order()!, { user_id: "u1", state: "details", paid_eur: 23, paid_at: NOW.toISOString(), registrant: {}, all_back_at: null, refunded_at: null });
  asked.mockClear();
  expect([await takeInstead("u1", { ...shown, name: SHOP, first: 6, later: 77 }, NOW), asked.mock.calls.length]).toEqual([false, 0]);
});

it("an unconfirmed email is mailed about once on each of its days and once when the name goes off, however often the day's job runs", async () => {
  const AT = new Date("2027-01-10T09:00:00.000Z"), DAY_MS = 24 * 60 * 60 * 1000;
  billing.users.push(account({ id: "u1", email: "anna@example.com" }));
  db.seed("name_orders", [{ id: "n1", user_id: "u1", name: STEADY, state: "registered", order_id: "ord_1", confirmed_at: null, offline_at: null }]);
  verification.mockResolvedValue({ email: "anna@example.com", by: new Date(AT.getTime() + 15 * DAY_MS) });
  const ns = vi.spyOn(dns.promises, "resolveNs"), answers = (code: string) => ns.mockRejectedValue(Object.assign(new Error(code), { code }));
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
  verification.mockRejectedValueOnce(new Error("no answer"));
  await expect(day(15)).rejects.toThrow("no answer");
  // Nobody could say, or the name is there without an address: it is not off, and nothing is said.
  for (const code of ["ETIMEOUT", "ESERVFAIL", "ENODATA"]) {
    answers(code);
    expect([await day(15), order()!.offline_at, order()!.confirmed_at]).toEqual([[first, first, last], null, null]);
  }
  // Past its last day and still not confirmed, Overview goes on asking.
  expect(await nameToConfirm("u1")).toMatchObject({ at: "open", email: "anna@example.com" });
  answers("ENOTFOUND");
  for (const days of [15, 15, 16]) await day(days);
  answers("ETIMEOUT");
  expect([await day(16), order()!.offline_at === null]).toEqual([[first, first, last, hold], false]);
  verification.mockResolvedValue("confirmed");
  ns.mockResolvedValue(["ns1.vercel-dns.com"]);
  expect([await day(17), order()!.offline_at, order()!.confirm_email]).toEqual([[first, first, last, hold], null, null]);
});
