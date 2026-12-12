// tests/publish/ceilings/ceilings.test.ts — BUILD §9's day ceiling.
//
// No more than one publishes in any calendar day, counted in the time zone
// the customer set, whatever their settings or plan would otherwise allow.
//
// The archived plan is WO-211.
import "../../generate/env";
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, installSiteSpendRpc, installTransitionRpc, type Row } from "../harness";
import { toolUseMessage } from "../../llm/fixtures";
import { report } from "../../generate/fixtures";
import dogfood from "../../generate/fixtures/dogfood-drafts-2026-10.min.json";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));

import { ceilingRoom, startOfLocalDay, startOfNextLocalDay } from "@/lib/publish/ceilings";
import { correctChangedFacts } from "@/lib/fact-changes";
import { editWins, stopFactChange, weekNotices } from "@/lib/fact-changes/stop";
import { corrected } from "@/lib/fact-changes/correct";
import { changedPages, factChanges, lastTwoReads, type Answer } from "@/lib/fact-changes/detect";
import { mentionsOn } from "@/lib/fact-changes/match";
import { dueApprovals, enterReview, publishDueAt } from "@/lib/publish/attempt/window";
import { textRowOf } from "@/lib/measure/text-store";
import { rewriteChangedFact } from "@/lib/fact-changes/rewrite";
import { CAPS } from "@/lib/config/constants";
import { DAY_PAGE_C } from "@/lib/generate/cost";
import { transition } from "@/lib/publish/machine";
import { addressKey, stoppedRefreshes } from "@/lib/publish/take-down/standing";

const ZONE = "America/New_York";

function site(over: Row = {}): Row {
  return { id: "s1", timezone: ZONE, mode: "autopilot", veto_hours: 24, publishing_enabled: true, ...over };
}

function publishedAt(iso: string, siteId = "s1"): Row {
  return { id: `p-${iso}-${siteId}`, site_id: siteId, published_at: iso, destination: "hosted" };
}

beforeEach(() => {
  db.reset();
  db.seed("sites", [site()]);
  db.seed("publications", []);
});

describe("the day boundary is the customer's midnight, not UTC's", () => {
  // 2026-09-15 01:30 UTC is still 2026-09-14 21:30 in New York.
  const lateNightUtc = new Date("2026-09-15T01:30:00.000Z");

  it("a page published at 21:30 local blocks a second one at 22:00 local the same day", async () => {
    db.seed("publications", [publishedAt("2026-09-15T01:30:00.000Z")]);
    const room = await ceilingRoom("s1", new Date("2026-09-15T02:00:00.000Z"));
    expect(room).toMatchObject({ room: false, blockedBy: "day" });
  });

  it("the same page does not block one published after the customer's midnight", async () => {
    db.seed("publications", [publishedAt("2026-09-15T01:30:00.000Z")]);
    // 2026-09-15 05:00 UTC is 01:00 on the 15th in New York — a new day.
    const room = await ceilingRoom("s1", new Date("2026-09-15T05:00:00.000Z"));
    expect(room).toEqual({ room: true });
  });

  it("startOfLocalDay lands on the customer's own midnight", () => {
    const start = startOfLocalDay(lateNightUtc, ZONE);
    expect(start.toISOString()).toBe("2026-09-14T04:00:00.000Z");
  });

  it("nextFreeAt on a day refusal is the customer's next midnight", async () => {
    db.seed("publications", [publishedAt("2026-09-15T01:30:00.000Z")]);
    const room = await ceilingRoom("s1", new Date("2026-09-15T02:00:00.000Z"));
    if (room.room || room.blockedBy !== "day") throw new Error("expected a day refusal");
    expect(room.nextFreeAt.toISOString()).toBe(startOfNextLocalDay(lateNightUtc, ZONE).toISOString());
    expect(room.nextFreeAt.toISOString()).toBe("2026-09-15T04:00:00.000Z");
  });
});

