// tests/journeys/01-landing-to-report.test.ts — BUILD §3, §4.1
//
// Journey: / → /scan/{domain}: a stranger scans and reads a report
// (JN-001 steps 1–8, JN-006).
//
// End to end, at the seams and no further in. Everything the product owns
// is real: the API route, admission, the pipeline, the cost seam and its
// ledger, the measurement, the market chain, the two cards, the verdict,
// the assembly and the store. Five things outside the process are doubled,
// each at the last line of our own code:
//
//   · the customer's own server        → `safeFetch` / `readRobots`
//   · DataForSEO                       → the global `fetch` the vendor
//                                        transport issues
//   · Anthropic                        → the SDK client `llm()` constructs
//   · Postgres                         → a PostgREST-shaped double
//   · the serverless platform          → `after()`, which the platform
//                                        answers with `waitUntil`
//
// So the money is real money: every vendor and model call runs through
// `recordFetch`, every one writes a `fetches` row, and the ledger this
// suite adds up is the one the product would have written. The promise it
// decides is §6.1's — a free scan spends no more than `CAP_FREE`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { envelope } from "./harness";
import { renderToStaticMarkup } from "react-dom/server";
import { fakeDb, type DbQuery } from "../scan/run/harness";
import { CAPS, FREE_BOUNDS } from "../../src/lib/config/constants";
import { REPORT_VERSION } from "../../src/lib/scan/report";
import { pollTheQueueAtOnce } from "../vendors/harness";
import type { FetchOutcome } from "../../src/lib/egress/types";
import { categoryOf } from "@/lib/scan/sections";


// A stranger's own domain, deliberately not a reserved name: the fixture
// arms answer for `example.com` and its subdomains only (#104), so a
// journey that ran on one would never touch the store it is here to prove.
const DOMAIN = "acme.com";

/** One scan id per journey: `stages.ts`'s stream is per-scan and closes on
 *  its one `ending`, so a second pass under the same id would find a
 *  stream that is already done. */
let scanId = "";
let journey = 0;

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

// The platform, at the fifth seam (issue #438). The route no longer drops
// the pass as an abandoned promise: it hands it to `after()`, which Next
// gives to the platform's own `waitUntil` so the invocation outlives the
// response. The double here is what `waitUntil` does — start the work and
// do not wait for it — which is exactly the shape this journey walks: the
// POST returns, and the progress stream below watches the pass it started.
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    void task();
  },
}));

// ── The customer's own server ───────────────────────────────────────────

const HOME_HTML = `<!doctype html><html><head><title>Example</title></head><body>
  <h1>User onboarding software for product teams</h1>
  <h2>What is user onboarding?</h2>
  <p>Onboarding is how a new user reaches their first success. Teams that
     guide the first session see 30% more activation in the first 7 days,
     according to our 2026 benchmark of 1,200 accounts.</p>
  <h2>How do I build a product tour?</h2>
  <p>Point at the element, write one sentence, publish. Most teams ship a
     first tour in about 20 minutes without an engineer.</p>
  <a href="/pricing">Pricing</a>
</body></html>`;

const PRICING_HTML = `<!doctype html><html><body><h1>Pricing</h1>
  <h2>What does it cost?</h2><p>Plans start at 49 euro per month, billed
  monthly, with no seat minimum and a 14 day trial.</p></body></html>`;

/**
 * The instant the pass read the site — **an hour before this journey runs,
 * not a calendar date**. It was `2026-09-05T10:00:00.000Z`; the report the
 * journey stores carries it as `measuredAt`, and `_address/resolve.ts`
 * offers a rescan once that is `FREE_RESCAN_WINDOW_D` whole days old — so
 * on 2026-09-12 the last step read `{ kind: 'rescan' }` where it expects
 * `{ kind: 'none' }`, on every branch and on `main` alike. Anchoring it to
 * the run fixes the class rather than the day. Nothing reads it as a date:
 * it travels as the `readAt` of two mocked reads.
 */
