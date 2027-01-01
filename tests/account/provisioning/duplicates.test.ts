// tests/account/provisioning/duplicates.test.ts — BUILD §13, issue #33
//
// REQ-024 criterion 3, whole: "once that processing ends the address still
// has exactly one account, one site and one running subscription, no
// further sign-in email and no further deep pass result from it, and a
// founder whose second purchase was charged is told that it bought no
// second subscription in an `account` mail to the address that paid …
// naming one way to reach a person."
//
// Two branches, and they are not the same. A replay is a webhook doing its
// job; a second purchase is money that left somebody's bank. This suite is
// written so that collapsing the two fails.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { sendCalls, sendMock, sendOutcome } from "../send-mock";
import { claimsOnce, fakeDb } from "../../scan/run/harness";
import { setAccountStore, setBillingStore, setLeadStore, setOfferStore, setStripe } from "../../stores";

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
/** What each owner mail names. */
const ownerFacts = () => sendCalls.filter((mail) => mail.kind === "ops").map((mail) => (mail.blocks[2] as { items: { value: string }[] }).items.map((item) => item.value).join(" "));

const { provisionFromPayment } = await import("@/lib/account/provisioning/provision");
const { issuingLinks, resetLinks } = await import("../identity/issuing");
const { memoryAccountStore, newMemoryAccounts } = await import("../memory-store");
const { memoryStore, newMemoryState } = await import("../../mail/leads/memory-store");
const { newStripeDouble, stripeDouble, subscriptionDouble } = await import("../stripe-double");
const { account, memoryBillingStore, newMemoryBilling } = await import("../billing/memory-store");
type OfferStore = import("@/lib/account/offer/store").OfferStore;

let accounts = newMemoryAccounts();
let vendor = newStripeDouble();
let links = 0;

/** One `users` table behind the account store and the billing store. */
function users(): ReturnType<typeof memoryAccountStore> {
  const [store, billing] = [memoryAccountStore(accounts), newMemoryBilling()];
  setBillingStore(memoryBillingStore(billing));
  return { ...store, insertAccount: async (a) => { const made = await store.insertAccount(a); if (made.ok) billing.users.push(account({ id: made.id, email: a.email, checkout_session_id: a.checkoutSessionId, stripe_customer_id: a.stripeCustomerId, stripe_subscription_id: null })); return made; } };
}

function session(id: string, patch: Record<string, unknown> = {}) {
  return {
    id,
    status: "complete",
    customer: `cus_${id}`,
    subscription: `sub_${id}`,
    customer_details: {
      email: "founder@acme.example",
      address: { country: "IE" },
      tax_ids: [],
    },
    metadata: { originKind: "report", scanId: "scan-done" },
    ...patch,
  };
}

beforeEach(() => {
  db.reset();
  db.answer = claimsOnce();
  links = 0;
  accounts = newMemoryAccounts();
  accounts.scans.set("scan-done", { status: "done", domain: "acme.example" });
  setAccountStore(users());
  setLeadStore(memoryStore(newMemoryState()));
  sendCalls.length = 0;
  sendOutcome.next = { sent: true, id: "vendor-1" };

  vendor = newStripeDouble();
  vendor.sessions.set("cs_one", session("cs_one"));
  vendor.sessions.set("cs_two", session("cs_two"));
  for (const id of ["cs_one", "cs_two", "cs_live_1", "cs_three", "cs_a", "cs_again"]) vendor.subscriptions.set(`sub_${id}`, subscriptionDouble({ id: `sub_${id}`, customer: `cus_${id}`, periodEnd: new Date("2099-01-01") }));
  setStripe(stripeDouble(vendor));

  issuingLinks((email) => accounts.users.find((u) => u.email === email)?.id ?? null, () => (links += 1));
});

afterEach(() => {
  resetLinks();
  setBillingStore(null);
  setLeadStore(null);
});

describe("replay — the same session delivered twice", () => {
  it("leaves one account, one site and one link", async () => {
    await provisionFromPayment("cs_one");
    const second = await provisionFromPayment("cs_one");
    expect(second).toMatchObject({ created: false, duplicate: "replay" });
    expect(accounts.users).toHaveLength(1);
    expect(accounts.sites).toHaveLength(1);
    expect(links).toBe(1);
  });

  it("sends no mail on the second delivery — nothing was bought twice", async () => {
    await provisionFromPayment("cs_one");
    sendCalls.length = 0;
    await provisionFromPayment("cs_one");
    expect(sendCalls).toEqual([]);
  });

  it("cancels nothing — a replay has no second subscription to cancel", async () => {
    await provisionFromPayment("cs_one");
    await provisionFromPayment("cs_one");
    expect(vendor.cancelled).toEqual([]);
  });

  it("still reports the account and site that already exist, so a caller is not left guessing", async () => {
    const first = await provisionFromPayment("cs_one");
    const second = await provisionFromPayment("cs_one");
    expect(second.userId).toBe(first.userId);
    expect(second.siteId).toBe(first.siteId);
  });

  it("a failed site insert asks for redelivery, which writes it on the report's domain; a racing delivery's site is not retried", async () => {
    const store = users();
    setAccountStore({ ...store, insertSite: async () => ({ ok: false }) });
    const first = await provisionFromPayment("cs_one");
    setAccountStore({ ...store, insertSite: async (a) => (await store.insertSite(a), { ok: false, conflict: true }) });
    const second = await provisionFromPayment("cs_one");
    expect({ first: [first.siteId, first.retry], second: [second.siteId, second.retry], sites: accounts.sites }).toEqual({ first: [null, true], second: [accounts.sites[0]?.id, false], sites: [{ id: expect.any(String), user_id: first.userId, domain: "acme.example", provisioned_from_scan_id: "scan-done" }] });
  });
});

