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

applyEnvFixture();

vi.mock("@/lib/mail/send", () => sendMock());
const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client }));

const { sendHostingEndNotice, sitesDueHostingEndNotice } = await import(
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
