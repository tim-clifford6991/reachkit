// No more than one publishes in any calendar day, counted in the time zone the customer set, whatever their settings or plan would otherwise allow.
import "../../generate/env";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { fakeDb, installSiteSpendRpc, installTransitionRpc, type Row } from "../harness";
import { toolUseMessage } from "../../llm/fixtures";
import { report } from "../../generate/fixtures";
import dogfood from "../../generate/fixtures/dogfood-drafts-2026-10.min.json";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
const { createMock, sitePage, told } = vi.hoisted(() => ({ createMock: vi.fn(), sitePage: { html: "" }, told: vi.fn() }));
vi.mock("@/lib/mail/ops", async (load) => ({ ...(await load<object>()), reportIncident: async (incident: unknown) => (told(incident), true) }));
vi.mock("@/lib/egress", async (load) => ({ ...(await load<object>()), safeFetch: async (url: string) => ({ ok: true, status: 200, url, html: `<html><body>${sitePage.html}</body></html>`, bytes: 1, readAt: new Date(), headers: {} }) }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));

import { ceilingRoom, startOfLocalDay, startOfNextLocalDay } from "@/lib/publish/ceilings";
import { correctChangedFacts } from "@/lib/fact-changes"; import { citedFacts } from "@/lib/fact-changes/store";
import { editWins, factsNow, factStopPath, previewFactStop, stopFactChange, stopFactSet, weekNotices } from "@/lib/fact-changes/stop";
import { corrected } from "@/lib/fact-changes/correct";
import { changedPages, factChanges, lastTwoReads, type Answer } from "@/lib/fact-changes/detect";
import { mentionsOn } from "@/lib/fact-changes/match";
import { countryInstruction } from "@/lib/locale/language";
import { siteLocale } from "@/lib/locale/site";
import { connectWaitingFirst, dueApprovals, enterReview, publishDueAt } from "@/lib/publish/attempt/window";
import { firstPage } from "@/lib/publish/publishable/goes-live";
import { textRowOf } from "@/lib/measure/text-store";
import { listHash } from "@/lib/generate/claims/hash";
import { payingStore } from "../../account/billing/memory-store";
import { setBillingStore, setSiteLocaleStore } from "../../stores";

const ZONE = "America/New_York";

const site = (over: Row = {}): Row => ({ id: "s1", timezone: ZONE, veto_hours: 24, publishing_enabled: true, ...over });
const publishedAt = (iso: string, siteId = "s1"): Row => ({ id: `p-${iso}-${siteId}`, site_id: siteId, published_at: iso, destination: "hosted" });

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

  it.each<[string, () => Row[]]>([
    ["nothing went out", () => []],
    ["only another site published today", () => [publishedAt("2026-09-14T13:00:00.000Z", "s2")]],
    ["a claimed row never published", () => [{ id: "p-claimed", site_id: "s1", published_at: null, destination: "hosted" }]],
  ])("there is room where %s", async (_, rows) => {
    db.seed("publications", rows());
    expect(await ceilingRoom("s1", MONDAY)).toEqual({ room: true });
  });

  it("one already published today blocks, whatever went out earlier in the week", async () => {
    db.seed("publications", ["14", "08", "09", "10", "11", "12"].map((d) => publishedAt(`2026-09-${d}T13:00:00.000Z`)));
    expect(await ceilingRoom("s1", MONDAY)).toMatchObject({ room: false, blockedBy: "day" });
  });
});

it("a due approved page is its site's one for the pass, unless it cannot go out itself", async () => {
  const at = new Date("2026-09-15T14:00:00.000Z"), claim_check = { state: "passed", listHash: listHash([]), at: at.toISOString() };
  setBillingStore(payingStore()); installTransitionRpc(db);
  db.seed("sites", [site({ user_id: "u1", domain: "a.com", publish_time: "09:00", do_not_claim: [] })]);
  db.seed("destinations", [{ id: "dest", site_id: "s1", kind: "hosted", health: "ok", deleted_at: null }]);
  for (const [passed, held, left] of [[true, [undefined, "ceiling_day"], "in_review"], [false, ["hard_rules_not_passed", undefined], "approved"]] as const) {
    db.seed("drafts", ["approved", "in_review"].map((state, i) => ({ id: `d${i}`, site_id: "s1", state, scheduled_for: `2026-09-1${4 + i}`, veto_deadline: `2026-09-1${4 + i}T13:00:00.000Z`, told: { pair: {} }, transitions: [], meta: {}, claim_check, hard_rules_passed: i === 1 || passed })));
    expect([(await dueApprovals(at)).map((page) => page.held), db.rows("drafts")[1]!.state]).toEqual([held, left]);
  }
  setBillingStore(null);
});

