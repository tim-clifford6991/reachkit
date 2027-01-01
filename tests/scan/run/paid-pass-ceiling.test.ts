// tests/scan/run/paid-pass-ceiling.test.ts: a paid pass fits inside the
// `/api/jobs` invocation it runs in (`TIMING.jobsCeilingS`) and inside its cap.
// Its ceiling is read cooperatively, `bounds.stopNow()` between calls, so no
// single call may outlast it: the standard-queue asks (the ChatGPT scraper,
// the weekly SERPs and AI Mode answers) could each wait out
// `VENDOR.stdQueueDeadlineMin`, so a question's three asks wait together.
//
// The mutations this suite exists to kill:
//
//  - a pass that runs past `jobsCeilingS` instead of ending on
//    `time_ceiling`: the frozen invocation stores no report, leaves the
//    claimed row `running`, and has its step retried;
//  - dropping the pass's deadline on the way into any of a question's calls;
//  - asking a question more times than its three columns need;
//  - a slow engine costing the other engine's column;
//  - a weekly pass at production's measured queue waits missing its ceiling;
//  - a derivation call refused for budget after the stored report.
//
// The timed passes run on a fake clock, and a module loaded for the first time
// takes real time that clock does not wait for, so each timed pass runs once on
// the real clock first; one module here is slowed, as a loaded box slows it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureStages, fakeDb } from "./harness";
import { measured, measuredZero, unmeasured } from "../../../src/lib/measure/measured";
import { BATTERY as BATTERY_PINS, CAPS, PRICE_BOOK, PRICING_RESERVE_C, TIMING, TOPIC_JUDGE, VENDOR } from "../../../src/lib/config/constants";
import type { DomainMeasurement } from "../../../src/lib/measure";
import type { StoredReport } from "../../../src/lib/scan/report";
import type { AiAnswer } from "../../../src/lib/vendors/dataforseo/types";
import { AT, ON_PAGE, PROFILE, ROBOTS, SERP, SELECTED, QUESTION } from "../report/fixtures";
import { question, reportOf, serp, SITE_ID } from "../../opportunities/fixtures";
import { memoryStore, newMemoryState } from "../../opportunities/memory-store";
import { setOpportunityStore } from "../../stores";

// A module the weekly pass loads late, slowed to 300 ms of real time as a
// loaded box slows a first load (issue 1566). A timed pass that loads it on
// the fake clock ends on `time_ceiling`.
const realSetTimeout = vi.hoisted(() => globalThis.setTimeout);
vi.mock("@/lib/publish/destinations/hosted/store", async (importOriginal) => {
  await new Promise((resolve) => realSetTimeout(resolve, 300));
  return importOriginal();
});

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const measureDomain = vi.fn();
vi.mock("@/lib/measure", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/measure")>()),
  measureDomain: (...args: unknown[]) => measureDomain(...args),
}));

const deriveMarketSet = vi.fn();
vi.mock("@/lib/market/questions/market-set", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/market/questions/market-set")>()),
  deriveMarketSet: (...a: unknown[]) => deriveMarketSet(...a),
}));

const templateQuestions = vi.fn();
vi.mock("@/lib/market/questions/template", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/market/questions/template")>()),
  templateQuestions: (...a: unknown[]) => templateQuestions(...a),
}));

const serpOrganic = vi.fn();
const aiMode = vi.fn();
const llmScraper = vi.fn();
const rankedKeywords = vi.fn();
vi.mock("@/lib/vendors/dataforseo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/vendors/dataforseo")>()),
  serpOrganic: (...a: unknown[]) => serpOrganic(...a),
  aiMode: (...a: unknown[]) => aiMode(...a),
  llmScraper: (...a: unknown[]) => llmScraper(...a),
  rankedKeywords: (...a: unknown[]) => rankedKeywords(...a),
}));

const keywordOverview = vi.fn();
vi.mock("@/lib/vendors/dataforseo/labs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/vendors/dataforseo/labs")>()),
  keywordOverview: (...a: unknown[]) => keywordOverview(...a),
}));

