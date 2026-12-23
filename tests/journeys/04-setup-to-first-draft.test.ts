// tests/journeys/04-setup-to-first-draft.test.ts — BUILD §3, §4.3
//
// Journey: the three setup decisions → the deep pass → the release latch →
// `/app` with the first page already on the calendar (JN-002 steps 3–9).
//
// End to end, at the seams and no further in. Everything the product owns
// is real: the setup screen's three cards, `POST /api/setup`, the closed
// submission shape, `completeSetup`, the live setup store's three writes,
// `applySetupChoice`'s one transaction, the first pass's keyed event, the whole
// deep pass (`runScan` at `tier: 'deep'` — the same six stages, the paid
// battery, rival sizing, the real cost seam and its ledger), §7's
// derivation over what that pass measured, the release latch, the waiting
// screen's release rule and the calendar's own read. Four things outside
// the process are doubled, each at the last line of our own code:
//
//   · the customer's own server → `safeFetch` / `readRobots`
//   · DataForSEO                → the global `fetch` the vendor transport
//                                 issues
//   · Anthropic                 → the SDK client `llm()` constructs
//   · Postgres                  → a PostgREST-shaped double, plus §7's own
//                                 declared `OpportunityStore`
//
// Five of those need a word.
//
// **"Mocked at the vendors" is the transport, not the vendor functions.**
// `serpOrganic`, `llmScraper`, `aiMode` and `competitorsDomain` each take
// the `CostContext` and ledger through it, so standing in for them would
// take the cost seam out of the journey — and the promise this journey has
// to keep is §6.1's `CAP_DEEP`. So the double sits one layer further out,
// on the `fetch` the transport issues, exactly as journey 01's does. Every
// cent below is a cent the product would have written to `fetches`.
//
// **The standard queue's poll interval is collapsed.** `llm_scraper` has
// no live surface, so each of the twelve is a `task_post` and then a
// `task_get` polled every `VENDOR.stdQueuePollIntervalS` seconds. The
// journey stubs `setTimeout` to fire immediately: it is about the path,
// not about waiting two minutes for a fixture to answer.
//
// **The founder signs in, and the submit is theirs.** A real session cookie from identity's own `sessionCookie()`,
// verified by `currentSession()` against the `users` row below; the provider is mocked only to the live store over this fake db.
//
// **The copy registry is a fixture**, for the same reason as journeys 02
// and 03: `copy()` refuses an owner-owed key, and the screens on this path
// speak several. `COPY` itself is left real, so `writtenLine`'s
// owner-owed branch behaves exactly as it does in production.
//
// **The cost ledger is the point of the middle of this journey.** A deep
// pass spends real money — a live SERP and both battery engines for every
// question the market yielded, the market itself, the rival sizing and
// Haiku's typing — and §6.1 caps it at `CAPS.DEEP_C`. The journey adds up
// the `fetches` rows the pass wrote and asserts the ceiling, the sources,
// and the two things the free path's never-list forbids and this pass
// buys: per-rival ranked reads, and the paid battery.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import { fakeDb, type DbQuery } from "../scan/run/harness";
import {
  memoryStore as opportunityMemoryStore,
  newMemoryState as newOpportunityState,
  type MemoryState as OpportunityState,
} from "../opportunities/memory-store";
import type { FetchOutcome } from "../../src/lib/egress/types";
import { setBillingStore, setIdentityAuth, setOpportunityStore } from "../stores";

// ── Postgres ────────────────────────────────────────────────────────────

const db = fakeDb();

/** What each stored procedure answers: `apply_setup_choice` must return its destination id, or `applySetupChoice` throws. */
const rpcAnswers: Record<string, unknown> = {};
let storedAs: Record<string, unknown> = {};

const client = {
  from: (table: string) => db.client.from(table),
  rpc: (fn: string, args: unknown) => {
    db.rpcCalls.push({ fn, args: args as Record<string, unknown> });
    // The stored report lands on the pass's row as plain data, as the procedure writes it; `storedAs` forces how it ended.
    if (fn === "store_current_report") {
      const a = args as Record<string, unknown>;
      for (const row of scanRows.filter((held) => held.id === a.p_scan_id)) {
        Object.assign(row, { report: JSON.parse(JSON.stringify(a.p_report)), status: a.p_status, cost_cents: a.p_cost_cents, stopped_reason: a.p_stopped_reason, finished_at: new Date().toISOString() }, storedAs);
      }
    }
    return Promise.resolve({ data: rpcAnswers[fn] ?? null, error: null });
  },
};

vi.mock("@/lib/generate/pipeline/research", async (importOriginal) => (await import("./harness")).researchStandIn(importOriginal));
vi.mock("@/lib/db", () => ({ dbAdmin: () => client, db: () => client }));

// ── The copy registry ───────────────────────────────────────────────────

vi.mock("@/lib/presentation/copy", async (importOriginal) => (await import("./harness")).copyByKey(importOriginal));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

/** The founder's own cookie jar (#133). `beforeEach` signs the founder in
 *  to Supabase Auth's double and puts its session cookie here, so
 *  `currentSession()` runs its whole verification against it — `getUser()`
 *  on the cookie, then the `users` row (#468). This file supplies the
 *  transport a server request would, and nothing else. */
const cookieJar = new Map<string, string>();

vi.mock("next/headers", async () => (await import("./harness")).nextHeaders(cookieJar));

// ── The job platform ────────────────────────────────────────────────────