const READ_AT = new Date(Date.now() - 60 * 60 * 1000);

vi.mock("@/lib/egress/safe-fetch", () => ({
  safeFetch: async (url: string): Promise<FetchOutcome> => {
    const html = url.includes("/pricing") ? PRICING_HTML : HOME_HTML;
    return { ok: true, status: 200, url, html, bytes: html.length, readAt: READ_AT, headers: {} };
  },
}));

// `useRouter` throws outside a mounted App Router. The scanning arms use it
// to ask the server to re-resolve when the stream ends (REQ-003 c3), which
// is an effect `renderToStaticMarkup` never runs; mocking the hook lets the
// server-side tree render so the markup can be read.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock("@/lib/egress/robots", async () => (await import("./harness")).openRobots({ readAt: () => READ_AT, disallowedAgents: { gptbot: true } }));

// ── Anthropic ───────────────────────────────────────────────────────────

const PROFILE_ANSWER = {
  category: "user onboarding software",
  job: "get new users to their first success",
  offeringType: "saas",
  audienceTerms: ["product teams", "saas"],
  namedRivals: ["appcues"],
  vocabulary: ["onboarding", "product tours", "activation"],
  brandTokens: ["example"],
};

const modelCalls: string[] = [];

vi.mock("@anthropic-ai/sdk", async () => (await import("./harness")).anthropicForScan({ profile: PROFILE_ANSWER, calls: modelCalls }));

// ── DataForSEO ──────────────────────────────────────────────────────────

const SUGGESTIONS = [
  "best user onboarding software",
  "user onboarding tools",
  "user onboarding platform",
  "appcues alternatives",
  "top user onboarding apps",
  "how to improve user onboarding",
  "user onboarding software for saas",
  "product tours software",
  "user activation tools",
  "user onboarding checklist software",
  "in app onboarding platform",
  "user onboarding app",
  "what is user onboarding",
  "best product tours tool",
  "product tours platform for saas",
  "user activation software",
  "onboarding software for product teams",
];

const vendorRequests: { url: string; task: Record<string, unknown> }[] = [];

function vendorAnswer(url: string): unknown {
  // The twelve are queued (issue 1352): a `task_post` answers 20100 with an
  // id, and the first `task_get` answers complete.
  if (url.includes("/task_post")) {
    return { tasks: [{ id: "task-queued", status_code: 20100, status_message: "Task Created." }] };
  }
  if (url.includes("keyword_suggestions")) {
    return envelope({
      items: SUGGESTIONS.map((keyword, i) => ({
        keyword,
        // Right-sized for a site that ranks for nothing: every search is
        // under the demand ceiling selection applies (issue 830).
        keyword_info: { search_volume: 290 - i * 15 },
      })),
    });
  }
  if (url.includes("ranked_keywords")) {
    // A cold start: the customer ranks for nothing. A measurement, never
    // an error (§6.6).
    return envelope({ items: [] });
  }
  return envelope({
    items: [
      { type: "organic", rank_group: 1, domain: "appcues.com", url: "https://appcues.com/", title: "Appcues" },
      { type: "organic", rank_group: 2, domain: "userpilot.com", url: "https://userpilot.com/", title: "Userpilot" },
      { type: "organic", rank_group: 3, domain: "reddit.com", url: "https://reddit.com/r/saas", title: "Reddit" },
      {
        type: "ai_overview",
        asynchronous_ai_overview: true,
        references: [{ domain: "appcues.com" }, { domain: "userpilot.com" }],
      },
    ],
  });
}

// ── The database ────────────────────────────────────────────────────────

/** `append_scan_stage_event`, as Postgres applies it
 *  (`supabase/migrations/20260911120000_scans_stage_events.sql`): every
 *  append in call order, and nothing after the first ending. The harness
 *  records RPCs without applying them; this is the one this journey's
 *  progress stream reads back, so it is applied here, from the record. */