describe("second purchase — a different session from an address that already has an account", () => {
  it("leaves exactly one running subscription: the second is cancelled", async () => {
    await provisionFromPayment("cs_one");
    const second = await provisionFromPayment("cs_two");
    expect(second).toMatchObject({ created: false, duplicate: "second_purchase", retry: false });
    // The mutation this catches: deleting the cancel call leaves the
    // customer billed twice every month from here on.
    expect(vendor.cancelled).toEqual(["sub_cs_two"]);
    expect(ownerFacts()).toEqual(["cus_cs_two cancelled"]);
  });

  it("a subscription already ended, or none at all, is told to the owner and not retried", async () => {
    await provisionFromPayment("cs_one");
    for (const [id, subscription] of [["cs_two", { id: "sub_cs_two", status: "canceled" }], ["cs_three", null]] as const) vendor.sessions.set(id, session(id, { subscription }));
    expect({ retry: [(await provisionFromPayment("cs_two")).retry, (await provisionFromPayment("cs_three")).retry], cancelled: vendor.cancelled, owner: ownerFacts() }).toEqual({ retry: [false, false], cancelled: [], owner: ["cus_cs_two cancelled", "cus_cs_three no subscription"] });
  });

  it("a test-mode payment at a live account's address cancels, mails and writes nothing", async () => {
    vendor.sessions.set("cs_live_1", session("cs_live_1", { livemode: true }));
    await provisionFromPayment("cs_live_1");
    const before = structuredClone({ users: accounts.users, mails: sendCalls, links });
    expect(await provisionFromPayment("cs_two")).toMatchObject({ created: false, refused: "test_mode", retry: false });
    expect({ users: accounts.users, mails: sendCalls, links, cancelled: vendor.cancelled }).toEqual({ ...before, cancelled: [] });
  });

  it("leaves exactly one account and one site", async () => {
    await provisionFromPayment("cs_one");
    await provisionFromPayment("cs_two");
    expect(accounts.users).toHaveLength(1);
    expect(accounts.sites).toHaveLength(1);
  });

  it("sends exactly one account mail and no sign-in link", async () => {
    await provisionFromPayment("cs_one");
    sendCalls.length = 0;
    const linksBefore = links;
    await provisionFromPayment("cs_two");
    expect(sendCalls.map((mail) => [mail.kind, mail.to])).toEqual([["account", "founder@acme.example"], ["ops", "owner@example.com"]]);
    expect(links).toBe(linksBefore);
  });

  it("recognises the address whatever its case — the unique index is over lower(email)", async () => {
    await provisionFromPayment("cs_one");
    vendor.sessions.set(
      "cs_three",
      session("cs_three", {
        customer_details: { email: "FOUNDER@Acme.Example", address: { country: "IE" }, tax_ids: [] },
      })
    );
    const second = await provisionFromPayment("cs_three");
    expect(second).toMatchObject({ duplicate: "second_purchase" });
    expect(accounts.users).toHaveLength(1);
  });

  it("cancels before it tells them — a mail saying it bought nothing while a subscription renews is worse than silence", async () => {
    await provisionFromPayment("cs_one");
    const order: string[] = [];
    const inner = stripeDouble(vendor);
    setStripe({
      ...inner,
      subscriptions: {
        ...inner.subscriptions,
        cancel: async (id: string) => {
          order.push("cancel");
          return inner.subscriptions.cancel(id);
        },
      },
    } as unknown as typeof inner);
    sendCalls.length = 0;
    const originalPush = sendCalls.push.bind(sendCalls);
    sendCalls.push = ((...items: never[]) => {
      order.push("mail");
      return originalPush(...items);
    }) as typeof sendCalls.push;
    await provisionFromPayment("cs_two");
    sendCalls.push = originalPush;
    expect(order).toEqual(["cancel", "mail", "mail"]);
  });

  it("a cancel the vendor refuses still tells them, and the mail still goes", async () => {
    await provisionFromPayment("cs_one");
    vendor.sessionRetrieveError = null;
    const inner = stripeDouble(vendor);
    setStripe({
      ...inner,
      subscriptions: {
        ...inner.subscriptions,
        cancel: async () => {
          throw new Error("vendor is down");
        },
      },
    } as unknown as typeof inner);
    sendCalls.length = 0;
    expect(await provisionFromPayment("cs_two")).toMatchObject({ retry: true });
    expect(sendCalls.map((mail) => mail.kind)).toEqual(["account", "ops"]);
    expect(ownerFacts()).toEqual(["cus_cs_two not cancelled"]);
    // The redelivery that cancels it does not mail the customer again.
    setStripe(inner);
    expect(await provisionFromPayment("cs_two")).toMatchObject({ retry: false });
    expect(sendCalls.map((mail) => mail.kind)).toEqual(["account", "ops"]);
  });
});

