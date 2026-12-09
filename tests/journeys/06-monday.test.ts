// tests/journeys/06-monday.test.ts — BUILD §3, §11, §12
//
// Journey: the customer's own Monday comes round → the week is measured
// once → every published page gets the week's verdict → the digest says
// what moved and omits what was not measured → the screens read the same
// week (JN-005).
//
// End to end, at the seams and no further in. Everything the product owns
// is real: the site-local week and its four selection predicates, the
// claim that makes a measurement once, `runWeekly` over `runScan` at
// `tier: 'weekly'` with the real cost seam and its ledger, §7's weekly
// top-up, the account of the week, §9's weekly verdicts, the digest read,
// §12's block list and its omission rule, and the week strip the overview
// draws. Three things outside the process are doubled, each at the last
// line of our own code:
//
//   · DataForSEO → the global `fetch` the vendor transport issues
//   · Anthropic  → the SDK client `llm()` constructs
//   · Postgres   → a PostgREST-shaped double, plus §7's and §9's own
//                  declared stores
//
// The copy registry is real, since the digest's own sentences are asserted. Billing answers "everyone"; who pays is asserted in
// `tests/scan/weekly/schema.test.ts`. The digest is sent by `sendWeeklyDigest`, once per week. The overview's week strip is a pure
// function of the zone and today. Every SERP is queued on the standard queue, so `setTimeout` is stubbed to fire at once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { envelope } from "./harness";
import { fakeDb, type DbQuery } from "../scan/run/harness";
import type { FetchOutcome } from "../../src/lib/egress/types";

const db = fakeDb();

/** What each stored procedure answers. */
const rpcAnswers: Record<string, unknown> = {};

/** `sites` and `scans` are read here through two chain members the shared
 *  pipeline double does not carry — `.not('timezone','is',null)` and
 *  `.delete()` — so this journey builds those two tables' own builder and
 *  hands every other table to the double the §6.3 suites share. Rows are
 *  the journey's own little tables (`answerQuery` below), which is what
 *  lets the claim, the release and the week key be asserted as the writes
 *  they are. */
function ownBuilder(table: string) {
  const query: DbQuery = { table, verb: "select", filters: [] };
  db.queries.push(query);
  const self = {
    select: () => self,
    insert(values: Record<string, unknown>) {
      query.verb = "insert";
      query.values = values;
      return self;
    },
    update(values: Record<string, unknown>) {
      query.verb = "update";
      query.values = values;
      return self;
    },
    delete() {
      query.verb = "update";
      query.values = { __deleted: true };
      return self;
    },
    eq(column: string, value: unknown) {
      query.filters.push([column, value]);
      return self;
    },
    in(column: string, values: readonly unknown[]) {
      query.filters.push([column, values]);
      return self;
    },
    is: () => self,
    not: () => self,
    gt: () => self,
    gte: () => self,
    lte: () => self,
    order: () => self,
    limit: () => self,
    single() {
      const answered = answerQuery(query);
      if (answered === UNIQUE_VIOLATION) return Promise.resolve(VIOLATION_RESULT);
      return Promise.resolve({ data: (answered ?? [])[0] ?? null, error: null });
    },
    then(resolve: (value: unknown) => unknown) {
      const answered = answerQuery(query);
      return Promise.resolve(
        answered === UNIQUE_VIOLATION ? VIOLATION_RESULT : { data: answered ?? [], error: null }
      ).then(resolve);
    },
  };
  return self;
}

const VIOLATION_RESULT = {
  data: null,
  error: { message: "duplicate key value violates unique constraint", code: "23505" },
};

const OWN_TABLES = new Set(["sites", "scans"]);

const from = (table: string): unknown =>
  OWN_TABLES.has(table) ? ownBuilder(table) : (db.client as { from(t: string): unknown }).from(table);

const client = {
  from,
  rpc: (fn: string, args: unknown) => {
    const called = args as Record<string, unknown>;
    db.rpcCalls.push({ fn, args: called });
    // As the function does: the claimed row takes the pass's status.
    if (fn === "store_current_report") {
      const row = scans.find((scan) => scan.id === called.p_scan_id);
      if (row !== undefined) row.status = String(called.p_status);
      statusWrites.push(String(called.p_status));
    }
    return Promise.resolve({ data: rpcAnswers[fn] ?? null, error: null });
  },
};

vi.mock("@/lib/db", () => ({ dbAdmin: () => client, db: () => client }));

// ── The customer's own server ───────────────────────────────────────────

const DOMAIN = "acme.com";
const READ_AT = new Date("2026-08-31T09:00:00.000Z");

const HOME_HTML = `<!doctype html><html><head><title>Acme</title></head><body>
  <h1>Project management software for agencies</h1>
  <h2>What is agency project management?</h2>
  <p>Agencies run many client projects at once. Teams that plan capacity a
     week ahead ship 20% more on time, on our 2026 benchmark of 900 studios.</p>
</body></html>`;

