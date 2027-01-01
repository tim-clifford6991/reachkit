// A paid pass over the model's own answers: a list over its cap is kept and trimmed, an unusable answer fails with the cause named, and the profile
// is asked again only where the first call gave no answer. The pass, the cost seam, the market chain and selection are real; DataForSEO and the model are doubled at the vendor.
import { APIUserAbortError } from "@anthropic-ai/sdk/error";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type DbQuery } from "../run/harness";
import { asQueue, pollTheQueueAtOnce } from "../../vendors/harness";
import { CAPS, PROFILE_LIST_BOUNDS } from "../../../src/lib/config/constants";
import { toolUseMessage } from "../../llm/fixtures";
import type { FetchOutcome, RobotsPolicy } from "../../../src/lib/egress/types";

const DOMAIN = "figma.com";
/** A cold-start site: the demand ceiling sits at its 300/mo floor and the
 *  difficulty ceiling at 30 + 10 × log10(4) ≈ 36. */
const OWN_RANKED = 3;

let scanId = "";
let run = 0;

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
// ── The customer's own server ───────────────────────────────────────────

const HOME_HTML = `<!doctype html><html><head><title>Figma</title>
  <meta name="description" content="Design and prototype in one place."></head><body>
  <h1>Design tools for teams</h1>
  <h2>What is a collaborative design tool?</h2>
  <p>One place to design, prototype and hand off. Teams that design in one
     file cut review rounds, according to our 2026 survey of 900 teams.</p>
  <a href="/pricing">Pricing</a>
</body></html>`;

const PRICING_HTML = `<!doctype html><html><body><h1>Pricing</h1>
  <h2>What does it cost?</h2><p>A free tier, and 12 euro per editor per
  month for teams.</p></body></html>`;

const READ_AT = new Date(Date.now() - 60 * 60 * 1000);

vi.mock("@/lib/egress/safe-fetch", () => ({
  safeFetch: async (url: string): Promise<FetchOutcome> => {
    const html = url.includes("/pricing") ? PRICING_HTML : HOME_HTML;
    return { ok: true, status: 200, url, html, bytes: html.length, readAt: READ_AT, headers: {} };
  },
}));

vi.mock("@/lib/egress/robots", () => ({
  readRobots: async (origin: string): Promise<RobotsPolicy> => ({
    ok: true,
    origin,
    readAt: READ_AT,
    disallowsAll: false,
    disallowedAgents: {},
    sitemaps: [],
    absent: false,
  }),
}));

// ── Anthropic ───────────────────────────────────────────────────────────

/** Figma's own shape: a well-known brand with more names for itself than
 *  the cap allows. Seven `brandTokens` against `PROFILE_LIST_BOUNDS`'s six. */
const OVER_FULL_PROFILE = {
  category: "design software",
  job: "design and prototype interfaces with a team",
  offeringType: "saas",
  audienceTerms: ["designers", "product teams"],
  namedRivals: ["sketch"],
  vocabulary: ["design tool", "prototyping tool", "collaborative design"],
  brandTokens: ["figma", "figjam", "figma slides", "dev mode", "figma make", "figma draw", "figma sites"],
};

/** What the model answers to the `profile` call, per test. */
let profileAnswer: unknown = OVER_FULL_PROFILE;
const profileCalls: unknown[] = [];
/** How long each profile request takes to answer, in order, or that it fails at once as an overloaded vendor does; none waits once this is empty. */
let profileDelays: (number | "fails")[] = [];
const profileAt: number[] = [];

vi.mock("@anthropic-ai/sdk", () => {
  class FakeAnthropic {
    messages = {
      create: async (request: { messages: { content: string }[] }, options?: { signal?: AbortSignal }) => {
        const input = request.messages[0]?.content ?? "";
        if (input.includes('"home"')) {
          profileCalls.push(input);
          profileAt.push(Date.now());
          const delay = profileDelays.shift() ?? 0;
          if (delay === "fails") throw Object.assign(new Error("Overloaded"), { status: 529 });
          if (delay > 0) {
            await new Promise((resolve, reject) => {
              setTimeout(resolve, delay);
              options?.signal?.addEventListener("abort", () => reject(new APIUserAbortError()));
            });
          }
          return {
            content: [{ type: "text", text: JSON.stringify(profileAnswer) }],
            usage: { input_tokens: 900, output_tokens: 220 },
          };
        }
        const answer = {
          questions: (JSON.parse(input) as { keywords: { id: string; keyword: string }[] }).keywords.map((row) => ({
            id: row.id,
            text: `What's the best ${row.keyword}?`,
          })),
        };
        return toolUseMessage(answer, 900, 220, "question-phrasing");
      },
    };
  }
  return { default: FakeAnthropic };
});

// ── DataForSEO ──────────────────────────────────────────────────────────

/** A right-sized universe for a cold-start site: every row is inside the
 *  300/mo floor, so what the pass stores is decided by whether it had a
 *  category to buy suggestions for at all. */
