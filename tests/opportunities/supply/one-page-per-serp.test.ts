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
import { pageForDay, planWeek } from "../../../src/lib/opportunities/plan";
import { readOpportunity, type OpportunityRow } from "../../../src/lib/opportunities/row";
import { collapse, type Dismissal } from "../../../src/lib/opportunities/cluster";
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

const { FIT_CALL_SITE, judgeFit } = await import("../../../src/lib/opportunities/derive/fit");
const { liveStanding, repeatsLivePage } = await import("../../../src/lib/opportunities/derive/same-question");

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

  it("asks no later batch once one ran out of time twice, and names why on every search", async () => {
    createMock.mockReset().mockRejectedValue(Object.assign(new Error("Request timed out."), { name: "APIConnectionTimeoutError" }));
    const calls = async (count: number) => {
      createMock.mockClear();
      const searches = Array.from({ length: count }, (_, i) => ({ query: `topic ${i}`, source: "problem" as const }));
      const read = await judgeFit(fakeCost().ctx, { searches, market: MARKET, profile: PROFILE, domain: "austinplumbery.com", max: count });
      expect([...read.unscored.values()]).toEqual(searches.map(() => "timeout"));
      return createMock.mock.calls.length;
    };
    expect(await calls(200)).toBe(await calls(80));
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

const stored = (id: string, target: string, over: object = {}, evidence: object = {}) => ({ id, site_id: SITE_ID, scan_id: "earlier", type: "keyword_page", family: "write", target_query: target, target_ref: id, proposed_slug: null, title: null, volume: null, evidence: { family: "write", query: target, volume: { kind: "unmeasured", reason: "no_data", at: AT.toISOString() }, fitFact: null, ...evidence }, acceptance: { form: "top20", query: target }, fit_band: "reach", status: "open", business_fit: 3, cluster_key: null, absorbed_queries: [], ready: true, unready_reason: null, created_at: AT.toISOString(), ...over }) as unknown as OpportunityRow;

describe("topics near a live page, more real repeats than one pass may ask about", () => {
  it("asks each pair once, frees the different ones, holds the repeats, and asks again once a page changes", async () => {
    // No two of the names share a trigram, so each topic is near its own page only.
    const name = (n: number) => String.fromCharCode(97 + (n % 25), 98 + Math.floor(n / 25)).repeat(6), other = (query: string) => Number(query.split(" ")[1]) >= 145;
    const page = (n: number) => ({ source: "reachkit" as const, ref: `p${n}`, url: `https://austinplumbery.com/p${n}`, title: `${name(n)} ${n + 100}`, headings: [], live: true, publishedAt: AT });
    const row = (id: string, n: number, over: object) => stored(id, `${name(n)} ${n + 100}${id.startsWith("t") ? " x" : ""}`, over);
    const fifty = Array.from({ length: 50 }, (_, n) => n);
    state.asked = [];
    state.knownContent = fifty.map(page);
    state.rows.push(...fifty.map((n) => row(`l${n}`, n, { status: "done" })), ...fifty.map((n) => row(`t${n}`, n, {})));
    state.livePages = fifty.map((n) => ({ url: page(n).url, title: page(n).title, publishedAt: AT, row: readOpportunity(row(`l${n}`, n, { status: "done" })) }));
    let asked: string[] = [];
    const fit = createMock.getMockImplementation()!;
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      if (request.tools?.[0]?.name !== "topic-same-question") return fit(request);
      const { topics } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; search: string; alike?: number[] }[] };
      const pairs = topics.flatMap(({ i, search, alike = [] }) => alike.map((to) => ({ i, to, search })));
      asked.push(...pairs.map(({ search }) => search));
      return toolUseMessage({ pairs: pairs.filter(({ search }) => !other(search)).map(({ i, to }) => ({ i, sameAs: to })), apart: pairs.filter(({ search }) => other(search)).map(({ i, to }) => ({ i, from: to })) }, 900, 30, "topic-same-question");
    });
    const pass = async () => ((asked = []), await deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true }), asked.length);
    expect([await pass(), await pass(), await pass()]).toEqual([40, 10, 0]);
    const ready = () => state.rows.filter((one) => one.id.startsWith("t") && one.status === "open" && one.ready).map((one) => one.id);
    expect(ready()).toEqual(["t45", "t46", "t47", "t48", "t49"]);
    // One page is retitled, and one retired and written again at a new address.
    state.livePages[3]!.title = "A new title";
    state.livePages[4]!.url = state.knownContent[4]!.url = "https://austinplumbery.com/again";
    expect([await pass(), asked.sort()]).toEqual([2, [`${name(3)} 103 x`, `${name(4)} 104 x`]]);
    expect(ready()).toHaveLength(5);
  });
});

