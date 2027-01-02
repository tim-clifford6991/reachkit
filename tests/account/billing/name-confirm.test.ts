// A bought name's email address, read each day until its owner has confirmed it: who is told, and how often.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { fakeDb } from "../../publish/harness";
import { setBillingStore } from "../../stores";
import { sendCalls, sendMock, sendOutcome } from "../send-mock";

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client }));
const registrar = { contactVerification: vi.fn() };
vi.mock(import("@/lib/vendors/vercel/registrar"), async (original) => ({ ...(await original()), ...registrar }));
const dns = { publicRecordOf: vi.fn(), nameserversOf: vi.fn() };
vi.mock(import("@/lib/egress"), async (original) => ({ ...(await original()), ...dns }));

const { checkConfirmation, confirmationsOpen } = await import("@/lib/account/billing");
const { account, memoryBillingStore, newMemoryBilling } = await import("./memory-store");

const AT = new Date("2027-01-10T09:00:00.000Z"), DAY_MS = 24 * 60 * 60 * 1000;
const order = () => db.rows("name_orders")[0]!;

beforeEach(() => {
  db.reset();
  vi.useFakeTimers();
  vi.setSystemTime(AT);
  const state = newMemoryBilling();
  state.users.push(account({ id: "u1", email: "anna@example.com" }));
  setBillingStore(memoryBillingStore(state));
  sendCalls.length = 0;
  sendOutcome.next = { sent: true, id: "vendor-1" };
  db.seed("name_orders", [{ id: "n1", user_id: "u1", name: "cafe-anna.com", state: "registered", order_id: "ord_1", confirmed_at: null, offline_at: null }]);
});
afterEach(() => (vi.useRealTimers(), setBillingStore(null)));

it("an unconfirmed email is mailed about once on each of its days and once when the name goes off, however often the day's job runs", async () => {
  registrar.contactVerification.mockResolvedValue({ email: "anna@example.com", by: new Date(AT.getTime() + 15 * DAY_MS) });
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
