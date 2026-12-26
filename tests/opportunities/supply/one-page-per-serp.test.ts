// SPEC §6 (one URL per question; the SEO master's C2 of 2026-10-19): the
// questions one stored results page showed are one page, never one each,
// and a live page is never changed by the fold. 0¢: the results page is
// austinplumbery.com's stored "water heater repair" SERP.
import "../env";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketConclusion } from "../../../src/lib/market/infer/types";
import { marketSetOf } from "../../../src/lib/market/questions/market-set";
import type { Profile } from "../../../src/lib/market/questions/profile";
import { measured } from "../../../src/lib/measure/measured";
import { deriveForPass } from "../../../src/lib/opportunities/pass";
import { readOpportunity, type OpportunityRow } from "../../../src/lib/opportunities/row";
import { collapse } from "../../../src/lib/opportunities/cluster";
import { fakeCost } from "../cost";
import { toolUseMessage } from "../../llm/fixtures";
import { memoryStore, newMemoryState, type MemoryState } from "../memory-store";
import { AT, SITE_ID, question, reportOf, search, serp } from "../fixtures";
import { setOpportunityStore } from "../../stores";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: createMock };
  },
}));

const { FIT_CALL_SITE } = await import("../../../src/lib/opportunities/derive/fit");
const { TYPED_CALL_SITE } = await import("../../../src/lib/opportunities/derive/buyer-searches");

const PROFILE: Profile = {
  category: "plumbing services",
  offeringType: "plumbing repair",
  job: "fix a leak, a blocked drain or a water heater",
  vocabulary: ["plumber", "plumbing", "drain", "water heater", "leak", "repair"],
  brandTokens: ["austin plumbery"],
  audienceTerms: [],
  namedRivals: [],
  kind: "local-service",
  town: "Austin",
};

const MARKET: MarketConclusion = {
  buyer: "",
  job: "",
  category: "residential plumbing",
  synonyms: ["plumber", "emergency plumber", "drain cleaning"],
  differentiators: [],
  notOurMarket: [],
  categoryReason: "",
  rivals: [],
  kind: "local-service",
  serves: { name: "Austin", region: "Texas" },
};

const TERM = "water heater repair";

/** What the stored SERP for `TERM` showed beside it. */
function storedSerp(): { peopleAlsoAsk: string[]; relatedSearches: string[] } {
  const evidence: { source: string; cache_key: string; payload: { peopleAlsoAsk?: string[]; relatedSearches?: string[] }[] }[] = JSON.parse(
    readFileSync("scripts/panel/evidence/austinplumbery.com.json", "utf8")
  );
  const row = evidence.find((one) => one.source === "serp/google/organic" && one.cache_key.split("|")[0] === TERM)!;
  return { peopleAlsoAsk: row.payload[0]!.peopleAlsoAsk ?? [], relatedSearches: row.payload[0]!.relatedSearches ?? [] };
}

const report = () =>
  reportOf(
    { questions: [question({ text: "Emergency plumber in Austin?", search: search({ keyword: "emergency plumber austin" }) })], serps: [serp()] },
    { market: measured(marketSetOf({ profile: PROFILE, suggestions: [] }), AT) }
  );

const fromTerm = (row: OpportunityRow) => (row.evidence as { askedBeside?: { term: string } }).askedBeside?.term === TERM;

let state: MemoryState;

beforeEach(() => {
  // The pass's one fit judgement keeps every search below the top fit, so
  // nothing here is a write target but what buyers were seen asking.
  createMock.mockReset();
  createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
    const input = JSON.parse(request.messages[0]!.content) as { searches?: { i: number; search: string }[] };
    if (request.tools?.[0]?.name !== FIT_CALL_SITE || input.searches === undefined) throw new Error("no model for this call");
    const scores = input.searches.map(({ i }) => ({ i, fit: 2, fact: 0, angles: [] }));
    return toolUseMessage({ scores }, 900, 300, FIT_CALL_SITE);
  });
  state = newMemoryState({ profile: PROFILE, market: MARKET, now: AT });
  const { peopleAlsoAsk, relatedSearches } = storedSerp();
  state.asked = [{ term: TERM, peopleAlsoAsk, related: relatedSearches, at: AT }];
  setOpportunityStore(memoryStore(state));
});

