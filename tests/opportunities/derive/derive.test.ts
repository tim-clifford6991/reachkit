// BUILD §7 — deriveOpportunities end to end: de-duplication, persistence,
// the rejection counts, and empty as a success state.
import "../env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_READER_AGENTS, PLAN_DEPTH } from "../../../src/lib/config/constants";
import type { MarketConclusion } from "../../../src/lib/market/infer/types";
import { BUYER_SEARCHES_CALL_SITE } from "../../../src/lib/opportunities/derive/buyer-searches";
import { FIT_CALL_SITE, judgeFit } from "../../../src/lib/opportunities/derive/fit";
import { SAME_QUESTION_CALL_SITE } from "../../../src/lib/opportunities/derive/same-question";
import { rawTextMessage, toolUseMessage } from "../../llm/fixtures";
import { measured, unmeasured } from "../../../src/lib/measure/measured";
import { marketSetOf } from "../../../src/lib/market/questions/market-set";
import { deriveOpportunities } from "../../../src/lib/opportunities/derive";
import { explainChoice } from "../../../src/lib/opportunities/derive/explain";
import { readOpportunity } from "../../../src/lib/opportunities/row";
import { fakeCost } from "../cost";
import { KNOWN, memoryStore, newMemoryState, setStatus, type MemoryState } from "../memory-store";
import {
  AT,
  SCAN_ID,
  SITE_ID,
  defaultReport,
  question,
  reportOf,
  search,
  serp,
  smallCounts,
} from "../fixtures";
import { setOpportunityStore } from "../../stores";

// No model in this suite but the supply ledger's: every other derivation is
// the deterministic one, so a count that moves is a rule that moved and never a stubbed label.
const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: createMock };
  },
}));

let state: MemoryState;

beforeEach(() => {
  createMock.mockReset();
  createMock.mockRejectedValue(new Error("no model in this suite"));
  state = newMemoryState();
  setOpportunityStore(memoryStore(state));
});

afterEach(() => {
  setOpportunityStore(null);
});

const input = () => ({
  siteId: SITE_ID,
  scanId: SCAN_ID,
  report: defaultReport(),
  ownRanked: measured(0, AT),
  rankedCounts: smallCounts(),
  knowledge: KNOWN,
});

describe("a completed scan becomes opportunities, persisted", () => {
  it("what the derivation produced is what came back, with the ids the store assigned", async () => {
    const { ctx } = fakeCost();
    const result = await deriveOpportunities(ctx, input());

    expect(result.created).toHaveLength(1);
    expect(result.created[0]!.id).toBe("opp-0001");
    expect(result.created[0]!.status).toBe("open");
    expect(result.created[0]!.type).toBe("answer_page");
    expect(state.rows).toHaveLength(1);
  });

  it("the volume column carries the number and the evidence carries the measurement", async () => {
    const { ctx } = fakeCost();
    const result = await deriveOpportunities(ctx, input());
    expect(state.rows[0]!.volume).toBe(90);
    expect(result.created[0]!.volume).toEqual({ kind: "measured", value: 90, at: AT });
  });

  it("only a Write target proposes a slug", async () => {
    const { ctx } = fakeCost();
    await deriveOpportunities(ctx, input());
    expect(state.rows[0]!.proposed_slug).toBe("best-user-onboarding-software");
  });
});

