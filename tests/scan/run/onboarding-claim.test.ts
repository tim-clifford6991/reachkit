// tests/scan/run/onboarding-claim.test.ts — issue 750
//
// Owner ruling, 2026-09-16: the deep pass's `scans` row is claimed when
// setup accepts the founder's address, the rival suggestion spends against
// it, and the pass adopts it. What this suite holds is the row itself: one
// per site however many times it is claimed, the address it is for moving
// with the founder's, and a pass that has ended never re-opened.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { account, memoryBillingStore, newMemoryBilling, payingStore, site as billed } from "../../account/billing/memory-store";
import { setBillingStore } from "../../stores";
import { EMPTY_STORED_MARKET } from "@/lib/market/infer/types";
import { fakeDb, type FakeDb } from "../deep/fake-db";

applyEnvFixture();

let db: FakeDb = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const sent = vi.fn<(...a: unknown[]) => Promise<void>>(async () => {});
vi.mock("@/jobs/client", async (original) => ({ ...(await original<object>()), sendSubjectEvents: (...a: unknown[]) => sent(...a) }));

const { claimOnboardingPass } = await import("../../../src/lib/scan/run");
const { weeklyRefresh } = await import("@/jobs/weekly-refresh");
const { passesOwed, pickUpPass, remeasureChanged, startRemeasure } = await import("@/lib/scan/deep/remeasure");
const { readSiteAgain, readStands } = await import("@/lib/site-profile/read-again");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeEach(() => {
  db = fakeDb({ scans: [] });
  setBillingStore(payingStore());
  sent.mockClear();
});