afterEach(() => setOpportunityStore(null));

// A German bakery's setup pass left all 40 of its rows unscored and told no one.
describe("a setup pass whose fit call is cut off", () => {
  it("stores why on every unscored row, names the pass to the owner, and drops the why once a pass scores the row", async () => {
    const scores = createMock.getMockImplementation()!;
    createMock.mockImplementation(async () => ({ ...toolUseMessage({}, 900, 4608, FIT_CALL_SITE), stop_reason: "max_tokens" }));
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const whys = () => state.rows.filter((row) => row.family === "write").map((row) => [row.business_fit ?? null, (row.evidence as { unscored?: string }).unscored]);
    const pass = () => deriveForPass(fakeCost().ctx, { tier: "deep", siteId: SITE_ID, report: report(), hasActiveAccess: true });
    await pass();
    expect(whys().length).toBeGreaterThan(0);
    expect(whys().every(([fit, why]) => fit === null && why === "cut_off")).toBe(true);
    expect(warned.mock.calls.some(([line]) => String(line).includes('"occasion":"fit-unscored"'))).toBe(true);
    warned.mockRestore();
    createMock.mockImplementation(scores);
    await pass();
    expect(whys().every(([fit, why]) => fit !== null && why === undefined)).toBe(true);
  });
});

describe("a topic a page of the site covers", () => {
  it("is stored held as covered, and neither this pass nor the next pays for its fit", async () => {
    const page = (ref: string, title: string) => ({ source: "reachkit" as const, ref, url: `https://austinplumbery.com/${ref}`, title, headings: [], live: true, publishedAt: AT });
    const [asked, beside] = ["emergency plumber austin", "what is the average cost to repair a water heater"];
    state.knownContent = [page("emergency", "Emergency Plumber Austin"), page("cost", "What Is the Average Cost to Repair a Water Heater")];
    const judged: string[] = [], fit = createMock.getMockImplementation()!;
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      if (request.tools?.[0]?.name === FIT_CALL_SITE) judged.push(...(JSON.parse(request.messages[0]!.content) as { searches: { search: string }[] }).searches.map(({ search }) => search));
      return fit(request);
    });
    const pass = () => deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });
    const held = () => [asked, beside].map((query) => state.rows.filter((row) => row.target_query === query).map((row) => [row.status, row.unready_reason, row.business_fit]));
    for (let n = 0; n < 2; n++) {
      await pass();
      expect(held()).toEqual([asked, beside].map(() => [["open", "destination_cannot_address", null]]));
    }
    expect(judged.length).toBeGreaterThan(0);
    expect(judged.filter((search) => search === asked || search === beside)).toEqual([]);
  });
});