describe("the counts add up, and every rejection lands in exactly one counter", () => {
  it("a search buyers asked that names the business is no page, and each is counted as own_brand", async () => {
    const { ctx } = fakeCost();
    const asked = serp({ peopleAlsoAsk: ["Is Example free?"], relatedSearches: ["example pricing", "user onboarding checklist"] });
    const result = await deriveOpportunities(ctx, { ...input(), report: reportOf({ questions: [question()], serps: [asked] }) });
    expect(result.rejected.own_brand).toBe(2);
    expect(state.rows.flatMap((row) => [row.target_query, ...row.absorbed_queries])).not.toContain("example pricing");
  });

  it("a re-run over the same report creates nothing and reports every candidate as a duplicate", async () => {
    const { ctx } = fakeCost();
    const first = await deriveOpportunities(ctx, input());
    const second = await deriveOpportunities(ctx, input());

    expect(first.created).toHaveLength(1);
    expect(second.created).toEqual([]);
    expect(second.rejected.duplicate_open).toBe(1);
    expect(state.rows).toHaveLength(1);
  });

  it("a target whose page is published is kept once, under the page's topic, as its update", async () => {
    const { ctx } = fakeCost();
    const first = await deriveOpportunities(ctx, input());
    setStatus(state, first.created[0]!.id, "done", new Date("2026-09-07T09:00:00.000Z"));

    const second = await deriveOpportunities(ctx, input());
    expect(second.created.map((row) => row.clusterKey)).toEqual([first.created[0]!.clusterKey]);
  });
});

describe("§6.6's cold-start law", () => {
  it("a customer who ranks for nothing still gets Write targets, and no Improve ones", async () => {
    const { ctx } = fakeCost();
    const result = await deriveOpportunities(ctx, {
      ...input(),
      ownRanked: unmeasured("undeterminable", AT),
    });
    expect(result.created).toHaveLength(1);
    expect(result.created.map((o) => o.family)).toEqual(["write"]);
  });

  it("an unmeasured own count reads as the cold-start zero, never as a large one", async () => {
    // At ownRanked 0 the bars are 500 and 100. A rival at 400 clears the
    // qualifying bar and not the winnable one.
    const { ctx } = fakeCost();
    const result = await deriveOpportunities(ctx, {
      ...input(),
      ownRanked: unmeasured("undeterminable", AT),
      rankedCounts: new Map([
        ["appcues.com", measured(400, AT)],
        ["userpilot.com", measured(4000, AT)],
      ]),
    });
    expect(result.created[0]!.fitBand).toBe("reach");
  });
});

describe("a Fix instruction is stored beside the pages and is none of them", () => {
  it("an unblock is created with a null query, band and volume", async () => {
    const { ctx } = fakeCost();
    const blocked = defaultReport({ blockedAgents: [AI_READER_AGENTS[0]!] });
    const result = await deriveOpportunities(ctx, { ...input(), report: blocked });

    const unblock = result.created.find((o) => o.family === "fix");
    expect(unblock).toBeDefined();
    expect(unblock!.targetQuery).toBeNull();
    expect(unblock!.fitBand).toBeNull();
    expect(unblock!.volume).toBeNull();
  });

  it("two passes finding the same barrier store one instruction, not two", async () => {
    const { ctx } = fakeCost();
    const blocked = defaultReport({ blockedAgents: [AI_READER_AGENTS[0]!] });
    await deriveOpportunities(ctx, { ...input(), report: blocked });
    const second = await deriveOpportunities(ctx, { ...input(), report: blocked });
    // A null `target_query` does not defeat the de-duplication key.
    expect(second.created.filter((o) => o.family === "fix")).toEqual([]);
    expect(state.rows.filter((row) => row.family === "fix")).toHaveLength(1);
  });
});

describe("§7: the derivation buys nothing beyond what the pass already measured", () => {
  it("no vendor call is made other than the fit and typing call sites", async () => {
    const { ctx, sources } = fakeCost();
    await deriveOpportunities(ctx, input());
    expect(new Set(sources)).toEqual(new Set(["topic-fit"]));
  });
});