describe("the day ceiling", () => {
  const MONDAY = new Date("2026-09-14T14:00:00.000Z");

  it("neither blocked: there is room", async () => {
    expect(await ceilingRoom("s1", MONDAY)).toEqual({ room: true });
  });

  it("one already published today blocks, whatever went out earlier in the week", async () => {
    db.seed("publications", [
      publishedAt("2026-09-14T13:00:00.000Z"),
      ...["08", "09", "10", "11", "12"].map((d) => publishedAt(`2026-09-${d}T13:00:00.000Z`)),
    ]);
    expect(await ceilingRoom("s1", MONDAY)).toMatchObject({ room: false, blockedBy: "day" });
  });

  it("eight in one day is refused by the day", async () => {
    db.seed("publications", [
      ...Array.from({ length: 8 }, (_, i) =>
        publishedAt(`2026-09-14T${String(10 + i).padStart(2, "0")}:00:00.000Z`)
      ),
    ]);
    expect(await ceilingRoom("s1", MONDAY)).toMatchObject({ blockedBy: "day" });
  });

  it("another site's publications do not count against this one", async () => {
    db.seed("publications", [publishedAt("2026-09-14T13:00:00.000Z", "s2")]);
    expect(await ceilingRoom("s1", MONDAY)).toEqual({ room: true });
  });

  it("a claimed row that never published counts against neither ceiling", async () => {
    db.seed("publications", [
      { id: "p-claimed", site_id: "s1", published_at: null, destination: "hosted" },
    ]);
    expect(await ceilingRoom("s1", MONDAY)).toEqual({ room: true });
  });
});

describe("no settings value raises either ceiling", () => {
  it("every publishing column on the site is written, and the refusal is unchanged", async () => {
    db.seed("sites", [
      site({
        mode: "autopilot",
        veto_hours: 0,
        publishing_enabled: true,
        publishes_per_day: 99,
        publishes_per_week: 99,
        plan: "unlimited",
      }),
    ]);
    db.seed("publications", [publishedAt("2026-09-14T13:00:00.000Z")]);
    expect(await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"))).toMatchObject({
      room: false,
      blockedBy: "day",
    });
  });

  it("the module reads no per-site column that could hold a rate", async () => {
    db.queries.length = 0;
    await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"));
    const siteReads = db.queries.filter((q) => q.table === "sites");
    expect(siteReads.map((q) => q.columns)).toEqual(["timezone"]);
  });
});

describe("issue #792 — a ceiling that cannot be counted holds, never counts nothing", () => {
  it("publications that cannot be read hold the page, even with a page already out today", async () => {
    db.seed("publications", [publishedAt("2026-09-14T13:00:00.000Z")]);
    db.unreadable.add("publications");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect(await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"))).toEqual({
        room: false,
        blockedBy: "unreadable",
      });
      expect(JSON.parse(String(warned.mock.calls[0]?.[0]))).toMatchObject({
        event: "publish_ceiling_unreadable",
        table: "publications",
      });
    } finally {
      warned.mockRestore();
    }
  });

  it("a site read that errors is unreadable, not a site with no zone", async () => {
    db.unreadable.add("sites");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"))).toEqual({
      room: false,
      blockedBy: "unreadable",
    });
  });
});