describe("a topic judged one question with a live page in other words", () => {
  it.each([["fix a dripping tap", "faucet leak repair"], ["putzfrau gesucht", "haushaltshilfe finden"]])("%s waits, is asked again once the page changes, and is free once judged apart or the page is gone", async (query, search) => {
    const live = { url: "https://austinplumbery.com/live", title: search, publishedAt: AT, row: readOpportunity(stored("live", search, { status: "done" })) }, fit = createMock.getMockImplementation()!;
    Object.assign(state, { asked: [], rows: [stored("live", search, { status: "done" }), stored("topic", query)], livePages: [live] });
    /** Whether the pair was asked about, and why the topic then waits. */
    const pass = async (says?: "pairs" | "apart" | "nothing", hinted = false) => {
      createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
        if (request.tools?.[0]?.name !== "topic-same-question") return fit(request);
        const { topics } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; search: string; alike?: number[] }[] };
        const [topic, page] = [query, search].map((one) => topics.find((each) => each.search === one)!) as [(typeof topics)[0], (typeof topics)[0]];
        hinted = topic.alike?.includes(page.i) === true;
        if (says === "nothing") throw new Error("down");
        return toolUseMessage({ pairs: says === "pairs" ? [{ i: topic.i, sameAs: page.i }] : [], apart: says === "apart" ? [{ i: topic.i, from: page.i }] : [] }, 900, 30, "topic-same-question");
      });
      await deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });
      return [hinted, state.rows.find((one) => one.id === "topic")!.unready_reason];
    };
    const waits = "destination_cannot_address";
    expect([await pass("pairs"), await pass()]).toEqual([[false, waits], [false, waits]]);
    live.title = "A new title";
    // An answer nobody asked for does not undo "apart".
    expect([await pass(), await pass("apart"), await pass("pairs")]).toEqual([[true, waits], [true, null], [false, null]]);
    state.rows[1] = stored("topic", query);
    await pass("pairs");
    state.livePages = [];
    expect(await pass()).toEqual([false, null]);
    // Held by an older judgement: asked once more, and freed unless this one says the same or gives no answer.
    const older = () => Object.assign(state, { livePages: [live], rows: [stored("live", search, { status: "done" }), stored("topic", query, { ready: false, unready_reason: waits }, { judged: { [search]: { same: true, as: "as it stood" } } })] });
    older();
    expect([await pass("nothing"), await pass("pairs"), await pass()]).toEqual([[true, waits], [true, waits], [false, waits]]);
    for (const says of ["apart", undefined] as const) expect([older() && (await pass(says)), await pass()]).toEqual([[true, null], [false, null]]);
    // Judged apart while both were open, and one is live since.
    Object.assign(state, { livePages: [live], rows: [stored("live", search, { status: "done" }, { apart: [query] }), stored("topic", query)] });
    expect(await pass("pairs")).toEqual([false, null]);
  });

  it("is asked alone on its day whatever a pass said, once while neither side changes: a repeat gives the day to the next topic, and no answer marks nothing", async () => {
    const live = stored("live", "faucet leak repair", { status: "done" }), day = async () => (await pageForDay(SITE_ID, "2026-10-20", new Date("2026-10-19T18:00:00Z")))!;
    const planned = { planned_for: "2026-10-20", plan_place: 0, cluster_key: "k" }, page = { url: "https://austinplumbery.com/live", title: "Faucet Leak Repair", publishedAt: AT, row: readOpportunity(live) };
    // `compared` is the mark a pass left on the topic before.
    Object.assign(state, { rows: [live, stored("topic", "fix a dripping tap", planned, { compared: 2 }), stored("spare", "sewer line inspection", { plan_place: 1, cluster_key: "s" })], livePages: [page] });
    const standing = async (id: string) => (await liveStanding(readOpportunity(state.rows.find((one) => one.id === id)!)))!;
    const asks = async (id: string) => repeatsLivePage(fakeCost().ctx, { report: report(), topic: readOpportunity(state.rows.find((one) => one.id === id)!), standing: await standing(id) });
    const says = (pairs: object[]) => createMock.mockReset().mockResolvedValue(toolUseMessage({ pairs, apart: [] }, 900, 30, "topic-same-question"));
    createMock.mockReset().mockRejectedValue(new Error("down"));
    expect([await asks("topic"), createMock.mock.calls.length, (await day()).id, (await standing("topic")).answer]).toEqual(["unread", 2, "topic", undefined]);
    says([{ i: 0, sameAs: 1 }]);
    expect([await asks("topic"), createMock.mock.calls.length, (await day()).id, (await standing("topic")).answer]).toEqual(["repeat", 1, "spare", "repeat"]);
    says([]);
    expect([await asks("spare"), (await day()).id, (await standing("spare")).answer]).toEqual(["apart", "spare", "apart"]);
    // A page gone live since is one the answer was not given of.
    state.livePages = [page, { ...page, url: "https://austinplumbery.com/new", row: { ...page.row, id: "new", targetQuery: "sewer camera" } }];
    expect((await standing("spare")).answer).toBeUndefined();
    // A topic an older judgement holds is the day's again once no page is named.
    state.rows[1] = stored("topic", "fix a dripping tap", { ...planned, ready: false, unready_reason: "destination_cannot_address" }, { judged: { "faucet leak repair": { same: true, as: "as it stood" } } });
    expect([(await day()).id, await asks("topic"), (await day()).id]).toEqual(["spare", "apart", "topic"]);
  });

  it("freed before a pass scored it, takes only a place no scored topic fills, and is scored in the next pass", async () => {
    const page = { source: "reachkit" as const, ref: "live", url: "https://austinplumbery.com/live", title: "Unclog a kitchen sink", headings: [], live: true, publishedAt: AT }, fit = createMock.getMockImplementation()!;
    const live = stored("live", "unclog a kitchen sink", { status: "done" }), topic = () => state.rows.find((one) => one.id === "topic")!;
    Object.assign(state, { asked: [], knownContent: [page], livePages: [{ url: page.url, title: page.title, publishedAt: AT, row: readOpportunity(live) }], rows: [live, stored("topic", "unclog a kitchen sink drain", { business_fit: null }, { unscored: "covered" })] });
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      if (request.tools?.[0]?.name !== "topic-same-question") return fit(request);
      const { topics } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; alike?: number[] }[] };
      return toolUseMessage({ pairs: [], apart: topics.flatMap(({ i, alike = [] }) => alike.map((from) => ({ i, from }))) }, 900, 30, "topic-same-question");
    });
    const pass = () => deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });
    const week = async () => (await planWeek(SITE_ID, { now: AT, days: 7 })).map((entry) => entry.opportunityId);
    await pass();
    expect([topic().business_fit, topic().ready]).toEqual([null, true]);
    const short = await week();
    expect([short.length > 1 && short.length < 10, short.at(-1)]).toEqual([true, "topic"]);
    state.rows.push(...["boiler", "toilet", "shower", "gutter", "radiator", "sewer", "faucet", "bathtub", "hydrant", "sprinkler"].map((word) => stored(word, `${word} installation`, { business_fit: 1 })));
    const full = await week();
    expect([full.length, full.includes("topic")]).toEqual([10, false]);
    await pass();
    expect([topic().business_fit, (await week()).includes("topic")]).toEqual([2, true]);
  });

  it("a failed read of the live pages takes no page from a day, and keeps each hold and each stored answer", async () => {
    const page = "unclog a kitchen sink", twin = "plumber austin", held = { ready: false, unready_reason: "destination_cannot_address" }, judged = { [page]: { same: true, as: "as it stood" } }, fit = createMock.getMockImplementation()!;
    const topic = stored("topic", "drain cleaning austin", held, { judged }), planned = stored("planned", "fix a dripping tap", { planned_for: "2026-10-20", plan_place: 0, cluster_key: "k" }, { judged });
    Object.assign(state, { asked: [], rows: [stored("live", page, { status: "done" }), topic, stored("twin", twin), planned, stored("rested", "sewer line inspection", { ready: false, unready_reason: "resting" }, { judged })] });
    setOpportunityStore({ ...memoryStore(state), refreshPages: () => Promise.reject(new Error("timeout")) });
    expect((await pageForDay(SITE_ID, "2026-10-20", new Date("2026-10-19T18:00:00Z")))?.targetQuery).toBe("fix a dripping tap");
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      if (request.tools?.[0]?.name !== "topic-same-question") return fit(request);
      const { topics } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; alike?: number[] }[] };
      return toolUseMessage({ pairs: [], apart: topics.flatMap(({ i, alike = [] }) => alike.map((from) => ({ i, from }))) }, 900, 30, "topic-same-question");
    });
    await deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });
    expect(state.rows.find((one) => one.id === "rested")).toMatchObject(held);
    expect(state.rows.find((one) => one.id === "topic")).toMatchObject({ ...held, evidence: { judged, apart: expect.arrayContaining([twin]) } });
  });
});