describe("explainChoice reads back what was stored, and recomputes nothing", () => {
  it("the handles and the stored values, field for field", async () => {
    const { ctx } = fakeCost();
    const created = (await deriveOpportunities(ctx, input())).created[0]!;

    const choice = await explainChoice(created.id);
    expect(choice).toEqual({
      opportunityId: created.id,
      type: created.type,
      pageType: created.pageType,
      family: created.family,
      fitBand: created.fitBand,
      businessFit: created.businessFit ?? null,
      acceptance: created.acceptance,
      evidence: created.evidence,
      planReason: null,
    });
  });

  it("the dates come back as dates, not as the strings jsonb stored", async () => {
    const { ctx } = fakeCost();
    const created = (await deriveOpportunities(ctx, input())).created[0]!;
    const choice = await explainChoice(created.id);
    const evidence = choice!.evidence;
    if (evidence.family !== "write") throw new Error("unreachable");
    expect(evidence.volume.at).toBeInstanceOf(Date);
    expect(evidence.volume.at.toISOString()).toBe(AT.toISOString());
  });

  it("a later scan that moves the numbers does not move the explanation", async () => {
    const { ctx } = fakeCost();
    const created = (await deriveOpportunities(ctx, input())).created[0]!;
    const before = await explainChoice(created.id);

    // A second, richer measurement of the same market — a different scan,
    // a different volume, a different day.
    const later = new Date("2026-09-13T10:00:00.000Z");
    await deriveOpportunities(ctx, {
      ...input(),
      scanId: "33333333-3333-4333-8333-333333333333",
      report: reportOf(
        {
          questions: [question({ search: search({ keyword: "onboarding tool guide", volume: 90 }) })],
          serps: [serp()],
        },
        { verdict: { ...defaultReport().verdict, measuredAt: later } }
      ),
    });

    expect(await explainChoice(created.id)).toEqual(before);
  });

  it("an opportunity that is not there answers null rather than throwing on a read path", async () => {
    expect(await explainChoice("opp-9999")).toBeNull();
  });

  it("it speaks no sentence — every string it returns is a handle or a stored value", async () => {
    const { ctx } = fakeCost();
    const created = (await deriveOpportunities(ctx, input())).created[0]!;
    const choice = (await explainChoice(created.id))!;

    // The customer's own words (their search, their question, a rival's
    // url) and the engine's handles. Nothing composed, and nothing that
    // reads as product voice — those are the copy registry's.
    const strings = JSON.stringify(choice);
    expect(strings).toContain("best user onboarding software");
    expect(choice.type).toBe("answer_page");
    expect(choice.fitBand).toBe("winnable");
  });
});

describe("the pass says how much new-page supply each source gave, at no added call", () => {
  const market: MarketConclusion = { buyer: "SaaS product teams", job: "Get new users to their first success", category: "user onboarding software", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [] };

  it("counts each source at the stages the pass already has, with one call per judgement", async () => {
    const answers: Record<string, (input: { searches?: { i: number; search: string }[] }) => unknown> = {
      [BUYER_SEARCHES_CALL_SITE]: () => ({ problems: ["how to cut onboarding churn", "why users drop off after signup"], decisions: [] }),
      [FIT_CALL_SITE]: (input) => {
        return { scores: input.searches!.map(({ i }) => ({ i, fit: 3, fact: 0, angles: [] })) };
      },
      [SAME_QUESTION_CALL_SITE]: () => ({ verdicts: "" }),
    };
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      const site = request.tools?.[0]?.name ?? "";
      const answer = answers[site];
      if (answer === undefined) throw new Error(`no model for ${site}`);
      return toolUseMessage(answer(JSON.parse(request.messages[0]!.content)), 100, 50, site);
    });
    const { ctx, sources } = fakeCost();
    const { supply, created } = await deriveOpportunities(ctx, { ...input(), market });

    expect(sources).toEqual([BUYER_SEARCHES_CALL_SITE, FIT_CALL_SITE, SAME_QUESTION_CALL_SITE]);
    expect(createMock).toHaveBeenCalledTimes(sources.length);
    expect(supply.sources.best_x).toEqual({ offered: 1, fit: 1, candidates: 1, added: 1 });
    expect(supply.sources.written).toEqual({ offered: 2, fit: 2, candidates: 2, added: 2 });
    expect(supply.have).toBe(created.filter((row) => row.family === "write").length);
    expect(supply.short).toBe(PLAN_DEPTH - supply.have);
    expect(supply.dry).not.toContain("written");
    expect(supply.dry).toContain("cited");
  });
});