vi.mock("@/lib/egress/safe-fetch", () => ({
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
  "best project management software for agencies",
  "asana alternatives for agencies",
  "client work management tools",
  "creative agency project management",
  "studio resource planning software",
  "agency capacity planning tool",
  "project management for design agencies",
  "agency time tracking software",
  "client project tracker",
  "agency workflow software",
  "best tool for agency retainers",
  "agency profitability software",
  "project management software for marketing agencies",
  "agency operations platform",
  "resource management for agencies",
  "agency project tracker software",
];

const RIVALS = ["asana.com", "monday.com", "clickup.com"] as const;

const vendorRequests: { url: string; task: Record<string, unknown> }[] = [];

/** The site's own ranked rows the doubled `ranked_keywords` answers with
 *  for its own domain (#795). Empty unless a test sets them. */
let ownRankedItems: Record<string, unknown>[] = [];

function vendorAnswer(url: string, task: Record<string, unknown> = {}): unknown {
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
    if (task.target === DOMAIN && ownRankedItems.length > 0) {
      return envelope({ total_count: ownRankedItems.length, items: ownRankedItems });
    }
    return envelope({ items: [] });
  }
  return envelope({
    items: [
      { type: "organic", rank_group: 1, domain: RIVALS[0], url: `https://${RIVALS[0]}/`, title: "Asana" },
      { type: "organic", rank_group: 2, domain: RIVALS[1], url: `https://${RIVALS[1]}/`, title: "Monday" },
      { type: "organic", rank_group: 3, domain: DOMAIN, url: `https://${DOMAIN}/a`, title: "Acme" },
    ],
  });
}

// ── The rows this journey keeps ─────────────────────────────────────────

const SITE_ID = "site-journey-06";
const USER_ID = "user-journey-06";
const EMAIL = "founder@acme.example";
const ZONE = "America/New_York";
/** A zone on the other side of the date line, so one instant falls in two
 *  different customer-weeks — ADR-060's whole point. */
const FAR_ZONE = "Pacific/Auckland";

interface SiteRow {
  id: string;
  domain: string;
  timezone: string | null;
  /** The account that owns the site — read by #181's digest to find the
   *  address to write to. */
  user_id?: string;
  /** The market the passes concluded for the site (#1185), which the
   *  week's tracked buyer prompts are built from (D19, issue 1162). */
  market?: unknown;
  tracked_prompts?: unknown;
}

/** A concluded market with three rivals: enough for the full set of 25. */
const SITE_MARKET = {
  current: {
    category: "bathroom renovation services",
    synonyms: ["bathroom remodeling", "bathroom fitting", "bathroom refurbishment"],
    buyer: "Homeowners who want a new bathroom",
    job: "Get their bathroom renovated on a fixed price",
    rivals: RIVALS.slice(0, 3).map((domain) => ({ domain, name: domain.split(".")[0], basis: "ranks", reason: "" })),
  },
};

interface ScanRow {
  id: string;
  site_id: string;
  tier: string;
  week_start: string | null;
  status: string;
  report: unknown;
  /** #181's stamp: when the digest for this site-week was accepted by the
   *  send seam. Null until it was — including for a send the seam refused,
   *  which is what leaves the week open for the next tick. */
  digest_sent_at?: string | null;
}

/** The one error this journey's little tables can raise, and the only one
 *  the claim distinguishes. */
const UNIQUE_VIOLATION = Symbol("23505");

let sites: SiteRow[] = [];
let scans: ScanRow[] = [];
/** Every status written to a scan row, in order: claims, stores and updates. */
let statusWrites: string[] = [];


/** The two tables this journey's own reads and writes go through. */
function answerQuery(query: DbQuery): unknown[] | typeof UNIQUE_VIOLATION | null {
  if (query.table === "sites") {
    const filters = new Map(query.filters);
    // `sitesWithAZone` asks for the ones that have stated a zone; the
    // predicate is `not('timezone','is',null)`, which the builder above
    // records as no filter, so it is applied here.
    return sites
      .filter((site) => site.timezone !== null)
      .filter((site) => !filters.has("id") || filters.get("id") === site.id);
  }
  if (query.table !== "scans") return null;
  if (query.verb !== "select" && query.values?.status !== undefined) statusWrites.push(String(query.values.status));

  if (query.verb === "insert") {
    const values = query.values ?? {};
    // `unique (site_id, week_start) where tier = 'weekly'` — the claim's
    // whole enforcement, mirrored, because a double without it would let
    // this journey demonstrate a second measurement Postgres refuses.
    const clash =
      values.tier === "weekly" &&
      scans.some(
        (scan) =>
          scan.tier === "weekly" &&
          scan.site_id === values.site_id &&
          scan.week_start === values.week_start
      );
    if (clash) return UNIQUE_VIOLATION;
    scans.push({
      id: String(values.id),
      site_id: String(values.site_id),
      tier: String(values.tier),
      week_start: (values.week_start as string | null) ?? null,
      digest_sent_at: (values.digest_sent_at as string | null) ?? null,
      status: String(values.status ?? "running"),
      report: null,
    });
    return [{ id: values.id }];
  }

  const matches = (scan: ScanRow): boolean =>
    query.filters.every(([column, value]) => {
      const held =
        column === "site_id"
          ? scan.site_id
          : column === "tier"
            ? scan.tier
            : column === "digest_sent_at"
              ? (scan.digest_sent_at ?? null)
              : column === "week_start"
                ? scan.week_start
              : column === "id"
                ? scan.id
              : column === "status"
                ? scan.status
                : undefined;
      if (held === undefined) return true;
      return Array.isArray(value) ? (value as unknown[]).includes(held) : held === value;
    });

  const hit = scans.filter(matches);
  // The release: a pass that produced no report leaves no week behind it.
  if (query.verb === "update" && query.values?.__deleted === true) {
    scans = scans.filter((scan) => !matches(scan));
    return hit;
  }
  if (query.verb === "update") {
    for (const scan of hit) Object.assign(scan, query.values);
    return hit;
  }
  return hit;
}

// ── The modules, after the fixtures above are in place ──────────────────

const { CAPS, TRACKED_PROMPTS } = await import("../../src/lib/config/constants");
const weekly = await import("../../src/lib/scan/weekly");
const { setBillingStore, supabaseBillingStore } = await import("../../src/lib/account/billing");
const { payingStore } = await import("../account/billing/memory-store");
const { setOpportunityStore } = await import("../../src/lib/opportunities");
const verdicts = await import("../../src/lib/opportunities/verdicts");
const { readStoredReport } = await import("../../src/lib/scan/report");
const { buildWeekly } = await import("../../src/lib/mail/templates/weekly");
const { chooseWholeMailLine } = await import("../../src/lib/mail/shell/compose");
const { sendEmail } = await import("../../src/lib/mail/send");
const { sendWeeklyDigest } = await import("../../src/lib/mail/weekly");
const { copy } = await import("../../src/lib/presentation/copy");
const { COPY, slotsOf } = await import("../../src/lib/presentation/copy/registry");
const { escapeHtml } = await import("../mail/escape");
const { readWeek: weekStrip, CALENDAR_HREF } = await import("../../src/app/(account)/app/_overview/week");
const { measured, unmeasured } = await import("../../src/lib/measure/measured");
const { __setVendorTransportForTesting } = await import("../../src/lib/mail/vendor/resend");

const opportunityDoubles = await import("../opportunities/memory-store");
const verdictDoubles = await import("../opportunities/verdicts/harness");

/** Monday 06:00 in New York, the site's own due hour; Monday evening in Auckland, so not due there. */
const MONDAY = new Date("2026-08-31T10:00:00.000Z");

/** Monday 00:30 in Auckland, still Sunday in New York: one instant, two customer-weeks. */
const ACROSS_THE_LINE = new Date("2026-08-30T12:30:00.000Z");

let opportunities: ReturnType<typeof opportunityDoubles.newMemoryState>;
let vendorSends: number;
let realSetTimeout: typeof setTimeout;

beforeEach(() => {
  db.reset();
  // Everything the pipeline reads outside this journey's own two tables:
  // no blocked domain, and every vendor call a cache miss.
  db.answer = (query) => (query.table === "domain_blocks" || query.table === "fetches" ? [] : null);
  for (const key of Object.keys(rpcAnswers)) delete rpcAnswers[key];
  modelCalls.length = 0;
  vendorRequests.length = 0;
  ownRankedItems = [];
  vendorSends = 0;

  sites = [{ id: SITE_ID, domain: DOMAIN, timezone: ZONE, user_id: USER_ID, market: SITE_MARKET, tracked_prompts: null }];
  // The address the digest is written to (#181). `users` is not one of
  // this journey's own tables, so it lives in the shared double beside
  // everything else the pass reads.
  db.rows.set("users", [{ id: USER_ID, email: EMAIL }]);
  scans = [];
  statusWrites = [];

  opportunities = opportunityDoubles.newMemoryState({ now: MONDAY, profile: PROFILE_ANSWER });
  setOpportunityStore(opportunityDoubles.memoryStore(opportunities));

  // Everyone pays: the flow under test is Monday's, not billing's.
  setBillingStore(payingStore(() => true, supabaseBillingStore()));

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown[]) : [];
      vendorRequests.push({ url, task: (body[0] ?? {}) as Record<string, unknown> });
      return { ok: true, status: 200, statusText: "OK", json: async () => vendorAnswer(url, (body[0] ?? {}) as Record<string, unknown>) };
    })
  );

  realSetTimeout = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", ((fn: () => void) => {
    fn();
    return 0;
  }) as unknown as typeof setTimeout);

  __setVendorTransportForTesting(async () => {
    vendorSends += 1;
    return { status: 200, headers: {}, body: JSON.stringify({ id: "resend-1" }) };
  });
});

