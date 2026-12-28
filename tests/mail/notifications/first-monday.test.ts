// D3 (docs/SPEC.md §8 Page-ready until the first Monday mail): the page-ready mail is on until the
// customer's first Monday mail is sent, then off — unless they chose.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../env-fixture";
import { fakeDb, type Row } from "../../publish/harness";
import * as f from "../fixtures";
import { setBillingStore, setOpportunityStore } from "../../stores";

applyEnvFixture();

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { sendEmail } = await import("../../../src/lib/mail/send");
const { sendDraftReadyMail } = await import("../../../src/lib/mail/draft-ready");
const { savePublishingSettings } = await import("../../../src/lib/publish/settings");
const { readNotifyPrefs } = await import("../../../src/lib/mail/notifications");
const { startWeeklyScan, weeklyRefresh } = await import("../../../src/jobs/weekly-refresh");
const { mailOwed } = await import("../../../src/lib/mail/weekly/owed");
const { marketWeekSection } = await import("../../../src/lib/scan/weekly/market-digest");
const { supabaseBillingStore } = await import("../../../src/lib/account/billing");
const { payingStore } = await import("../../account/billing/memory-store");
const { memoryStore, newMemoryState } = await import("../../opportunities/memory-store");
const { __setVendorTransportForTesting } = await import("../resend-stub");

const USER = "1b1f5c2e-0000-4000-8000-000000000001";
let vendorCalls = 0;

function account(a: { notify: Row; digestSentAt: string | null }): void {
  db.reset();
  db.seed("users", [{ id: USER, email: "dana@example.com", notify: a.notify }]);
  db.seed("sites", [{ id: "s1", user_id: USER }]);
  db.seed("scans", [{ id: "w1", site_id: "s1", tier: "weekly", week_start: "2026-10-19", digest_sent_at: a.digestSentAt }]);
}

const pageReady = () =>
  sendEmail({ event: "e", kind: "draft-ready", to: "dana@example.com", userId: USER, subject: f.HEADING_KEY, blocks: [f.HEADING] });

