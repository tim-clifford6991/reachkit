// SPEC §6 *The week's topics are one judgement*: what an answer may store, and what no answer leaves as it was.
import "./env";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { measured } from "@/lib/measure/measured";
import { toolUseMessage } from "../llm/fixtures";
import { setOpportunityStore } from "../stores";
import { fakeCost } from "./cost";
import { AT, defaultReport, SCAN_ID, SITE_ID } from "./fixtures";
import { memoryStore, newMemoryState } from "./memory-store";
import { spokenMarket } from "@/lib/market/infer/terms";
import type { MarketConclusion } from "@/lib/market/infer/types";
import type { Judged } from "@/lib/opportunities/judge";
import type { OpportunityRow } from "@/lib/opportunities/row";

const { createMock, told } = vi.hoisted(() => ({ createMock: vi.fn(), told: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));
vi.mock("@/lib/costs", async (original) => ({ ...(await original<typeof import("@/lib/costs")>()), withCostContext: (_: unknown, run: (c: unknown) => unknown) => run(fakeCost().ctx) }));
vi.mock("@/lib/mail/ops/incident", () => ({ tellOwner: told }));
vi.mock("@/lib/ops/events", async (original) => ({ ...(await original<typeof import("@/lib/ops/events")>()), recordOpsEvent: async () => {} }));
vi.mock("@/lib/locale/site", () => ({ siteLocale: async () => ({ country: "GB", language: "en" }) }));

const { askTopics, judgeWhereNone, storeTopics } = await import("@/lib/opportunities/judge");
const { committedWeek, pageForDay, planWeek, weekSupply } = await import("@/lib/opportunities/plan");
const { whyOf } = await import("@/lib/opportunities/why");

/** A row as the database gives it back, its dates text. */
const row = (id: string, search: string, over: Partial<OpportunityRow> = {}): OpportunityRow => JSON.parse(JSON.stringify({
  id, site_id: SITE_ID, scan_id: SCAN_ID, type: "keyword_page", family: "write", target_query: search, target_ref: search.replaceAll(" ", "-"), proposed_slug: null, title: null, volume: 50,
  evidence: { family: "write", query: search, volume: measured(50, AT), rival: null }, acceptance: { form: "top20", query: search }, fit_band: "winnable", business_fit: null, source: "category",
  status: "open", cluster_key: null, absorbed_queries: [], ready: false, unready_reason: "not_assessed", created_at: AT.toISOString(), ...over,
})) as OpportunityRow;
const earlier = (search: string) => ({ family: "write", query: search, volume: measured(50, AT), rival: null, choice: { at: AT, rank: 0, reader: "For a buyer.", adds: "It answers." } });

function stand() {
  const state = newMemoryState({ report: defaultReport(), rows: [
    row("spare", "fix a dripping tap", { business_fit: 2, evidence: earlier("fix a dripping tap"), title: "Fix a Dripping Tap" }),
    row("new", "replace a tap washer"),
    row("again", "stop a leaking toilet"),
    row("other", "plumber jobs leeds"),
    // It absorbed a search, and forty refused after it: the call is still shown its own.
    row("no", "fix a toilet leak", { status: "dismissed", stopped: true, absorbed_queries: ["plumber toilet price"] }),
    ...Array.from({ length: 45 }, (_, n) => row(`refused${n}`, `refused topic ${n}`, { status: "dismissed", stopped: true })),
  ] });
  setOpportunityStore(memoryStore(state));
  return { state, of: (id: string) => state.rows.find((one) => one.id === id)! };
}

beforeEach(() => void createMock.mockReset());
afterEach(() => setOpportunityStore(null));

it("a topic that asks what the customer stopped is held however many were, a store that fails is done again without asking, one that is not theirs fills no day, and the week follows the order", async () => {
  const { of, state } = stand();
  createMock.mockImplementation(async (request: { messages: { content: string }[] }) => {
    const { topics, pages } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; search: string }[]; pages: { p: number; search?: string; refused?: true }[] };
    const at = (search: string) => topics.find((one) => one.search === search)!.i, refused = pages.find((page) => page.refused === true && page.search === "fix a toilet leak")!;
    return toolUseMessage({
      order: [at("replace a tap washer"), at("fix a dripping tap")],
      pages: [{ i: at("replace a tap washer"), reader: "For a homeowner with a worn washer.", adds: "It shows which washer fits which tap.", choosing: false, angle: { pattern: "P2", title: "Replace a Tap Washer Without Calling a Plumber", promise: "which washer fits", fact: null } }],
      repeats: [{ i: at("stop a leaking toilet"), page: refused.p, topic: null }], not_ours: [{ i: at("plumber jobs leeds"), why: "other_reader" }], missing: [],
    }, 900, 300, "topic-judge");
  });
  const now = new Date(AT.getTime() + 7 * 86_400_000);
  // Handed from the paid step to the next as the platform hands it, and cut short once half way.
  const judged = JSON.parse(JSON.stringify(await askTopics({ siteId: SITE_ID, scanId: SCAN_ID, now }))) as Judged, store = memoryStore(state);
  let writes = 0;
  setOpportunityStore({ ...store, setEvidence: async (...a) => (++writes === 3 ? Promise.reject(new Error("timeout")) : store.setEvidence(...a)) });
  await expect(storeTopics(judged)).rejects.toThrow("timeout");
  await storeTopics(judged);
  expect(createMock).toHaveBeenCalledTimes(1);
  const week = await planWeek(SITE_ID, { now });
  expect(week.map((entry) => [entry.opportunityId, entry.reason.reader])).toEqual([["new", "For a homeowner with a worn washer."], ["spare", undefined]]);
  expect((of("again").evidence as { same?: string }).same).toBe("no");
  expect([of("again").unready_reason, of("other").unready_reason]).toEqual(["destination_cannot_address", "low_fit"]);
});