const jobEvents: { name: string; payload: Record<string, unknown> }[] = [];
/** The site's zone as each event was sent: the first pass, and so its first-draft kickoff, starts from that event. */
const zoneWhenSent: (string | null)[] = [];
const sent = (name: string, payload: Record<string, unknown>) => (jobEvents.push({ name, payload }), zoneWhenSent.push(site.timezone));
vi.mock("@/jobs/client", async () => ({
  ...(await import("./harness")).jobsClient(sent),
  sendSubjectEvents: async (jobId: string, events: { key: string; data: object }[]) => events.forEach((e) => sent(`${jobId}/subject`, { ...e.data, key: e.key })),
}));

// The switch `provider.ts` writes down in its own header — see this file's.
vi.mock("@/app/(account)/setup/_setup/provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/(account)/setup/_setup/provider")>();
  const { liveSetupStore } = await import("../../src/app/(account)/setup/_setup/store");
  return { ...actual, setupStore: () => liveSetupStore() };
});

// ── The customer's own server ───────────────────────────────────────────

const HOME_HTML = `<!doctype html><html><head><title>Acme</title></head><body>
  <h1>Project management software for agencies</h1>
  <h2>What is agency project management?</h2>
  <p>Agencies run many client projects at once. Teams that plan capacity a
     week ahead ship 20% more on time, on our 2026 benchmark of 900 studios.</p>
  <a href="/pricing">Pricing</a>
</body></html>`;

const READ_AT = new Date("2026-09-06T09:00:00.000Z");

// The module's other exports stay real, so a setup write that imports the site profile still loads.
vi.mock("@/lib/egress/safe-fetch", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  safeFetch: async (url: string): Promise<FetchOutcome> => ({
    ok: true,
    status: 200,
    url,
    html: HOME_HTML,
    bytes: HOME_HTML.length,
    readAt: READ_AT,
    headers: {},
  }),
}));

vi.mock("@/lib/egress/robots", async () => (await import("./harness")).openRobots({ readAt: () => READ_AT, disallowedAgents: { gptbot: true } }));

// The domain the founder types at setup resolves; §4.3 refuses one that
// does not, and that arm is asserted below.
const resolving = new Set<string>();
vi.mock("@/lib/egress/dns", () => ({
  resolvesInDns: async (host: string) => resolving.has(host),
  hostnameTaken: async () => false,
}));

// ── Anthropic ───────────────────────────────────────────────────────────

const PROFILE_ANSWER = {
  category: "project management software for agencies",
  job: "run many client projects at once",
  offeringType: "saas",
  audienceTerms: ["agencies", "studios"],
  namedRivals: ["asana"],
  vocabulary: ["project management", "capacity planning", "client work"],
  brandTokens: ["acme"],
};

const modelCalls: string[] = [];

vi.mock("@anthropic-ai/sdk", async () => (await import("./harness")).anthropicForScan({ profile: PROFILE_ANSWER, calls: modelCalls }));

// ── DataForSEO ──────────────────────────────────────────────────────────

const SUGGESTIONS = [
  "agency project management software",
  "project management software for small agencies",
  "agency client management software",
  "client work management tools",
  "creative agency project management",
  "studio resource planning software",
  "agency capacity planning tool",
  "project management for design agencies",
  "agency time tracking software",
  "client project tracker",
  "agency workflow software",
  "tool for agency retainers",
  "agency profitability software",
  "project management software for marketing agencies",
  "agency operations platform",
  "resource management for agencies",
  "agency project tracker software",
];

const RIVALS = ["asana.com", "monday.com", "clickup.com"] as const;

function envelope(result: unknown, status = 20000): unknown {
  return { tasks: [{ id: "task-fixture", status_code: status, status_message: "Ok.", result: [result] }] };
}

const vendorRequests: { url: string; task: Record<string, unknown> }[] = [];

function vendorAnswer(url: string): unknown {
  // The standard queue: a `task_post` answers 20100 with an id, and the
  // first `task_get` answers complete.
  if (url.includes("/task_post")) {
    return { tasks: [{ id: "task-queued", status_code: 20100, status_message: "Task Created." }] };
  }
  if (url.includes("llm_scraper")) {
    return envelope({
      items: [
        {
          markdown: `Agencies usually pick ${RIVALS[0]} or ${RIVALS[1]}.`,
          sources: [{ domain: RIVALS[0] }, { domain: RIVALS[1] }],
        },
      ],
    });
  }
  if (url.includes("ai_mode")) {
    return envelope({
      items: [
        {
          type: "ai_overview",
          markdown: `${RIVALS[0]} and ${RIVALS[2]} lead this market.`,
          references: [{ domain: RIVALS[0] }, { domain: RIVALS[2] }],
        },
      ],
    });
  }
  if (url.includes("keyword_suggestions")) {
    return envelope({
      items: SUGGESTIONS.map((keyword, i) => ({
        keyword,
        keyword_info: { search_volume: 180 - i * 10 }, // right-sized for a site ranking for nothing (#779)
      })),
    });
  }
  if (url.includes("competitors_domain")) {
    return envelope({
      items: RIVALS.map((domain, i) => ({
        domain,
        metrics: { organic: { count: 9000 - i * 1500, pos_1: 40 - i * 5 } },
        full_domain_metrics: { organic: { count: 9000 - i * 1500 } },
      })),
    });
  }
  if (url.includes("ranked_keywords")) {
    return envelope({ items: [] }); // a cold start: the customer ranks for nothing
  }
  return envelope({
    items: [
      { type: "organic", rank_group: 1, domain: RIVALS[0], url: `https://${RIVALS[0]}/`, title: "Asana" },
      { type: "organic", rank_group: 2, domain: RIVALS[1], url: `https://${RIVALS[1]}/`, title: "Monday" },
      { type: "organic", rank_group: 3, domain: RIVALS[2], url: `https://${RIVALS[2]}/`, title: "ClickUp" },
    ],
  });
}