describe("a customer's first page, dated the day it goes live", () => {
  const page = (over: Row = {}): Row => ({ id: "d1", site_id: "s1", state: "generating", scheduled_for: "2026-09-15", told: { pair: {} }, transitions: [], meta: {}, claim_check: { state: "passed", listHash: listHash([]), at: "2026-09-14T14:00:00.000Z" }, hard_rules_passed: true, ...over });
  const waiting = (over: Row = {}) => page({ state: "in_review", scheduled_for: "2026-09-14", veto_deadline: "2026-09-14T19:00:00.000Z", meta: { free_page: true, first_page: true }, ...over });
  const dates = () => db.rows("drafts").map((row) => row.scheduled_for);
  beforeEach(() => {
    setBillingStore(payingStore()); installTransitionRpc(db);
    db.seed("users", [{ id: "u1", email: "customer@a.com" }]);
    db.seed("sites", [site({ user_id: "u1", domain: "a.com", publish_time: "09:00", do_not_claim: [] })]);
    db.seed("destinations", [{ id: "dest", site_id: "s1", kind: "hosted", health: "ok", deleted_at: null }]);
  });
  afterEach(() => setBillingStore(null));

  it("a customer's first page goes out once at its window's end, never after a Stop, and the next page keeps its hour", async () => {
    const at = new Date("2026-09-14T18:10:00.000Z");
    for (const [meta, ends] of [[{}, "2026-09-15T18:10:00.000Z"], [{ free_page: true }, "2026-09-14T19:00:00.000Z"]] as const) {
      db.seed("drafts", [page({ meta: { kept: 1, ...meta } }), page({ id: "d2", scheduled_for: "2026-09-16", meta: { kept: 1 } })]);
      const row = (n: number) => db.rows("drafts")[n]!;
      for (const draftId of ["d1", "d2"]) await enterReview({ draftId, at });
      // Dated the day it goes live, and names the first day the next page can have its whole window.
      expect(row(0).scheduled_for).toBe(ends.slice(0, 10));
      expect([(await publishDueAt("d1"))?.at.toISOString(), row(0).meta, row(1).meta, (await publishDueAt("d2"))?.at.toISOString()]).toEqual([ends, { kept: 1, ...meta, first_page: true, next_from: "2026-09-16" }, { kept: 1 }, "2026-09-16T13:00:00.000Z"]);
      expect(await dueApprovals(new Date(Date.parse(ends) - 1))).toEqual([]);
      const stopped = { ...row(0), state: "skipped" };
      expect((await Promise.all([dueApprovals(new Date(ends)), dueApprovals(new Date(ends))])).flat().map((due) => due.draftId)).toEqual(["d1"]);
      db.seed("drafts", [stopped]);
      expect(await dueApprovals(new Date(ends))).toEqual([]);
    }
  });

  it.each([
    ["its 24 hours end after midnight", {}, "2026-09-15T04:10:00.000Z", "2026-09-16", "2026-09-16T04:10:00.000Z"],
    ["the free page leaves 15 minutes to stop it", { free_page: true }, "2026-09-14T18:46:00.000Z", "2026-09-14", "2026-09-14T20:00:00.000Z"],
    ["the free page read just before midnight", { free_page: true }, "2026-09-15T03:20:00.000Z", "2026-09-15", "2026-09-15T04:00:00.000Z"],
  ])("%s", async (_name, meta, at, day, live) => {
    db.seed("drafts", [page({ meta })]);
    expect(await enterReview({ draftId: "d1", at: new Date(at) })).toEqual({ kind: "entered", told: true, ...(day === "2026-09-15" ? {} : { day }) });
    expect([dates(), (await publishDueAt("d1"))?.at.toISOString()]).toEqual([[day], live]);
  });

  it.each([
    ["the first page", { free_page: true, first_page: true }],
    ["the free page, put live by its customer after another was the first", { free_page: true }],
  ])("connected days later %s takes that day, 15 minutes off at the least, goes out once, and leaves no second page that day", async (_name, meta) => {
    const later = new Date("2026-09-17T17:50:00.000Z"), live = new Date("2026-09-17T19:00:00.000Z");
    db.seed("destinations", [{ id: "dest", site_id: "s1", kind: "hosted", health: "expired", deleted_at: null }]);
    db.seed("drafts", [waiting({ meta })]);
    expect((await dueApprovals(later)).every((due) => due.held !== undefined)).toBe(true);
    db.seed("destinations", [{ id: "dest", site_id: "s1", kind: "hosted", health: "ok", deleted_at: null }]);
    for (const ms of [0, 1000]) await connectWaitingFirst("s1", new Date(later.getTime() + ms));
    expect([dates(), await dueApprovals(new Date(live.getTime() - 1))]).toEqual([["2026-09-17"], []]);
    expect(db.rows("draft_days").map((row) => [row.publish_date, row.outcome, row.reason]).sort()).toEqual([["2026-09-14", "no_page", "waiting_for_address"], ["2026-09-17", "drafted", null]]);
    expect((await dueApprovals(live)).map((due) => [due.draftId, due.held])).toEqual([["d1", undefined]]);
    db.seed("drafts", [{ ...db.rows("drafts")[0]!, state: "published" }, page({ id: "d2", state: "in_review", scheduled_for: "2026-09-18", veto_deadline: live.toISOString() })]);
    db.seed("publications", [publishedAt(live.toISOString())]);
    expect(await dueApprovals(new Date("2026-09-17T20:00:00.000Z"))).toEqual([]);
  });

  it("a later version of the live first page is no first page", async () => {
    const copied = { kept: 1, free_page: true, first_page: true, next_from: "2026-09-16" };
    vi.doMock("@/lib/opportunities", () => ({ claimForDraft: async () => ({ save: true, claimed: false }), giveBackClaim: async () => undefined }));
    const { supabaseGenerateStore } = await import("@/lib/generate/store");
    const row = { site_id: "s1", opportunity_id: "o1", state: "generating", title: "", body_md: "", grounded_fact: null, attribution: null, meta: copied } as const;
    for (const day of [null, "2026-09-14"]) await supabaseGenerateStore().insertDraft({ ...row, scheduled_for: day });
    vi.doUnmock("@/lib/opportunities");
    expect(db.rows("drafts").map((draft) => draft.meta)).toEqual([{ kept: 1 }, copied]);
  });

  it("keeps its day ahead of a later page already waiting, and is held where the access has ended", async () => {
    // Too late for the next tick, or put live after an article was the first and so due at the next publish time: the later page waits behind it.
    for (const [ahead, date, meta, connected, ticks] of [[[], "2026-09-14", { free_page: true, first_page: true }, "17T18:50", ["17T19", "17T20"]], ...["18T18:20", "18T18:50"].map((at) => [[waiting({ id: "d0", scheduled_for: "2026-09-15", meta: { first_page: true } })], "2026-09-16", { free_page: true }, at, ["19T04", "19T13"]] as const)] as const) {
      db.seed("drafts", [...ahead, waiting({ scheduled_for: date, meta }), page({ id: "d2", state: "in_review", scheduled_for: "2026-09-17", veto_deadline: "2026-09-17T13:00:00.000Z" })]);
      await connectWaitingFirst("s1", new Date(`2026-09-${connected}:00.000Z`));
      db.seed("drafts", db.rows("drafts").slice(-2)); // The first article has gone out.
      expect(dates()).toEqual([date, "2026-09-17"]);
      for (const [i, sent] of [[["d2", "ceiling_day"]], [["d1", undefined], ["d2", "ceiling_day"]]].entries()) expect((await dueApprovals(new Date(`2026-09-${ticks[i]}:00:00.000Z`))).map((due) => [due.draftId, due.held])).toEqual(sent);
    }
    setBillingStore(payingStore(() => false));
    db.seed("drafts", [waiting()]);
    expect([(await dueApprovals(new Date("2026-09-14T19:00:00.000Z"))).filter((due) => due.held === undefined), db.rows("drafts")[0]!.state]).toEqual([[], "in_review"]);
  });
});