it("who buys and what for are told to the title call only where the site or the customer says so", async () => {
  const { state } = stand();
  const market = { category: "plumber", synonyms: [], buyer: "Homeowners", job: "Stop a leak", assumed: ["buyer", "job"], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [] } as MarketConclusion;
  const sent = async (now: MarketConclusion) => {
    state.market = now;
    createMock.mockReset().mockResolvedValue(toolUseMessage({ order: [], pages: [], repeats: [], not_ours: [], missing: [] }, 900, 10, "topic-judge"));
    await askTopics({ siteId: SITE_ID, scanId: SCAN_ID, now: AT });
    const { buyer, job } = (JSON.parse(createMock.mock.calls[0]![0].messages[0].content) as { market: { buyer?: string; job?: string } }).market;
    return [buyer, job];
  };
  expect(await sent(market)).toEqual([undefined, undefined]);
  expect(await sent(spokenMarket(market, null, "Fix any tap"))).toEqual([undefined, "Fix any tap"]);
  expect(await sent({ ...market, assumed: [] })).toEqual(["Homeowners", "Stop a leak"]);
});

it.each([["ReachKit", "Reachkit vs Omnius: What Sets Them Apart", "ReachKit vs Omnius: What Sets Them Apart"], ["Harbour Bakery", "harbour BAKERY vs Omnius", "Harbour Bakery vs Omnius"], ["MOVE", "How to Move House", "How to Move House"]])("a stored title spells %s as the business does, though its sources do not", async (name, title, spelt) => {
  const { state } = stand();
  state.report = JSON.parse(JSON.stringify(state.report).replace(/"brandTokens":\[[^\]]*\]/, `"brandTokens":["${name}"]`));
  state.rows = [row("held", title.toLowerCase(), { title })];
  createMock.mockResolvedValue(toolUseMessage({ order: [0], pages: [], repeats: [], not_ours: [], missing: [] }, 900, 10, "topic-judge"));
  expect((await askTopics({ siteId: SITE_ID, scanId: SCAN_ID, now: AT }))?.rows[0]?.title).toBe(spelt);
});

it("a call cut off stores nothing and is not asked twice: the week is last week's topics, never one nobody judged", async () => {
  const { of } = stand();
  createMock.mockResolvedValue({ ...toolUseMessage({}, 900, 7000, "topic-judge"), stop_reason: "max_tokens" });
  expect(await askTopics({ siteId: SITE_ID, scanId: SCAN_ID, now: AT })).toBeNull();
  expect([createMock.mock.calls.length, told.mock.calls[0]?.[0], of("new").business_fit]).toEqual([1, "topics-unjudged", null]);
  expect((await planWeek(SITE_ID, { now: AT })).map((entry) => entry.opportunityId)).toEqual(["spare"]);
  // With that one gone too, the customer is told the market is still being checked, never that it is used up.
  of("spare").status = "done";
  expect(await weekSupply(SITE_ID)).toEqual({ kind: "measuring" });
});

it("every planned page says why in words its stored reason bears out", () => {
  const said = (parts: { part: string; n: number; volume?: number; fit?: number }[]) => whyOf({ parts })[0];
  expect([said([{ part: "demand", n: 1 }]), said([{ part: "demand", n: 1, volume: 20 }]), said([{ part: "fit", n: 2 }]), said([{ part: "fit", n: 1, fit: 3 }])]).toEqual(["Buyers ask this question before they buy.", "Buyers search for this every month.", "What your business offers helps with this search.", "A close fit for what your business offers."]);
  expect([whyOf({}), whyOf(null)]).toEqual([["What your business offers helps with this search."], []]);
});