const UNIVERSE = [
  { keyword: "collaborative design tool for teams", volume: 260 },
  { keyword: "design tool with prototyping", volume: 240 },
  { keyword: "best design tool for small teams", volume: 210 },
  { keyword: "design handoff tool for developers", volume: 190 },
  { keyword: "free collaborative design software", volume: 170 },
  { keyword: "design tool for remote teams", volume: 150 },
  { keyword: "design tool with dev handoff", volume: 130 },
  { keyword: "online design tool for product teams", volume: 120 },
  { keyword: "design tool for wireframes", volume: 110 },
  { keyword: "design tool with comments", volume: 100 },
  { keyword: "design tool for design systems", volume: 90 },
  { keyword: "design tool for ux teams", volume: 80 },
  { keyword: "cheap design tool for startups", volume: 70 },
  { keyword: "design tool with version history", volume: 60 },
];

function envelope(result: unknown): unknown {
  return { tasks: [{ id: "task-fixture", status_code: 20000, status_message: "Ok.", result: [result] }] };
}

const vendorRequests: { url: string; task: Record<string, unknown> }[] = [];

function vendorAnswer(url: string, task: Record<string, unknown>): unknown {
  if (url.includes("keyword_suggestions")) {
    return envelope({
      items: UNIVERSE.slice(0, Number(task.limit)).map((row) => ({
        keyword: row.keyword,
        keyword_info: { search_volume: row.volume },
      })),
    });
  }
  if (url.includes("ranked_keywords")) {
    return envelope({
      total_count: OWN_RANKED,
      items: [
        {
          keyword_data: { keyword: "figma", keyword_info: { search_volume: 40 } },
          ranked_serp_element: { serp_item: { rank_group: 1, url: `https://${DOMAIN}/` } },
        },
      ],
    });
  }
  return envelope({
    items: [
      { type: "organic", rank_group: 1, domain: "sketch.com", url: "https://sketch.com/", title: "Sketch" },
      { type: "organic", rank_group: 2, domain: "canva.com", url: "https://canva.com/", title: "Canva" },
      { type: "ai_overview", asynchronous_ai_overview: true, references: [{ domain: "sketch.com" }] },
    ],
  });
}

// ── The database ────────────────────────────────────────────────────────

function answerQuery(query: DbQuery): unknown[] | null {
  if (query.verb !== "select") return null;
  if (query.table === "domain_blocks") return [];
  if (query.table === "fetches") return [];
  if (query.table !== "scans") return null;
  const columns = new Map(query.filters);
  if (columns.has("id")) return [{ id: scanId, status: "running", stopped_reason: null, stage_events: [] }];
  return [];
}

const logLines: string[] = [];

beforeEach(() => {
  db.reset();
  vendorRequests.length = 0;
  logLines.length = 0;
  profileCalls.length = 0;
  profileAt.length = 0;
  profileDelays = [];
  profileAnswer = OVER_FULL_PROFILE;
  run += 1;
  scanId = `8988988${run}-8988-4898-8898-898898898898`;
  db.answer = answerQuery;
  db.singles.set("scans", { id: scanId });
  vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    logLines.push(String(line));
  });
  // The Google reads are a queued task and its collection (issue 1352).
  const queue = asQueue((request) => vendorAnswer(request.url, request.task ?? {}));
  pollTheQueueAtOnce(2000);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown[]) : [];
      const task = (body[0] ?? {}) as Record<string, unknown>;
      vendorRequests.push({ url, task });
      const request = { url, method: init?.method ?? "GET", task: init?.body === undefined ? undefined : task };
      return { ok: true, status: 200, statusText: "OK", json: async () => queue(request, 0) };
    })
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function scan(): Promise<Record<string, unknown>> {
  const { runScan } = await import("../../../src/lib/scan/run");
  await runScan({ domain: DOMAIN, tier: "weekly", scanId });
  const store = db.rpcCalls.find((c) => c.fn === "store_current_report");
  if (!store) throw new Error("the pass stored no report");
  return store.args;
}

function passLine(): Record<string, unknown> {
  const lines = logLines.filter((line) => line.includes('"event":"scan_pass"'));
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0]!) as Record<string, unknown>;
}