afterEach(() => {
  vi.stubGlobal("setTimeout", realSetTimeout);
  vi.unstubAllGlobals();
  setOpportunityStore(null);
  setBillingStore(null);
  verdictDoubles.releaseStore();
  __setVendorTransportForTesting(null);
});

/** The `fetches` rows the pass wrote: the ledger, as the product would have stored it. */
function ledger(): { source: string; costCents: number }[] {
  return db.queries
    .filter((q) => q.table === "fetches" && q.verb === "insert")
    .map((q) => ({ source: String(q.values?.source), costCents: Number(q.values?.cost_cents) }));
}

/** The whole measurement, as the hourly tick starts it. */
async function measureTheWeek(now = MONDAY) {
  const due = await weekly.dueSites(now);
  expect(due.map((site) => site.siteId)).toEqual([SITE_ID]);
  const site = due[0]!;
  return weekly.runWeekly({ siteId: site.siteId, domain: site.domain, zone: site.zone, now });
}

/** §12's four weekly sections, and the lines that speak them; none is owed any more. */
const DIGEST_KEYS = [
  "mail.weekly.week.subject",
  "mail.weekly.standing",
  "mail.weekly.did.checked",
  "mail.weekly.next",
  "mail.weekly.next.none",
  "mail.weekly.next.item",
] as const;