const readCurrentReport = vi.fn();
vi.mock("@/lib/scan/report", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/scan/report")>()),
  readCurrentReport: (...a: unknown[]) => readCurrentReport(...a),
}));

const storeCurrentReport = vi.fn();
vi.mock("@/lib/scan/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/scan/store")>()),
  storeCurrentReport: (...a: unknown[]) => storeCurrentReport(...a),
}));

vi.mock("@/lib/market/rivals/tracked", () => ({ trackedRivals: async () => null }));

const anthropicCreate = vi.fn();
vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    messages = { create: (...a: unknown[]) => anthropicCreate(...a) };
  },
}));

const { runScan } = await import("../../../src/lib/scan/run");
const { withStoredPassSpend } = await import("../../../src/lib/scan/ceilings");
const { deriveForPass } = await import("../../../src/lib/opportunities/pass");
const CLAIMED_ID = "99999999-9999-4999-8999-999999999999";
const DOMAIN = "example.com";
const CEILING_MS = TIMING.paidPassCeilingS * 1000;
const QUEUE_DEADLINE_MS = VENDOR.stdQueueDeadlineMin * 60 * 1000;

const MEASUREMENT: DomainMeasurement = {
  drivers: {
    foundations: measured(52, AT),
    answerability: measured(38, AT),
    searchPresence: measuredZero(0, AT),
    aiPresence: unmeasured("not_attempted", AT),
  },
  text: { home: "Onboarding for product teams.", pricing: null },
  onPage: measured(ON_PAGE, AT),
  pricing: null,
  robots: measured(ROBOTS, AT),
  ownRanked: measuredZero(0, AT),
  ownRankedRows: [],
  locale: { country: "US", language: "en" },
  localeFellBack: null,
  homeRefusal: null,
};

const TWELVE = Array.from({ length: BATTERY_PINS.QUESTIONS }, (_, i) => ({
  ...QUESTION,
  id: `q${i}`,
  search: { ...SELECTED, keyword: `best onboarding software ${i}` },
}));

const answered = (cited: string[]): AiAnswer => ({ answered: true, text: "…", citedDomains: cited });
const TOURS = "https://www.appcues.com/product-tours";

/**
 * The pass, once on the real clock with every vendor answering at once, so
 * each module it reaches through `await import` is loaded before a test
 * fakes the clock. Its calls and queries are then forgotten: the pass a test
 * asserts on is the one it runs next.
 */
async function loadedOnce(args: Parameters<typeof runScan>[0]): Promise<void> {
  await runScan(args);
  vi.clearAllMocks();
  db.queries.length = 0;
}

function storedReport(): StoredReport {
  const call = storeCurrentReport.mock.calls.at(-1) as unknown as [{ report: StoredReport }];
  return call[0].report;
}

/**
 * The standard queue, as it really waits.
 *
 * `task_post`, then a poll every `VENDOR.stdQueuePollIntervalS` until the
 * task completes or a deadline passes — and the deadline is the earlier of
 * the vendor's own pin and whatever the caller handed in. A call site that
 * hands in nothing waits the vendor's forty-five minutes, which is the
 * shape this issue is about; one that hands in its pass's remaining time
 * comes back inside it. The failure it ends on is the vendor's `deadline`,
 * ledgered and heard by the caller exactly as the real seam reports one.
 */
function stillQueueing(onFailure?: (failure: { vendorFailure: string; endpoint: string; billed: boolean }) => void) {
  return async (_c: unknown, call: { untilMs?: number }) => {
    const until = Math.min(call.untilMs ?? Number.POSITIVE_INFINITY, Date.now() + QUEUE_DEADLINE_MS);
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, VENDOR.stdQueuePollIntervalS * 1000));
    }
    onFailure?.({ vendorFailure: "deadline", endpoint: "ai_optimization/chat_gpt/llm_scraper", billed: true });
    return unmeasured<AiAnswer>("undeterminable", AT);
  };
}

/** What an earlier pass read of the business: no model answers in this suite, so it stands. */
const BRIEF = { name: null, profile: PROFILE, lines: [], industry: [], readAt: AT.toISOString(), hash: "h", pages: 1 };