describe("a held search that sets two rivals against each other gives way to the business against one of them", () => {
  it.each([["software", "peec ai vs omnius", "peec ai"], ["a bakery", "bäckerei büsch im vergleich zu brothaus", "bäckerei büsch"]])("%s: one row goes and one comes, stored with what it stands in for", async (_kind, pair, first) => {
    createMock.mockImplementation(async (request: { tools?: { name: string }[] }) => toolUseMessage({ problems: [], decisions: [], typed: [], scores: [], strongest: [], pairs: [] }, 100, 50, request.tools?.[0]?.name ?? ""));
    const held = (await deriveOpportunities(fakeCost().ctx, input())).created[0]!, second = pair.split(/ vs | im vergleich zu /)[1]!;
    Object.assign(state.rows.find((row) => row.id === held.id)!, { target_query: pair, target_ref: pair });
    const rivals = [second, first].map((name) => ({ name, domain: `${name.replace(/ /g, "-")}.example`, basis: "ai_answer" as const, reason: "" }));
    const market: MarketConclusion = { buyer: "", job: "", category: "", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals };
    const drafted = structuredClone(state.rows);
    setOpportunityStore({ ...memoryStore(newMemoryState({ rows: drafted, nextId: state.nextId })), draftedOpportunityIds: async () => new Set([held.id]) });
    await deriveOpportunities(fakeCost().ctx, { ...input(), market });
    expect(drafted.find((row) => row.id === held.id)!.status).toBe("open");
    setOpportunityStore(memoryStore(state));
    await deriveOpportunities(fakeCost().ctx, { ...input(), market });
    expect(state.rows.find((row) => row.id === held.id)!.status).toBe("dismissed");
    const came = state.rows.filter((row) => (row.evidence as { inPlaceOf?: string }).inPlaceOf === pair);
    expect(came.map((row) => [row.status, row.target_query!.endsWith(` vs ${second}`)])).toEqual([["open", true]]);
  }, 60_000);
});

describe("a write that fails part-way dismisses no topic", () => {
  // Three derivations, each several seconds on CI.
  it("a candidate insert that throws leaves every held row open with its key, and no key held twice", async () => {
    const { ctx } = fakeCost();
    const held = (await deriveOpportunities(ctx, input())).created[0]!;
    // The held row on the same search, unfit and for another target, loses its topic to this pass's candidate.
    Object.assign(state.rows.find((row) => row.id === held.id)!, { business_fit: 0, target_ref: "another-target" });
    const shape = (rows: MemoryState["rows"]) => rows.map(({ id, status, cluster_key }) => ({ id, status, cluster_key }));
    const before = shape(state.rows);
    // Over an unbroken store the same pass dismisses that row and inserts its survivor, so the case below is the one at risk.
    const control = newMemoryState({ rows: structuredClone(state.rows), nextId: state.nextId });
    setOpportunityStore(memoryStore(control));
    await deriveOpportunities(ctx, input());
    expect([control.rows.find((row) => row.id === held.id)?.status, control.rows.filter((row) => row.status === "open").length]).toEqual(["dismissed", 1]);

    const store = memoryStore(state);
    const markDismissed = vi.fn(store.markDismissed);
    setOpportunityStore({ ...store, markDismissed, insert: async () => { throw new Error("insert failed"); } });
    await expect(deriveOpportunities(ctx, input())).rejects.toThrow("insert failed");
    // A survivor's absorbed searches may already be rewritten; no row is lost, and the next pass derives again.
    expect(markDismissed).not.toHaveBeenCalled();
    expect(shape(state.rows)).toEqual(before);
    const keys = state.rows.filter((row) => row.status === "open" || row.status === "queued").flatMap((row) => row.cluster_key ?? []);
    expect(new Set(keys).size).toBe(keys.length);
  }, 60_000);
});