describe("one page per distinct results page", () => {
  it("a live page on that results page is untouched, and a question shown beside its search is a topic of its own", async () => {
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

    expect(state.rows.filter(fromTerm).map((row) => row.target_query)).toContain("what is the most common problem with a hot water heater");
    const after = state.rows.find((row) => row.id === "live")!;
    expect({ status: after.status, cluster_key: after.cluster_key, absorbed_queries: after.absorbed_queries }).toEqual({
      status: "done",
      cluster_key: null,
      absorbed_queries: [],
    });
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

describe("a topic merged into another", () => {
  const [X, Y, OTHER] = ["why does my tap keep dripping", "how to fix a leaking tap", "leaking tap repair steps"];
  const row = (id: string, query: string, over: Partial<OpportunityRow>) =>
    ({ id, site_id: SITE_ID, scan_id: "earlier", type: "answer_page", family: "write", target_query: query, target_ref: id, proposed_slug: null, title: null, volume: null, evidence: { family: "write", query, volume: { kind: "unmeasured", reason: "no_data", at: AT.toISOString() }, fitFact: null }, acceptance: { form: "top20", query }, fit_band: "winnable", status: "open", business_fit: 3, source: "problem", page_type: "answer", cluster_key: id, absorbed_queries: [], ready: true, unready_reason: null, created_at: AT.toISOString(), ...over }) as OpportunityRow;
  const gone = { status: "dismissed" as const }, stopped = { ...gone, stopped: true };
  const merged = (id: string, query: string, into: string | null, by: Dismissal["by"] = "same_question") => [id, { id, query, into, by }] as const;
  const wasX = () => row("x", X, gone);
  /** The statuses of `query`'s rows after a pass whose fit call scores every search 3 and whose merge call finds no pair, or fails. */
  const after = async (query: string, rows: OpportunityRow[], ledger: ReturnType<typeof merged>[], a: { folded?: MemoryState["folded"]; unread?: true; same?: [string, string][] } = {}) => {
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      const site = request.tools?.[0]?.name;
      if (site === "topic-same-question" && a.unread !== true) {
        const { topics } = JSON.parse(request.messages[0]!.content) as { topics: { i: number; search: string }[] }, at = (search: string) => topics.findIndex((topic) => topic.search === search);
        return toolUseMessage({ pairs: (a.same ?? []).map(([search, sameAs]) => ({ i: at(search), sameAs: at(sameAs) })), apart: [] }, 900, 30, site);
      }
      if (site !== FIT_CALL_SITE) throw new Error("no model for this call");
      const { searches } = JSON.parse(request.messages[0]!.content) as { searches: { i: number }[] };
      return toolUseMessage({ scores: searches.map(({ i }) => ({ i, fit: 3, fact: 0, angles: [] })) }, 900, 300, FIT_CALL_SITE);
    });
    Object.assign(state, { asked: [{ term: "tap repair", peopleAlsoAsk: [query], related: [], at: AT }], merged: new Map(ledger), folded: a.folded });
    state.rows.push(...rows);
    await deriveForPass(fakeCost().ctx, { tier: "weekly", siteId: SITE_ID, report: report(), hasActiveAccess: true });
    return state.rows.filter((one) => one.target_query === query).map((one) => one.status);
  };

  it.each<[string, () => OpportunityRow[], ReturnType<typeof merged>[]]>([
    ["the customer stopped or took down", () => [row("y", Y, stopped), wasX()], [merged("x", X, "y")]],
    ["a page took in when it was drafted", () => [row("z", OTHER, { status: "done", absorbed_queries: [Y] }), row("y", Y, gone), wasX()], [merged("x", X, "y")]],
    ["came back as a row the customer then stopped", () => [row("y", Y, gone), row("y2", Y, stopped), wasX()], [merged("x", X, "y"), merged("y", Y, null, "not_a_search")]],
  ])("stays dismissed where the other is one %s", async (_, rows, ledger) => {
    expect(await after(X, rows(), ledger)).toEqual(["dismissed"]);
  });

  it("returns where a pass dismissed the other for its words", async () => {
    expect(await after(X, [row("y", Y, gone), wasX()], [merged("x", X, "y"), merged("y", Y, null, "not_a_search")])).toEqual(["dismissed", "open"]);
  });

  it("is stopped with the other though it never had a row, and so are the other's words in another order", async () => {
    expect(await after(X, [row("y", Y, stopped)], [], { folded: [{ query: X, into: "y", by: "same_question" }] })).toEqual([]);
    expect(await after("leaking tap how to fix", [], [])).toEqual([]);
  });

  it.each(["top_ten", "key"] as const)("is not stopped with one it was only folded into by %s", async (by) => {
    expect(await after(X, [row("y", Y, stopped)], [], { folded: [{ query: X, into: "y", by }] })).toEqual(["open"]);
  });

  it("is not proposed in other words once stopped, and an open topic asking the same goes with the stop", async () => {
    expect(await after(X, [row("y", Y, stopped), row("z", OTHER, {})], [], { same: [[X, Y]] })).toEqual([]);
    expect(state.rows.find((one) => one.id === "z")!.status).toBe("open");
    expect(await after(OTHER, [], [], { same: [[OTHER, Y]] })).toEqual(["dismissed"]);
  });

  it("joins the open topic it was judged one with where a stopped one named beside it was judged apart", async () => {
    const was = row("y", Y, stopped), apart = { ...was, evidence: { ...(was.evidence as object), apart: [X] } };
    expect(await after(X, [apart, row("z", OTHER, {})], [], { same: [[X, OTHER], [X, Y]] })).toEqual([]);
    expect(state.rows.find((one) => one.id === "z")).toMatchObject({ status: "open", absorbed_queries: [X] });
  });

  it("stopped just after a pass merged it away, takes the topic it was judged one with, with no new judgement", async () => {
    expect(await after(X, [row("y", Y, stopped), row("x", X, {})], [merged("y", Y, "x")], { unread: true })).toEqual(["dismissed"]);
  });

  it("a stopped service leaves another the market calls by the same name", async () => {
    expect(await after("emergency plumber austin", [row("y", "drain cleaning austin", stopped)], [])).toEqual(["open"]);
  });

  it("stays dismissed for a pass whose merge judgement gave no answer", async () => {
    const rows = () => [row("p", OTHER, { status: "done" }), row("y", Y, {}), wasX()];
    expect(await after(X, rows(), [merged("x", X, "y")], { unread: true })).toEqual(["dismissed"]);
  });
});