/** A site whose market is concluded, so its pass draws the AI panel. */
const SITE_WITH_A_MARKET = {
        domain: DOMAIN,
        category: "user onboarding software",
        competitors: [],
        tracked_prompts: null,
        market: {
          brief: BRIEF,
          current: {
            category: "user onboarding software",
            synonyms: ["product tours", "onboarding checklists", "in-app guidance"],
            buyer: "Product teams who ship SaaS",
            job: "Get their new users to the first win",
            rivals: [
              { domain: "appcues.com", name: "Appcues", basis: "ranks", reason: "" },
              { domain: "userpilot.com", name: "Userpilot", basis: "ranks", reason: "" },
              { domain: "pendo.io", name: "Pendo", basis: "ranks", reason: "" },
            ],
          },
        },
      };

let stages: { lines: string[]; restore: () => void };

beforeEach(() => {
  vi.clearAllMocks();
  anthropicCreate.mockReset();
  anthropicCreate.mockRejectedValue(new Error("no model in this suite"));
  db.reset();
  db.rows.set("scans", [{ id: CLAIMED_ID, cost_cents: 0 }]);
  measureDomain.mockResolvedValue(MEASUREMENT);
  db.rows.set("sites", [{ domain: DOMAIN, category: null, competitors: [], tracked_prompts: null, market: { brief: BRIEF } }]);
  deriveMarketSet.mockResolvedValue(measured([{ keyword: SELECTED.keyword, volume: SELECTED.volume }], AT));
  templateQuestions.mockReturnValue(TWELVE);
  serpOrganic.mockResolvedValue(measured(SERP, AT));
  aiMode.mockResolvedValue(measured(answered(["appcues.com"]), AT));
  llmScraper.mockResolvedValue(measured(answered(["example.com"]), AT));
  rankedKeywords.mockResolvedValue(
    measured({ rows: [{ keyword: "k0", position: 1, searchVolume: 10, url: "https://appcues.com/" }], total: 40 }, AT)
  );
  readCurrentReport.mockResolvedValue(null);
  storeCurrentReport.mockImplementation(async (a: { report: StoredReport }) => ({
    scanId: a.report.scanId,
    status: "done" as const,
  }));
  stages = captureStages();
});

afterEach(() => {
  stages.restore();
  setOpportunityStore(null);
});