it.each<[string, { order: number[]; repeats: [number, number][] }, (string | number | undefined)[]]>([
  ["a pair naming different products goes last in the order", { order: [1, 2, 3, 4], repeats: [[0, 1]] }, [4, 0, 1, 2, 3]],
  ["a repeat of a repeat follows to the topic that stands", { order: [0, 1, 2], repeats: [[4, 3], [3, 2]] }, [0, 1, 2, "t2", "t2"]],
  ["a circle falls back to the order, and what repeats it follows", { order: [0, 1], repeats: [[2, 3], [3, 2], [4, 3]] }, [0, 1, 2, 3, "t3"]],
  ["a topic left out goes last", { order: [4, 3, 1], repeats: [] }, [3, 2, 4, 1, 0]],
  ["an answer naming no topic stores nothing", { order: [9], repeats: [] }, Array(5).fill(undefined)],
])("%s", async (_case, { order, repeats }, stored) => {
  const searches = ["xero for cafes", "sage for cafes", "invoice for a wedding cake", "bill for a cake", "cake invoice wording"];
  const market = { category: "invoicing", synonyms: [], buyer: "Bakers", job: "Bill a cake", differentiators: [], notOurMarket: [], categoryReason: "", rivals: [{ name: "Xero", domain: "xero.com" }, { name: "Sage", domain: "sage.com" }] } as unknown as MarketConclusion;
  const state = newMemoryState({ report: defaultReport(), market, rows: searches.map((search, n) => row(`t${n}`, search, { cluster_key: `t${n}` })) });
  setOpportunityStore(memoryStore(state));
  createMock.mockResolvedValue(toolUseMessage({ order, pages: [], repeats: repeats.map(([i, topic]) => ({ i, page: null, topic })), not_ours: [], missing: [] }, 900, 60, "topic-judge"));
  const judged = await askTopics({ siteId: SITE_ID, scanId: SCAN_ID, now: AT });
  expect(judged === null).toBe(stored.every((one) => one === undefined));
  if (judged !== null) await storeTopics(judged);
  expect(state.rows.map(({ evidence }) => { const { same, choice } = evidence as { same?: string; choice?: { rank: number } }; return same ?? choice?.rank; })).toEqual(stored);
});

it("topics judged on a dry day fill that same day though the week still holds later dates", async () => {
  const state = newMemoryState({ report: defaultReport(), rows: [row("done", "fix a dripping tap", { status: "done", plan_place: 0, planned_for: "2099-01-02" }), row("new", "replace a tap washer")] });
  setOpportunityStore(memoryStore(state));
  createMock.mockResolvedValue(toolUseMessage({ order: [0], pages: [], repeats: [], not_ours: [], missing: [] }, 900, 60, "topic-judge"));
  await judgeWhereNone(SITE_ID, AT, (_name, body) => body());
  expect([state.rows[1]!.ready, (await pageForDay(SITE_ID, "2099-01-01", AT))?.id]).toEqual([true, "new"]);
});

it("a date past its spares takes each next ready topic once, in order, shown on Plan, and never a later day's", async () => {
  const date = "2099-01-01", plans = [[0, date], [1, null], [2, "2099-01-02"]] as const;
  const state = newMemoryState({ report: defaultReport(), rows: Array.from({ length: 9 }, (_, n) => row(`t${n}`, `tap question ${n}`, {
    business_fit: 2, ready: true, unready_reason: null, evidence: { ...earlier(`tap question ${n}`), choice: { at: AT, rank: n } }, ...(plans[n] === undefined ? {} : { plan_place: plans[n][0], planned_for: plans[n][1] }),
  })) });
  setOpportunityStore(memoryStore(state));
  const tried: string[] = [], shown: string[][] = [];
  for (let next = await pageForDay(SITE_ID, date, AT); next !== null; next = await pageForDay(SITE_ID, date, AT, tried)) {
    tried.push(next.id);
    shown.push((await committedWeek(SITE_ID)).days.map((day) => day.opportunity.id));
  }
  expect(tried).toEqual(["t0", "t1", "t3", "t4", "t5", "t6", "t7", "t8"]);
  expect(shown).toEqual([["t0", "t2"], ["t0", "t2"], ...tried.slice(2).map((id) => [id, "t2"])]);
});