describe("figma's own answer: an over-full list no longer empties the report ", () => {
  it("the fixture is the incident: seven brand tokens against a cap of six", () => {
    expect(OVER_FULL_PROFILE.brandTokens.length).toBe(PROFILE_LIST_BOUNDS.brandTokens.max + 1);
  });

  it("the profile is kept and trimmed, the market is bought, and the report has questions and every factor the market feeds", async () => {
    const stored = await scan();

    // The market read happened at all, which is what the empty report hung
    // on: with no profile there is no category and no suggestion is bought.
    expect(vendorRequests.filter((r) => r.url.includes("keyword_suggestions")).length).toBeGreaterThan(0);

    const report = stored.p_report as {
      questions: { kind: string; value?: unknown[] };
      market: { kind: string; value?: { profile: { brandTokens: string[] } } };
      verdict: { missing: { factor: string }[] };
      serps: { kind: string }[];
    };
    expect(report.questions.kind).not.toBe("unmeasured");
    expect(report.questions.value?.length ?? 0).toBeGreaterThan(0);
    expect(report.serps.every((serp) => serp.kind !== "unmeasured")).toBe(true);
    // This market yields three questions, and AI presence is judged on the
    // answers that exist however few (issue 1439): every factor has a value.
    expect(report.verdict.missing).toEqual([]);

    // Trimmed to the cap, in the model's own order.
    expect(report.market.value?.profile.brandTokens).toEqual(
      OVER_FULL_PROFILE.brandTokens.slice(0, PROFILE_LIST_BOUNDS.brandTokens.max)
    );
  }, 30_000);

  it("it is asked once — the second identical call the incident paid for is not made", async () => {
    await scan();
    expect(profileCalls).toHaveLength(1);
  }, 30_000);

  it("the pass does not report an unread market", async () => {
    await scan();
    expect(passLine().because).toBe("pass_ended");
  }, 30_000);
});

describe("an answer that really is unusable still fails, and the pass says so ", () => {
  beforeEach(() => {
    // A missing required field: nothing can be trimmed into existence, and
    // a second ask really might get it right — so each call retries its parse
    // once, the fast failure is asked once more, and it still ends unmeasured.
    profileAnswer = { ...OVER_FULL_PROFILE, category: undefined };
  });

  it("the market is unmeasured, and the pass names the step rather than reading as a pass that simply ended", async () => {
    const stored = await scan();

    expect(profileCalls).toHaveLength(4);
    const report = stored.p_report as {
      market: { kind: string };
      questions: { kind: string };
    };
    expect(report.market.kind).toBe("unmeasured");
    expect(report.questions.kind).toBe("unmeasured");

    const pass = passLine();
    expect(pass.because).toBe("business_profile_unmeasured");
    // It is not the market's own answer: nobody read the market, so it is
    // never *too small* (SPEC §6, issue 855).
    expect(pass.because).not.toBe("market_too_small");
  }, 30_000);

  it("no suggestion is bought on a pass with no category — the money is not spent on a market nobody can name", async () => {
    await scan();
    expect(vendorRequests.filter((r) => r.url.includes("keyword_suggestions"))).toHaveLength(0);
  }, 30_000);
});

describe("a home page whose profile names nothing it sells gives no market, and none is guessed", () => {
  it("the market is unmeasured with why, and no suggestion is bought", async () => {
    profileAnswer = { ...OVER_FULL_PROFILE, category: "<UNKNOWN>" };
    const report = (await scan()).p_report as { market: { kind: string; because?: string } };
    expect(report.market).toMatchObject({ kind: "unmeasured", because: "market_not_named" });
    expect(vendorRequests.filter((r) => r.url.includes("keyword_suggestions"))).toHaveLength(0);
  }, 30_000);
});

describe("the profile is asked once, and again only where the first call gave no answer", () => {
  /** The pass on a fake clock; the ledger is read the moment it stores its report, so a losing call must be ledgered by then. */
  async function scanWithProfileDelays(delays: (number | "fails")[]) {
    profileDelays = delays;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    try {
      let stored: Record<string, unknown> | undefined;
      const pass = scan().then((args) => (stored = args));
      while (stored === undefined) await vi.advanceTimersByTimeAsync(50);
      await pass;
      const ledger = db.queries.filter((q) => q.table === "fetches" && q.verb === "insert").map((q) => q.values as { source: string; cost_cents: number });
      return { report: stored.p_report as { market: { kind: string } }, ledger, profiles: ledger.filter((row) => row.source === "profile") };
    } finally {
      vi.useRealTimers();
    }
  }

  it("a fast failure is asked once more where there is room, and its answer is read", async () => {
    const { report, profiles } = await scanWithProfileDelays(["fails", 1_000]);
    expect(report.market.kind).toBe("measured");
    expect(profileAt).toHaveLength(2);
    expect(profiles).toHaveLength(2);
  }, 30_000);

  it("a fast first answer sends no second", async () => {
    const { report, profiles } = await scanWithProfileDelays([2_000]);
    expect(report.market.kind).toBe("measured");
    expect(profileAt).toHaveLength(1);
    expect(profiles).toHaveLength(1);
  }, 30_000);

  it("a slow call is never sent twice, and the cap holds", async () => {
    const { report, ledger, profiles } = await scanWithProfileDelays([15_000]);
    expect(report.market.kind).toBe("measured");
    expect(profileAt).toHaveLength(1);
    expect(profiles).toHaveLength(1);
    expect(ledger.reduce((sum, row) => sum + row.cost_cents, 0)).toBeLessThanOrEqual(CAPS.WEEK_C);
  }, 30_000);
});