function recordedLog(): unknown[] {
  const log: unknown[] = [];
  for (const call of db.rpcCalls) {
    if (call.fn !== "append_scan_stage_event" || call.args.p_scan_id !== scanId) continue;
    if (log.some((event) => typeof event === "object" && event !== null && "ending" in event)) break;
    log.push(call.args.p_event);
  }
  return log;
}

/** One table serves several different reads; the filters say which. */
function answerQuery(query: DbQuery): unknown[] | null {
  if (query.verb !== "select") return null;
  if (query.table === "domain_blocks") return [];
  if (query.table === "fetches") return []; // every call is a cache miss
  if (query.table !== "scans") return null;

  const columns = new Map(query.filters);
  // The progress stream reading the scan's own recorded log (issue #540):
  // the row, still running, carrying every transition the pass has
  // appended so far.
  if (columns.has("id")) return [{ id: scanId, status: "running", stopped_reason: null, stage_events: recordedLog() }];
  // The pipeline adopting the row admission claimed.
  const claimed = db.queries.some((q) => q.table === "scans" && q.verb === "insert");
  if (claimed && columns.get("status") === "running" && columns.get("tier") === "free" && columns.has("domain")) {
    return [{ id: scanId, fromIncompleteRescan: false }];
  }
  // Every admission counter, the cooldown read, and the current-report
  // read: this domain has never been scanned before.
  return [];
}

beforeEach(() => {
  db.reset();
  modelCalls.length = 0;
  vendorRequests.length = 0;
  journey += 1;
  scanId = `5555555${journey}-5555-4555-8555-555555555555`;
  db.answer = answerQuery;
  db.singles.set("scans", { id: scanId });

  pollTheQueueAtOnce(2000);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown[]) : [];
      vendorRequests.push({ url, task: (body[0] ?? {}) as Record<string, unknown> });
      return { ok: true, status: 200, statusText: "OK", json: async () => vendorAnswer(url) };
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The `fetches` rows the pass wrote — the ledger, as the product would
 *  have stored it. */
function ledger(): { source: string; costCents: number }[] {
  return db.queries
    .filter((q) => q.table === "fetches" && q.verb === "insert")
    .map((q) => ({
      source: String(q.values?.source),
      costCents: Number(q.values?.cost_cents),
    }));
}

/** The whole journey: the landing field's submission, and the report
 *  screen's own progress stream read to the pass's one `ending` — which is
 *  also how this test waits for a pipeline the route deliberately does not
 *  await. */
async function walkTheJourney(value: string): Promise<{ body: { ok: true; location: string; scanId: string }; stages: string[] }> {
  const { POST } = await import("../../src/app/api/scan/route");
  const { progress } = await import("../../src/lib/scan/stages");

  const started = await POST(
    new Request("https://app.example.com/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${journey}` },
      body: JSON.stringify({ value }),
    })
  );
  expect(started.status).toBe(200);
  const body = (await started.json()) as { ok: true; location: string; scanId: string };

  const stages: string[] = [];
  for await (const event of progress(body.scanId)) {
    if ("stage" in event) stages.push(`${event.stage}:${event.done ? "done" : "enter"}`);
    if ("ending" in event) {
      expect(event.ending).toEqual({ kind: "report", complete: true, stoppedReason: "complete" });
      break;
    }
  }
  return { body, stages };
}

/** The store call, found by name and never by position: the pass makes
 *  other RPCs now — the cost seam reads the day's ledger through
 *  `fetches_spend_since` before it spends (issue #329) — and a positional
 *  read would be asserting against whichever happened to be first. */
function storeCall(): { fn: string; args: Record<string, unknown> } {
  const call = db.rpcCalls.find((c) => c.fn === "store_current_report");
  if (!call) throw new Error("the pass stored no report");
  return call;
}

function storedReport(): Record<string, unknown> {
  return storeCall().args.p_report as Record<string, unknown>;
}