describe("founder places: a live paid checkout started before the end takes the lowest free place, 1 to 20; provisioning never waits on it", () => {
  type Row = { place: number; user_id: string; subscription_id: string; taken_at: Date }; // with the table's two unique keys
  const memoryPlaces = (rows: Row[], fail = { next: false }): OfferStore => ({
    heldPlaces: async () => (fail.next ? null : rows.map((r) => ({ place: r.place, takenAt: r.taken_at }))),
    insert: async (row) => (rows.some((r) => r.subscription_id === row.subscription_id) ? "subscription" : rows.some((r) => r.place === row.place) ? "place" : (rows.push({ ...row, taken_at: new Date() }), "taken")),
    heldBy: async (userId) => rows.filter((r) => r.user_id === userId).map((r) => ({ place: r.place, takenAt: r.taken_at }))[0] ?? null,
  });
  const buy = async (id: string, patch: Record<string, unknown> = {}, email = `${id}@x.example`) => (vendor.sessions.set(id, session(id, { livemode: true, created: Date.parse("2026-12-10T00:00:00Z") / 1000, customer_details: { email }, ...patch })), (await provisionFromPayment(id)).userId !== null);
  afterEach(() => setOfferStore(null));

  it("one place per business; none for a redelivery, an owner, test mode or a checkout opened at the end; a failed write is held on the replay", async () => {
    const [rows, fail, me] = [[] as Row[], { next: true }, "founder@acme.example"];
    setOfferStore(memoryPlaces(rows, fail));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const opened = [await buy("cs_a", {}, me), rows.length === 0];
    fail.next = false;
    for (const [id, patch, email] of [["cs_a", {}, me], ["cs_a", {}, me], ["cs_again", {}, me], ["cs_owner", {}, "Owner@Example.com"], ["cs_test", { livemode: false }], ["cs_late", { created: Date.parse("2027-01-16T00:00:00Z") / 1000 }]] as const) opened.push(await buy(id, patch, email));
    expect({ opened: opened.every(Boolean), places: rows.map((r) => [r.place, r.subscription_id]) }).toEqual({ opened: true, places: [[1, "sub_cs_a"]] });
  });

  it("two payments at once never share a place, and the 21st is full", async () => {
    for (const [before, after] of [[0, [1, 2]], [19, [20]]] as const) {
      const rows = Array.from({ length: before }, (_, i) => ({ place: i + 1, user_id: `u${i}`, subscription_id: `sub_${i}`, taken_at: new Date() }));
      setOfferStore(memoryPlaces(rows));
      expect((await Promise.all([buy(`cs_x${before}`), buy(`cs_y${before}`)])).every(Boolean)).toBe(true);
      expect(rows.slice(before).map((r) => r.place).sort()).toEqual(after);
    }
  });
});

describe("the checkout we open for a business with no website marks its site, so setup never asks for an address", () => {
  const marks = () => db.queries.filter((query) => query.table === "sites" && query.verb === "update").map((query) => query.values?.market);

  it("on the next delivery where the first could not read the site, once; a public payment marks none", async () => {
    vendor.sessions.set("cs_site", session("cs_site", { customer_details: { email: "cafe@example.com" }, metadata: { originKind: "site" } }));
    expect(await provisionFromPayment("cs_site")).toMatchObject({ created: true, retry: true });
    db.singles.set("sites", { market: null });
    expect(await provisionFromPayment("cs_site")).toMatchObject({ duplicate: "replay", retry: false });
    expect(marks()).toEqual([expect.objectContaining({ homepage: {} })]);
    db.singles.set("sites", { market: { homepage: { kind: "cafe" } } });
    await provisionFromPayment("cs_site");
    await provisionFromPayment("cs_one");
    // A late replay, once the site has a website of its own.
    db.singles.set("sites", { market: null });
    accounts.sites = accounts.sites.map((site) => ({ ...site, domain: "cafe.example" }));
    expect(await provisionFromPayment("cs_site")).toMatchObject({ duplicate: "replay", retry: false });
    expect(marks()).toHaveLength(1);
  });
});