describe("no settings value raises either ceiling", () => {
  it("every publishing column on the site is written, and the refusal is unchanged", async () => {
    db.seed("sites", [site({ veto_hours: 0, publishing_enabled: true, publishes_per_day: 99, publishes_per_week: 99, plan: "unlimited" })]);
    db.seed("publications", [publishedAt("2026-09-14T13:00:00.000Z")]);
    expect(await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"))).toMatchObject({ room: false, blockedBy: "day" });
  });

  it("the module reads no per-site column that could hold a rate", async () => {
    db.queries.length = 0; await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"));
    expect(db.queries.filter((q) => q.table === "sites").map((q) => q.columns)).toEqual(["timezone"]);
  });
});

describe("issue #792 — a ceiling that cannot be counted holds, never counts nothing", () => {
  it("publications that cannot be read hold the page, even with a page already out today", async () => {
    db.seed("publications", [publishedAt("2026-09-14T13:00:00.000Z")]);
    db.unreadable.add("publications");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect(await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"))).toEqual({ room: false, blockedBy: "unreadable" });
      expect(JSON.parse(String(warned.mock.calls[0]?.[0]))).toMatchObject({ event: "publish_ceiling_unreadable", table: "publications" });
    } finally {
      warned.mockRestore();
    }
  });

  it("a site read that errors is unreadable, not a site with no zone", async () => {
    db.unreadable.add("sites");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await ceilingRoom("s1", new Date("2026-09-14T14:00:00.000Z"))).toEqual({ room: false, blockedBy: "unreadable" });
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
  const pass = (now: string, scanId = "scan-2") => (db.rows("fetches").forEach((row) => void (row.created_at ??= new Date().toISOString())), correctChangedFacts({ siteId: "s1", pass: { domain: "reachkit.app", scanId }, now: new Date(now), untilMs: Date.now() + 60_000 }));
  const readLater = (text: string, id = "f-3") => {
    const [fetch, row] = read(id, "scan-3", `2026-12-1${id.slice(2)}T04:00:00.000Z`, text);
    db.seed("scans", [...db.rows("scans"), { id: "scan-3", site_id: "s1", domain: "reachkit.app", created_at: "2026-12-14T04:00:00.000Z" }]); db.seed("fetches", [...db.rows("fetches"), fetch]); db.seed("fetch_text", [...db.rows("fetch_text"), row]);
  };
  let dated = "";
  const versions = () => db.rows("drafts").filter((row) => (row.meta as { correction?: unknown } | null)?.correction !== undefined);

  beforeEach(() => {
    for (const level of ["log", "warn"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    installTransitionRpc(db); installSiteSpendRpc(db); db.rpcs.set("fetches_spend_since", () => 0);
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

  it.runIf(email !== "owner@example.com")("a check cut off at its limit is recorded as not finished, and the next pass judges its page from the last judged read, though the page changed again", async () => {
    const answers = createMock.getMockImplementation()!, held = () => db.rows("ops_events").filter((row) => row.kind === "facts_judged").map((row) => JSON.parse(String(row.read)).left);
    createMock.mockResolvedValue({ ...toolUseMessage({ changes: [] }, 300, 1200, "generate_fact_change"), stop_reason: "max_tokens" });
    await pass("2026-12-07T05:00:00.000Z");
    expect([db.rows("fact_changes").length, held()]).toEqual([0, [{ "https://reachkit.app/pricing": { to: "2026-11-30T04:00:00.000Z", asked: "2026-12-07T04:00:00.000Z" } }]]);
    createMock.mockReset().mockImplementation(answers); readLater(`${dated} Pay by card.`, "f-4"); await pass("2026-12-14T05:00:00.000Z", "scan-3");
    expect([db.rows("fact_changes").map((row) => row.old), held()[1]]).toEqual([[["49"]], {}]);
  });

  // Weekly passes over a site of `texts` pages, each changed once before the first pass; `fails` says which calls get no whole answer.
  const weeks = async (texts: ((price: number) => string)[], passes: number, fails: (sent: string, pass: number) => boolean) => {
    for (const table of ["scans", "fetches", "fetch_text", "drafts", "publications"]) db.seed(table, []);
    let now = 0;
    createMock.mockReset().mockImplementation(async (request: { messages: { content: string }[] }) => {
      const sent = request.messages[0]!.content, { pages } = JSON.parse(sent) as { pages: { page: number; gone: { figures: { unit: string; values: string[] }[] }[]; now: string[] }[] };
      if (fails(sent, now)) return { ...toolUseMessage({ changes: [] }, 1000, 1200, "generate_fact_change"), stop_reason: "max_tokens" };
      return toolUseMessage({ changes: pages.flatMap((one) => one.gone.map((lost) => ({ page: one.page, kind: "price", unit: "€", old: [lost.figures.find((figure) => figure.unit === "€")!.values[0]!], now: one.now[0]! }))) }, 1000, 300, "generate_fact_change");
    });
    const seen: { raised: string[]; left: string[]; calls: number }[] = [];
    for (let week = 0; week < passes + 2; week++) {
      const at = new Date(Date.UTC(2026, 10, 2 + 7 * week, 4)).toISOString(), scan = `week-${week}`;
      db.seed("scans", [...db.rows("scans"), { id: scan, site_id: "s1", domain: "reachkit.app", created_at: at, report: report() }]);
      for (const [n, text] of texts.entries()) {
        const url = `https://reachkit.app/p${String(n).padStart(2, "0")}`, html = `<html><head><title>P</title></head><body><main><h1>P</h1>${text(week < 2 ? 0 : 1000)}</main></body></html>`;
        const fetch = { id: `w-${week}-${n}`, scan_id: scan, source: "egress.safeFetch", cache_key: url, created_at: at, cost_cents: 0, payload: { url, status: 200, html, bytes: html.length, readAt: at } };
        db.rows("fetches").push(fetch); db.rows("fetch_text").push({ fetch_id: fetch.id, scan_id: scan, text_version: "t1", ...textRowOf(fetch.source, fetch.payload) });
      }
      if (week < 2) continue;
      now = week - 1; createMock.mockClear(); await pass(at, scan);
      const { left } = JSON.parse(String(db.rows("ops_events").filter((row) => row.kind === "facts_judged").at(-1)!.read)) as { left: object };
      seen.push({ raised: db.rows("fact_changes").map((row) => String(row.source_url).slice(-2)).sort(), left: Object.keys(left).map((url) => url.slice(-2)), calls: createMock.mock.calls.length });
    }
    return seen;
  };
  const named = (from: number, to: number) => Array.from({ length: to - from }, (_, n) => String(from + n).padStart(2, "0"));
  const plan = (n: number, words: number) => (price: number) => `<p>Plan ${n} costs €${49 + price} a month ${"word ".repeat(words)}.</p>`;

  it.runIf(email !== "owner@example.com")("fifty-five changed pages, twenty-four a pass: each is judged by the third, and none is bought again after", async () => {
    const seen = await weeks(Array.from({ length: 55 }, (_, n) => plan(n, 85)), 4, () => false);
    expect(seen.map(({ raised, left }) => [raised, left])).toEqual([[named(0, 24), named(24, 55)], [named(0, 48), named(48, 55)], [named(0, 55), []], [named(0, 55), []]]);
    expect(seen.map(({ calls }) => calls)).toEqual([6, 6, 2, 0]);
  });

  it.runIf(email !== "owner@example.com")("a page that always fails takes neither its call's other pages with it nor the pass", async () => {
    const seen = await weeks(Array.from({ length: 30 }, (_, n) => plan(n, 20)), 4, (sent) => sent.includes("Plan 0 "));
    expect(seen.map(({ raised, left }) => [raised.length, left.includes("00")])).toEqual([[11, true], [28, true], [29, true], [29, true]]);
    expect(Math.max(...seen.map(({ calls }) => calls))).toBe(6);
  });

  it.runIf(email !== "owner@example.com")("a menu of more parts than a pass buys waits behind the pages not yet asked, and is then asked only for the parts it lacks", async () => {
    const menu = (price: number) => Array.from({ length: 200 }, (_, n) => `<p>Dish${n} of the house €${4000 + n + price}.</p>`).join("");
    const seen = await weeks([menu, plan(1, 85), plan(2, 85)], 3, () => false);
    expect(seen.map(({ raised, left, calls }) => [raised.length, left, calls])).toEqual([[90, named(0, 3), 6], [167, ["00"], 6], [202, [], 3]]);
  });

  it.runIf(email !== "owner@example.com")("past the step's time no call is asked, its page waits, and the pass's calls are counted over its rounds", async () => {
    const round = (untilMs: number) => correctChangedFacts({ siteId: "s1", pass: { domain: "reachkit.app", scanId: "scan-2" }, now: new Date("2026-12-07T05:00:00.000Z"), untilMs });
    await round(Date.now() - 1);
    expect([createMock.mock.calls.length, Object.keys(JSON.parse(String(db.rows("ops_events").at(-1)!.read)).left)]).toEqual([0, ["https://reachkit.app/pricing"]]);
    createMock.mockReset().mockRejectedValue(new Error("down"));
    for (let n = 0; n < 9; n++) await round(Date.now() + 60_000);
    expect(createMock.mock.calls.length).toBe(6);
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

  it.runIf(email !== "owner@example.com")("a live page is corrected in the pair it was written for, though its site now chooses English", async () => {
    const siteIn = (pair: { country: string; language: string } | null) => setSiteLocaleStore({ read: async () => pair, write: async () => undefined });
    siteIn({ country: "DE", language: "en" });
    onTestFinished(() => siteIn(null));
    const draft = db.rows("drafts")[0]!, meta = draft.meta as { pack: object };
    draft.meta = { ...meta, pack: { ...meta.pack, locale: { country: "DE", language: "de" } } };
    await pass("2026-12-07T05:00:00.000Z");
    const told = createMock.mock.calls.filter(([request]) => request.tools?.[0]?.name === "generate_fact_correct").map(([request]) => JSON.stringify(request.system));
    expect([await siteLocale("s1"), told]).toEqual([{ country: "DE", language: "en" }, [expect.stringContaining(countryInstruction({ country: "DE", language: "de" }))]]);
  });

  // This fixture fails today's battery in the fake world, so its version is brought to where a passing one stands.
  const entered = async () => {
    await pass("2026-12-07T05:00:00.000Z");
    const version = Object.assign(versions()[0]!, { state: "generating", hard_rules_passed: true, rule_failures: null, transitions: [] });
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
    Object.assign(db.rows("drafts")[0]!, { meta: { ...(page.meta as Row), factsUsed: [{ passage: "ReachKit is €49 a month.", url: "https://reachkit.app/pricing" }] } }); const version = await entered(), live = structuredClone(db.rows("drafts").find((row) => row.id === page.id)!);
    db.seed("fetches", db.rows("fetches").filter((row) => row.source !== "generate.fact_change")); createMock.mockResolvedValue(toolUseMessage({ changes: [] }, 300, 60, "generate_fact_change")); await pass("2026-12-08T05:00:00.000Z");
    expect([version.state, db.rows("drafts").find((row) => row.id === page.id), db.rows("publications").map((row) => [row.id, row.unpublished_at])]).toEqual(["skipped", live, [["p-live", null]]]);
    db.rows("scans").forEach((row) => void (row.tier = "weekly")); const setKey = String(db.rows("fact_changes")[0]!.set_key), told = async () => [await previewFactStop(decodeURIComponent(factStopPath({ siteId: "s1", setKey }).slice("/veto/".length))), (await factsNow("s1")).facts.map((fact) => fact.stands), (await citedFacts("s1")).length];
    const ours = await told(); version.state = "in_review"; await stopFactSet("s1", setKey); expect([ours, await told()]).toMatchObject([[{ reason: "dropped" }, ["dropped"], 1], [{ reason: "used" }, ["stopped"], 0]]);
  });

  it.runIf(email !== "owner@example.com")("waits out one window with no page-ready mail, and its one link stops the whole set and keeps the topic", async () => {
    const version = await entered(), goes = (await publishDueAt(String(version.id)))!.at.getTime();
    expect([version.state, goes >= Date.parse("2026-12-08T05:00:00.000Z")]).toEqual(["in_review", true]);
    expect([await dueApprovals(new Date(goes - 60_000)), version.told ?? null]).toEqual([[], null]);
    expect((await dueApprovals(new Date(goes))).map((due) => due.draftId)).toEqual([version.id]);
    // Read back inside its window for the Monday line and the stop.
    Object.assign(version, { state: "in_review" }); const [notice] = await weekNotices("s1", "scan-2");
    expect([notice?.n, notice?.done]).toEqual([1, false]);
    const token = decodeURIComponent(notice!.stopPath!.slice("/veto/".length)), topic = { ...db.rows("opportunities")[0] };
    expect(await stopFactChange(token)).toMatchObject({ ok: false, reason: "used" });
    expect([version.state, db.rows("opportunities")[0]]).toEqual(["skipped", topic]);
    expect(await stopFactChange(token)).toMatchObject({ ok: false, reason: "used" });
    await pass("2026-12-14T05:00:00.000Z");
    expect([versions().length, await weekNotices("s1", "scan-3")]).toEqual([1, []]);
  });

  const unchangedButSpans = (version: Row, live: Row) => String(live.body_md).split("\n").filter((line) => !line.includes("€49")).every((line) => String(version.body_md).split("\n").includes(line));

  const stated = "Standard price €79, now €49 a month. Ends 31 Dec, 23:59 UTC", over = "2027-01-01T05:00:00.000Z";
  const put = (id: string, scan: string, day: string, path: string, text: string) => { const [fetch, row] = JSON.parse(JSON.stringify(read(id, scan, `${day}T04:00:00.000Z`, text)).replaceAll("reachkit.app/pricing", `reachkit.app/${path}`)) as Row[]; db.rows("fetches").push(fetch!); db.rows("fetch_text").push(row!); };
  const endingPass = async (team?: string, main = stated, olds: (now: string) => string[][] = () => [["49"]]) => {
    Object.assign(db.rows("drafts")[0]!, { title: "AI Search: 7 Pages a Week for €49 a Month" });
    const [fetch, row] = read("f-9", "scan-2", "2026-12-28T04:00:00.000Z", main); db.seed("fetches", [fetch]); db.seed("fetch_text", [row]); if (team !== undefined) put("t-2", "scan-2", "2026-12-28", "team", team);
    told.mockClear(); createMock.mockReset().mockImplementation(async (request: { tools?: { name: string }[]; messages: { content: string }[] }) => request.tools?.[0]?.name === "generate_fact_change" ? toolUseMessage({ changes: (JSON.parse(request.messages[0]!.content) as { pages: { page: number; now: string[] }[] }).pages.flatMap((one) => { const now = [stated, main, team!].find((text) => one.now.join(" ").includes(text))!; return olds(now).map((old) => ({ page: one.page, kind: "price", unit: "€", old, now, until: "2026-12-31" })); }) }, 300, 60, "generate_fact_change") : toolUseMessage({ spans: (JSON.parse(request.messages[0]!.content) as { spans: { id: number; text: string }[] }).spans.map(({ id, text }) => ({ id, text: text.replaceAll("€49", "€79") })) }, 300, 60, "generate_fact_correct"));
    vi.useFakeTimers({ now: new Date("2026-12-28T05:00:00.000Z"), toFake: ["Date"] });
    await pass("2026-12-28T05:00:00.000Z");
    // The fixture fails today's battery in the fake world, so its version is brought to where a passing one stands.
    const version = Object.assign(versions()[0]!, { state: "generating", hard_rules_passed: true, rule_failures: null, transitions: [], claim_check: { state: "passed", listHash: listHash([]), at: "2026-12-28T05:00:00.000Z" } });
    await enterReview({ draftId: String(version.id), at: new Date("2026-12-28T05:00:00.000Z"), until: "2026-12-31" });
    const set = db.rows("fact_changes")[0]!; set.pages = (set.pages as Row[]).map((one) => ({ ...one, outcome: "corrected", draftId: version.id }));
    return version;
  };
  afterEach(() => void vi.useRealTimers());
  it("a price that ends on 31 December leaves its live page alone until that day is over at the site, then gives the next price at once", async () => {
    const live = JSON.stringify(db.rows("drafts")[0]!.body_md), version = await endingPass(), [notice] = await weekNotices("s1", "scan-2");
    expect([JSON.stringify(db.rows("drafts")[0]!.body_md), version.title, String(version.body_md).includes("€49")]).toEqual([live, "AI Search: 7 Pages a Week for €79 a Month", false]);
    expect([notice?.done, notice?.at?.toISOString(), notice?.stopPath === null, (await publishDueAt(String(version.id)))?.at.toISOString()]).toEqual([false, over, false, over]);
    // Its own screen names that hour too, not the next publish time.
    expect(firstPage(version.meta)).toBe(true);
    sitePage.html = `<main><p>${stated}</p></main>`;
    expect(await dueApprovals(new Date("2027-01-01T04:59:00.000Z"))).toEqual([]);
    setBillingStore(payingStore()); Object.assign(db.rows("destinations")[0]!, { health: "ok" });
    expect((await dueApprovals(new Date(over))).map((due) => due.held)).toEqual([undefined]);
    setBillingStore(null);
  });

  it.each([["moved", stated.replace("31 Dec", "31 Jan")], ["taken away", "Standard price €79, now €49 a month."]])("a price whose end was %s after the pass is never raised on its pages", async (_, text) => {
    const version = await endingPass();
    sitePage.html = `<main><p>${text}</p></main>`;
    expect([await dueApprovals(new Date(over)), version.state]).toEqual([[], "skipped"]);
    await correctChangedFacts({ siteId: "s1", now: new Date("2027-01-01T14:00:00.000Z"), untilMs: Date.now() + 60_000 });
    expect(versions().length).toBe(1);
  });

  it("a page that went live after the pass is corrected by a day's step, with no new reading of the site", async () => {
    await endingPass(); const calls = () => createMock.mock.calls.filter(([request]) => request.tools?.[0]?.name === "generate_fact_change").length, before = calls();
    db.seed("drafts", db.rows("drafts").filter((row) => row.id === page.id)); Object.assign(db.rows("fact_changes")[0]!, { pages: [] });
    await correctChangedFacts({ siteId: "s1", now: new Date("2026-12-29T14:00:00.000Z"), untilMs: Date.now() + 60_000 });
    expect([versions().length, (versions()[0]!.meta as { correction: { until: string } }).correction.until, calls()]).toEqual([1, "2026-12-31", before]);
  });

  it.each([["the same next price", stated, 1], ["another next price", stated.replace("€79", "€99"), 2]])("two pages that give the last day of one price, with %s", async (_, team, made) => {
    await endingPass(team); expect(db.rows("fact_changes").length).toBe(made);
  });

  // `/team` gave the old price, and its last day only where said.
  it.each<[string, string, string[], number]>([["the customer stopped", "79", ["left:stopped"], 1], ["the customer stopped, where both pages gave its last day", "79", ["left:stopped"], 1], ["corrected as it ended", "79", [], 1], ["no version corrected", "79", ["corrected"], 2], ["the customer stopped, where another plan went from the same price to another", "99", ["corrected", "left:stopped"], 2]])("the Monday after a price ended, on a page %s", async (why, team, outcomes, made) => {
    const both = why.includes("both"), plain = both ? stated : "We do it all for €49 a month.", version = await endingPass(both ? stated : undefined), set = db.rows("fact_changes")[0]!, key = String(set.set_key), stopped = why.startsWith("the customer");
    if (stopped) { await stopFactSet("s1", key); await correctChangedFacts({ siteId: "s1", now: new Date("2026-12-29T14:00:00.000Z"), untilMs: Date.now() + 60_000 }); expect(versions().length).toBe(1); } else if (made === 2) { version.state = "needs_attention"; set.pages = (set.pages as Row[]).map((one) => ({ ...one, outcome: "left:spans", tries: 2 })); }
    else { Object.assign(version, { state: "published", body_md: `${String(version.body_md)}\n\nCustomers who joined at €49 keep it.` }); db.rows("publications")[0]!.draft_id = version.id; }
    vi.setSystemTime(new Date("2027-01-04T05:00:00.000Z")); db.seed("scans", [...db.rows("scans"), { id: "scan-3", site_id: "s1", domain: "reachkit.app", created_at: "2027-01-04T04:00:00.000Z" }]);
    for (const [id, ...rest] of [["f-8", "scan-1", "2026-12-21", "pricing", stated], ["f-10", "scan-3", "2027-01-04", "pricing", "ReachKit is €79 a month."], ["t-1", "scan-1", "2026-12-21", "team", plain], ["t-2", "scan-2", "2026-12-28", "team", plain], ["t-3", "scan-3", "2027-01-04", "team", `We do it all for €${team} a month.`]] as [string, string, string, string, string][]) if (id !== "t-2" || !both) put(id, ...rest);
    createMock.mockImplementation(async (request: { tools?: { name: string }[]; messages: { content: string }[] }) => { const { pages, spans } = JSON.parse(request.messages[0]!.content) as { pages: { page: number; now: string[] }[]; spans: { id: number; text: string }[] }; return request.tools?.[0]?.name === "generate_fact_change" ? toolUseMessage({ changes: pages.map((one) => ({ page: one.page, kind: "price", unit: "€", old: ["49"], now: one.now[0]! })) }, 300, 60, "generate_fact_change") : toolUseMessage({ spans: spans.map(({ id, text }) => ({ id, text: text.replaceAll("€49", `€${team}`) })) }, 300, 60, "generate_fact_correct"); });
    await pass("2027-01-04T05:00:00.000Z", "scan-3"); const next = db.rows("fact_changes").filter((one) => one.set_key !== key), sets = (versions()[1]?.meta as { correction: { sets: string[]; until?: string } } | undefined)?.correction;
    expect([versions().length, next.length, next.flatMap((one) => (one.pages as Row[]).map((each) => String(each.outcome))).sort(), sets?.until]).toEqual([made, 2, outcomes, undefined]);
    if (made === 2) expect(sets!.sets.includes(key)).toBe(!stopped);
  });

  const yearly = "Standard price €79 a month or €790 a year, now €49 a month or €490 a year. Ends 31 Dec, 23:59 UTC", one = [["49", "490"]], two = [["49"], ["490"]];
  it.each<[string, string, string | undefined, string[][], string[][], string?]>([["on two pages, one giving both prices as one", stated, yearly, one, one], ["on two pages, both prices as two and then as one", stated, yearly, two, one], ["on one page, as two and then as one", yearly, undefined, two, one], ["on one page, as one and then the monthly alone", yearly, undefined, one, [["49"]]], ["on a page a later round read", stated, undefined, one, one, "2026-12-28"], ["on a page the pass of its last day read", stated, undefined, one, one, "2026-12-31"]])("a price the customer stopped stays stopped, read again %s", async (_, main, team, first, then, late) => {
    let olds = first; const version = await endingPass(team, main, (now) => (now.includes("€490") ? olds : [["49"]])), again = createMock.getMockImplementation()!, sets = () => db.rows("fact_changes").length;
    const read = async (id: string, day: string, pages: object) => { vi.setSystemTime(new Date(`${day}T05:00:00.000Z`)); if (id !== "scan-2") db.seed("scans", [...db.rows("scans"), { id, site_id: "s1", domain: "reachkit.app", created_at: `${day}T04:00:00.000Z` }]); for (const [path, text] of Object.entries(pages)) if (text !== undefined) put(`${path}-${id}`, id, day, path, text); await pass(`${day}T05:00:00.000Z`, id); };
    if (late === "2026-12-28") { await read("scan-2", late, { about: stated }); expect(sets()).toBe(2); }
    await stopFactSet("s1", (version.meta as { correction: { sets: string[] } }).correction.sets[0]!); await correctChangedFacts({ siteId: "s1", now: new Date("2026-12-30T14:00:00.000Z"), untilMs: Date.now() + 60_000 }); expect([version.state, versions().length, told.mock.calls]).toEqual(["skipped", 1, []]);
    if (late === "2026-12-31") { await read("scan-3", late, { about: stated }); expect([sets(), versions().length]).toEqual([2, 1]); }
    olds = then; const before = sets(), was = { pricing: main, team, about: late && stated }; for (const [path, text] of Object.entries(was)) if (text !== undefined) put(`${path}-1`, "scan-1", "2026-12-21", path, text);
    createMock.mockImplementation(async (request: { tools?: { name: string }[]; messages: { content: string }[] }) => request.tools?.[0]?.name !== "generate_fact_change" ? again(request) : toolUseMessage({ changes: (JSON.parse(request.messages[0]!.content) as { pages: { page: number; now: string[] }[] }).pages.flatMap((each) => (each.now[0]!.includes("€790") ? olds : [["49"]]).map((old) => ({ page: each.page, kind: "price", unit: "€", old, now: each.now[0]! }))) }, 300, 60, "generate_fact_change"));
    await read("scan-4", "2027-01-04", Object.fromEntries(Object.entries(was).map(([path, text]) => [path, text && `It is €79 a month${text.includes("€790") ? " or €790 a year" : ""}.`]))); expect([sets() > before, versions().length]).toEqual([true, 1]);
  });

  it("a wrong count answer makes no set and no version where the site still states the count in other words", async () => {
    const live = db.rows("drafts")[0]!, meta = live.meta as Row, text = "We read up to 100 pages of your site.</p><p>Up to 7 new pages a week.</p><p>ReachKit is €49 a month.";
    const reads = [read("f-1", "scan-1", "2026-12-21T04:00:00.000Z", text), read("f-2", "scan-2", "2026-12-28T04:00:00.000Z", text)];
    db.seed("fetches", reads.map(([fetch]) => fetch)); db.seed("fetch_text", reads.map(([, row]) => row));
    Object.assign(live, { body_md: `${String(live.body_md)}\n\nReachKit writes up to 7 pages a week.`, meta: { ...meta, factsUsed: [{ passage: "Up to 7 pages a week, live on your site.", url: "https://reachkit.app/pricing", readAt: "2026-10-20T00:00:00.000Z" }] } });
    createMock.mockReset().mockResolvedValue(toolUseMessage({ changes: [{ page: 0, kind: "count", unit: "page", old: ["7"], now: "We read up to 100 pages of your site." }] }, 300, 60, "generate_fact_change"));
    await pass("2026-12-28T05:00:00.000Z");
    expect([createMock.mock.calls.length, db.rows("fact_changes"), versions()]).toEqual([1, [], []]);
  });

  it.each([[1, 1], [2, 0]])("a page the pass could not correct, tried %i times, is tried %i times more before its price ends", async (tries, more) => {
    const version = await endingPass(), set = db.rows("fact_changes")[0]!; version.state = "needs_attention";
    set.pages = (set.pages as Row[]).map((one) => ({ ...one, outcome: "left:spans", tries }));
    await correctChangedFacts({ siteId: "s1", now: new Date("2026-12-29T14:00:00.000Z"), untilMs: Date.now() + 60_000 });
    expect([versions().length, told.mock.calls]).toEqual([1 + more, []]);
    // The day before its price ends, a page with no version waiting is told to the owner, once.
    versions().forEach((row) => void (row.state = "needs_attention")); set.pages = (set.pages as Row[]).map((one) => ({ ...one, outcome: "left:spans" }));
    for (const at of ["2026-12-30T14:00:00.000Z", "2026-12-30T15:00:00.000Z"]) await correctChangedFacts({ siteId: "s1", now: new Date(at), untilMs: Date.now() + 60_000 });
    expect(told.mock.calls).toEqual([[{ occasion: "price-ending", domain: "reachkit.app", cause: "not-ready", day: "2026-12-31", urls: [LIVE] }]]);
  });

  it.each(["on the day before its price ends", "in the pass that reads the next price", "but never on the day before, where another page's clear price has a version waiting", "but never in the pass, where another page's clear price makes a version"])("a page whose new price the site leaves unclear is named to the owner once, %s", async (when) => {
    const clear = when.startsWith("but"), eve = when.includes("day before"), team = "€49 a month or €490 a year until 31 Dec 2026, then €790 a year."; await endingPass(clear && eve ? team : undefined); const set = db.rows("fact_changes")[0]!, now = "€49 a month or €490 a year until 31 Dec 2026, then €79 or €790 a year.", next = "It is €790 a year.", day = (at: string) => correctChangedFacts({ siteId: "s1", now: new Date(at), untilMs: Date.now() + 60_000 });
    if (!clear || !eve) { db.seed("drafts", db.rows("drafts").filter((row) => row.id === page.id)); Object.assign(set, { pages: [], now }); }
    if (eve) for (const at of ["2026-12-29T14:00:00.000Z", "2026-12-30T14:00:00.000Z", "2026-12-31T14:00:00.000Z"]) await day(at);
    createMock.mockReset().mockResolvedValue(toolUseMessage({ changes: [{ page: 0, kind: "price", unit: "€", old: ["49"], now: next }] }, 300, 60, "generate_fact_change")); put("f-8", "scan-1", "2026-12-21", "pricing", stated);
    if (clear && !eve) { vi.setSystemTime(new Date("2027-01-04T05:00:00.000Z")); db.seed("scans", [...db.rows("scans"), { id: "scan-3", site_id: "s1", domain: "reachkit.app", created_at: "2027-01-04T04:00:00.000Z" }]); for (const [id, scan, date, path, text] of [["t-1", "scan-1", "2026-12-21", "team", stated], ["t-2", "scan-2", "2026-12-28", "team", stated], ["t-3", "scan-3", "2027-01-04", "team", next], ["f-10", "scan-3", "2027-01-04", "pricing", "ReachKit is €79 a month."]] as const) put(id, scan, date, path, text); createMock.mockImplementation(async (request: { tools?: { name: string }[]; messages: { content: string }[] }) => { const { pages, spans } = JSON.parse(request.messages[0]!.content) as { pages: { page: number; now: string[] }[]; spans: { id: number; text: string }[] }; return request.tools?.[0]?.name === "generate_fact_change" ? toolUseMessage({ changes: pages.map((one) => ({ page: one.page, kind: "price", unit: "€", old: ["49"], now: one.now[0]! })) }, 300, 60, "generate_fact_change") : toolUseMessage({ spans: spans.map(({ id, text }) => ({ id, text: text.replaceAll("€49", "€79") })) }, 300, 60, "generate_fact_correct"); }); await pass("2027-01-04T05:00:00.000Z", "scan-3"); }
    if (clear) return expect([versions().map((row) => row.state), db.rows("fact_changes").map((row) => row.now).includes(eve ? team : next), told.mock.calls]).toEqual([["in_review"], true, []]);
    for (const [n, date] of ["2027-01-04", "2027-01-11"].entries()) { vi.setSystemTime(new Date(`${date}T05:00:00.000Z`)); db.seed("scans", [...db.rows("scans"), { id: `after-${n}`, site_id: "s1", domain: "reachkit.app", created_at: `${date}T04:00:00.000Z` }]); put(`a-${n}`, `after-${n}`, date, "pricing", `${next}${" Pay by card.".repeat(n)}`); await pass(`${date}T05:00:00.000Z`, `after-${n}`); }
    expect([versions(), db.rows("fact_changes").length > 1, told.mock.calls]).toEqual([[], true, [[{ occasion: "price-ending", domain: "reachkit.app", ...(eve ? { cause: "not-ready", day: "2026-12-31" } : { cause: "unclear", day: "2027-01-04" }), urls: [], unclear: [{ sentence: eve ? now : next, at: "https://reachkit.app/pricing", was: [eve ? "€49" : "Standard price €79, now €49 a month."], urls: [LIVE] }] }]]]);
  });

  it.each(["the call that reads a price about to end fails", "its page could not be fetched"])("the owner is told once where %s, and never where a version waits", async (why) => {
    const answers = (await endingPass(), createMock.getMockImplementation()!); await correctChangedFacts({ siteId: "s1", now: new Date("2026-12-30T14:00:00.000Z"), untilMs: Date.now() + 60_000 });
    expect(told).not.toHaveBeenCalled();
    // The answer already bought is served again, so it goes; a page not fetched has only its earlier read.
    const [fetch, row] = why.startsWith("its") ? read("f-8", "scan-1", "2026-12-21T04:00:00.000Z", stated) : read("f-9", "scan-2", "2026-12-28T04:00:00.000Z", stated); db.seed("fetches", [fetch]); db.seed("fetch_text", [row]);
    db.seed("fact_changes", []); db.seed("drafts", db.rows("drafts").filter((row) => row.id === page.id)); createMock.mockReset().mockImplementation(async (request: { tools?: { name: string }[] }) => request.tools?.[0]?.name === "generate_fact_change" ? toolUseMessage({ changes: "none" }, 300, 60, "generate_fact_change") : answers(request));
    await pass("2026-12-28T05:00:00.000Z"); await pass("2026-12-28T05:00:00.000Z");
    expect([versions(), told.mock.calls]).toEqual([[], [[{ occasion: "price-ending", domain: "reachkit.app", cause: "unread", day: "2026-12-28", urls: ["https://reachkit.app/pricing"] }]]]);
  });

  it("a page with a new link waiting gets its price version after the link is live, or on the day before the price ends", async () => {
    await endingPass(); Object.assign(db.rows("fact_changes")[0]!, { pages: [] });
    db.seed("drafts", [...db.rows("drafts").filter((row) => row.id === page.id), { id: "link-1", site_id: "s1", opportunity_id: "o-link", state: "in_review", transitions: [], meta: { correction: { at: LIVE, from: page.id, link: "https://content.reachkit.app/new" } } }]);
    const made = async (day: string) => (await correctChangedFacts({ siteId: "s1", now: new Date(`${day}T14:00:00.000Z`), untilMs: Date.now() + 60_000 }), versions().length);
    expect([await made("2026-12-29"), await made("2026-12-30")]).toEqual([1, 2]);
  });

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
// bakery's German price cut, a launch price whose deadline moved, each with the detection call's recorded answer and one answer code drops (a value no lost
// sentence states, a sentence the read does not), and each page corrected with no rewrite returned, as an unmeasured call leaves it.
describe("stale facts from recorded answers", () => {
  const here = (file: string) => new URL(`../../golden/fact-changes/${file}`, import.meta.url).pathname;
  const read = (url: string, texts: string[]) => texts.map((text, n) => ({ url, text, at: new Date(Date.UTC(2026, 10, 23 + 6 * n)) }));
  const old = readFileSync(here("pricing-2026-11-30.txt"), "utf8"), was = "Roggenbrot 750 g: 4,20 €.", cut = "Roggenbrot 750 g: jetzt 3,50 €, statt 4,20 €.";
  const deadline = "Start by 15 Jan: €49 a month while you stay. €79 for new customers after.\nNew customers pay €79 from 16 Jan 2027.\nStart by 23:59 UTC on 15 Jan 2027.\n€49 a month while you stay, €79 for new customers after.";
  const moved = "Start by 31 Dec 2026: €49 a month while you stay. €79 for new customers after.\nNew customers pay €79 from 1 Jan 2027.\nStart by 23:59 UTC on 31 Dec 2026.\nWhile you stay it is €49 a month; new customers pay €79 after.";
  const ending = (text: string, on = "2026-12-28") => [{ url: "https://example.com/prices", text, at: new Date(`${on}T01:00:00.000Z`) }];
  const sites = [
    { name: "reachkit.app", language: "en", reads: read("https://reachkit.app/pricing", [old, old, readFileSync(here("pricing-2026-12-05.txt"), "utf8")]), whose: { name: "ReachKit", domain: "reachkit.app", rivals: ["Analyze AI", "Peec AI", "Otterly", "Profound", "AEO Engine"] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["49"], now: "Start by 15 Jan: €49 a month while you stay. €79 for new customers after." }, { page: 0, kind: "count", unit: "customer", old: ["50"], now: "The first 20 customers who start by 15 Jan." }, { page: 0, kind: "price", unit: "€", old: ["79"], now: "€79 for new customers after." }, { page: 0, kind: "price", unit: "€", old: ["49"], now: "€59 a month." }, { page: 0, kind: "count", unit: "minute", old: ["15"], now: "The founder connects your site with you on a 15-minute call." }, { page: 0, kind: "count", unit: "customer", old: ["50"], now: "Up to 7 pages a week, live on your site." }],
      pages: readdirSync(here("pages")).sort().map((file) => [file.replace(/\.txt$/, ""), readFileSync(here(`pages/${file}`), "utf8")]) },
    { name: "a bakery", language: "de", reads: read("https://baeckerei-example.de/preise", [was, was, cut]), whose: { name: "Bäckerei Example", domain: "baeckerei-example.de", rivals: [] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["4.2"], now: cut }, { page: 0, kind: "price", unit: "€", old: ["3.5"], now: cut }], pages: [["roggenbrot", "Unser Roggenbrot kostet 4,20 € und hält fünf Tage.\n\nEin Brötchen kostet 0,60 €."]] },
    { name: "a plumber", language: "en", reads: read("https://plumber-example.co.uk/prices", ["Call-out fee: £60.\nPrices checked on 15 October 2026.", "Call-out fee: £60.\nPrices checked on 15 October 2026.", "Call-out fee: £75.\nPrices checked on 5 December 2026."]), whose: { name: "Example Plumbing", domain: "plumber-example.co.uk", rivals: [] },
      answers: [{ page: 0, kind: "price", unit: "£", old: ["60"], now: "Call-out fee: £75." }, { page: 0, kind: "count", unit: "october", old: ["15"], now: "Prices checked on 5 December 2026." }], pages: [["boiler-repair", "Our call-out fee is £60, and prices were checked on 15 October 2026."]] },
    { name: "a cafe", language: "en", reads: read("https://cafe-example.ie/lunch", ["Set lunch: €14.\nOpen every day.", "Set lunch: €14.\nOpen every day.", "Set lunch: €16.\nOpen every day."]), whose: { name: "Cafe Example", domain: "cafe-example.ie", rivals: ["Harbour Cafe"] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["14"], now: "Set lunch: €16." }], pages: [["lunch-in-galway", "## Set lunch\n\nOur set lunch is €14.\n\n- Soup is included.\n\nHarbour Cafe charges €14."]] },
    { name: "a bakery that drops a loaf", language: "en", cited: ["We bake a spelt loaf every Friday.", "Our ovens are lit at four."], reads: read("https://bakery-example.ie/", ["We bake a spelt loaf every Friday.\nOur ovens are lit at four.", "We bake a spelt loaf every Friday.\nOur ovens are lit at four.", "We bake a rye loaf every Friday.\nAt four our ovens are lit."]), whose: { name: "Bakery Example", domain: "bakery-example.ie", rivals: ["Mill Bakery"] },
      answers: [{ page: 0, kind: "offering", unit: "", old: ["spelt loaf"], now: "We bake a rye loaf every Friday." }, { page: 0, kind: "offering", unit: "", old: ["ovens"], now: "At four our ovens are lit." }, { page: 0, kind: "offering", unit: "", old: ["sourdough"], now: "" }], pages: [["bread-for-the-weekend", "## Our breads\n\nWe bake a spelt loaf every Friday.\n\n- The spelt loaf keeps for five days.\n- Rolls are baked daily.\n\nMill Bakery sells a spelt loaf too."]] },
    { name: "a cafe whose change no earlier pass caught", language: "en", cited: ["We seat up to 100 guests in the garden."], reads: read("https://cafe-example.ie/garden", Array(3).fill("We seat up to 20 guests in the garden.")), whose: { name: "Cafe Example", domain: "cafe-example.ie", rivals: [] },
      answers: [{ page: 0, kind: "count", unit: "guest", old: ["100"], now: "We seat up to 20 guests in the garden." }], pages: [["garden-party", "The garden seats up to 100 guests."]] },
    { name: "a price whose deadline moved", language: "en", reads: read("https://reachkit.app/pricing", [deadline, deadline, moved]), whose: { name: "ReachKit", domain: "reachkit.app", rivals: [] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["49", "79"], now: "Start by 31 Dec 2026: €49 a month while you stay. €79 for new customers after." }, { page: 0, kind: "price", unit: "€", old: ["49", "79"], now: "While you stay it is €49 a month; new customers pay €79 after." }],
      pages: [["launch-price", "For new customers after 16 Jan 2027 it rises to €79."], ["one-plan", "ReachKit costs €49 a month."]] },
    { name: "a price that ends this week", language: "en", reads: ending("Standard price €79, now €49 a month.\nEnds 31 Dec, 23:59 UTC"), whose: { name: "ReachKit", domain: "reachkit.app", rivals: ["Otterly"] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["49"], now: "Standard price €79, now €49 a month. Ends 31 Dec, 23:59 UTC", until: "2026-12-31" }, { page: 0, kind: "price", unit: "€", old: ["49"], now: "Standard price €79, now €49 a month.", until: "2026-12-30" }],
      pages: [["one-plan", "ReachKit costs €49 a month.\n\nIt costs €49 a month until 31 Dec 2026, then €79 for new customers.\n\nAn agency charges €501 a month."], ["old-date", "New customers after 15 Jan 2027 pay €79.\n\nOtterly costs €49 a month."], ["terms", "If you start at €49, you keep that price while you stay.\n\nStart by 31 Dec: €49 a month while you stay.\n\nCustomers who joined at €49 keep it.\n\nA year comes to €588.\n\nOtterly costs €588 a year.\n\n| Tool | Price |\n|---|---|\n| ReachKit | €49 a month |\n| Otterly | €49 a month |"]] },
    { name: "a cafe whose lunch price rises on New Year's Day", language: "en", reads: ending("Set lunch: €14.\nFrom 1 January set lunch is €16."), whose: { name: "Cafe Example", domain: "cafe-example.ie", rivals: [] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["14"], now: "From 1 January set lunch is €16.", until: "2026-12-31" }], pages: [["lunch-in-galway", "Our set lunch is €14."]] },
    { name: "a bakery whose offer ends", language: "de", reads: ending("Roggenbrot: 3,50 € bis 31.12., danach 4,20 €."), whose: { name: "Bäckerei Example", domain: "baeckerei-example.de", rivals: [] },
      answers: [{ page: 0, kind: "price", unit: "€", old: ["3,50"], now: "Roggenbrot: 3,50 € bis 31.12., danach 4,20 €.", until: "2026-12-31" }], pages: [["roggenbrot", "Unser Roggenbrot kostet 3,50 €."]] },
  ] as const;

  it.each([["2026-12-14", 0], ["2026-12-28", 1], ["2026-12-31", 1], ["2027-01-01", 0]])("a price that ends on 31 December, read on %s, makes %i set", (on, made) => {
    const now = "Standard price €79, now €49 a month. Ends 31 Dec, 23:59 UTC";
    expect(factChanges("s1", changedPages(lastTwoReads(ending(now, on)), "en"), [{ page: 0, kind: "price", unit: "€", old: ["49"], now, until: "2026-12-31" }], "en")).toHaveLength(made);
  });

  const week = "Up to 7 pages a week, live on your site.", woche = "Bis zu 7 Seiten pro Woche.";
  it.each([
    ["en", week, "We read up to 100 pages of your site.\nUp to 7 new pages a week.", "7", "We read up to 100 pages of your site.", 0], ["en", week, "We read up to 100 pages of your site.\nNew pages every week.", "7", "We read up to 100 pages of your site.", 0], ["en", "We read up to 100 pages of your site.", "We read more.\nUp to 7 pages a week.", "100", "Up to 7 pages a week.", 0], ["en", "7 pages of advice.", "7 new pages of advice.\nOver 100 pages of recipes.", "7", "Over 100 pages of recipes.", 0],
    ["en", "We read up to 100 pages of your site.", "We read up to 20 pages of your site.\nUp to 7 new pages a week.", "100", "We read up to 20 pages of your site.", 1], ["en", week, "Up to 5 pages every week for €49 a month.", "7", "Up to 5 pages every week for €49 a month.", 1], ["en", "We take 4 jobs a day.", "We take 6 jobs per day.", "4", "We take 6 jobs per day.", 1], ["de", woche, "Wir lesen bis zu 100 Seiten Ihrer Website.\nBis zu 7 neue Seiten pro Woche.", "7", "Wir lesen bis zu 100 Seiten Ihrer Website.", 0],
    ["de", woche, "Wir lesen bis zu 100 Seiten Ihrer Website.", "7", "Wir lesen bis zu 100 Seiten Ihrer Website.", 0], ["de", "Wir lesen bis zu 100 Seiten Ihrer Website.", "Wir lesen bis zu 20 Seiten Ihrer Website.\nBis zu 7 neue Seiten pro Woche.", "100", "Wir lesen bis zu 20 Seiten Ihrer Website.", 1], ["de", woche, "Bis zu 5 Seiten jede Woche.", "7", "Bis zu 5 Seiten jede Woche.", 1],
  ] as const)("%s: a count takes only the number of the same thing (%s → %s)", (language, passage, text, old, now, made) => {
    const url = "https://example.com/", pages = changedPages(lastTwoReads(read(url, Array(3).fill(text))), language, [{ passage, url }]);
    const unit = pages[0]!.gone.flatMap((sentence) => sentence.figures).find((figure) => figure.values.includes(old))!.key;
    expect(factChanges("s1", pages, [{ page: 0, kind: "count", unit, old: [old], now }], language)).toHaveLength(made);
  });

  it("golden: the sets the answers make, every mention sent to the call, and no line changed but a swap without a rewrite", async () => {
    const out = ["# Stale facts from recorded answers"];
    for (const site of sites) {
      const sets = factChanges(site.name, changedPages(lastTwoReads(site.reads), site.language, "cited" in site ? site.cited.map((passage) => ({ passage, url: site.reads[0]!.url })) : []), site.answers as readonly Answer[], site.language);
      out.push("", `# ${site.name}`, "", ...sets.map((set) => `- Set: ${set.kind} / ${set.unit} / old ${JSON.stringify(set.old)} / now: ${set.now}`));
      for (const [name, body] of site.pages) {
        const words = { title: "", heading: null, description: null, faq: [], body }, mentions = mentionsOn(words, sets, site.whose, site.language);
        out.push("", `## ${name}`, "", ...mentions.map((m) => `- ${m.place} ${typeof m.fix === "object" ? "swap" : m.fix}: ${m.text.trim()}`), `- Lines changed (swaps only): ${body.split("\n").filter((line) => !corrected(words, mentions, new Map()).words.body.split("\n").includes(line)).length} of ${body.split("\n").length}`);
      }
    }
    await expect(out.join("\n") + "\n").toMatchFileSnapshot(here("facts.md"));
  });
});