describe("a short site's top-up fills the week and its spares (re-run 9 committed 0 of 3)", () => {
  it("measured searches too small or too big for the site are written, so the commit checks 10 rows and holds 3 spares", async () => {
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      const site = request.tools?.[0]?.name ?? "";
      const searches = (JSON.parse(request.messages[0]!.content) as { searches?: { i: number }[] }).searches ?? [];
      const scores = searches.map(({ i }) => ({ i, fit: 3, fact: 0, angles: [] }));
      const answer = { [BUYER_SEARCHES_CALL_SITE]: { problems: [], decisions: [] }, [FIT_CALL_SITE]: { scores }, [SAME_QUESTION_CALL_SITE]: { verdicts: "" } }[site];
      if (answer === undefined) throw new Error(`no model for ${site}`);
      return toolUseMessage(answer, 100, 50, site);
    });
    const volumes = [40, 60, 80, 5, 8, 4000, 5000, 6000, 7000, 8000];
    const terms = volumes.map((volume, n) => ({ term: `onboarding ${["checklist", "email", "survey", "flow", "metric", "video", "quiz", "portal", "kpi", "template"][n]}`, volume }));
    const market: MarketConclusion = { buyer: "SaaS product teams", job: "Get new users to their first success", category: "user onboarding software", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [], terms };
    state.now = AT;
    await deriveOpportunities(fakeCost().ctx, { ...input(), market, topUp: true });
    const { planWeek, weekCandidates } = await import("../../../src/lib/opportunities/plan");
    expect((await weekCandidates(SITE_ID, AT)).length).toBeGreaterThanOrEqual(10);
    const week = await planWeek(SITE_ID, { now: AT, days: 7 });
    expect([week.filter((entry) => entry.plannedFor !== null).length, week.filter((entry) => entry.plannedFor === null).length]).toEqual([7, 3]);
  }, 60_000);

  it("a fit answer that never parses is forced, asked once more, and leaves every offer written unscored and its fit unmeasured (re-run 10)", async () => {
    const fit: { tool_choice?: unknown }[] = [];
    createMock.mockImplementation(async (request: { tools?: { name: string }[]; tool_choice?: unknown }) => {
      const site = request.tools?.[0]?.name ?? "";
      if (site === FIT_CALL_SITE) return fit.push(request), rawTextMessage("Here are the scores for each search.");
      return toolUseMessage({ [BUYER_SEARCHES_CALL_SITE]: { problems: [], decisions: [] }, [SAME_QUESTION_CALL_SITE]: { verdicts: "" } }[site] ?? {}, 100, 50, site);
    });
    const terms = ["checklist", "email", "survey"].map((word, n) => ({ term: `onboarding ${word}`, volume: 40 + n }));
    const { supply, created } = await deriveOpportunities(fakeCost().ctx, { ...input(), market: { buyer: "SaaS product teams", job: "Get new users to their first success", category: "user onboarding software", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [], terms }, topUp: true });
    expect(fit.map((request) => request.tool_choice)).toEqual([{ type: "tool", name: FIT_CALL_SITE }, { type: "tool", name: FIT_CALL_SITE }]);
    expect(created.filter((row) => row.targetQuery?.startsWith("onboarding ")).map((row) => row.businessFit)).toEqual([null, null, null]);
    expect(Object.values(supply.sources).map((counts) => counts.fit)).toEqual(Object.values(supply.sources).map(() => "unmeasured"));
  }, 60_000);

  it("a fit answer with one made-up pattern leaves out that topic alone, and asks again for it alone", async () => {
    const angle = { pattern: "P2", title: "Onboarding Emails", promise: "what to send", fact: null };
    createMock.mockResolvedValueOnce(toolUseMessage({ scores: [{ i: 0, fit: 1, fact: null, angles: [angle] }, { i: 1, fit: 1, fact: null, angles: [{ ...angle, pattern: "P6" }] }], subjects: [] }, 100, 50, FIT_CALL_SITE)).mockResolvedValueOnce(toolUseMessage({ scores: [], subjects: [] }, 100, 50, FIT_CALL_SITE));
    const market: MarketConclusion = { buyer: "", job: "", category: "", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [] };
    const read = await judgeFit(fakeCost().ctx, { searches: ["onboarding emails", "onboarding survey"].map((query) => ({ query, source: "problem" as const })), market, profile: null, domain: "example.com" });
    expect([[...read.fits.keys()], [...read.unscored]]).toEqual([[0], [[1, "left_out"]]]);
    expect(createMock.mock.calls.map(([request]) => (JSON.parse(request.messages[0].content) as { searches: { i: number }[] }).searches.map(({ i }) => i))).toEqual([[0, 1], [1]]);
  });

  it("after a changed market a topic found before it fills only what the others leave until it is scored, and no new week is short", async () => {
    let scores = false;
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      const site = request.tools?.[0]?.name ?? "", searches = (JSON.parse(request.messages[0]!.content) as { searches?: { i: number }[] }).searches ?? [];
      if (site === FIT_CALL_SITE) return scores ? toolUseMessage({ scores: searches.map(({ i }) => ({ i, fit: 3, fact: 0, angles: [] })) }, 100, 50, site) : rawTextMessage("Here are the scores for each search.");
      return toolUseMessage({ [BUYER_SEARCHES_CALL_SITE]: { problems: [], decisions: [] }, [SAME_QUESTION_CALL_SITE]: { verdicts: "" } }[site] ?? {}, 100, 50, site);
    });
    const { pageForDay, planWeek, rankWeek } = await import("../../../src/lib/opportunities/plan");
    const market: MarketConclusion = { buyer: "SaaS product teams", job: "Get new users to their first success", category: "user onboarding software", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [] };
    // Day 0 is a Monday.
    const day = (n: number) => new Date(Date.parse("2026-09-07T10:00:00.000Z") + n * 86_400_000), date = (n: number) => day(n).toISOString().slice(0, 10);
    const derive = (terms: string[]) => deriveOpportunities(fakeCost().ctx, { ...input(), market: { ...market, terms: terms.map((word, n) => ({ term: word, volume: 40 + n })) }, topUp: true });
    const searches = (rows: readonly { opportunityId: string }[]) => rows.map((entry) => state.rows.find((row) => row.id === entry.opportunityId)!.target_query!);
    const monday = async () => searches(await planWeek(SITE_ID, { now: day(0), ranking: (await rankWeek(SITE_ID, day(0))).ranking }));

    // Found and left unscored in a market that never changed: planned, as ever.
    state.now = day(-7);
    await derive(["payroll checklist", "payroll survey"]);
    const old = await monday();
    expect(old).toContain("payroll checklist");

    // The market changes and nothing new is found: the week still holds its pages, on the day as well.
    state.adoptedAt = day(-1).toISOString();
    expect((await monday()).sort()).toEqual([...old].sort());
    const page = (n: number) => pageForDay(SITE_ID, date(n), day(n));
    expect(await page(0)).not.toBeNull();

    // No Monday check commits the next week: its days take them too, after a full week and after a new customer's short first one.
    const committed = state.rows;
    for (const [weeklyCommit, first] of [[date(0), 0], [null, 4]] as const) {
      state.weeklyCommit = weeklyCommit;
      state.rows = committed.map((row, n) => ({ ...row, plan_place: n + 1, planned_for: n === 0 ? date(first) : null }));
      expect([await page(6), (await page(7)) === null, (await page(8)) === null], `first date ${date(first)}`).toEqual([null, false, false]);
    }
    state.weeklyCommit = undefined;
    state.rows = committed;

    // The new market's topics, as unscored, come first, and the old ones fill what is left.
    state.now = day(0);
    await derive(["onboarding email"]);
    const week = await monday();
    expect([week.includes("onboarding email"), week.slice(-old.length).sort()]).toEqual([true, [...old].sort()]);

    // One whose question the free page on the customer's own website answers fills no place; the others still do.
    const answered = readOpportunity({ ...state.rows.find((row) => row.target_query === "payroll checklist")!, id: "free-page" });
    setOpportunityStore({ ...memoryStore(state), freePageLive: async () => ({ url: "", publishedAt: day(-3), row: answered, title: "Payroll Checklist", markdown: "" }) });
    expect((await monday()).sort()).toEqual(week.filter((search) => search !== "payroll checklist").sort());
    setOpportunityStore(memoryStore(state));

    // The next check scores them, and they are planned.
    scores = true;
    await derive([]);
    expect(await monday()).toContain("payroll checklist");
    expect(state.rows.filter((row) => old.includes(row.target_query!)).map((row) => row.business_fit)).toEqual(old.map(() => 3));
  }, 60_000);

  it("a dismissed search takes no top-up offer, and every offer is added or lost for a counted reason (re-run 11 offered 33 dead)", async () => {
    const answers: Record<string, unknown> = { [BUYER_SEARCHES_CALL_SITE]: { problems: [], decisions: [] }, [SAME_QUESTION_CALL_SITE]: { verdicts: "" } };
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      const site = request.tools?.[0]?.name ?? "", searches = (JSON.parse(request.messages[0]!.content) as { searches?: { i: number }[] }).searches ?? [];
      return toolUseMessage(site === FIT_CALL_SITE ? { scores: searches.map(({ i }) => ({ i, fit: 3, fact: 0, angles: [] })), strongest: [] } : (answers[site] ?? {}), 100, 50, site);
    });
    const terms = ["checklist", "email", "survey"].map((word, n) => ({ term: `onboarding ${word}`, volume: 40 + n }));
    const run = () => deriveOpportunities(fakeCost().ctx, { ...input(), market: { buyer: "SaaS product teams", job: "Get new users to their first success", category: "user onboarding software", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [], terms }, topUp: true });
    await run();
    for (const row of state.rows) row.status = "dismissed";
    const { supply, created } = await run();
    const topUp = supply.topUp!, sum = (counts: object) => Object.values(counts).reduce((n: number, v) => n + (typeof v === "number" ? v : v.offered), 0);
    expect([topUp.rejected.dismissed, created.filter((row) => row.targetQuery?.startsWith("onboarding ")).length]).toEqual([3, 0]);
    expect(sum(topUp.sources)).toBe(Object.values(topUp.sources).reduce((n, s) => n + s.added, 0) + sum(topUp.lost));
  }, 60_000);

  it("dismissed stored suggestions take no fit room, so the top-up still writes the live market terms (re-run 11)", async () => {
    createMock.mockImplementation(async (request: { messages: { content: string }[]; tools?: { name: string }[] }) => {
      const site = request.tools?.[0]?.name ?? "", searches = (JSON.parse(request.messages[0]!.content) as { searches?: { i: number }[] }).searches ?? [];
      return toolUseMessage(site === FIT_CALL_SITE ? { scores: searches.map(({ i }) => ({ i, fit: 3, fact: 0, angles: [] })), strongest: [] } : ({ [BUYER_SEARCHES_CALL_SITE]: { problems: [], decisions: [] }, [SAME_QUESTION_CALL_SITE]: { verdicts: "" } }[site] ?? {}), 100, 50, site);
    });
    const base = defaultReport(), set = base.market.kind === "measured" ? base.market.value : null;
    const dead = Array.from({ length: 100 }, (_, n) => ({ keyword: `onboarding tip ${n + 1}`, volume: 50 }));
    const report = { ...base, market: measured(marketSetOf({ profile: set!.profile, suggestions: [...set!.suggestions, ...dead] }), AT) };
    const template = (await deriveOpportunities(fakeCost().ctx, input())).created[0]!;
    const row = state.rows.find((one) => one.id === template.id)!;
    state.rows.push(...dead.map((one, n) => ({ ...row, id: `dead-${n}`, target_query: one.keyword, target_ref: one.keyword, volume: one.volume, status: "dismissed" as const })));
    const live = ["user activation software", "user adoption platform", "product tour software", "in-app guidance tool", "customer onboarding platform"];
    const market: MarketConclusion = { buyer: "SaaS product teams", job: "Get new users to their first success", category: "user onboarding software", synonyms: [], differentiators: [], notOurMarket: [], categoryReason: "", rivals: [], terms: live.map((term, n) => ({ term, volume: 70 + n })) };
    const { created } = await deriveOpportunities(fakeCost().ctx, { ...input(), report, market, topUp: true });
    expect(live.filter((term) => created.some((one) => one.targetQuery === term))).toEqual(live);
  }, 60_000);
});