const JOURNEY_TIMEOUT_MS = 60_000;

describe("Monday: the week is re-measured, judged, and told (JN-005)", () => {
  it("Monday is the customer's own, not the server's — and the gate is billing's to answer", async () => {
    const weekStart = weekly.weekStartFor({ at: MONDAY, zone: ZONE });
    expect(weekly.isWeeklyDue({ at: MONDAY, zone: ZONE })).toBe(true);
    expect(weekStart).toBe("2026-08-31");
    // The same instant, a different zone: a different local hour, so not
    // due — the tick is hourly and the gate is each site's own clock.
    expect(weekly.isWeeklyDue({ at: MONDAY, zone: FAR_ZONE })).toBe(false);
    // And one instant falls in two different customer-weeks. A weekly cron
    // on one UTC hour would file both under one of them (ADR-060).
    expect(weekly.weekStartFor({ at: ACROSS_THE_LINE, zone: ZONE })).not.toBe(
      weekly.weekStartFor({ at: ACROSS_THE_LINE, zone: FAR_ZONE })
    );

    // Who pays is billing's gate: nobody paying, nobody selected.
    setBillingStore(payingStore(() => false, supabaseBillingStore()));
    await expect(weekly.dueSites(MONDAY)).resolves.toEqual([]);
  });

  it(
    "the week is measured once, on the standard queue, inside CAP_WEEKLY",
    async () => {
      const outcome = await measureTheWeek();
      expect(outcome.ran).toBe(true);
      if (!outcome.ran) throw new Error("unreachable");
      expect(outcome.status === "done" || outcome.status === "degraded").toBe(true);

      // §6.4: live mode only where a human is waiting. Nobody is waiting on
      // Monday, so every SERP is bought on the standard queue.
      const serps = vendorRequests.filter((r) => r.url.includes("/serp/google/organic"));
      expect(serps.length).toBeGreaterThan(0);
      // Every one of them is queued and then polled — never asked live.
      expect(serps.some((r) => r.url.includes("/task_post"))).toBe(true);
      for (const request of serps) {
        expect(
          request.url.includes("/task_post") || request.url.includes("/task_get"),
          request.url
        ).toBe(true);
      }
      expect(vendorRequests.some((r) => r.url.includes("/live/advanced"))).toBe(false);

      const rows = ledger();
      const spent = rows.reduce((total, row) => total + row.costCents, 0);
      expect(spent).toBeGreaterThan(0);
      expect(spent).toBeLessThanOrEqual(CAPS.WEEK_C);
      // The paid battery, which the free path never buys.
      const sources = new Set(rows.map((row) => row.source));
      expect(sources).toContain("ai_optimization/chat_gpt/llm_scraper");
      expect(sources).toContain("serp/google/ai_mode");
      // The AI panel, each item asked once on both engines and none branded, every one under the cap.
      const asks = rows.filter((row) => row.source !== "serp/google/organic" && row.source.includes("/"));
      const panel = asks.filter((row) => row.source === "ai_optimization/chat_gpt/llm_scraper").length;
      expect(panel > 0 && panel <= TRACKED_PROMPTS.PANEL).toBe(true);
      expect(asks.filter((row) => row.source === "serp/google/ai_mode")).toHaveLength(panel);

      // Once, and the claim is what makes it so: the row carries the week,
      // and a second tick inside the same week is refused before any spend.
      const stamped = scans.filter((scan) => scan.tier === "weekly");
      expect(stamped).toHaveLength(1);
      expect(stamped[0]?.week_start).toBe("2026-08-31");
      const spentBefore = ledger().length;
      await expect(
        weekly.runWeekly({ siteId: SITE_ID, domain: DOMAIN, zone: ZONE, now: MONDAY })
      ).resolves.toEqual({ ran: false, because: "already_measured" });
      expect(ledger()).toHaveLength(spentBefore);

      // An early pass is next week's, measured on the real clock: claimed once, and that Monday is then not due.
      const early = { siteId: SITE_ID, domain: DOMAIN, zone: ZONE, now: new Date("2026-09-02T15:00:00.000Z"), early: true };
      await expect(weekly.runWeekly({ ...early, weekStart: "2026-09-14" })).resolves.toEqual({ ran: false, because: "not_next_week" });
      await expect(weekly.runWeekly({ ...early, weekStart: "2026-09-07" })).resolves.toMatchObject({ ran: true });
      const spentEarly = ledger().length;
      await expect(weekly.runWeekly({ ...early, weekStart: "2026-09-07" })).resolves.toEqual({ ran: false, because: "already_measured" });
      expect(ledger()).toHaveLength(spentEarly);
      expect(scans.filter((scan) => scan.tier === "weekly").map((scan) => scan.week_start)).toEqual(["2026-08-31", "2026-09-07"]);
      await expect(weekly.dueSites(new Date("2026-09-07T10:00:00.000Z"))).resolves.toEqual([]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "a measure step that died after it spent is retried on its own row, and buys nothing twice",
    async () => {
      const held = () => db.queries.filter((q) => q.table === "fetches" && q.verb === "insert").map((q) => q.values ?? {});
      // The ledger answers from what was bought: the same key, and the same scan where the read asks for its own.
      db.answer = (query) =>
        query.table === "domain_blocks" ? [] : query.table !== "fetches" ? null : query.verb !== "select" ? [] : held().filter((row) => query.filters.every(([column, value]) => !["source", "cache_key", "scan_id"].includes(column) || row[column] === value));
      const pass = { siteId: SITE_ID, domain: DOMAIN, zone: ZONE, now: MONDAY };
      const claim = await weekly.claimWeekly(pass);
      if ("ran" in claim) throw new Error("unreachable");
      await weekly.measureWeekly(pass, claim);
      const first = held().length;
      // An empty answer is bought again by rule (no negative cache), so only a settled answer counts as held.
      const settled = (row: Record<string, unknown>) => Number(row.cost_cents) > 0 && !(Array.isArray(row.payload) && row.payload.length === 0);
      const bought = new Set(held().filter(settled).map((row) => `${row.source}|${row.cache_key}`));
      expect(bought.size).toBeGreaterThan(0);

      // The platform retries the scheduled pass's step with its stored claim, and the row is still `running`.
      const measured = await weekly.measureWeekly(pass, claim);
      const again = held().slice(first).filter((row) => settled(row) && bought.has(`${row.source}|${row.cache_key}`));
      expect(again).toEqual([]);
      await expect(weekly.finishWeekly(pass, claim, measured)).resolves.toMatchObject({ ran: true, scanId: claim.scanId });
      expect(scans.filter((scan) => scan.tier === "weekly").map((scan) => scan.id)).toEqual([claim.scanId]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it("a pass whose supply throws reads degraded and is one failure line in the owner's digest, however often its step runs", async () => {
    const claimed = new Set<unknown>(), told = () => db.queries.filter((q) => q.table === "ops_events" && q.verb === "insert" && JSON.stringify(q.values).includes("weekly-failed"));
    db.answer = (q) => (q.table === "job_error_mails" ? (claimed.has(q.values?.error_name) ? [] : [claimed.add(q.values?.error_name)]) : ["domain_blocks", "fetches"].includes(q.table) ? [] : null);
    setOpportunityStore({ ...opportunityDoubles.memoryStore(opportunities), hostedHostFor: () => Promise.reject(new Error("supply")) });
    const { startWeeklyScan } = await import("../../src/jobs/engine"), report = () => db.rpcCalls.find((c) => c.fn === "store_current_report")?.args.p_report;
    // The journey's scans row keeps no report, so the supply step reads the stored one; that step then runs twice, as a retry does.
    const twice = async <T,>(name: string, body: () => Promise<T>) => (name.startsWith("supply-") ? ((scans.at(-1)!.report = report()), body().then(body)) : body());
    await expect(startWeeklyScan({ siteId: SITE_ID, domain: DOMAIN, zone: ZONE, weekStart: "2026-08-31", now: MONDAY, step: twice })).resolves.toEqual({ degraded: "supply_failed" });
    expect(told().map((q) => q.values)).toEqual([[{ kind: "owner-digest", read: "weekly-failed", code: "2026-08-31 supply_failed → next pass" }]]);
  }, JOURNEY_TIMEOUT_MS);

  it(
    "the account of the week names what it did not reach, and never a week it did not take",
    async () => {
      // Before the measurement: not measured, and the day the next one is due — never a silent skip and never a stale week.
      const before = await weekly.accountForWeek({ siteId: SITE_ID, weekStart: "2026-08-31", now: MONDAY });
      expect(before.kind).toBe("not_measured");
      if (before.kind !== "not_measured") throw new Error("unreachable");
      expect(before.nextDueOn.getTime()).toBeGreaterThan(MONDAY.getTime());

      await measureTheWeek();

      const after = await weekly.accountForWeek({ siteId: SITE_ID, weekStart: "2026-08-31", now: MONDAY });
      expect(after.kind === "complete" || after.kind === "partial").toBe(true);
      if (after.kind === "not_measured" || after.kind === "not_owed") throw new Error("unreachable");
      // The date is the measurement's own, not the storage's.
      expect(after.measuredAt).toBeInstanceOf(Date);
      if (after.kind === "partial") {
        // Every part it names is a section the blob says was not measured; a measured zero is a measurement and appears in no part.
        for (const part of after.unmeasured) expect(["on_page", "market", "rivals", "score", "ai_answers", "rankings"]).toContain(part);
      }
    },
    JOURNEY_TIMEOUT_MS
  );

  it("nothing is spent on a week that is not owed, and the refusal says which", async () => {
    // A site with no stated zone has no local Monday, so no week of its own has begun (REQ-073 c1 forbids a zone we chose).
    sites = [{ id: SITE_ID, domain: DOMAIN, timezone: null, user_id: USER_ID }];
    await expect(weekly.dueSites(MONDAY)).resolves.toEqual([]);
    await expect(weekly.runWeekly({ siteId: SITE_ID, domain: DOMAIN, now: MONDAY })).resolves.toEqual({ ran: false, because: "week_not_begun" });

    // Access ended: no week is owed, and none is measured.
    sites = [{ id: SITE_ID, domain: DOMAIN, timezone: ZONE, user_id: USER_ID }];
    setBillingStore(payingStore(() => false, supabaseBillingStore()));
    await expect(weekly.dueSites(MONDAY)).resolves.toEqual([]);
    await expect(
      weekly.runWeekly({ siteId: SITE_ID, domain: DOMAIN, zone: ZONE, now: MONDAY })
    ).resolves.toEqual({ ran: false, because: "no_active_access" });
    // A re-run for a site not on the test list is refused before anything is read or spent.
    await expect(weekly.runWeekly({ siteId: SITE_ID, domain: DOMAIN, zone: ZONE, now: MONDAY, rerun: { mail: false }, weekStart: "2000-01-03" })).resolves.toEqual({ ran: false, because: "not_a_test_site" });

    expect(ledger()).toEqual([]);
    expect(scans).toEqual([]);
  });

  it("every published page gets this week's verdict, written once", async () => {
    const page = verdictDoubles.pageOf();
    const store = verdictDoubles.fakeStore({
      pages: [page],
      scanId: "scan-week",
      report: verdictDoubles.reportWithOwnPlace(3),
    });

    const judged = await verdicts.judgeWeek({ siteId: verdictDoubles.SITE_ID, week: verdictDoubles.WEEK });
    expect(judged.standings).toHaveLength(1);
    expect(judged.standings[0]?.publicationId).toBe(page.publicationId);
    expect(judged.standings[0]?.standing.kind).toBe("verdict");
    const written = store.rows.length;
    expect(written).toBe(1);

    // Idempotent on `(publication_id, week_start)`: a second delivery of
    // Monday's tick mints no second verdict.
    await verdicts.judgeWeek({ siteId: verdictDoubles.SITE_ID, week: verdictDoubles.WEEK });
    expect(store.rows).toHaveLength(written);

    // And a week that carries no measurement writes nothing at all: there
    // is nowhere to record a week that was not taken, which is what stops
    // one missed Monday becoming a permanent state (ADR-071).
    const noWeek = verdictDoubles.fakeStore({ pages: [page], report: null });
    const unmeasuredWeek = await verdicts.judgeWeek({
      siteId: verdictDoubles.SITE_ID,
      week: verdictDoubles.WEEK,
    });
    expect(unmeasuredWeek.standings[0]?.standing.kind).toBe("no_week");
    expect(noWeek.rows).toEqual([]);
  });

  it(
    "a page whose search is not among the week's questions is still judged, from the rows the pass bought (#795)",
    async () => {
      const target = "agency gantt chart";
      ownRankedItems = [
        {
          keyword_data: { keyword: target, keyword_info: { search_volume: 5 } },
          ranked_serp_element: { serp_item: { rank_group: 6, url: `https://${DOMAIN}/gantt` } },
        },
      ];
      await measureTheWeek();

      const stored = db.rpcCalls.find((call) => call.fn === "store_current_report")?.args.p_report;
      const report = readStoredReport(JSON.parse(JSON.stringify(stored)));
      const questions = report.questions.kind === "unmeasured" ? [] : report.questions.value;
      expect(questions.map((q) => q.search.keyword)).not.toContain(target);

      const page = verdictDoubles.pageOf({
        domain: DOMAIN,
        acceptance: { form: "top20", query: target },
        liveUrl: `https://${DOMAIN}/gantt`,
      });
      const store = verdictDoubles.fakeStore({ pages: [page], scanId: "scan-week", report });
      const judged = await verdicts.judgeWeek({ siteId: SITE_ID, week: "2026-08-31" });

      expect(judged.standings[0]?.standing).toMatchObject({ kind: "verdict" });
      expect(store.rows).toHaveLength(1);
      expect(store.rows[0]).toMatchObject({ cause: null, measured: { kind: "measured", value: 6 } });
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "the pass buys no LLM Mentions, even for a site that ranks for forty searches",
    async () => {
      ownRankedItems = Array.from({ length: 40 }, (_, i) => ({
        keyword_data: { keyword: `agency search ${i}`, keyword_info: { search_volume: 50 } },
        ranked_serp_element: { serp_item: { rank_group: 8, url: `https://${DOMAIN}/p${i}` } },
      }));
      // No read in the last four weeks, so nothing but the deletion stops a purchase.
      db.answer = (query) =>
        ["domain_blocks", "fetches", "llm_mention_reads"].includes(query.table) ? [] : null;
      const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
      vi.mocked(globalThis.fetch).mockImplementation(async (url, init) => {
        if (String(url).includes("llm_mentions")) {
          vendorRequests.push({ url: String(url), task: {} });
          throw new Error("the pass asked for LLM Mentions");
        }
        return answer(url, init);
      });

      const outcome = await measureTheWeek();

      expect(outcome).toMatchObject({ ran: true });
      expect(vendorRequests.filter((r) => r.url.includes("llm_mentions"))).toEqual([]);
      expect(db.queries.filter((q) => q.table === "llm_mention_reads" || q.table === "llm_mentions")).toEqual([]);
      expect(ledger().every((row) => !row.source.includes("llm_mentions"))).toBe(true);
    },
    JOURNEY_TIMEOUT_MS
  );

  it("a profile call the model never answers is asked once more, so one timeout does not leave the week without a market", async () => {
    let timeouts = 1;
    modelCalls.push = (input: string) => { if (input.includes('"home"') && timeouts-- > 0) throw new Error("Request timed out."); return Array.prototype.push.call(modelCalls, input); };
    const outcome = await measureTheWeek().finally(() => delete (modelCalls as { push?: unknown }).push);
    const report = readStoredReport(JSON.parse(JSON.stringify(db.rpcCalls.find((call) => call.fn === "store_current_report")?.args.p_report)));
    expect([outcome.ran && outcome.status !== "failed", report.market.kind]).toEqual([true, "measured"]);
  }, JOURNEY_TIMEOUT_MS);

  it("an unmeasured week states no number, and the digest is told once", async () => {
    const greeting = { name: "Dana", week: 3, business: "acme.example" };
    // A week that measured nothing states no number; the whole-mail line says so, and the standing line follows it.
    const partial = buildWeekly({ greeting, next: unmeasured("not_attempted", MONDAY) });
    expect(partial.blocks.map((block) => block.block)).toEqual(["heading", "action", "paragraph"]);
    expect(chooseWholeMailLine({ blocks: partial.blocks, measurement: { state: "none", nextDueOn: MONDAY } })).toBe("mail.week_unmeasured");

    // Through the sender the tick calls: the row `claimWeek` writes, with no report, reads back as a partial week, which still sends.
    scans.push({ id: "scan-told", site_id: SITE_ID, tier: "weekly", week_start: "2026-08-31", status: "done", report: null, digest_sent_at: null });

    // The digest's lines are written, so the mail composes: the vendor is handed it once, and the week is stamped so the next tick does not tell it again.
    for (const key of DIGEST_KEYS) expect(COPY[key].trim(), key).not.toBe("");
    const told = await sendWeeklyDigest({ siteId: SITE_ID, weekStart: "2026-08-31", now: MONDAY });
    expect(told).toEqual({ sent: true, id: "resend-1" });
    expect(vendorSends).toBe(1);
    expect(scans.find((scan) => scan.id === "scan-told")?.digest_sent_at ?? null).not.toBeNull();
  });

  it("every sentence the digest speaks is the owner's, written by issue #458, so the digest composes and goes", async () => {
    for (const key of DIGEST_KEYS) {
      expect(Object.keys(COPY), key).toContain(key);
      expect(COPY[key], key).not.toBe("");
      // `copy()` renders it, every declared slot filled with its value.
      const slots = slotsOf(COPY[key]);
      const said = copy(key, Object.fromEntries(slots.map((slot) => [slot, `${slot}-value`])));
      expect(said, key).not.toBe("");
      expect(said, key).not.toMatch(/\{\w+\}/);
      for (const slot of slots) expect(said, key).toContain(`${slot}-value`);
    }

    // So the mail composes, and the vendor is handed a mail that says the
    // sentences. A week that judged no page and has nothing next needs no
    // verdict word, so nothing still owed stands in the way.
    const payloads: string[] = [];
    __setVendorTransportForTesting(async (payload) => {
      vendorSends += 1;
      payloads.push(payload);
      return { status: 200, headers: {}, body: JSON.stringify({ id: "resend-1" }) };
    });
    const mail = buildWeekly({ greeting: { name: null, week: 1, business: "acme.example" }, did: { at: MONDAY, pages: [] }, next: measured([], MONDAY) });
    const sent = await sendEmail({ event: "e",
      kind: "weekly",
      to: "founder@acme.example",
      // The journey's own customer: the weekly toggle is read off their row.
      userId: USER_ID,
      subject: mail.subject,
      subjectVars: mail.subjectVars,
      blocks: mail.blocks,
      measurement: { state: "complete" },
    });
    expect(sent).toEqual({ sent: true, id: "resend-1" });
    expect(vendorSends).toBe(1);
    const delivered = JSON.parse(payloads[0] ?? "{}") as { subject?: string; text?: string; html?: string };
    expect(delivered.subject).toBe(copy("mail.weekly.week.subject", { week: "1", business: "acme.example" }));
    for (const key of ["mail.weekly.standing", "mail.weekly.next", "mail.weekly.next.none"] as const) {
      expect(delivered.text, key).toContain(COPY[key]);
      expect(delivered.html, key).toContain(escapeHtml(COPY[key]));
    }
    // A live page's kind sits on its own row's line, so it cannot be read as the next row's.
    const lived = buildWeekly({ greeting: { name: null, week: 1, business: "acme.example" }, did: { at: MONDAY, pages: [{ search: "gantt charts", liveUrl: `https://${DOMAIN}/gantt`, update: false }] }, next: measured([], MONDAY) });
    expect((await import("../../src/lib/mail/blocks/text")).renderBlocksText(lived.blocks).text).toContain(`gantt charts (New page): https://${DOMAIN}/gantt`);

  });

  it("the screens read the same week the measurement was filed under", async () => {
    // §4.5's seven-day strip: done, today, still to come — decided on the
    // site's own calendar date, never the server's.
    const strip = weekStrip({ today: MONDAY, timeZone: ZONE });
    expect(strip.days).toHaveLength(7);
    expect(strip.days.filter((day) => day.state === "today")).toHaveLength(1);
    expect(strip.days[0]?.state).toBe("today"); // the customer's own Monday
    expect(strip.days.map((day) => day.state)).toEqual([
      "today",
      "to-come",
      "to-come",
      "to-come",
      "to-come",
      "to-come",
      "to-come",
    ]);
    expect(strip.calendarHref).toBe(CALENDAR_HREF);

    // One instant, two customer-weeks: the strip and the week key agree,
    // because both are read in the site's own zone and nowhere else.
    const here = weekStrip({ today: ACROSS_THE_LINE, timeZone: ZONE });
    const far = weekStrip({ today: ACROSS_THE_LINE, timeZone: FAR_ZONE });
    expect(here.days.findIndex((day) => day.state === "today")).not.toBe(
      far.days.findIndex((day) => day.state === "today")
    );
    // The idempotency key the partial unique index makes unrepresentable
    // twice is `(site, week start)`, and the week start is the site's own.
    expect(
      weekly.weekKey({
        siteId: SITE_ID,
        weekStart: weekly.weekStartFor({ at: ACROSS_THE_LINE, zone: FAR_ZONE }),
      })
    ).not.toBe(
      weekly.weekKey({
        siteId: SITE_ID,
        weekStart: weekly.weekStartFor({ at: ACROSS_THE_LINE, zone: ZONE }),
      })
    );
  });
});

describe("Monday when DataForSEO refuses for lack of credit", () => {
  /** Every DataForSEO request answered as the vendor documents a refusal
   *  for credit with no task (https://docs.dataforseo.com/v3/appendix/errors/). */
  function refuseForFunds(): void {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        vendorRequests.push({ url, task: {} });
        return {
          ok: true,
          status: 200,
          statusText: "OK",
          json: async () => ({ status_code: 40210, status_message: "Insufficient funds.", cost: 0, tasks_count: 0, tasks: null }),
        };
      })
    );
  }

  /** The DataForSEO rows the pass ledgered, payload and all. */
  function vendorRows(): { costCents: number; payload: unknown }[] {
    return db.queries
      .filter((q) => q.table === "fetches" && q.verb === "insert" && !String(q.values?.source).startsWith("egress") && String(q.values?.source).includes("/"))
      .map((q) => ({ costCents: Number(q.values?.cost_cents), payload: q.values?.payload }));
  }

  it(
    "every refused read is unmeasured and ledgered at 0¢, never a measured 0, and the run says why once",
    async () => {
      const warned: string[] = [];
      const warn = vi.spyOn(console, "warn").mockImplementation((line: unknown) => void warned.push(String(line)));
      refuseForFunds();
      const outcome = await measureTheWeek();
      warn.mockRestore();

      const rows = vendorRows();
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.costCents).toBe(0);
        expect(row.payload).toMatchObject({ vendorFailure: "task_40210", billed: false, funds: true });
      }
      const refused = warned.filter((line) => line.includes('"vendor_funds_refused"'));
      expect(refused.length).toBeGreaterThan(0);
      expect(refused.length).toBeLessThan(rows.length);

      // The week reads as not measured, never as a week of zeros.
      expect(outcome).toMatchObject({ ran: true, status: "failed", because: "vendor_funds" });
      const account = await weekly.accountForWeek({ siteId: SITE_ID, weekStart: "2026-08-31", now: MONDAY });
      expect(account.kind).toBe("not_measured");
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "the refused pass stores its report as failed in the one write, never measured first",
    async () => {
      refuseForFunds();
      await measureTheWeek();
      const transitions = statusWrites.filter((status, i) => status !== statusWrites[i - 1]);
      expect(transitions).toEqual(["running", "failed"]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "a run that dies once the report is stored still leaves the refused week due",
    async () => {
      refuseForFunds();
      // Nothing after the store lands: the function is gone.
      const store = client.rpc;
      client.rpc = async (fn: string, args: unknown) => {
        const stored = await store(fn, args);
        if (fn === "store_current_report") {
          client.from = () => {
            throw new Error("the function timed out");
          };
        }
        return stored;
      };
      try {
        await measureTheWeek().catch(() => undefined);
      } finally {
        client.rpc = store;
        client.from = from;
      }
      expect(scans.filter((scan) => scan.tier === "weekly").map((scan) => scan.status)).toEqual(["failed"]);
      const due = await weekly.dueSites(new Date(MONDAY.getTime() + 3_600_000));
      expect(due.map((site) => site.siteId)).toEqual([SITE_ID]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "issue 1824: the refused week stays due, ends degraded with vendor_funds, and the next tick after a top-up measures it",
    async () => {
      refuseForFunds();
      const outcome = await measureTheWeek();
      expect(outcome).toMatchObject({ ran: true, because: "vendor_funds" });
      expect(scans.filter((scan) => scan.tier === "weekly" && scan.status !== "failed")).toEqual([]);
      // The row the ledger's rows reference is kept, released rather than deleted.
      expect(scans.filter((scan) => scan.tier === "weekly").map((scan) => scan.status)).toEqual(["failed"]);
      expect(vendorRows().length).toBeGreaterThan(0);

      // Topped up: the vendor answers again, and the next hourly tick finds the week still owed.
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown[]) : [];
          return { ok: true, status: 200, statusText: "OK", json: async () => vendorAnswer(url, (body[0] ?? {}) as Record<string, unknown>) };
        })
      );
      const nextTick = new Date(MONDAY.getTime() + 3_600_000);
      const due = await weekly.dueSites(nextTick);
      expect(due.map((site) => site.siteId)).toEqual([SITE_ID]);
      const again = await weekly.runWeekly({ siteId: SITE_ID, domain: DOMAIN, zone: ZONE, now: nextTick });
      expect(again).toMatchObject({ ran: true });
      if (!again.ran) throw new Error("unreachable");
      expect(again.status === "done" || again.status === "degraded").toBe(true);
      // The retry measures into the same row, so the week still has one.
      if (!outcome.ran) throw new Error("unreachable");
      expect(again.scanId).toBe(outcome.scanId);
      expect(scans.filter((scan) => scan.tier === "weekly")).toHaveLength(1);
    },
    JOURNEY_TIMEOUT_MS
  );
});