describe.each(["owner@example.com", "customer@example.com"])("a changed fact's corrections for %s, run twice (SPEC §7)", (email) => {
  const LIVE = "https://content.reachkit.app/aeo-vs-geo";
  const page = dogfood.drafts.find((row) => row.id.startsWith("b8c28f61"))!;
  const read = (id: string, scan: string, at: string, sentence: string) => {
    const html = `<html><head><title>Pricing</title></head><body><main><h1>Pricing</h1><p>${sentence}</p></main></body></html>`;
    const fetch = { id, scan_id: scan, source: "egress.safeFetch", cache_key: "https://reachkit.app/pricing", created_at: at, cost_cents: 0, payload: { url: "https://reachkit.app/pricing", status: 200, html, bytes: html.length, readAt: at } };
    return [fetch, { fetch_id: id, scan_id: scan, text_version: "t1", ...textRowOf(fetch.source, fetch.payload) }] as const;
  };
  // The ledger's `created_at` is the column's default in production; the fake stores none, so each pass stamps it.
  const pass = (now: string, scanId = "scan-2") => (db.rows("fetches").forEach((row) => void (row.created_at ??= new Date().toISOString())), correctChangedFacts({ siteId: "s1", domain: "reachkit.app", scanId, now: new Date(now), untilMs: Date.now() + 60_000 }));
  const readLater = (text: string, id = "f-3") => {
    const [fetch, row] = read(id, "scan-3", `2026-12-1${id.slice(2)}T04:00:00.000Z`, text);
    db.seed("scans", [...db.rows("scans"), { id: "scan-3", site_id: "s1", domain: "reachkit.app", created_at: "2026-12-14T04:00:00.000Z" }]); db.seed("fetches", [...db.rows("fetches"), fetch]); db.seed("fetch_text", [...db.rows("fetch_text"), row]);
  };
  let dated = "";
  const versions = () => db.rows("drafts").filter((row) => (row.meta as { correction?: unknown } | null)?.correction !== undefined);

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    installTransitionRpc(db);
    installSiteSpendRpc(db);
    db.rpcs.set("fetches_spend_since", () => 0);
    dated = "ReachKit is €59 a month if you start by 15 Jan 2027, and €79 for new customers from 16 Jan.";
    createMock.mockReset().mockImplementation(async (request: { tools?: { name: string }[] }) => request.tools?.[0]?.name === "generate_fact_change" ? toolUseMessage({ changes: [{ page: 0, kind: "price", unit: "€", old: ["49"], now: dated }] }, 300, 60, "generate_fact_change") : toolUseMessage({ spans: Array.from({ length: 12 }, (_, id) => ({ id, text: dated })) }, 300, 60, "generate_fact_correct"));
    const [first, firstText] = read("f-0", "scan-1", "2026-11-23T04:00:00.000Z", "ReachKit is €49 a month.");
    const [old, oldText] = read("f-1", "scan-1", "2026-11-30T04:00:00.000Z", "ReachKit is €49 a month.");
    const [now, nowText] = read("f-2", "scan-2", "2026-12-07T04:00:00.000Z", "ReachKit is €59 a month if you start by 15 Jan 2027, and €79 for new customers from 16 Jan.");
    db.seed("users", [{ id: "u1", email }]);
    db.seed("sites", [site({ user_id: "u1", domain: "reachkit.app", publish_time: "09:00", competitors: ["otterly.ai", "Profound"] })]);
    db.seed("destinations", [{ id: "d1", site_id: "s1", kind: "hosted", deleted_at: null }]);
    db.seed("scans", [{ id: "scan-1", site_id: "s1", domain: "reachkit.app", created_at: "2026-11-30T04:00:00.000Z" }, { id: "scan-2", site_id: "s1", domain: "reachkit.app", created_at: "2026-12-07T04:00:00.000Z", report: report() }]);
    db.seed("fetches", [first, old, now]);
    db.seed("fetch_text", [firstText, oldText, nowText]);
    db.seed("opportunities", [{ id: page.opportunity_id, site_id: "s1", family: "write", type: "keyword_page", status: "done", target_query: "aeo vs geo", target_ref: "aeo-vs-geo", proposed_slug: "aeo-vs-geo", evidence: { family: "write", query: "aeo vs geo" }, acceptance: { form: "top20", query: "aeo vs geo" } }]);
    db.seed("drafts", [{ ...page, site_id: "s1", state: "published", scheduled_for: "2026-10-25" }]);
    db.seed("publications", [{ id: "p-live", site_id: "s1", draft_id: page.id, live_url: LIVE, published_at: "2026-10-25T07:00:00.000Z", unpublished_at: null, destination: "hosted" }]);
  });

  it("a pass on the third read of a changed text raises its set, and a later pass is served the stored answer", async () => {
    readLater(dated); readLater(dated, "f-4"); await pass("2026-12-14T05:00:00.000Z", "scan-3"); db.seed("scans", [...db.rows("scans"), { id: "scan-4", site_id: "s1", domain: "reachkit.app", created_at: "2026-12-15T04:00:00.000Z" }]); await pass("2026-12-15T05:00:00.000Z", "scan-4");
    expect([createMock.mock.calls.filter(([request]) => request.tools?.[0]?.name === "generate_fact_change").length, db.rows("fact_changes").length]).toEqual([1, 1]);
  });

  it.each([["a malformed answer", { changes: "none" }], ["an answer code drops", { changes: [{ page: 0, kind: "price", unit: "€", old: ["49"], now: "€59 a month." }] }]])("%s raises no set and the pass completes", async (_, answer) => {
    createMock.mockReset().mockResolvedValue(toolUseMessage(answer, 300, 60, "generate_fact_change"));
    expect([await pass("2026-12-07T05:00:00.000Z"), db.rows("fact_changes").length, versions().length]).toEqual([{ left: 0 }, 0, 0]);
  });

  it("stores one set, one undated version of the page, one detection call and one correction call; a later run after it publishes adds nothing", async () => {
    await pass("2026-12-07T05:00:00.000Z");
    const deadline = versions()[0]?.veto_deadline;
    await pass("2026-12-07T05:10:00.000Z");
    expect([db.rows("fact_changes").length, versions().length, createMock.mock.calls.length, versions()[0]?.veto_deadline]).toEqual([1, 1, 2, deadline]);
    expect(versions().map((row) => [row.scheduled_for, (row.meta as { datedAs?: string }).datedAs])).toEqual([[null, "2026-10-25T07:00:00.000Z"]]);
    const version = versions()[0]!;
    Object.assign(version, { state: "published" });
    db.seed("publications", [...db.rows("publications"), { id: "p-fix", site_id: "s1", draft_id: version.id, live_url: LIVE, published_at: "2026-12-07T09:00:00.000Z", unpublished_at: null, destination: "hosted" }]);
    expect(await ceilingRoom("s1", new Date("2026-12-07T15:00:00.000Z"))).toEqual({ room: true });
    await pass("2026-12-08T05:00:00.000Z");
    expect([db.rows("fact_changes").length, versions().length, createMock.mock.calls.length]).toEqual([1, 1, 2]);
  });

  // This fixture fails today's battery in the fake world, so its version is brought to where a passing one stands.
  const entered = async () => {
    await pass("2026-12-07T05:00:00.000Z");
    const version = Object.assign(versions()[0]!, { state: "generating", hard_rules_passed: true, rule_failures: null, transitions: [], approved_at: null });
    expect(await enterReview({ draftId: String(version.id), at: new Date("2026-12-07T05:00:00.000Z") })).toEqual({ kind: "entered", told: true });
    const set = db.rows("fact_changes")[0]!;
    set.pages = (set.pages as Row[]).map((one) => ({ ...one, outcome: "corrected" }));
    return version;
  };

  it.runIf(email !== "owner@example.com")("a set stored under the old key format, its version in review, raised again is confirmed: it waits on, with no second version", async () => {
    const version = await entered(), key = "a6de437b9f8ff11da5b8d13090a15c7c";
    Object.assign(db.rows("fact_changes")[0]!, { set_key: key }); Object.assign((version.meta as { correction: Row }).correction, { sets: [key] }); await pass("2026-12-14T05:00:00.000Z");
    expect([db.rows("fact_changes").length, versions().length, version.state]).toEqual([2, 1, "in_review"]);
  });

  it.runIf(email !== "owner@example.com").each([["no page", () => db.seed("fetch_text", db.rows("fetch_text").filter((row) => row.fetch_id === "f-2"))], ["another page", () => Object.assign(db.rows("fact_changes")[0]!, { source_url: "https://reachkit.app/other" })]] as const)("a pass that judges %s leaves the set's waiting version in review", async (_, unjudged) => {
    const version = await entered(); unjudged(); db.seed("fetches", db.rows("fetches").filter((row) => row.source !== "generate.fact_change")); createMock.mockResolvedValue(toolUseMessage({ changes: [] }, 300, 60, "generate_fact_change")); await pass("2026-12-08T05:00:00.000Z");
    expect(version.state).toBe("in_review");
  });

  it.runIf(email !== "owner@example.com")("a waiting version whose set a later judgement does not confirm is set aside, and its live page stays byte for byte", async () => {
    const version = await entered(), live = structuredClone(db.rows("drafts").find((row) => row.id === page.id)!);
    db.seed("fetches", db.rows("fetches").filter((row) => row.source !== "generate.fact_change")); createMock.mockResolvedValue(toolUseMessage({ changes: [] }, 300, 60, "generate_fact_change")); await pass("2026-12-08T05:00:00.000Z");
    expect([version.state, db.rows("drafts").find((row) => row.id === page.id), db.rows("publications").map((row) => [row.id, row.unpublished_at])]).toEqual(["skipped", live, [["p-live", null]]]);
  });

  it.runIf(email !== "owner@example.com")("waits out one window with no page-ready mail, and its one link stops the whole set and keeps the topic", async () => {
    const version = await entered(), goes = (await publishDueAt(String(version.id)))!.at.getTime();
    expect([version.state, goes >= Date.parse("2026-12-08T05:00:00.000Z")]).toEqual(["in_review", true]);
    expect(await dueApprovals(new Date(goes - 60_000))).toEqual([]);
    expect(version.told ?? null).toBeNull();
    expect((await dueApprovals(new Date(goes))).map((due) => due.draftId)).toEqual([version.id]);
    // Read back inside its window for the Monday line and the stop.
    Object.assign(version, { state: "in_review", approved_at: null, approved_by: null });
    const [notice] = await weekNotices("s1", "scan-2");
    expect([notice?.n, notice?.done]).toEqual([1, false]);
    const token = decodeURIComponent(notice!.stopPath!.slice("/veto/".length)), topic = { ...db.rows("opportunities")[0] };
    expect(await stopFactChange(token)).toMatchObject({ ok: false, reason: "used" });
    expect([version.state, db.rows("opportunities")[0]]).toEqual(["skipped", topic]);
    expect(await stopFactChange(token)).toMatchObject({ ok: false, reason: "used" });
    await pass("2026-12-14T05:00:00.000Z");
    expect([versions().length, await weekNotices("s1", "scan-3")]).toEqual([1, []]);
  });

  it.runIf(email !== "owner@example.com")("its page about the fact is rewritten once a site-week, only from what the date left: none at the site's cap, then one write over two ticks and a second day", async () => {
    Object.assign(await entered(), { state: "published" });
    const scan = report().scanId, set = db.rows("fact_changes")[0]!;
    db.seed("scans", [...db.rows("scans"), { id: scan, site_id: "s1", domain: "reachkit.app" }]);
    db.seed("publications", [...db.rows("publications"), { id: "p-fix", site_id: "s1", draft_id: versions()[0]!.id, live_url: LIVE, published_at: "2026-12-08T09:00:00.000Z", unpublished_at: null, destination: "hosted" }]);
    Object.assign(set, { applied_at: "2026-12-07T05:00:00.000Z", pages: (set.pages as Row[]).map((one) => ({ ...one, about: 1 })) });
    Object.assign(db.rows("opportunities")[0]!, { evidence: { family: "write", query: "aeo vs geo", volume: { kind: "measured", value: 90, at: "2026-11-30T00:00:00.000Z" } } });
    const tick = (at: string) => rewriteChangedFact({ siteId: "s1", hour: new Date(at), now: new Date(at) });
    const spent = () => db.rows("fetches").filter((row) => row.scan_id === scan).map((row) => Number(row.cost_cents));
    db.seed("fetches", [...db.rows("fetches"), { id: "cap", scan_id: "scan-1", cost_cents: CAPS.DAILY_SITE_C }]);
    createMock.mockClear();
    // The date's own page left less than one attempt: the lane waits, with no row, no stamp and no cost.
    db.seed("fetches", [...db.rows("fetches"), { id: "own", site_id: "s1", scan_id: "scan-1", activity: "draft", created_at: "2026-12-09T05:10:00.000Z", cost_cents: CAPS.DRAFT_C - DAY_PAGE_C + 1 }]);
    expect([await tick("2026-12-09T05:00:00.000Z"), createMock.mock.calls.length, spent(), db.rows("opportunities").length, (set.pages as Row[])[0]!.rewroteAt]).toEqual(["no_room", 0, [], 1, undefined]);
    db.seed("fetches", db.rows("fetches").filter((row) => row.id !== "own"));
    expect([await tick("2026-12-09T05:00:00.000Z"), createMock.mock.calls.length, spent(), (set.pages as Row[])[0]!.rewroteAt]).toEqual(["no_room", 0, [], undefined]);
    db.seed("fetches", db.rows("fetches").filter((row) => row.id !== "cap"));
    const wrote = await tick("2026-12-09T06:00:00.000Z"), calls = createMock.mock.calls.length;
    expect([await tick("2026-12-09T07:00:00.000Z"), await tick("2026-12-10T05:00:00.000Z"), calls > 0, createMock.mock.calls.length]).toEqual(["this_week", "this_week", true, calls]);
    expect([db.rows("opportunities").filter((row) => row.type === "refresh_page").length, spent().reduce((x, y) => x + y, 0) <= CAPS.DRAFT_C]).toEqual([1, true]);
    // Its stop dismisses the rewrite's own row, leaves the live page's row as it was and keeps the page out of later refreshes.
    // The test writer saves no page, so the version the lane leaves in review is seeded on the row the tick wrote from.
    const lane = Object.assign(db.rows("opportunities").find((row) => row.type === "refresh_page")!, { status: "queued" });
    db.seed("drafts", [...db.rows("drafts"), { ...versions()[0]!, id: "d-rw", state: "in_review", opportunity_id: lane.id, meta: { factRewrite: { set: set.set_key, now: "x" } }, transitions: [] }]);
    await transition("d-rw", "skipped", { kind: "customer", userId: "u1" }, { at: new Date("2026-12-09T08:00:00.000Z") });
    expect([wrote, ...db.rows("opportunities").map((row) => [row.type, row.status]), (await stoppedRefreshes("s1")).has(addressKey(LIVE))]).toEqual(["not_passed", ["keyword_page", "done"], ["refresh_page", "dismissed"], true]);
    // One a set: a second live, corrected page of the same set is not offered the next week.
    const { rewrite, rewroteAt, row, ...first } = (db.rows("fact_changes")[0]!.pages as Row[])[0]!;
    db.seed("publications", [...db.rows("publications"), { id: "p-two", site_id: "s1", draft_id: versions()[0]!.id, live_url: `${LIVE}-2`, published_at: "2026-12-08T09:00:00.000Z", unpublished_at: null, destination: "hosted" }]);
    (db.rows("fact_changes")[0]!.pages as Row[]).push({ ...first, url: `${LIVE}-2` });
    expect([rewrite !== undefined, rewroteAt !== undefined, row !== undefined, await tick("2026-12-16T05:00:00.000Z")]).toEqual([true, true, true, "none"]);
  });

  const unchangedButSpans = (version: Row, live: Row) => String(live.body_md).split("\n").filter((line) => !line.includes("€49")).every((line) => String(version.body_md).split("\n").includes(line));

  it("a correction whose re-check would cut a sentence the change never touched leaves its live page whole", async () => {
    const claim = "Our pricing page covers what is included.", live = db.rows("drafts")[0]!, before = String(live.body_md);
    Object.assign(live, { body_md: `${before}\n\n${claim}` }); Object.assign(db.rows("sites")[0]!, { do_not_claim: [claim] });
    await pass("2026-12-07T05:00:00.000Z");
    expect([String(versions()[0]!.body_md).includes(claim), unchangedButSpans(versions()[0]!, live), live.body_md]).toEqual([true, true, `${before}\n\n${claim}`]);
  });

  it("a correction whose rewritten span the re-check would cut, a do-not-claim sentence, is set aside and its live row unchanged", async () => {
    Object.assign(db.rows("sites")[0]!, { do_not_claim: [dated] }); await pass("2026-12-07T05:00:00.000Z"); expect([(db.rows("fact_changes")[0]!.pages as Row[])[0]!.outcome, versions().map((row) => row.state), db.rows("drafts").find((row) => row.id === page.id)!.body_md]).toEqual(["left:repair", ["needs_attention"], page.body_md]);
  });

  it("a correction whose re-check would cut a sentence from a FAQ answer, keeping its pair and no sources list, leaves its live page whole", async () => {
    const live = db.rows("drafts")[0]!, [first, ...rest] = (live.meta as { faq: { question: string; answer: string }[] }).faq, faq = [{ ...first!, answer: `${first!.answer} The sources given do not say more.` }, ...rest];
    Object.assign(live, { meta: { ...(live.meta as Row), faq } });
    await pass("2026-12-07T05:00:00.000Z");
    expect([(versions()[0]!.meta as { faq: unknown[] }).faq.length, (versions()[0]!.meta as { faq: { answer: string }[] }).faq[0]!.answer.endsWith("The sources given do not say more."), unchangedButSpans(versions()[0]!, live)]).toEqual([faq.length, true, true]);
  });

  it.runIf(email !== "owner@example.com")("the customer's edit of the live page during the window wins: its change never publishes", async () => {
    const version = await entered();
    await editWins("s1", page.id, { kind: "customer", userId: "u1" }, new Date("2026-12-07T06:00:00.000Z"));
    expect([version.state, await dueApprovals(new Date("2026-12-20T00:00:00.000Z"))]).toEqual(["skipped", []]);
    expect(db.rows("fact_changes")[0]!.pages).toMatchObject([{ outcome: "left:edited", live: page.id }]);
    expect(db.rows("publications").map((row) => [row.id, row.unpublished_at])).toEqual([["p-live", null]]);
  });
});