// ── The rows this journey keeps ─────────────────────────────────────────

const USER_ID = "user-journey-04";
const SITE_ID = "site-journey-04";

/** The `users` row behind this journey's session. `deleted_at` is null on
 *  purpose: it is the column that turns a verified Supabase session into
 *  "not a session", and this founder is not deleted. */
const ACCOUNT_ROW = {
  id: USER_ID,
  email: "founder@acme.example",
  name: null,
  pending_email: null,
  pending_email_token_hash: null,
  pending_email_sent_at: null,
  first_signed_in_at: null,
  deleted_at: null,
};
const DOMAIN = "acme.com";
const TIME_ZONE = "America/New_York";
const PAID_AT = new Date("2026-09-06T08:00:00.000Z");

interface SiteRow {
  id: string;
  user_id: string;
  domain: string;
  category: string | null;
  competitors: string[] | null;
  created_at: string;
  setup_completed_at: string | null;
  setup_released_at: string | null;
  setup_released_reason: string | null;
  setup_stage: string | null;
  // §9's governing pair, which `apply_setup_choice` writes in the same
  // transaction as the destination (#175 made the calendar read it).
  veto_hours: number;
  publish_time: string;
  timezone: string | null;
  publishing_enabled: boolean;
}

let site: SiteRow;
let opportunities: OpportunityState;

function freshSite(): SiteRow {
  return {
    id: SITE_ID,
    user_id: USER_ID,
    domain: DOMAIN,
    category: null,
    competitors: null,
    created_at: PAID_AT.toISOString(),
    setup_completed_at: null,
    setup_released_at: null,
    setup_released_reason: null,
    setup_stage: null,
    veto_hours: VETO.defaultHours,
    publish_time: "09:00",
    timezone: TIME_ZONE,
    publishing_enabled: true,
  };
}

/** The `scans` rows this journey writes: the onboarding pass's one row,
 *  claimed as the pass starts and adopted by it (owner ruling,
 *  2026-09-16). An id already held is not inserted twice, and a select
 *  answers what its `eq` filters match. */
const scanRows: Record<string, unknown>[] = [];

function answerScans(query: DbQuery): unknown[] {
  const matches = scanRows.filter((row) => query.filters.every(([column, value]) => row[column] === value));
  if (query.verb === "insert") {
    if (!scanRows.some((row) => row.id === query.values?.id)) {
      scanRows.push({ ...query.values, fromIncompleteRescan: false });
    }
    return [];
  }
  if (query.verb === "update") {
    for (const row of matches) Object.assign(row, query.values);
    return matches;
  }
  return matches;
}

/** The `sites` table, as PostgREST would answer for it. Everything else on
 *  this path is a cache miss or a cold start. */
function answerQuery(query: DbQuery): unknown[] | null {
  if (query.table === "domain_blocks" || query.table === "fetches") return [];
  if (query.table === "scans") return answerScans(query);
  // The account `currentSession()` verifies this journey's cookie against
  // (#133): a live account, never signed out of elsewhere, not tombstoned.
  if (query.table === "users") {
    const filters = new Map(query.filters);
    if (filters.has("id") && filters.get("id") !== USER_ID) return [];
    return [ACCOUNT_ROW];
  }
  if (query.table !== "sites") return null;

  const filters = new Map(query.filters);
  const mine =
    (!filters.has("id") || filters.get("id") === site.id) &&
    (!filters.has("user_id") || filters.get("user_id") === site.user_id);
  if (!mine) return [];

  if (query.verb === "select") return [{ ...site }];
  if (query.verb !== "update") return [];

  // `set … where setup_released_at is null` — the latch's one conditional
  // update. A second writer matches no row and is told so.
  if (query.filters.some(([column]) => column === "setup_released_at") && site.setup_released_at !== null) {
    return [];
  }
  Object.assign(site, query.values);
  return [{ ...site }];
}

// ── The modules, after the fixtures above are in place ──────────────────

const { CAPS, PRICE_BOOK, TIMING, VETO, WEEK_PLAN } = await import("../../src/lib/config/constants");
const { readCalendarFacts } = await import("../../src/app/(account)/app/calendar/store");
const { assembleMonth } = await import("../../src/app/(account)/app/calendar/month");
const { monthOf, dayKeyOf } = await import("../../src/app/(account)/app/calendar/dates");
const { CalendarView } = await import("../../src/app/(account)/app/calendar/CalendarView");
const { supabaseBillingStore } = await import("../../src/lib/account/billing");
const { payingStore } = await import("../account/billing/memory-store");
const { POST: setupRoute } = await import("../../src/app/api/setup/route");
const { addAuthUser, fakeIdentityAuth, newFakeAuth, signedInCookie } = await import(
  "../account/identity/fake-auth"
);
const { weeklyRefresh } = await import("../../src/jobs/weekly-refresh");
type Outcome = import("../../src/jobs/types").Outcome;
const { activeSites } = await import("../../src/jobs/engine");
const { passProgressFor } = await import("../../src/lib/scan/deep/progress");
const { lastPass } = await import("../../src/lib/scan/deep/pass-end");
const { isReleased, deadlineFrom } = await import("../../src/lib/scan/deep/release");
const { committedWeek, opportunityById, planFirstWeek, supplyDepth } = await import("../../src/lib/opportunities");
const [{ SetupForm }, { setupWords }] = await Promise.all([import("../../src/app/(account)/setup/SetupForm"), import("../../src/app/(account)/setup/words")]);
const { assembleSetup } = await import("../../src/app/(account)/setup/_setup/facts");
const { FIXTURE_SETUP_FACTS } = await import("../app/setup/facts");