describe("a paid pass whose engine is slower than its ceiling (issue 902)", () => {
  it("stops waiting before its ceiling and ends `complete`, the slow engine's cells unmeasured (#1195)", async () => {
    await loadedOnce({ domain: DOMAIN, siteId: "site-902", tier: "weekly", first: true });
    llmScraper.mockImplementation(
      stillQueueing((failure) => {
        const onFailure = (llmScraper.mock.calls.at(-1) as unknown as [unknown, { onFailure?: (f: unknown) => void }])[1]
          .onFailure;
        onFailure?.(failure);
      })
    );

    vi.useFakeTimers();
    try {
      const startedMs = Date.now();
      // Stamped the instant the pass settles, not after the clock has been
      // run forward: what is being asserted is when it ended, and
      // `advanceTimersByTimeAsync` moves the clock whether it ended or not.
      let settledMs = -1;
      const pass = runScan({ domain: DOMAIN, siteId: "site-902", tier: "weekly", first: true }).then((result) => {
        settledMs = Date.now();
        return result;
      });
      await vi.advanceTimersByTimeAsync(TIMING.jobsCeilingS * 1000);
      await pass;
      const elapsedMs = settledMs - startedMs;

      const report = storedReport();
      // Production 2026-10-02: a 207 s ChatGPT queue ran a re-measure into
      // its ceiling after one question. The asks now stop waiting
      // `paidPassAskReserveS` before it, and the pass scores what came back.
      expect(report.stoppedReason).toBe("complete");
      expect(elapsedMs).toBeLessThan(CEILING_MS);
      const chatgpt = (report.aiAnswers?.rows ?? []).map((row) => row.engines.find((e) => e.engine === "chatgpt")?.cell.kind);
      expect(chatgpt).toHaveLength(BATTERY_PINS.QUESTIONS);
      expect(chatgpt.every((kind) => kind !== "answered")).toBe(true);
      expect(report.serps).toHaveLength(BATTERY_PINS.QUESTIONS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a slow engine never costs the other engine its column: AI Mode answers every question", async () => {
    await loadedOnce({ domain: DOMAIN, siteId: "site-902", tier: "weekly", first: true });
    llmScraper.mockImplementation(stillQueueing());

    vi.useFakeTimers();
    try {
      const pass = runScan({ domain: DOMAIN, siteId: "site-902", tier: "weekly", first: true });
      await vi.advanceTimersByTimeAsync(TIMING.jobsCeilingS * 1000);
      await pass;

      // Each engine is asked once per question and never twice.
      expect(llmScraper).toHaveBeenCalledTimes(BATTERY_PINS.QUESTIONS);
      expect(aiMode).toHaveBeenCalledTimes(BATTERY_PINS.QUESTIONS);
      const modes = (storedReport().aiAnswers?.rows ?? []).map((row) => row.engines[1]?.cell.kind);
      expect(modes).toHaveLength(BATTERY_PINS.QUESTIONS);
      expect(modes.every((kind) => kind === "answered")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands its own remaining time to every call that can wait inside itself", async () => {
    await runScan({ domain: DOMAIN, siteId: "site-902", tier: "weekly", first: true });

    const startedAtMost = Date.now() + CEILING_MS;
    const deadlines = [...serpOrganic.mock.calls, ...aiMode.mock.calls, ...llmScraper.mock.calls].map(
      (call) => (call as unknown as [unknown, { untilMs?: number }])[1].untilMs
    );
    expect(deadlines).toHaveLength(BATTERY_PINS.QUESTIONS * 3);
    for (const until of deadlines) {
      expect(until).toBeTypeOf("number");
      expect(until as number).toBeLessThanOrEqual(startedAtMost);
    }
  });
});

describe("what a twelve-question pass costs when nothing goes wrong", () => {
  it("asks each question once on each engine — three calls a question, never a second round", async () => {
    await runScan({ domain: DOMAIN, siteId: "site-902", tier: "weekly", first: true });

    expect(serpOrganic).toHaveBeenCalledTimes(BATTERY_PINS.QUESTIONS);
    expect(llmScraper).toHaveBeenCalledTimes(BATTERY_PINS.QUESTIONS);
    expect(aiMode).toHaveBeenCalledTimes(BATTERY_PINS.QUESTIONS);

    const asked = llmScraper.mock.calls.map((call) => (call as unknown as [unknown, { query: string }])[1].query);
    expect(new Set(asked).size).toBe(BATTERY_PINS.QUESTIONS);
    expect(storedReport().stoppedReason).toBe("complete");
  });
});

/** A standard-queue ask that answers after `waitS`, polled the way the
 *  vendor seam polls (`VENDOR.stdQueuePollIntervalS`). */
function answersAfter<T>(waitS: number, value: T) {
  return async () => {
    const polls = Math.ceil(waitS / VENDOR.stdQueuePollIntervalS);
    for (let i = 0; i < polls; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, VENDOR.stdQueuePollIntervalS * 1000));
    }
    return value;
  };
}

describe("the weekly pass at production's measured queue waits (issue 1160)", () => {
  // The slowest answered ask of each kind on the two weekly passes that
  // stopped on `time_ceiling` (`fetches.duration_ms`, scans c74551df and
  // eece5dd1): a question SERP 177 s, ChatGPT 166 s, AI Mode 187 s. Asked
  // one after another, a question cost more than the 240 s ceiling. Asked
  // together, it costs the slowest of the three.
  //
  // The weekly pass asks the site's AI panel, drawn from the twelve, once on
  // both engines, all at once beside the twelve, and the twelve keep their
  // Google searches alone. Twenty-four asks cost the pass the same wait as one.
  it("ends `complete` inside its ceiling, each panel item asked once on both engines, and its rivals sized", async () => {
    db.rows.set("sites", [SITE_WITH_A_MARKET]);
    await loadedOnce({ domain: DOMAIN, siteId: "site-1160", scanId: CLAIMED_ID, tier: "weekly" });
    serpOrganic.mockImplementation(answersAfter(177, measured(SERP, AT)));
    llmScraper.mockImplementation(answersAfter(166, measured(answered(["example.com"]), AT)));
    aiMode.mockImplementation(answersAfter(187, measured({ ...answered(["appcues.com"]), citedUrls: [TOURS] }, AT)));

    vi.useFakeTimers();
    try {
      const startedMs = Date.now();
      let settledMs = -1;
      const pass = runScan({ domain: DOMAIN, siteId: "site-1160", scanId: CLAIMED_ID, tier: "weekly" }).then((result) => {
        settledMs = Date.now();
        return result;
      });
      await vi.advanceTimersByTimeAsync(TIMING.jobsCeilingS * 1000);
      await pass;

      const report = storedReport();
      expect(report.stoppedReason).toBe("complete");
      expect(settledMs - startedMs).toBeLessThan(CEILING_MS);
      const rows = report.aiAnswers?.rows ?? [];
      expect(rows).toHaveLength(BATTERY_PINS.QUESTIONS);
      for (const row of rows) {
        expect(row.engines.map((engine) => engine.cell.kind)).toEqual(["answered", "unmeasured", "unmeasured"]);
      }
      // The panel was drawn from the twelve and stored with the site, and no item is branded or asked twice.
      const stored = db.queries.find((q) => q.table === "sites" && q.verb === "update" && q.values?.tracked_prompts !== undefined);
      const set = (stored?.values?.tracked_prompts as { prompts: { text: string; kind: string }[] }).prompts;
      expect(set).toHaveLength(BATTERY_PINS.QUESTIONS);
      expect(set.every((p) => p.kind === "search")).toBe(true);
      expect(report.prompts?.asks).toBe(2 * BATTERY_PINS.QUESTIONS);
      expect(report.prompts?.answers).toHaveLength(2 * BATTERY_PINS.QUESTIONS);
      for (const engine of [llmScraper, aiMode]) {
        const asks = (engine.mock.calls as unknown as [unknown, { query: string; run?: number }][]).map((call) => call[1]);
        expect(asks.filter((ask) => ask.run === 1)).toHaveLength(BATTERY_PINS.QUESTIONS);
        expect(asks.filter((ask) => ask.run !== 1)).toHaveLength(0);
      }
      // ChatGPT cited the site in every answer; AI Mode cited a rival.
      const chatgpt = report.prompts?.answers.filter((answer) => answer.engine === "chatgpt") ?? [];
      expect(chatgpt.every((answer) => answer.linked)).toBe(true);
      const mode = report.prompts?.answers.filter((answer) => answer.engine === "ai_mode") ?? [];
      expect(mode.every((answer) => !answer.linked && answer.rivals.includes("appcues.com"))).toBe(true);
      expect(mode.every((answer) => answer.cited?.includes(TOURS))).toBe(true);
      // Scoring was reached and sized the domains the twelve's top tens hold.
      expect(rankedKeywords).toHaveBeenCalled();
      expect(report.rivalSizes.kind).not.toBe("unmeasured");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the supply step of a pass that measured up to the pricing reserve", () => {
  it("prices every search nobody has, in one call inside the reserve, and closes inside the cap", async () => {
    const asked = Array.from({ length: TOPIC_JUDGE.shown }, (_, n) => `how to fix problem number ${n}`);
    const report = reportOf({ questions: [question()], serps: [serp({ peopleAlsoAsk: asked })] });
    setOpportunityStore(memoryStore(newMemoryState()));
    keywordOverview.mockResolvedValue(measured([], AT));
    const line = CAPS.WEEK_C - PRICING_RESERVE_C;
    db.answer = (query) => (query.table === "scans" && query.verb === "select" ? [{ cost_cents: line, site_id: null }] : null);
    const closed = await withStoredPassSpend({ scanId: CLAIMED_ID, cap: "WEEK" }, async (cost) => {
      await deriveForPass(cost, { tier: "weekly", siteId: SITE_ID, report, hasActiveAccess: true });
      return cost.spentCents();
    });
    expect(keywordOverview).toHaveBeenCalledTimes(1);
    const { keywords } = (keywordOverview.mock.calls[0] as unknown as [unknown, { keywords: string[] }])[1];
    expect(keywords.length).toBeGreaterThan(10);
    expect(PRICE_BOOK.KEYWORD_OVERVIEW_REQUEST_C + keywords.length * PRICE_BOOK.KEYWORD_OVERVIEW_KEYWORD_C).toBeLessThanOrEqual(PRICING_RESERVE_C);
    expect(closed).toBeLessThanOrEqual(CAPS.WEEK_C);
  });
});

describe("Measure again now asks the tracked prompts too (owner, 2026-10-03, issue 1162)", () => {
  it("a re-measure stores the full set's answers, each day its own sample; the onboarding pass asks none", async () => {
    db.rows.set("sites", [SITE_WITH_A_MARKET]);
    await runScan({ domain: DOMAIN, siteId: "site-1162", tier: "weekly", first: true, asksTrackedPrompts: true });

    const report = storedReport();
    expect(report.stoppedReason).toBe("complete");
    expect(report.prompts?.asked).toHaveLength(BATTERY_PINS.QUESTIONS);
    expect(report.prompts?.answers).toHaveLength(2 * BATTERY_PINS.QUESTIONS);
    // A first pass's own battery on the twelve, and the panel beside it.
    expect(llmScraper).toHaveBeenCalledTimes(2 * BATTERY_PINS.QUESTIONS);
    const tracked = (aiMode.mock.calls as unknown as [unknown, { asOf?: string; mode: string }][])
      .map((call) => call[1])
      .filter((call) => call.asOf !== undefined);
    expect(tracked).toHaveLength(BATTERY_PINS.QUESTIONS);
    // The standard queue, as the weekly pass asks them, and keyed by day.
    expect(tracked.every((call) => call.mode === "std" && /^\d{4}-\d{2}-\d{2}$/.test(call.asOf ?? ""))).toBe(true);

    vi.clearAllMocks();
    db.rows.set("scans", [{ id: CLAIMED_ID, cost_cents: 0 }]);
    storeCurrentReport.mockImplementation(async (a: { report: StoredReport }) => ({
      scanId: a.report.scanId,
      status: "done" as const,
    }));
    await runScan({ domain: DOMAIN, siteId: "site-1162", tier: "weekly", first: true });
    expect(storedReport().prompts).toBeUndefined();
    expect(llmScraper).toHaveBeenCalledTimes(BATTERY_PINS.QUESTIONS);
  });
});

describe("a pass with a period of its own is served nothing read before it (issue 1170)", () => {
  it("narrows the own reads and the twelve's SERPs to the time since the period began", async () => {
    const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000);
    await runScan({ domain: DOMAIN, siteId: "site-1170", tier: "weekly", first: true, measuredSince: sixHoursAgo });

    const own = (measureDomain.mock.calls[0] as unknown as [unknown, { ownWindowDays?: number }])[1].ownWindowDays;
    expect(own).toBeGreaterThan(0.24);
    expect(own).toBeLessThan(0.26);
    const serpWindows = serpOrganic.mock.calls.map(
      (call) => (call as unknown as [unknown, { freshnessDays: number }])[1].freshnessDays
    );
    expect(serpWindows).toHaveLength(BATTERY_PINS.QUESTIONS);
    expect(serpWindows.every((days) => days === own)).toBe(true);
  });

  it("a pass with no period keeps its tier's windows", async () => {
    await runScan({ domain: DOMAIN, siteId: "site-1170", tier: "weekly", first: true });
    expect((measureDomain.mock.calls[0] as unknown as [unknown, object])[1]).not.toHaveProperty("ownWindowDays");
  });
});