describe("/ → /scan/{domain}: a stranger scans and reads a report (JN-001, JN-006)", () => {
  const EVERY_STAGE = [
    "reading_your_site:enter",
    "reading_your_site:done",
    "reading_access_rules:enter",
    "reading_access_rules:done",
    "reading_your_market:enter",
    "reading_your_market:done",
    "checking_your_presence:enter",
    "checking_your_presence:done",
    "asking_the_twelve:enter",
    "asking_the_twelve:done",
    "scoring:enter",
    "scoring:done",
  ];

  // A whole free pass: two model calls and twelve live SERPs through the
  // real cost seam. Slower than a unit default, well inside the ninety
  // seconds the pass itself is bounded by.
  const JOURNEY_TIMEOUT_MS = 30_000;

  it("takes a typed domain, claims a scan, runs the six stages and leaves one stored report", async () => {
    // Step 1 — the landing field: one field, one button, any written form
    // of the domain. Steps 2–7 — the report screen opens the progress
    // stream on its first frame and watches the pass the POST started.
    const { body, stages } = await walkTheJourney("HTTPS://WWW.Acme.com/pricing");

    expect(body.ok).toBe(true);
    // Every written form arrives at the one address for the domain.
    expect(body.location).toBe(`/scan/${DOMAIN}`);
    expect(body.scanId).toBe(scanId);
    expect(stages).toEqual(EVERY_STAGE);

    // Step 8 — the report the screen reads is in the store, it is the one
    // this pass measured, and it is the domain's current one.
    const report = storedReport();
    expect(report.domain).toBe(DOMAIN);
    expect(report.tier).toBe("free");
    expect(report.complete).toBe(true);
    expect(report.stoppedReason).toBe("complete");
    expect(report.scanId).toBe(scanId);
    expect(db.rpcCalls.filter((c) => c.fn === "store_current_report")).toHaveLength(1);
    expect(storeCall().args.p_make_current).toBe(true);
    expect(storeCall().args.p_status).toBe("done");
  }, JOURNEY_TIMEOUT_MS);

  it("the report it leaves carries every section §4.1 renders", async () => {
    await walkTheJourney(DOMAIN);

    const report = storedReport();
    const verdict = report.verdict as { scoreAndBand: { kind: string; value?: { score: number; band: string } } };
    const answers = report.aiAnswers as {
      measuredSearches: number;
      answeredSearches: number;
      customerCitations: number;
      rows: { question: { n: number; search: string; namedBrands: string[] } }[];
      rivals: { domain: string; cells: unknown[] }[];
      coverage: string;
    };
    const presence = report.presence as {
      measuredSearches: number;
      you: { top10Count: number };
      rivals: unknown[];
      absentFrom: unknown[];
    };

    // The verdict: a score, its band word, and the factor holding it down.
    expect(verdict.scoreAndBand.kind).not.toBe("unmeasured");
    expect(typeof verdict.scoreAndBand.value?.score).toBe("number");
    expect(typeof verdict.scoreAndBand.value?.band).toBe("string");

    // The AI-answers card, over the twelve the market yielded.
    expect(answers.rows).toHaveLength(12);
    expect(answers.measuredSearches).toBe(12);
    expect(answers.answeredSearches).toBe(12);
    // The customer is cited in none of them — the report's whole point.
    expect(answers.customerCitations).toBe(0);
    expect(answers.coverage).toBe("async_included");
    // One dot-matrix row per rival, one cell per question on each.
    expect(answers.rivals.length).toBeGreaterThan(0);
    for (const rival of answers.rivals) expect(rival.cells).toHaveLength(12);
    // Each question is numbered and carries the search it came from.
    expect(answers.rows.map((row) => row.question.n)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(answers.rows[0]?.question.search).toBeTypeOf("string");

    // The Google-presence card: a cold start reads 0 as a measurement.
    expect(presence.measuredSearches).toBe(12);
    expect(presence.you.top10Count).toBe(0);
    expect(presence.rivals.length).toBeGreaterThan(0);
    expect(presence.absentFrom.length).toBeGreaterThan(0);

    // Rivals came from the market's own SERPs; the platform hit did not.
    const rivals = report.rivals as { value: { domain: string }[] };
    expect(rivals.value.map((r) => r.domain)).toEqual(expect.arrayContaining(["appcues.com", "userpilot.com"]));
    expect(rivals.value.map((r) => r.domain)).not.toContain("reddit.com");
    expect(report.sources).toEqual(["reddit.com"]);

    // No section is omitted, and each says what it is.
    // The screen's own sections, and the record beside them.
    expect(report.blockedAgents).toBeDefined();
    // #103: the category has one home — the market the profile inferred —
    // and `categoryOf` is the one derivation the screen reads it through.
    expect(categoryOf(report.market as Parameters<typeof categoryOf>[0])).toBe(
      "user onboarding software"
    );
    for (const section of ["market", "questions", "serps", "onPage", "robots", "coherence", "correctionState"]) {
      expect(report[section]).toBeDefined();
    }
    expect((report.market as { kind: string }).kind).not.toBe("unmeasured");
    expect((report.serps as unknown[])).toHaveLength(12);
    expect(report.correctionState).toBe("none");
  }, JOURNEY_TIMEOUT_MS);

  it("spends no more than the free cap, and every cent of it is ledgered", async () => {
    await walkTheJourney(DOMAIN);

    const rows = ledger();
    const spent = rows.reduce((total, row) => total + row.costCents, 0);

    // §6.1: `CAP_FREE` is 12¢, and §6.3 budgets the free scan at
    // about 6.3¢ before ADR-094's AI-Overview surcharge.
    expect(spent).toBeGreaterThan(0);
    expect(spent).toBeLessThanOrEqual(CAPS.FREE_C);
    expect(Number(storeCall().args.p_cost_cents)).toBeLessThanOrEqual(CAPS.FREE_C);

    // The closed list, and nothing outside it (§6.3). The free path makes
    // zero AI Optimization API calls and buys no `competitors_domain`.
    const sources = new Set(rows.map((row) => row.source));
    expect(sources).toContain("dataforseo_labs/google/keyword_suggestions");
    expect(sources).toContain("dataforseo_labs/google/ranked_keywords");
    expect(sources).toContain("serp/google/organic");
    expect([...sources].some((source) => source.includes("ai_mode") || source.includes("llm_responses"))).toBe(false);
    expect([...sources].some((source) => source.includes("competitors_domain"))).toBe(false);

    // Twelve SERPs, queued at high priority because a visitor is waiting
    // (issue 1352), each carrying the one admitted never-list flag and none
    // of the flags the never-list forbids.
    const serpTasks = vendorRequests.filter((r) => r.url.includes("/serp/google/organic/task_post"));
    expect(serpTasks).toHaveLength(12);
    expect(vendorRequests.some((r) => r.url.includes("/serp/google/organic/live"))).toBe(false);
    for (const request of serpTasks) {
      expect(request.task.priority).toBe(2);
      expect(request.task.load_async_ai_overview).toBe(true);
      expect(request.task.depth).toBe(10);
      expect(request.task.location_name).toBe("United States");
    }

    // Two model calls — the profile and the wording — both nano, both
    // ledgered through the same seam as the vendor rows.
    expect(modelCalls).toHaveLength(2);
    expect(rows.filter((row) => row.source === "profile" || row.source === "question-phrasing")).toHaveLength(2);
    expect(rows.filter((row) => row.source === "serp/google/organic")).toHaveLength(12);
  }, JOURNEY_TIMEOUT_MS);

  it("and then the address resolves to that stored report and the screen renders it (#104)", async () => {
    await walkTheJourney(DOMAIN);

    // What the pass stored is what the row now holds: the blob after a
    // round trip through `jsonb`, dates and all.
    const stored = JSON.parse(JSON.stringify(storedReport())) as unknown;
    db.answer = (query) => {
      if (query.verb !== "select") return null;
      const columns = new Map(query.filters);
      if (query.table === "scans" && columns.get("is_current") === true) return [{ report: stored }];
      return answerQuery(query);
    };

    const { resolveAddress } = await import(
      "../../src/app/(public)/scan/[domain]/_address/resolve"
    );
    const { networkKeyOf } = await import("../../src/lib/scan/admission");

    const state = await resolveAddress({
      rawSegment: DOMAIN,
      network: networkKeyOf(new Headers({ "x-forwarded-for": "203.0.113.99" })),
      // Read on the journey's own clock, not the wall clock: the report is
      // measured at READ_AT, and against a real `new Date()` step 8 starts
      // offering a re-scan the day the fixture turns FREE_RESCAN_WINDOW_D old.
      now: READ_AT,
    });

    // Step 8 — the visitor lands on the report their scan produced, with
    // nothing in the way: no notice, no control, and the report is the one
    // this pass measured.
    expect(state.kind).toBe("report");
    if (state.kind !== "report") throw new Error("unreachable");
    expect(state.report.scanId).toBe(scanId);
    expect(state.report.verdict.domain).toBe(DOMAIN);
    expect(state.notice).toBeNull();
    expect(state.control).toEqual({ kind: "none" });
    // Eight days on, with this domain's free scan running from another network: no "your network" line, and Scan Again joins it.
    const later = await resolveAddress({ rawSegment: DOMAIN, network: networkKeyOf(new Headers({ "x-forwarded-for": "203.0.113.97" })), now: new Date(READ_AT.getTime() + 8 * 86_400_000) });
    expect(later).toMatchObject({ kind: "report", notice: null, control: { kind: "rescan", because: "age" } });
    // Dates came back as dates, not as the strings `jsonb` stores.
    expect(state.report.verdict.measuredAt).toBeInstanceOf(Date);

    const { AddressView } = await import(
      "../../src/app/(public)/scan/[domain]/_address/view"
    );
    const html = renderToStaticMarkup(
      AddressView({ state }) as never
    );

    // The report screen, not a progress pane and not a blank page: the
    // score the pass computed, the domain it measured, and none of the
    // scanning arm's stage words.
    const score = state.report.verdict.scoreAndBand;
    if (score.kind === "unmeasured") throw new Error("the fixture pass should have produced a score");
    expect(html).toContain(String(score.value.score));
    expect(html).toContain(DOMAIN);
    expect(html.length).toBeGreaterThan(0);
    expect(html).not.toContain("stage.reading_your_site");
  }, JOURNEY_TIMEOUT_MS);
});

describe("issue #792 — a day ledger nobody can read starts no free scan", () => {
  it("the route claims nothing, starts no pass and calls no vendor", async () => {
    const client = db.client as { rpc: (fn: string, args: unknown) => unknown };
    const answered = client.rpc;
    client.rpc = (fn: string, args: unknown) =>
      fn === "fetches_spend_since"
        ? Promise.resolve({ data: null, error: { message: "stubbed read failure" } })
        : answered(fn, args);
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { POST } = await import("../../src/app/api/scan/route");
      const started = await POST(
        new Request("https://app.example.com/api/scan", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${journey}` },
          body: JSON.stringify({ value: DOMAIN }),
        })
      );
      expect(started.status).toBe(200);
      const body = (await started.json()) as { ok: boolean; location: string; scanId?: string };
      expect(body.ok).toBe(true);
      expect(body.scanId).toBeUndefined();
      expect(db.queries.filter((q) => q.table === "scans" && q.verb === "insert")).toEqual([]);
      expect(vendorRequests).toEqual([]);
      expect(modelCalls).toEqual([]);
      const decisions = logged.mock.calls
        .map((c) => String(c[0]))
        .filter((line) => line.includes('"event":"admission"'))
        .map((line) => JSON.parse(line) as { decision: string; step: string });
      expect(decisions).toContainEqual(expect.objectContaining({ decision: "unreadable", step: "daily" }));
    } finally {
      client.rpc = answered;
      logged.mockRestore();
      warned.mockRestore();
    }
  }, 30_000);
});

describe("a database that cannot be read shows the report as unavailable, never removed or paused", () => {
  it("the address resolves to the unavailable refusal and starts no scan", async () => {
    db.answer = (query) => {
      if (query.verb === "select") throw new Error("stubbed read failure");
      return null;
    };
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const { resolveAddress } = await import("../../src/app/(public)/scan/[domain]/_address/resolve");
      const { networkKeyOf } = await import("../../src/lib/scan/admission");
      const state = await resolveAddress({
        rawSegment: DOMAIN,
        network: networkKeyOf(new Headers({ "x-forwarded-for": "203.0.113.98" })),
        now: READ_AT,
      });
      expect(state).toEqual({ kind: "refused", domain: DOMAIN, refusal: { reason: "unavailable" } });
      expect(db.queries.filter((q) => q.table === "scans" && q.verb === "insert")).toEqual([]);
    } finally {
      warned.mockRestore();
      logged.mockRestore();
    }
  });
});

describe("SPEC §2 — a refused press says why, with the wait, claims nothing, and without JavaScript lands on its card", () => {
  const ago = new Date(Date.now() - 3_600_000).toISOString();
  const headers = { "x-forwarded-for": "203.0.113.42" };
  async function press(form: boolean, step: "failed" | "day" | "current"): Promise<Response> {
    const report = { version: REPORT_VERSION, complete: true, fromIncompleteRescan: false, verdict: { measuredAt: ago }, market: { kind: "measured" }, onPage: { kind: "unmeasured" }, ownRankedRows: [] };
    db.answer = (q) => { const f = new Map(q.filters); return q.verb !== "select" || q.table !== "scans" ? answerQuery(q) : step === "failed" && f.get("status") === "failed" ? [{ created_at: ago }] : step === "day" && f.get("tier") === "free" && f.has("network_hash") ? Array.from({ length: FREE_BOUNDS.scansPerIpPerDay }, () => ({ created_at: ago })) : step === "current" && f.get("is_current") === true ? [{ report }] : answerQuery(q); };
    const { POST } = await import("../../src/app/api/scan/route");
    const [type, body] = form ? ["application/x-www-form-urlencoded", `value=${DOMAIN}`] : ["application/json", JSON.stringify({ value: DOMAIN })];
    return POST(new Request("https://app.example.com/api/scan", { method: "POST", headers: { ...headers, "content-type": type }, body }));
  }
  it.each([["day", "network-day-limit"], ["failed", "cooldown"]] as const)("a %s refusal answers refused.reason %s, a form post goes to /scan/refused, and its card is drawn", async (step, reason) => {
    const body = (await (await press(false, step)).json()) as { scanId?: string; refused?: { reason: string; retryAfterSeconds?: number } };
    expect([body.scanId, body.refused?.reason, step === "day" ? (body.refused?.retryAfterSeconds ?? 0) > 0 : true]).toEqual([undefined, reason, true]);
    expect((await press(true, step)).headers.get("location")).toBe(`https://app.example.com/scan/refused?domain=${DOMAIN}`);
    const { noReportArm } = await import("../../src/app/(public)/scan/[domain]/_address/no-report");
    const { AddressView } = await import("../../src/app/(public)/scan/[domain]/_address/view");
    const { networkKeyOf } = await import("../../src/lib/scan/admission");
    const arm = await noReportArm({ domain: DOMAIN as never, network: networkKeyOf(new Headers(headers)), now: new Date() });
    if (step === "failed") expect(renderToStaticMarkup(AddressView({ state: arm }) as never)).toContain('data-testid="scan-cooldown-retry"');
    expect(db.queries.filter((q) => q.table === "scans" && q.verb === "insert")).toEqual([]);
  });
  it("a current report's form post goes to its address", async () => expect((await press(true, "current")).headers.get("location")).toBe(`https://app.example.com/scan/${DOMAIN}`));
});