/** The three decisions, as the one submit carries them. */
const THE_THREE_DECISIONS = {
  domain: DOMAIN,
  category: "project management software for agencies",
  competitors: [...RIVALS],
  destination: { kind: "hosted" as const, label: "content" },
};

let realSetTimeout: typeof setTimeout;

beforeEach(() => {
  db.reset();
  db.answer = answerQuery;
  db.singles.set("scans", { id: "scan-journey-04" });
  scanRows.length = 0;
  storedAs = {};
  steps.length = 0;
  for (const key of Object.keys(rpcAnswers)) delete rpcAnswers[key];
  rpcAnswers.apply_setup_choice = "destination-journey-04";

  jobEvents.length = 0;
  zoneWhenSent.length = 0;
  modelCalls.length = 0;
  vendorRequests.length = 0;
  site = freshSite();
  // The one site, for the reads that ask for a single row — §9's own
  // publishing settings among them (#175).
  db.singles.set("sites", site as unknown as Record<string, unknown>);
  resolving.clear();
  resolving.add(DOMAIN);

  opportunities = newOpportunityState({
    now: new Date("2026-09-06T12:00:00.000Z"),
    // The site's profile, as the scan that just ran derived it. §7's
    // ranking takes its intent term from it and ranks nothing without one
    // — an order derived from a classification we could not make is
    // exactly what `rankOpen` refuses to produce.
    profile: PROFILE_ANSWER,
  });
  setOpportunityStore(opportunityMemoryStore(opportunities));
  setBillingStore(payingStore(() => true, supabaseBillingStore()));

  // Step 2's own outcome, as a value: the founder followed their sign-in
  // link and Supabase's `verifyOtp` set this (#468). Verified by identity
  // through `getUser()` — the journey asserts the submit is *theirs*, which
  // is what #133 wired and what a stand-in user id could never have shown.
  cookieJar.clear();
  const auth = newFakeAuth();
  addAuthUser(auth, { id: USER_ID, email: ACCOUNT_ROW.email });
  setIdentityAuth(fakeIdentityAuth(auth));
  const [name, value] = signedInCookie(auth, USER_ID).split("=") as [string, string];
  cookieJar.set(name, value);

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown[]) : [];
      vendorRequests.push({ url, task: (body[0] ?? {}) as Record<string, unknown> });
      return { ok: true, status: 200, statusText: "OK", json: async () => vendorAnswer(url) };
    })
  );

  // The standard queue's ten-second poll, collapsed. See the header.
  realSetTimeout = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", ((fn: () => void) => {
    fn();
    return 0;
  }) as unknown as typeof setTimeout);
});

afterEach(() => {
  setIdentityAuth(null);
  vi.stubGlobal("setTimeout", realSetTimeout);
  vi.unstubAllGlobals();
  setOpportunityStore(null);
  setBillingStore(null);
});

// ── The journey, in the steps a founder takes ───────────────────────────