describe("one page per distinct results page", () => {
  it("the questions one stored SERP showed are one row that absorbs the others", async () => {
    await deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });

    const rows = state.rows.filter(fromTerm);
    // Twelve questions on one results page are one row, never twelve.
    expect(rows.map((row) => row.target_query)).toEqual(["what is the average cost to repair a water heater"]);
    expect([...rows[0]!.absorbed_queries].sort()).toEqual([
      "electric water heater repair",
      "gas water heater repair",
      "how much does it cost to service a water heater",
      "is it worth it to repair a hot water heater",
      "water heater repair cost",
      "water heater repair kit",
      "water heater repair near california",
      "water heater repair near me",
      "water heater repair near texas",
      "water heater repair reddit",
      "what is the most common problem with a hot water heater",
    ]);
  });

  it("a live page on that results page is untouched, and its topic is kept once, as the page's update", async () => {
    const live = {
      id: "live",
      site_id: SITE_ID,
      scan_id: "earlier",
      target_ref: "water-heater-repair",
      proposed_slug: null,
      title: null,
      type: "keyword_page",
      family: "write",
      target_query: TERM,
      volume: 1000,
      evidence: { family: "write", volume: { kind: "measured", value: 1000, at: AT.toISOString() } },
      acceptance: { form: "top20", query: TERM },
      fit_band: "winnable",
      status: "done",
      business_fit: 3,
      cluster_key: null,
      absorbed_queries: [],
      ready: true,
      unready_reason: null,
      created_at: AT.toISOString(),
    } as unknown as OpportunityRow;
    state.rows.push(live);

    await deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });

    expect(state.rows.filter(fromTerm)).toHaveLength(1);
    const after = state.rows.find((row) => row.id === "live")!;
    expect({ status: after.status, cluster_key: after.cluster_key, absorbed_queries: after.absorbed_queries }).toEqual({
      status: "done",
      cluster_key: null,
      absorbed_queries: [],
    });
  });

  it("a held row whose stored research shows buyers ask it is not judged 'would a buyer search this?' again; one with none still is", async () => {
    const held = (id: string, query: string, planReason: object | null) => ({ id, site_id: SITE_ID, scan_id: "earlier", type: "keyword_page", family: "write", target_query: query, target_ref: query, volume: null, evidence: { family: "write", volume: null }, fit_band: "winnable", status: "open", business_fit: 3, cluster_key: null, absorbed_queries: [], ready: true, plan_reason: planReason, created_at: AT.toISOString() }) as unknown as OpportunityRow;
    state.rows.push(held("researched", "how to unclog a shower drain", { points: 1, parts: [], rule: null, research: { state: "met", R: 3, Q: 0, F: 0, estWords: null, urls: [] } }), held("unread", "do plumbers fix garbage disposals", null));
    const fit = createMock.getMockImplementation()!;
    createMock.mockImplementation(async (request: { tools?: { name: string }[] }) => (request.tools?.[0]?.name === TYPED_CALL_SITE ? toolUseMessage({ typed: [] }, 100, 10, TYPED_CALL_SITE) : fit(request)));

    await deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });

    expect(["researched", "unread"].map((id) => state.rows.find((row) => row.id === id)!.status)).toEqual(["open", "dismissed"]);
  });

  it("a held row the committed week dated with its research met keeps its topic, and the twin it outranks is recorded with why and into what", () => {
    const row = (id: string, query: string, type: string, planReason?: object) => readOpportunity({ id, site_id: SITE_ID, scan_id: "earlier", type, family: "write", target_query: query, target_ref: query, volume: 100, evidence: { family: "write" }, fit_band: "winnable", status: "open", business_fit: 3, cluster_key: null, absorbed_queries: [], ready: true, plan_reason: planReason ?? null, created_at: AT.toISOString() } as unknown as OpportunityRow);
    const dated = row("dated", "water heater repair cost", "keyword_page", { research: { state: "met" } }), twin = row("twin", "water heater repair price", "answer_page");
    const candidate = { ...row("-", "water heater repair costs", "answer_page"), scanId: "now" };
    const plan = collapse({ existing: [dated, twin], candidates: [candidate], brandTokens: [] });
    expect([plan.dismiss, plan.folded.map(({ into }) => into), plan.update.map(({ id, absorbedQueries }) => [id, absorbedQueries])]).toEqual([[{ id: "twin", query: "water heater repair price", into: "dated", by: "key" }], ["dated"], [["dated", ["water heater repair costs", "water heater repair price"]]]]);
  });

  it("four shared results join two topics into the higher fit unless they were judged apart", () => {
    const topTens = new Map(["why is my water heater leaking", "water heater repair company"].map((query) => [query, ["a", "b", "c", "d"]]));
    const row = (id: string, query: string, fit: number, status: string, apart?: string[]) => readOpportunity({ id, site_id: SITE_ID, scan_id: "earlier", type: "keyword_page", family: "write", target_query: query, target_ref: query, volume: fit === 3 ? null : 900, evidence: { family: "write", ...(apart && { apart }) }, fit_band: "winnable", status, business_fit: fit, cluster_key: null, absorbed_queries: [], ready: true, created_at: AT.toISOString() } as unknown as OpportunityRow);
    const gone = (apart?: string[]) => collapse({ existing: [row("why", "why is my water heater leaking", 3, "open", apart), row("company", "water heater repair company", 2, "open")], candidates: [], brandTokens: [], topTens }).dismiss.map(({ id, into }) => [id, into]);
    expect([gone(), gone(["water heater repair company"])]).toEqual([[["company", "why"]], []]);
  });
});
