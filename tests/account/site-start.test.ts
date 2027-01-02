// A website's name and its money: what is offered, what one checkout sells, and what a payment leaves, however often it is delivered.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../mail/env-fixture";
import { fakeDb } from "../publish/harness";
import { setAccountStore, setBillingStore, setLeadStore, setStripe } from "../stores";
import { sendCalls, sendMock } from "./send-mock";

applyEnvFixture();
vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
type Offer = { usd: number; nextUsd: number } | "taken" | "dear";
const offers = new Map<string, Offer>();
const asked = vi.fn(async (names: readonly string[]) => new Map(names.map((name) => [name, offers.get(name) ?? "taken"])));
vi.mock(import("@/lib/vendors/vercel/registrar"), async (original) => ({ ...(await original()), nameOffers: asked as never }));

const { checkTyped, forgetStarts, mailStart, namesOf, openStart, payFor, readStart } = await import("@/lib/site-start");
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
  await openStart({ email: "Hart@Example.com", business: "Bäckerei Hart GmbH", locale: { country: "DE", language: "de" }, place: "Köln" });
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
  expect(await checkTyped(" https://www.Bäckerei Hart.com/start ")).toEqual({ no: "taken", name: STEADY });
  expect([await checkTyped("hart.de"), await checkTyped("hart.studio"), await checkTyped("h@rt"), await checkTyped("baeckereihart.net")]).toEqual([{ ending: ".de" }, { ending: ".studio" }, "letters", { no: "dear", name: "baeckereihart.net" }]);
});

it("one checkout sells the pages, the site and the name; choosing again closes the one before", async () => {
  expect(await payFor({ id, shown }, NOW)).toEqual({ url: "https://checkout.stripe.com/cs_created_1" });
  const [first] = vendor.created as [{ line_items: { price_data?: unknown }[] }];
  expect(first).toMatchObject({ mode: "subscription", customer_email: "hart@example.com", expires_at: NOW.getTime() / 1000 + 3600, discounts: [{ coupon: "launch-offer" }], cancel_url: expect.stringContaining(`/website-setup/${id}`), metadata: { originKind: "site", start: id, name: STEADY } });
  expect(first.line_items).toHaveLength(3);
  // No `recurring`: billed monthly, a name would cost twelve times its price.
  expect(first.line_items[2]).toEqual({ quantity: 1, price_data: { currency: "eur", unit_amount: 2300, tax_behavior: "inclusive", product_data: { name: expect.stringContaining(STEADY), description: expect.stringContaining("€23"), metadata: { line: "name" } } } });
  expect(await payFor({ id, shown: { name: SHOP, first: 6, later: 72 } }, NOW)).toMatchObject({ url: expect.any(String) });
  expect([vendor.sessions.get("cs_created_1")?.status, vendor.sessions.get("cs_created_2")?.status, start().checkout_id, order()?.name, order()?.state]).toEqual(["expired", "open", "cs_created_2", SHOP, "chosen"]);
});

it("opens none for a dearer or taken name, a paid checkout, a running plan, or a start past its days", async () => {
  expect(await payFor({ id, shown: { ...shown, first: 20 } }, NOW)).toEqual({ price: shown });
  offers.set(STEADY, "taken");
  expect(await payFor({ id, shown }, NOW)).toEqual({ no: "taken" });
  offers.set(STEADY, { usd: 11.9, nextUsd: 11.9 });
  expect(await payFor({ id, shown: { ...shown, name: "hart.studio" } }, NOW)).toEqual({ no: "none" });
  vendor.sessions.set("cs_paid", { id: "cs_paid", status: "complete" });
  start().checkout_id = "cs_paid";
  expect(await payFor({ id, shown }, NOW)).toEqual({ no: "paid" });
  start().checkout_id = null;
  await memoryAccountStore(accounts).insertAccount({ email: "hart@example.com", checkoutSessionId: "cs_old", stripeCustomerId: "cus_old" });
  billing.users.push(account({ id: accounts.users[0]!.id, email: "hart@example.com" }));
  expect(await payFor({ id, shown }, NOW)).toEqual({ no: "account" });
  // Said in the mailbox alone.
  await mailStart({ id, email: "hart@example.com", business: "Hart" });
  expect(sendCalls.map((mail) => mail.subject)).toEqual(["mail.site.have.subject"]);
  expect(vendor.created).toEqual([]);
  expect(await readStart(id, new Date(NOW.getTime() + 31 * 86_400_000))).toBeNull();
});

it.each(["kept", "deleted meanwhile"])("a payment leaves one paid name on its account, however often it is delivered, with the start %s", async (kept) => {
  await payFor({ id, shown }, NOW);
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
  if (kept === "kept") expect([start().user_id, await payFor({ id, shown }, NOW)]).toEqual([userId, { no: "paid" }]);
});