/** Step 3 — the one submit. */
async function submitTheThree(
  over: Partial<typeof THE_THREE_DECISIONS> | Record<string, unknown> = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = { ...THE_THREE_DECISIONS, ...over };
  // Leaving Check already wrote the market and the rivals; the finish writes neither.
  Object.assign(site, { category: body.category, competitors: body.competitors });
  const response = await setupRoute(
    new Request("https://app.example.com/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    undefined
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/** Steps 4–8 — the first-pass event the submit queued, run by the weekly job's own per-site handler. */
async function runTheQueuedPass(): Promise<Outcome> {
  const queued = jobEvents.find((event) => event.name === "weekly/refresh/subject");
  if (queued === undefined) throw new Error("no first pass was queued");
  return weeklyRefresh.perSubject!({
    data: queued.payload,
    now: new Date(),
    // The job platform's steps: each answer is handed back as plain data, never the object the step returned.
    step: async (name, body) => {
      steps.push(name);
      return JSON.parse(JSON.stringify((await body()) ?? null));
    },
  });
}

/** The steps the onboarding pass ran, in order. */
const steps: string[] = [];

/** The `fetches` rows the pass wrote — the ledger, as the product would
 *  have stored it. */
function ledger(): { source: string; costCents: number }[] {
  return db.queries
    .filter((q) => q.table === "fetches" && q.verb === "insert" && q.values?.activity !== "weekly")
    .map((q) => ({ source: String(q.values?.source), costCents: Number(q.values?.cost_cents) }));
}

/** The month the calendar opens on, and the facts behind it. */
async function readTheCalendar(now = new Date("2026-09-06T12:00:00.000Z")) {
  const month = monthOf(dayKeyOf(now, TIME_ZONE));
  const facts = await readCalendarFacts({ site: { siteId: SITE_ID, timeZone: TIME_ZONE }, month, now });
  return { month, facts, model: assembleMonth(facts, month) };
}

/** A whole onboarding: the three decisions, and the pass they start. */
async function untilTheFounderIsReleased(): Promise<void> {
  const submitted = await submitTheThree();
  expect(submitted.status).toBe(200);
  await runTheQueuedPass();
}

const JOURNEY_TIMEOUT_MS = 60_000;

describe("three decisions → deep pass → the first page already on the calendar (JN-002 steps 3–9)", () => {
  it("step 3 — the three steps (docs/SPEC.md §5 Three saved steps) each ask their own, and the finish carries those and nothing else", async () => {
    const model = assembleSetup({ ...FIXTURE_SETUP_FACTS, cnameTarget: "content.example.com" });
    // SPEC §5 (2026-09-20): which step is on screen is the URL's, so each
    // render names the step it is asking about, through `nuqs`'s own
    // testing adapter.
    const onStep = (step: string): string =>
      renderToStaticMarkup(
        createElement(
          withNuqsTestingAdapter({ searchParams: { step } }),
          null,
          createElement(SetupForm, { model, words: setupWords() })
        )
      );

    // Each step's own, and only that step's.
    expect(onStep("site")).toContain("setup.address.label");
    expect(onStep("site")).not.toContain("setup.competitors.title");
    expect(onStep("check")).toContain("setup.competitors.title");
    const publishing = onStep("publishing");
    expect(publishing).toContain("setup.connect.check");
    // Nothing that tunes the engine is on any of them: no cadence, no cap,
    // no question count, no model choice (REQ-025 c1).
    for (const step of ["site", "check", "publishing"]) {
      const html = onStep(step).toLowerCase();
      for (const forbidden of ["cadence", "cap", "model", "questions per"]) {
        expect(html, `${step}/${forbidden}`).not.toContain(`setup.${forbidden}`);
      }
    }

    // And a field absent from `SetupSubmission` cannot be sent: the
    // adapter parses to the closed shape and drops what is not in it.
    const withExtra = await submitTheThree({ veto_hours: 0 } as Record<string, unknown>);
    expect(withExtra.status).toBe(200);
    expect(jobEvents.filter((e) => e.name === "weekly/refresh/subject")).toHaveLength(1);
  });

  it("step 3 — a free scan that named no market still opens setup on its address, the market card asking", async () => {
    const [{ readReportFor }, { FIXTURE_REPORT }] = await Promise.all([import("../../src/app/(account)/setup/_setup/provider"), import("../../src/app/(public)/scan/[domain]/_fixture/states")]);
    scanRows.push({ domain: DOMAIN, is_current: true, report: { ...FIXTURE_REPORT, domain: DOMAIN, market: { kind: "unmeasured", reason: "not_attempted", at: "2026-11-13T15:47:00.000Z" } } });
    const { state } = assembleSetup({ ...FIXTURE_SETUP_FACTS, concluded: null, saved: null, measured: { domain: DOMAIN, report: await readReportFor(DOMAIN) } });
    expect([state.address.state, state.siteDomain, state.market.state]).toEqual(["measured", DOMAIN, "empty"]);
  });

  it("step 3 — Check changes one field in each section, and each lands on the row its old step wrote", async () => {
    site.timezone = null;
    const response = await setupRoute(
      new Request("https://app.example.com/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          step: "check",
          // Your market and competitors: the market and one rival changed.
          category: "client portals for agencies",
          competitors: ["asana.com", "basecamp.com"],
          // Your business: one item added, *What you do* reworded.
          lists: { products: ["retainer billing"] },
          job: "We run agencies' projects",
          // Five things only you know: one answered.
          answers: { buyers: "Agencies, because they bill by the hour." },
          // Your voice: the founder's own words.
          voiceText: "Blunt and short.",
          timezone: "Europe/Lisbon",
        }),
      }),
      undefined
    );
    expect(response.status).toBe(200);

    expect(site.category).toBe("client portals for agencies");
    expect(site.competitors).toEqual(["asana.com", "basecamp.com"]);
    const row = site as unknown as Record<string, unknown>;
    expect(row.voice_text).toBe("Blunt and short.");
    expect(site.timezone).toBe("Europe/Lisbon");
    const edits = db.queries.filter((q) => q.table === "site_profile_edits" && q.verb === "upsert").at(-1)?.values as
      | { added: Record<string, string[]>; job: string; answers: Record<string, string> }
      | undefined;
    expect(edits?.added.products).toContain("retainer billing");
    expect(edits?.job).toBe("We run agencies' projects");
    expect(edits?.answers.buyers).toBe("Agencies, because they bill by the hour.");
    // Check confirms the rivals, so it starts the pass, and the founder resumes on Connect.
    expect(jobEvents.filter((event) => event.name === "weekly/refresh/subject")).toHaveLength(1);
    expect(row.setup_step).toBe("publishing");
  });

  it("step 3 — a changed address saved on Site clears the old site's corrections, answers and voice", async () => {
    Object.assign(site, { voice_text: "Blunt and short.", voice_edited_at: "2026-09-06T12:00:00.000Z" });
    resolving.add("acme-corrected.com");
    const save = (domain: string) => setupRoute(new Request("https://app.example.com/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ step: "site", domain }) }), undefined);
    expect((await save(DOMAIN)).status).toBe(200);
    expect(db.queries.filter((q) => q.table === "site_profile_edits" && q.verb === "upsert")).toEqual([]);
    expect((await save("acme-corrected.com")).status).toBe(200);
    const cleared = db.queries.filter((q) => q.table === "site_profile_edits" && q.verb === "upsert").map((q) => [Object.values(q.values?.added as object).flat(), q.values?.job, q.values?.answers]);
    expect(cleared).toEqual([[[], null, {}]]);
    expect([site.domain, (site as unknown as Record<string, unknown>).voice_text]).toEqual(["acme-corrected.com", null]);
  });

  it("step 3 — the finish writes the mode-and-destination transaction and the stamp, and queues the pass", async () => {
    const submitted = await submitTheThree();
    expect(submitted).toEqual({ status: 200, body: { ok: true, siteId: SITE_ID } });
    expect(site.domain).toBe(DOMAIN);

    // `applySetupChoice`: one transaction, both writes or neither.
    const applied = db.rpcCalls.filter((call) => call.fn === "apply_setup_choice");
    expect(applied).toHaveLength(1);
    expect(applied[0]?.args).toEqual({
      p_site_id: SITE_ID,
      p_kind: "hosted",
      // SPEC §5 (2026-09-12): the host the founder chose commits in the
      // same transaction as the destination — `content` is
      // the default label they were shown, over the domain they gave.
      p_hostname: `content.${DOMAIN}`,
    });

    // The stamp is written last, and it is what the gate, the reminders
    // and the release deadline all read.
    expect(site.setup_completed_at).not.toBeNull();

    // The pass is queued as the site's first weekly pass, keyed on the site.
    expect(jobEvents).toEqual([
      { name: "weekly/refresh/subject", payload: { siteId: SITE_ID, domain: DOMAIN, first: true, key: `first:${SITE_ID}:${DOMAIN}` } },
    ]);

    // A second submit starts no second pass (REQ-025 c4).
    const again = await submitTheThree();
    expect(again).toEqual({ status: 422, body: { ok: false, refused: "already_complete" } });
    expect(jobEvents.filter((event) => event.name === "weekly/refresh/subject")).toHaveLength(1);
  });

  // ── Issue #783: the zone rides the submit ───────────────────────────
  //
  // `kickOffFirstDraft` selects the site through the evening tick's own
  // list, which skips a site with no zone. The fallback is only stored once
  // an account screen renders, so a founder who submitted before it
  // answered got no first page. The submit carries the browser's zone now.
  it("step 3 — a site with no zone takes the browser's when Check is left, before the pass is queued, and the first-draft selection picks it", async () => {
    site.timezone = null;
    db.rows.set("destinations", [{ site_id: SITE_ID }]);
    // Without it, the selection the kickoff makes skips this site.
    expect((await activeSites()).sites).toEqual([]);

    const check = { step: "check", category: THE_THREE_DECISIONS.category, competitors: [...RIVALS], voiceText: "", timezone: "Europe/Lisbon" };
    const saved = await setupRoute(
      new Request("https://app.example.com/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(check) }),
      undefined
    );
    expect(saved.status).toBe(200);
    const submitted = await submitTheThree();
    expect(submitted).toEqual({ status: 200, body: { ok: true, siteId: SITE_ID } });

    expect(site.timezone).toBe("Europe/Lisbon");
    expect(jobEvents.map((event) => event.name)).toContain("draft/generate/subject");
    expect(new Set(zoneWhenSent)).toEqual(new Set(["Europe/Lisbon"]));
    expect((await activeSites()).sites).toEqual([{ siteId: SITE_ID, timeZone: "Europe/Lisbon", publishTime: "09:00", vetoHours: 24 }]);
  });

  it("step 3 — the refusals §4.3 names, in the order the facts become knowable", async () => {
    // Access first: a founder without it is told that, not that their
    // domain is wrong.
    setBillingStore(payingStore(() => false, supabaseBillingStore()));
    expect((await submitTheThree({ domain: "not a domain" })).body).toEqual({
      ok: false,
      refused: "no_active_access",
    });
    expect(site.setup_completed_at).toBeNull();
    setBillingStore(payingStore(() => true, supabaseBillingStore()));

    // Then the payload, then DNS.
    expect((await submitTheThree({ category: "  " })).body).toEqual({
      ok: false,
      refused: "market_missing",
    });
    expect((await submitTheThree({ domain: "nowhere.example.net" })).body).toEqual({
      ok: false,
      refused: "invalid_domain",
    });
    // A body that is not the closed shape at all never reaches the engine.
    const malformed = await setupRoute(
      new Request("https://app.example.com/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ domain: DOMAIN }),
      }),
      undefined
    );
    expect(malformed.status).toBe(400);
    expect(jobEvents).toEqual([]);
  });

  it(
    "steps 4–8 — the deep pass runs the six stages, spends inside CAP_DEEP, and every cent of it is ledgered",
    async () => {
      await untilTheFounderIsReleased();

      // One onboarding pass, in the one row it claimed, and every cent
      // ledgered against that row.
      expect(scanRows.filter((row) => row.tier === "deep" && row.site_id === SITE_ID)).toHaveLength(1);
      expect(scanRows[0]!.status).not.toBe("running");
      const keyedTo = new Set(
        db.queries.filter((q) => q.table === "fetches" && q.verb === "insert").map((q) => q.values?.scan_id)
      );
      expect([...keyedTo]).toEqual([scanRows[0]!.id]);

      const rows = ledger();
      const spent = rows.reduce((total, row) => total + row.costCents, 0);
      expect(spent).toBeGreaterThan(0);
      expect(spent).toBeLessThanOrEqual(CAPS.DEEP_C);

      // §6.2's paid battery, which the free path never buys: both engines,
      // beside the twelve SERPs.
      const sources = new Set(rows.map((row) => row.source));
      expect(sources).toContain("dataforseo_labs/google/keyword_suggestions");
      expect(sources).toContain("serp/google/organic");
      expect(sources).toContain("ai_optimization/chat_gpt/llm_scraper");
      expect(sources).toContain("serp/google/ai_mode");
      // §6.6's rival sizing, which the free path's never-list forbids: the
      // customer's own ranked read at the paid row count, and one per
      // rival at the rival row count.
      const ranked = rows.filter((row) => row.source === "dataforseo_labs/google/ranked_keywords");
      expect(ranked.some((row) => row.costCents === PRICE_BOOK.RANKED_PAID_COST_C)).toBe(true);
      expect(ranked.filter((row) => row.costCents === PRICE_BOOK.RANKED_RIVAL_COST_C).length)
        .toBeGreaterThan(0);
      // Never the free path's own 50-row read: this pass buys 300.
      expect(ranked.some((row) => row.costCents === PRICE_BOOK.RANKED_FREE_COST_C)).toBe(false);

      // One SERP per question the market yielded, on the normal queue: the
      // high-priority one hides each result's address. Each loads its
      // AI Overview's sources (issue 1357): without that an overview Google
      // loads after the page reads as an answer that names nobody.
      const serps = vendorRequests.filter((r) => r.url.includes("/serp/google/organic/task_post") && r.task.load_async_ai_overview !== false);
      expect(serps.length).toBeGreaterThan(0);
      expect(vendorRequests.some((r) => r.url.includes("/serp/google/organic/live"))).toBe(false);
      for (const request of serps) {
        expect(request.task.priority).toBeUndefined();
        expect(request.task.load_async_ai_overview).toBe(true);
      }

      // The battery runs beside every one of them, both engines, so the
      // three records stay the same length as each other.
      expect(rows.filter((row) => row.source === "serp/google/organic")).toHaveLength(serps.length);
      expect(rows.filter((row) => row.source === "ai_optimization/chat_gpt/llm_scraper")).toHaveLength(
        serps.length
      );
      expect(rows.filter((row) => row.source === "serp/google/ai_mode")).toHaveLength(serps.length);

      // The queue was used for the Google reads and for the one endpoint
      // that has no live surface, and for nothing else.
      const queued = vendorRequests.filter((r) => r.url.includes("/task_post") && r.task.load_async_ai_overview !== false);
      expect(queued).toHaveLength(serps.length * 2);
      for (const request of queued) expect(request.url).toMatch(/llm_scraper|serp\/google\/organic/);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "step 8 — the pass's own measurements become supply, and Haiku only labelled them",
    async () => {
      await untilTheFounderIsReleased();

      expect(opportunities.rows.length).toBeGreaterThan(0);
      for (const row of opportunities.rows) {
        expect(row.site_id).toBe(SITE_ID);
        expect(row.status).toBe("open");
        // Every target came out of a search this pass measured.
        expect(row.target_query === null || typeof row.target_query === "string").toBe(true);
      }

      // §7's first sentence: no model decides what an opportunity is. Every
      // typing call was shown the type the evidence already derived and
      // answered with that same type.
      const typing = modelCalls.filter((call) => call.includes("Label an already-derived"));
      expect(typing.length).toBeGreaterThan(0);
      for (const call of typing) {
        const asked = JSON.parse(call) as { derivedType: string; allowedTypes: string[] };
        expect(asked.allowedTypes).toContain(asked.derivedType);
      }

      // Issue 798: the derivation is a step of its own, after the pass's,
      // and the typing it paid for is ledgered against the pass's row, which
      // is what the database sums into the row's cost.
      expect(steps.filter((name) => !name.startsWith("first-week-"))).toEqual(["deep-pass", "address-moved", "knowledge-base", "opportunities", "voice", "address-moved-before-draft", "first-draft", "onboarding-mail", "re-measure"]);
      const typed = db.queries.filter((q) => q.table === "fetches" && q.verb === "insert" && q.values?.source === "opportunity-typing");
      expect(typed.reduce((total, q) => total + Number(q.values?.cost_cents), 0)).toBeGreaterThan(0);
      expect(new Set(typed.map((q) => q.values?.scan_id))).toEqual(new Set([scanRows[0]!.id]));
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "steps 4–9 — a second send of the first pass claims no second row, spends nothing, and leaves the stage it wrote",
    async () => {
      await untilTheFounderIsReleased();
      const spent = ledger().length, times = (site as unknown as Record<string, unknown>).setup_stage_times;
      expect(Object.keys(times as object).length).toBeGreaterThan(0);
      steps.length = 0;
      expect(await runTheQueuedPass()).toEqual({ outcome: "ran", subjectId: SITE_ID });
      expect([steps, scanRows.filter((row) => row.tier === "deep").length, ledger().length]).toEqual([["deep-pass"], 1, spent]);
      expect((site as unknown as Record<string, unknown>).setup_stage_times).toBe(times);
    },
    JOURNEY_TIMEOUT_MS
  );

  it("steps 4–9 — the old address's pass stops once the address is corrected, and the corrected one is measured once more", async () => {
    await untilTheFounderIsReleased();
    const spent = ledger().length;
    site.domain = "acme-corrected.com";
    steps.length = 0;
    await runTheQueuedPass();
    expect([steps, ledger().length]).toEqual([["deep-pass"], spent]);
    jobEvents.length = 0;
    await (await import("@/jobs/weekly-refresh")).sendFirstPass({ siteId: SITE_ID, domain: site.domain });
    await runTheQueuedPass();
    expect(jobEvents.filter((e) => e.payload.again === true).map((e) => e.payload.domain)).toEqual(["acme-corrected.com"]);
  }, JOURNEY_TIMEOUT_MS);

  it("steps 4–9 — a first pass that ends failed queues exactly one re-measure, and a second delivery queues none", async () => {
    storedAs = { status: "failed" };
    await untilTheFounderIsReleased();
    await runTheQueuedPass();
    expect(jobEvents.filter((e) => e.payload.again === true).map((e) => [e.name, e.payload.first])).toEqual([["weekly/refresh/subject", true]]);
  }, JOURNEY_TIMEOUT_MS);

  it(
    "step 9 — the latch releases the founder once, and the waiting screen lets go",
    async () => {
      const submitted = await submitTheThree();
      expect(submitted.status).toBe(200);

      // Before the pass ends: still running, a named step, no time of any
      // kind, and a deadline that is a fact about their own submit.
      const midFlight = await passProgressFor(SITE_ID);
      expect(midFlight.running).toBe(true);
      expect(Object.keys(midFlight)).toEqual(["running", "stage", "enteredAt"]);
      const before = await isReleased(SITE_ID, new Date(PAID_AT.getTime() + 60_000));
      expect(before.released).toBe(false);

      expect(await runTheQueuedPass()).toEqual({ outcome: "ran", subjectId: SITE_ID });

      // The latch, written from the pass's own end state, once.
      expect(site.setup_released_at).not.toBeNull();
      expect(site.setup_released_reason).toBe("completed");
      // And no step is under way any more.
      expect(site.setup_stage).toBeNull();

      const after = await passProgressFor(SITE_ID);
      expect(after).toEqual({ running: false, degraded: false });
      expect(await lastPass(SITE_ID)).toEqual({ kind: "ended", end: { outcome: "done", reason: "complete", at: scanRows[0]!.finished_at } });

      // The deadline cannot un-say it: a read long after the window finds
      // the reason the first writer left.
      const submittedAt = new Date(site.setup_completed_at as string);
      const deadline = deadlineFrom(submittedAt);
      // The deadline is a fact about their own submit, arithmetic over one
      // pin and nothing else.
      expect(deadline.getTime() - submittedAt.getTime()).toBe(TIMING.deepReleaseMin * 60_000);
      const later = await isReleased(SITE_ID, new Date(deadline.getTime() + 60_000));
      expect(later).toMatchObject({ released: true, reason: "completed" });
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "step 9 — and /app opens on a calendar whose first fillable date already carries the first page",
    async () => {
      await untilTheFounderIsReleased();

      // Setup's pass ends with the first week committed from the one ranked
      // list, before any evening has run, and Plan never ranks (SPEC §7, E5).
      // It runs up to the first Monday's weekly pass (a Monday 7 days, a Sunday 1), never padded past the supply the pass found.
      const depth = await supplyDepth(SITE_ID);
      expect(depth.unused).toBe(Math.min(opportunities.rows.length, (await import("@/lib/config/constants")).PLAN_DEPTH));
      const week = await committedWeek(SITE_ID);
      expect(week.days.length).toBeGreaterThan(0);
      const firstDate = week.days[0]!.date;
      expect(week.days).toHaveLength(Math.min((8 - new Date(`${firstDate}T00:00:00Z`).getUTCDay()) % 7 || WEEK_PLAN.days, depth.unused));
      const head = await opportunityById(week.days[0]!.opportunity.id);
      expect(head).not.toBeNull();

      // Never twice: the setup commit is not replaced by a second one.
      const committed = opportunities.rows.map((row) => [row.id, row.plan_place, row.planned_for]);
      expect(await planFirstWeek(SITE_ID)).toEqual([]);
      expect(opportunities.rows.map((row) => [row.id, row.plan_place, row.planned_for])).toEqual(committed);

      const { month, facts, model } = await readTheCalendar(new Date(`${firstDate}T16:00:00.000Z`));
      expect(facts.drafts.length).toBeGreaterThan(0);

      // The head of §7's one ranked list is the page on the first fillable
      // date — one list, one order, no second ranking. It is planned and
      // not yet written: §8 turns it into a draft on the morning it is
      // due, so a planned date carries a page and no draft id.
      const first = facts.drafts[0];
      expect(first?.state).toBe("planned");
      expect(first?.draftId).toBeNull();
      expect(first?.scheduledFor.startsWith(month)).toBe(true);
      // The page on that date is the head's own target, and the founder
      // is told which search it is for and who holds the answer today.
      expect(first?.title.toLowerCase()).toBe(head?.targetQuery?.toLowerCase());
      expect(first?.why.search).toBe(head?.targetQuery);
      expect(first?.why.bestRival?.domain).toBeTruthy();
      // The calendar states supply from the count it read, never a 0 it
      // guessed (ADR-061).
      expect(facts.unusedSupply === 0).toBe(depth.unused === 0);
      // Never padded: no more dates are accounted for than there is supply.
      expect(facts.drafts.length).toBeLessThanOrEqual(depth.unused);

      // And the screen renders that date, accounted for.
      // The screen holds the open day in the address (`nuqs`, issue 930),
      // and in the product the adapter is in the root layout. A journey
      // renders the view on its own, so it brings the same testing adapter
      // the calendar suites use — the adapter is stood in, never the
      // screen.
      const [{ shown, withNuqs }, { calendarWords }] = await Promise.all([import("../app/calendar/nuqs-adapter"), import("@/app/(account)/app/calendar/words")]);
      const html = renderToStaticMarkup(withNuqs(createElement(CalendarView, { ...shown(model), words: calendarWords() })));
      expect(html).toContain(first?.scheduledFor.slice(-2));
      expect(html).toContain("calendar.stage.planned");
    },
    JOURNEY_TIMEOUT_MS
  );
});