beforeEach(() => {
  vendorCalls = 0;
  __setVendorTransportForTesting(async () => {
    vendorCalls += 1;
    return { status: 200, headers: {}, body: JSON.stringify({ id: "vendor-1" }) };
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  __setVendorTransportForTesting(null);
  vi.restoreAllMocks();
});

describe("D3 — the page-ready mail by default", () => {
  it("is sent on day 1, before any Monday mail", async () => {
    account({ notify: {}, digestSentAt: null });
    await expect(pageReady()).resolves.toEqual({ sent: true, id: "vendor-1" });
    expect(vendorCalls).toBe(1);
  });

  it("is preference-off once the first Monday mail is sent, and Settings reads it off", async () => {
    account({ notify: {}, digestSentAt: "2026-10-19T08:00:00Z" });
    await expect(pageReady()).resolves.toEqual({ sent: false, reason: "preference-off" });
    expect(vendorCalls).toBe(0);
    await expect(readNotifyPrefs(USER)).resolves.toEqual({ "draft-ready": false, published: true, weekly: true });
  });

  it("is sent once for a first page written after the first Monday mail, unless the customer switched it off, and for no later page", async () => {
    db.rpcs.set("save_publishing_settings", (args) => {
      Object.assign(db.rows("sites")[0]!, { publish_time: args.p_publish_time });
      for (const entry of args.p_drafts as Row[]) if (entry.clear_told === true) db.rows("drafts").find((row) => row.id === entry.draft_id)!.told = null;
      return 1;
    });
    setOpportunityStore(memoryStore(newMemoryState({ now: new Date() })));
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    const page = (id: string, meta: Row): Row => ({ id, site_id: "s1", state: "in_review", title: "Sourdough", body_md: "Bread.", meta, told: null, transitions: [{ to: "in_review", at: day(0) }], hard_rules_passed: true, veto_deadline: day(1), scheduled_for: day(1).slice(0, 10), created_at: day(0) });
    const tell = async (id: string) => { const told = await sendDraftReadyMail({ draftId: id }); return told.sent || told.reason; };

    account({ notify: {}, digestSentAt: "2026-10-19T08:00:00Z" });
    db.rows("sites")[0]!.publish_time = "09:00";
    db.seed("drafts", [page("d1", { first_page: true }), page("d2", {})]);
    expect([await tell("d1"), await tell("d1"), await tell("d2")]).toEqual([true, "already-told", "preference-off"]);
    // A rewrite keeps the row, and a new publish time would tell any other page again.
    db.rows("drafts")[0]!.body_md = "Rye bread.";
    await savePublishingSettings("s1", { publishTime: "11:00" }, { kind: "customer", userId: USER });
    expect([await tell("d1"), vendorCalls]).toEqual(["already-told", 1]);

    account({ notify: { "draft-ready": false }, digestSentAt: null });
    db.seed("drafts", [page("d1", { first_page: true })]);
    expect([await tell("d1"), vendorCalls]).toEqual(["preference-off", 1]);
  });

  it("stays on after the first Monday mail for a customer who switched it on", async () => {
    account({ notify: { "draft-ready": true }, digestSentAt: "2026-10-19T08:00:00Z" });
    await expect(pageReady()).resolves.toEqual({ sent: true, id: "vendor-1" });
    await expect(readNotifyPrefs(USER)).resolves.toMatchObject({ "draft-ready": true });
  });

  it("stays off before the first Monday mail for a customer who switched it off", async () => {
    account({ notify: { "draft-ready": false }, digestSentAt: null });
    await expect(pageReady()).resolves.toEqual({ sent: false, reason: "preference-off" });
  });

  it("leaves the other two mails on after the first Monday mail", async () => {
    account({ notify: {}, digestSentAt: "2026-10-19T08:00:00Z" });
    await expect(
      sendEmail({ event: "e", kind: "published", to: "dana@example.com", userId: USER, subject: f.HEADING_KEY, blocks: [f.HEADING] })
    ).resolves.toEqual({ sent: true, id: "vendor-1" });
  });
});

// The Monday mail's sweep (docs/SPEC.md §8): a measured week is mailed once by the hourly tick, or stores why not.
describe("the Monday mail's sweep", () => {
  const [siteId, zone, weekStart] = ["s1", "Pacific/Auckland", "2026-12-21"];
  /** Monday 08:41 in Auckland, which is still Sunday in UTC; `hours` ticks later. */
  const tickAt = (hours = 0) => new Date(Date.parse("2026-12-20T19:41:00Z") + hours * 3_600_000);
  const MEASURED = "2026-12-20T18:50:00.000Z";
  const row = (more: Row = {}): Row => ({ id: "w1", site_id: siteId, tier: "weekly", week_start: weekStart, status: "done", finished_at: MEASURED, digest_sent_at: null, market_digest_at: null, report: null, ...more });
  const tick = (hours = 0) => weeklyRefresh.run({ data: {}, now: tickAt(hours) });
  const stands = (scanId = "w1") => db.rows("ops_events").filter((e) => e.kind === "monday_mail" && e.code === scanId).map((e) => e.read);
  let sent = 0;

  beforeEach(() => {
    db.reset();
    // The double's ids sort as text, so they start at one width.
    while (db.rows("spent").length < 100) (db.client as { from(t: string): { insert(v: Row): unknown } }).from("spent").insert({});
    db.seed("users", [{ id: "u1", email: "dana@example.com", name: "Dana", notify: {} }]);
    db.seed("sites", [{ id: siteId, user_id: "u1", domain: "bakery.example", timezone: zone, created_at: "2026-11-01T00:00:00Z" }]);
    db.seed("scans", [row()]);
    setBillingStore(payingStore());
    setOpportunityStore(memoryStore(newMemoryState({ now: tickAt() })));
    sent = 0;
    __setVendorTransportForTesting(async () => ({ status: 200, headers: {}, body: JSON.stringify({ id: `m${++sent}` }) }));
  });
  afterAll(() => {
    setOpportunityStore(null);
    setBillingStore(null);
  });

  it("a week whose pass dies after it was measured is mailed by the next tick, once", async () => {
    const measured: Record<string, unknown> = { claim: { scanId: "w1", weekStart, zone }, scan: { status: "done" }, supply: { ran: true, scanId: "w1", status: "done" } };
    const step = async <T,>(name: string, body: () => Promise<T>): Promise<T> => {
      if (name.startsWith("mail-owed")) return body();
      const answer = measured[name.split("-")[0]!];
      if (answer === undefined) throw new Error("out of retries");
      return answer as T;
    };
    await tick();
    expect(sent, "the pass is still planning the week").toBe(0);
    await expect(startWeeklyScan({ siteId, domain: "bakery.example", zone, weekStart, now: tickAt(), step })).rejects.toThrow("out of retries");
    await tick(1);
    await tick(2);
    expect(sent).toBe(1);
    // A pass that vanished without a word is mailed too, once it cannot still be running.
    db.seed("scans", [row({ id: "w2" })]);
    await tick(1);
    expect(sent).toBe(1);
    await tick(3);
    expect(sent).toBe(2);
  });

  it("a failed first try sends nothing, and the retake's mail is the measured one", async () => {
    const { owedMails, sendOwedMail } = await import("../../../src/lib/mail/weekly/owed");
    const sweep = async (hours: number) => { for (const mail of await owedMails(tickAt(hours))) await sendOwedMail({ ...mail, now: tickAt(hours) }); };
    db.seed("scans", [row({ status: "failed" })]);
    await sweep(0);
    expect([sent, stands(), await owedMails(tickAt(1))]).toEqual([0, ["not-measured"], []]);
    Object.assign(db.rows("scans")[0]!, { status: "done", finished_at: tickAt(1).toISOString() });
    await sweep(1);
    expect(sent, "the retake is still planning the week").toBe(0);
    await mailOwed({ siteId, scanId: "w1" });
    await sweep(2);
    expect([sent, Date.now() - Date.parse(String(db.rows("scans")[0]!.digest_sent_at)) < 60_000], "stamped when sent, not at the tick's own clock").toEqual([1, true]);
  });

  it("each skip stores its reason, and the owner's digest names the site", async () => {
    const skips: [string, () => void][] = [
      ["switched-off", () => Object.assign(db.rows("users")[0]!, { notify: { weekly: false } })],
      ["no-account", () => db.seed("users", [])],
      ["access-ended", () => setBillingStore(payingStore(() => false, supabaseBillingStore()))],
    ];
    for (const [reason, skip] of skips) {
      db.seed("users", [{ id: "u1", email: "dana@example.com", name: "Dana", notify: {} }]);
      await mailOwed({ siteId, scanId: "w1" });
      skip();
      await tick(1).catch((error: unknown) => { throw new Error(`${reason}: ${String(error)}`); });
      expect([sent, stands()]).toEqual([0, [reason]]);
      expect((await marketWeekSection(new Date("2026-12-23T07:00:00Z")))?.week?.unmailed).toEqual([{ domain: "bakery.example", reason }]);
    }
  });
});