// The stale-facts step at 0¢ (`tests/golden/fact-changes/`): reachkit.app's 30 Nov and 5 Dec reads of /pricing and a
// bakery's German price cut, each with the detection call's recorded answer and one answer code drops (a value no lost
// sentence states, a sentence the read does not), and each page corrected with no rewrite returned, as an unmeasured call leaves it.
describe("stale facts from recorded answers", () => {
  const here = (file: string) => new URL(`../../golden/fact-changes/${file}`, import.meta.url).pathname;
  const read = (url: string, texts: string[]) => texts.map((text, n) => ({ url, text, at: new Date(Date.UTC(2026, 10, 23 + 6 * n)) }));
  const old = readFileSync(here("pricing-2026-11-30.txt"), "utf8"), was = "Roggenbrot 750 g: 4,20 €.", cut = "Roggenbrot 750 g: jetzt 3,50 €, statt 4,20 €.";
  const sites = [
    { name: "reachkit.app", language: "en", reads: read("https://reachkit.app/pricing", [old, old, readFileSync(here("pricing-2026-12-05.txt"), "utf8")]), whose: { name: "ReachKit", domain: "reachkit.app", rivals: ["Analyze AI", "Peec AI", "Otterly", "Profound", "AEO Engine"] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["49"], now: "Start by 15 Jan: €49 a month while you stay. €79 for new customers after." }, { page: 0, kind: "count", unit: "customer", old: ["50"], now: "The first 20 customers who start by 15 Jan." }, { page: 0, kind: "price", unit: "€", old: ["79"], now: "€79 for new customers after." }, { page: 0, kind: "price", unit: "€", old: ["49"], now: "€59 a month." }, { page: 0, kind: "count", unit: "minute", old: ["15"], now: "The founder connects your site with you on a 15-minute call." }, { page: 0, kind: "count", unit: "customer", old: ["50"], now: "Up to 7 pages a week, live on your site." }],
      pages: readdirSync(here("pages")).sort().map((file) => [file.replace(/\.txt$/, ""), readFileSync(here(`pages/${file}`), "utf8")]) },
    { name: "a bakery", language: "de", reads: read("https://baeckerei-example.de/preise", [was, was, cut]), whose: { name: "Bäckerei Example", domain: "baeckerei-example.de", rivals: [] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["4.2"], now: cut }, { page: 0, kind: "price", unit: "€", old: ["3.5"], now: cut }], pages: [["roggenbrot", "Unser Roggenbrot kostet 4,20 € und hält fünf Tage.\n\nEin Brötchen kostet 0,60 €."]] },
    { name: "a plumber", language: "en", reads: read("https://plumber-example.co.uk/prices", ["Call-out fee: £60.\nPrices checked on 15 October 2026.", "Call-out fee: £60.\nPrices checked on 15 October 2026.", "Call-out fee: £75.\nPrices checked on 5 December 2026."]), whose: { name: "Example Plumbing", domain: "plumber-example.co.uk", rivals: [] },
      answers: [{ page: 0, kind: "price", unit: "£", old: ["60"], now: "Call-out fee: £75." }, { page: 0, kind: "count", unit: "october", old: ["15"], now: "Prices checked on 5 December 2026." }], pages: [["boiler-repair", "Our call-out fee is £60, and prices were checked on 15 October 2026."]] },
  ] as const;

  it("golden: the sets the answers make, every mention sent to the call, and no line changed but a swap without a rewrite", async () => {
    const out = ["# Stale facts from recorded answers"];
    for (const site of sites) {
      const sets = factChanges(site.name, changedPages(lastTwoReads(site.reads), site.language), site.answers as readonly Answer[], site.language);
      out.push("", `# ${site.name}`, "", ...sets.map((set) => `- Set: ${set.kind} / ${set.unit} / old ${JSON.stringify(set.old)} / now: ${set.now}`));
      for (const [name, body] of site.pages) {
        const words = { title: "", heading: null, description: null, faq: [], body }, mentions = mentionsOn(words, sets, site.whose, site.language);
        out.push("", `## ${name}`, "", ...mentions.map((m) => `- ${m.place} ${typeof m.fix === "object" ? "swap" : m.fix}: ${m.text.trim()}`), `- Lines changed (swaps only): ${body.split("\n").filter((line) => !corrected(words, mentions, new Map()).words.body.split("\n").includes(line)).length} of ${body.split("\n").length}`);
      }
    }
    await expect(out.join("\n") + "\n").toMatchFileSnapshot(here("facts.md"));
  });
});