describe("claimOnboardingPass — one onboarding row per site", () => {
  it("inserts one running deep row for the site, at the address given, and answers its id", async () => {
    const id = await claimOnboardingPass({ siteId: "site-1", domain: "founder.com" });
    expect(id).toMatch(UUID);
    expect(db.tables.scans).toEqual([
      { id, domain: "founder.com", tier: "deep", status: "running", site_id: "site-1" },
    ]);
  });

  it("a second claim — a new address, a racing request, the pass itself — adds no row and moves the address", async () => {
    const first = await claimOnboardingPass({ siteId: "site-1", domain: "founder.com" });
    const second = await claimOnboardingPass({ siteId: "site-1", domain: "renamed.com" });
    expect(second).toBe(first);
    expect(db.tables.scans).toHaveLength(1);
    expect(db.tables.scans![0]).toMatchObject({ id: first, domain: "renamed.com", status: "running" });
  });

  it("two sites never share a row", async () => {
    const one = await claimOnboardingPass({ siteId: "site-1", domain: "founder.com" });
    const two = await claimOnboardingPass({ siteId: "site-2", domain: "founder.com" });
    expect(one).not.toBe(two);
    expect(db.tables.scans).toHaveLength(2);
  });

  it("a pass that has ended is not re-opened, so the pass started for it adopts nothing", async () => {
    const id = await claimOnboardingPass({ siteId: "site-1", domain: "founder.com" });
    Object.assign(db.tables.scans![0]!, { status: "done" });
    await expect(claimOnboardingPass({ siteId: "site-1", domain: "other.com" })).resolves.toBe(id);
    expect(db.tables.scans).toHaveLength(1);
    expect(db.tables.scans![0]).toMatchObject({ status: "done", domain: "founder.com" });
  });

  it("an address that is not a domain claims nothing", async () => {
    await expect(claimOnboardingPass({ siteId: "site-1", domain: "not a domain" })).rejects.toThrow();
    expect(db.tables.scans).toHaveLength(0);
  });

  it("a first pass for a domain with no public suffix stops once: it resolves, so the queue never retries it", async () => {
    const outcome = await weeklyRefresh.perSubject!({ data: { siteId: "s", domain: "x.example", first: true, again: true }, now: new Date(), attempt: 0 });
    expect(outcome).toEqual({ outcome: "stopped", subjectId: "s", by: "domain_unlisted" });
    expect(db.tables.scans).toHaveLength(0);
  });

  it("one change is checked in seven days: the first setup and a failed pass are not counted, and a second claims no row", async () => {
    const now = new Date("2026-11-24T12:00:00Z"), pass = (id: string, d: number, over = {}) => ({ id, domain: "founder.com", tier: "deep", status: "done", site_id: "site-1", created_at: new Date(now.getTime() - d * 86_400_000).toISOString(), ...over });
    const press = () => startRemeasure({ siteId: "site-1", domain: "founder.com", now });
    const setup = pass("setup", 3, { status: "degraded", stopped_reason: "time_ceiling" }), uncounted = [setup, pass("repeat", 2.9, { remeasure_of: "setup" }), pass("dead", 1, { status: "failed" })];
    db = fakeDb({ scans: [...uncounted], sites: [{ id: "site-1", setup_stage: null }] });
    expect(await press()).toMatchObject({ started: true });
    db = fakeDb({ scans: [...uncounted, pass("change", 2)], sites: [{ id: "site-1", setup_stage: null }] });
    expect(await press()).toEqual({ started: false, because: "weekly_limit" });
    expect([db.tables.scans!.length, sent.mock.calls.length]).toEqual([4, 1]);
    db.tables.scans = [pass("setup", 30), pass("change", 7.1)];
    expect(await press()).toMatchObject({ started: true });
  });

  it("Read My Site Again Now sends one read a day, never a check, and touches no scan, plan or competitor", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-24T12:00:00Z") });
    const site = { id: "site-1", domain: "founder.com", category: "plumbing", competitors: ["rival.com"], setup_stage: null }, topics = [{ id: "o1", site_id: "site-1", status: "scheduled" }];
    db = fakeDb({ scans: [], sites: [{ ...site }], opportunities: topics.map((row) => ({ ...row })) });
    const press = () => readSiteAgain({ siteId: "site-1", domain: "founder.com" });
    expect(await press()).toEqual({ started: true });
    const events = sent.mock.calls[0]![1] as { data: Record<string, unknown> }[], asked = new Date(db.tables.ops_events![0]!.at as string), later = (minutes: number) => new Date(asked.getTime() + minutes * 60_000);
    expect(events.map((event) => event.data)).toEqual([{ siteId: "site-1", read: true }]);
    const nextAt = new Date("2026-11-25T00:00:00Z");
    expect(await press()).toEqual({ started: false, because: "read_today", nextAt });
    const stands = async (readAt: Date | null, now: Date) => (await readStands("site-1", readAt, now)).state;
    expect([await stands(null, later(1)), await stands(later(-1), later(1)), await stands(later(1), later(2)), await stands(null, new Date(nextAt.getTime() + 600_000))]).toEqual(["reading", "reading", "read", "ready"]);
    expect(await weeklyRefresh.perSubject!({ data: events[0]!.data, now: new Date(), attempt: 0 })).toEqual({ outcome: "ran", subjectId: "site-1" });
    expect([sent.mock.calls.length, db.tables.scans, db.tables.sites, db.tables.opportunities]).toEqual([1, [], [site], topics]);
    vi.useRealTimers();
  });

  it("a change saved while a check ran starts one check after it, and a check nothing changed under starts none", async () => {
    const now = { id: "site-1", domain: "founder.com", category: "plumbing", country: "GB", language: "en", competitors: [], market: null };
    const before = { domain: "founder.com", category: "plumbing", country: "GB", language: "en", competitors: [], stored: { ...EMPTY_STORED_MARKET, lastChange: null } };
    db = fakeDb({ scans: [{ id: "p1", country: "GB" }], sites: [now] });
    for (const same of [before, { ...before, country: null, language: null }]) expect(await remeasureChanged({ siteId: "site-1", scanId: "p1", before: same })).toBeNull();
    const overtaken = { siteId: "site-1", scanId: "p1", before: { ...before, country: "US" } };
    expect(await remeasureChanged(overtaken)).toMatchObject({ started: true });
    expect(await remeasureChanged(overtaken)).toMatchObject({ started: false });
    expect([db.tables.scans!.length, sent.mock.calls.length]).toEqual([2, 1]);
    // The market was concluded, then the customer named another; a later step concluded that name, which no search measured.
    db = fakeDb({ scans: [{ id: "p1", country: "GB", category: "plumbing" }], sites: [{ ...now, category: "bakery", market: { current: { category: "bakery" }, categoryOverridden: true } }] });
    expect(await remeasureChanged({ siteId: "site-1", scanId: "p1", before })).toMatchObject({ started: true });
    db = fakeDb({ scans: [{ id: "p1", country: "GB", category: "bakery" }], sites: db.tables.sites! });
    expect(await remeasureChanged({ siteId: "site-1", scanId: "p1", before })).toBeNull();
    // The site had no country, this check read US, and the customer saved GB meanwhile.
    db = fakeDb({ scans: [{ id: "p1", country: "US" }], sites: [now] });
    expect(await remeasureChanged({ siteId: "site-1", scanId: "p1", before: { ...before, country: null, language: null } })).toMatchObject({ started: true });
  });

  it("a first pass spend stopped under a change waits for the next day, and then gets one check, the tick's", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-24T20:00:00Z") });
    const id = await claimOnboardingPass({ siteId: "site-1", domain: "founder.com" });
    Object.assign(db.tables.scans![0]!, { status: "degraded", stopped_reason: "spend_ceiling", created_at: "2026-11-24T10:00:00Z", finished_at: "2026-11-24T10:10:00Z" });
    db.tables.sites = [{ id: "site-1", domain: "founder.com", category: "bakery", country: "GB", language: "en", competitors: [], market: null, setup_completed_at: "2026-11-24T10:00:00Z" }];
    const changed = { siteId: "site-1", scanId: id, before: { domain: "founder.com", category: "cafe", country: "GB", language: "en", competitors: [], stored: { ...EMPTY_STORED_MARKET, lastChange: null } } };
    expect([await remeasureChanged(changed), await passesOwed(new Date())]).toEqual([null, []]);
    vi.setSystemTime(new Date("2026-11-25T00:30:00Z"));
    expect(await passesOwed(new Date())).toEqual([id]);
    expect(await remeasureChanged(changed)).toBeNull();
    await pickUpPass(id);
    // That check died: it was still the pass's one.
    Object.assign(db.tables.scans![1]!, { status: "failed", finished_at: "2026-11-25T01:00:00Z" });
    vi.setSystemTime(new Date("2026-11-25T06:00:00Z"));
    expect(await passesOwed(new Date())).toEqual([]);
    await pickUpPass(id);
    expect([db.tables.scans!.length, sent.mock.calls.length]).toEqual([2, 1]);
    vi.useRealTimers();
  });

  it("a corrected address's pass that died is measured again once, though the address before it was measured", async () => {
    const id = await claimOnboardingPass({ siteId: "site-1", domain: "old.com" }), at = (h: number) => new Date(Date.parse("2026-11-24T00:00:00Z") + h * 3_600_000);
    Object.assign(db.tables.scans![0]!, { status: "done", remeasure_of: null, created_at: at(5).toISOString(), finished_at: at(5).toISOString() });
    db.tables.scans!.push({ id: "p2", site_id: "site-1", domain: "founder.com", tier: "deep", status: "running", remeasure_of: null, created_at: at(6).toISOString() });
    db.tables.sites = [{ id: "site-1", domain: "founder.com", setup_completed_at: at(5).toISOString() }];
    expect(await passesOwed(at(10))).toEqual(["p2"]);
    await pickUpPass("p2", at(10));
    await pickUpPass("p2", at(10));
    Object.assign(db.tables.scans![2]!, { status: "failed", created_at: at(10).toISOString(), finished_at: at(11).toISOString() });
    expect([db.tables.scans!.map((row) => [row.id === id, row.domain, row.status]), db.tables.scans![2]!.remeasure_of, await passesOwed(at(20)), sent.mock.calls.length]).toEqual([[[true, "old.com", "done"], [false, "founder.com", "failed"], [false, "founder.com", "failed"]], "p2", [], 1]);
  });

  it("a press that dies after the check a changed website started measured it well is owed no other pass", async () => {
    const id = await claimOnboardingPass({ siteId: "site-1", domain: "old.com" }), at = (h: number) => new Date(Date.parse("2026-11-24T00:00:00Z") + h * 3_600_000).toISOString();
    Object.assign(db.tables.scans![0]!, { status: "done", remeasure_of: null, created_at: at(5), finished_at: at(5) });
    const pass = { site_id: "site-1", domain: "founder.com", tier: "deep" };
    db.tables.scans!.push({ ...pass, id: "p2", status: "done", remeasure_of: id, created_at: at(6), finished_at: at(6) }, { ...pass, id: "p3", status: "running", remeasure_of: null, created_at: at(20) });
    db.tables.sites = [{ id: "site-1", domain: "founder.com", setup_completed_at: at(5) }];
    expect(await passesOwed(new Date(at(24)))).toEqual(["p3"]);
    await pickUpPass("p3", new Date(at(24)));
    expect([db.tables.scans!.map((row) => row.status), await passesOwed(new Date(at(30))), sent.mock.calls.length]).toEqual([["done", "done", "failed"], [], 0]);
  });

  it("a website changed again before its check began is checked at the address it has now", async () => {
    db = fakeDb({ scans: [{ id: "p1", domain: "old.com", tier: "deep", status: "running", site_id: "site-1", created_at: new Date().toISOString() }], sites: [{ id: "site-1", domain: "founder.com" }] });
    await weeklyRefresh.perSubject!({ data: { siteId: "site-1", domain: "old.com", first: true, again: true }, now: new Date(), attempt: 0 });
    expect(db.tables.scans!.map((row) => [row.domain, row.status])).toEqual([["old.com", "failed"], ["founder.com", "running"]]);
  });

  it.each([
    ["ended", { plan_status: "canceled", paid_through: "2026-01-01T00:00:00Z" }],
    ["past_due", { plan_status: "past_due" }],
  ] as const)("an account whose access is %s measures nothing", async (cause, over) => {
    const owner = account({ id: "u-1", ...over }), billing = newMemoryBilling();
    billing.users.push(owner);
    billing.sites.push(billed({ id: "site-1", user_id: "u-1", owner_paid_through: owner.paid_through }));
    db = fakeDb({ scans: [], sites: [{ id: "site-1", user_id: "u-1", domain: "founder.com", setup_completed_at: null, category: "plumbing" }] });
    setBillingStore(memoryBillingStore(billing));
    expect(await startRemeasure({ siteId: "site-1", domain: "founder.com", category: "roofing" })).toEqual({ started: false, because: "no_access", cause });
    expect([db.tables.scans, db.tables.sites![0]!.category]).toEqual([[], "plumbing"]);
    await claimOnboardingPass({ siteId: "site-1", domain: "founder.com" });
    // Queued while it had access, started after: the claimed row and the stage are closed, and nothing is measured or sent.
    setBillingStore(memoryBillingStore(billing));
    db.tables.fetches = [];
    for (const again of [false, true]) {
      Object.assign(db.tables.scans![0]!, { status: "running" });
      Object.assign(db.tables.sites![0]!, { setup_stage: "reading_your_site" });
      await weeklyRefresh.perSubject!({ data: { siteId: "site-1", domain: "founder.com", first: true, again }, now: new Date(), attempt: 0 });
      expect([db.tables.scans!.map((row) => row.status), db.tables.sites![0]!.setup_stage, db.tables.fetches, sent.mock.calls.length]).toEqual([["failed"], null, [], 0]);
    }
  });

  it.each([
    ["died or was stopped by the kill switch", { status: "running" }, 0],
    ["was stopped by the day's spend", { status: "degraded", stopped_reason: "spend_ceiling", finished_at: "2026-11-24T05:10:00Z" }, 24],
  ])("a first pass that %s is measured again once, however often the tick asks", async (_how, ended, laterH) => {
    const at = (h: number) => new Date(Date.parse("2026-11-24T00:00:00Z") + h * 3_600_000);
    const id = await claimOnboardingPass({ siteId: "site-1", domain: "founder.com" });
    Object.assign(db.tables.scans![0]!, { created_at: at(5).toISOString(), ...ended });
    db.tables.sites = [{ id: "site-1", domain: "founder.com", setup_completed_at: at(5).toISOString() }];
    expect(await passesOwed(at(7))).toEqual([]);
    const due = at(9 + laterH);
    expect([await passesOwed(at(7 + laterH)), await passesOwed(due)]).toEqual([laterH === 0 ? [] : [id], [id]]);
    await Promise.all([pickUpPass(id, due), pickUpPass(id, due)]);
    await pickUpPass(id, due);
    const second = db.tables.scans![1]!;
    expect([db.tables.scans!.map((row) => [row.status, row.remeasure_of]), sent.mock.calls.length]).toEqual([[[ended.status === "running" ? "failed" : "degraded", undefined], ["running", id]], 1]);
    // The second dies too: it is ended, and starts nothing.
    Object.assign(second, { created_at: due.toISOString() });
    expect(await passesOwed(new Date(due.getTime() + 4 * 3_600_000))).toEqual([second.id]);
    await pickUpPass(second.id as string, new Date(due.getTime() + 4 * 3_600_000));
    expect([db.tables.scans!.map((row) => row.status).at(-1), await passesOwed(new Date(due.getTime() + 5 * 3_600_000)), sent.mock.calls.length]).toEqual(["failed", [], 1]);
  });
});
