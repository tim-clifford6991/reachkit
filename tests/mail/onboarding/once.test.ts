// tests/mail/onboarding/once.test.ts — the once-only mails' duplicate-run cases: a second delivery of the pass's end, or
// two at once, sends each mail once, and so do two maintenance runs at once. The transport counts every request, so the claim is proven, not Resend's key.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../env-fixture";
import { fakeDb, type FakeDb } from "../../scan/deep/fake-db";
import { setRetentionStore } from "../../stores";

applyEnvFixture();

let db: FakeDb = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { sendOnboardingMails } = await import("@/lib/mail/onboarding");
const { retentionStore, sendCancellation, sendWinback } = await import("@/lib/mail/retention");
const { setStripe } = await import("@/lib/account/stripe/client");
const { owedMails, sendOwedMail } = await import("@/lib/mail/unsent");
const { MAIL_MAX_TRIES } = await import("@/lib/config/constants");
const { __setVendorTransportForTesting } = await import("../resend-stub");

let delivered: string[] = [];

beforeEach(() => {
  delivered = [];
  __setVendorTransportForTesting(async (payload) => {
    delivered.push(payload);
    return { status: 200, headers: {}, body: JSON.stringify({ id: `vendor-${delivered.length}` }) };
  });
  db = fakeDb({
    sites: [{ id: "site-1", user_id: "user-1", domain: "acme.example", category: "Plumbers", competitors: ["rival.example"],
      setup_completed_at: "2026-11-14T09:00:00Z",
      setup_done_mail_sent_at: null, connected_mail_sent_at: null, timezone: null }],
    users: [{ id: "user-1", email: "founder@example.com" }],
    scans: [{ site_id: "site-1", tier: "deep", status: "done", stopped_reason: "complete", finished_at: "2026-11-14T09:05:00Z" }],
    destinations: [{ id: "dest-1", site_id: "site-1", kind: "hosted", health: "ok", hostname: "blog.acme.example",
      hostname_state: "live", deleted_at: null }],
    opportunities: [],
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("onboarding mails: once per site", () => {
  it("two deliveries in turn send setup-done and connected once each", async () => {
    await sendOnboardingMails("site-1");
    await sendOnboardingMails("site-1");
    expect(delivered).toHaveLength(2);
  });

  it("two deliveries at once send each mail once", async () => {
    await Promise.all([sendOnboardingMails("site-1"), sendOnboardingMails("site-1")]);
    expect(delivered).toHaveLength(2);
  });

  it("each that always fails is tried to the bound by the tick, then stops with its reason and one owner line", async () => {
    __setVendorTransportForTesting(async (payload) => (delivered.push(payload), { status: 500, headers: {}, body: "" }));
    await sendOnboardingMails("site-1");
    await sendOnboardingMails("site-1"); // a second trigger keeps no second try a tick
    expect(await owedMails()).toHaveLength(1);
    for (let tick = 0; tick < 2 * MAIL_MAX_TRIES + 5; tick += 1) for (const read of await owedMails()) await sendOwedMail(read);
    await sendOnboardingMails("site-1");
    const rows = db.tables.ops_events ?? [];
    for (const mail of ["setup-done", "connected"]) {
      expect(rows.filter((row) => row.kind === "mail_try" && row.read === `${mail}/site-1` && row.code === "vendor")).toHaveLength(MAIL_MAX_TRIES);
    }
    expect(rows.filter((row) => row.read === "mail-unsent").map((row) => row.code)).toEqual(["site-1 setup-done:vendor", "site-1 connected:vendor"]);
    expect(await owedMails()).toEqual([]);
    expect(delivered).toHaveLength(2 * MAIL_MAX_TRIES);
  });

  it("a setup-done mail that goes on a later tick brings the connected mail with it", async () => {
    __setVendorTransportForTesting(async () => ({ status: 500, headers: {}, body: "" }));
    await sendOnboardingMails("site-1");
    __setVendorTransportForTesting(async (payload) => (delivered.push(payload), { status: 200, headers: {}, body: JSON.stringify({ id: "late" }) }));
    for (const read of await owedMails()) await sendOwedMail(read);
    expect(delivered).toHaveLength(2);
    expect(await owedMails()).toEqual([]);
  });

  it("two maintenance runs at once send one win-back, and the other run is not due", async () => {
    (db.tables.users as Record<string, unknown>[]).push({ id: "user-2", email: "gone@example.com", plan_status: "canceled",
      paid_through: "2026-09-01T00:00:00Z", cancelled_at: "2026-08-20T00:00:00Z", deleted_at: null,
      cancellation_mailed_at: "2026-08-20T01:00:00Z", winback_sent_at: null });
    const runs = await Promise.all([sendWinback("user-2"), sendWinback("user-2")]);
    expect(delivered).toHaveLength(1);
    expect(runs.map((run) => run.sent ? "sent" : run.reason).sort()).toEqual(["not-due", "sent"]);
  });

  it("a cancellation whose subscription is in Stripe's other mode is mailed once, without the price", async () => {
    (db.tables.users as Record<string, unknown>[]).push({ id: "user-3", email: "leaving@example.com", plan_status: "canceled",
      stripe_subscription_id: "sub_test", paid_through: "2027-01-17T00:00:00Z", cancelled_at: "2026-12-16T00:00:00Z",
      deleted_at: null, cancellation_mailed_at: null, winback_sent_at: null });
    const retrieve = vi.fn().mockRejectedValue(new Error("No such subscription"));
    setStripe({ subscriptions: { retrieve } } as never);
    // The fake holds no `.or`, which the second-cancellation claim asks with.
    const store = retentionStore();
    setRetentionStore({ ...store, claimAccount: (id, column, at) => store.claimAccount(id, column, at) });
    try {
      expect(await sendCancellation("user-3")).toEqual({ sent: true, kind: "cancellation" });
      expect(await sendCancellation("user-3")).toMatchObject({ reason: "not-due" });
    } finally {
      setStripe(null);
      setRetentionStore(null);
    }
    expect(retrieve).toHaveBeenCalledTimes(1);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).not.toContain("€");
    expect(db.tables.ops_events ?? []).toEqual([]);
  });
});
