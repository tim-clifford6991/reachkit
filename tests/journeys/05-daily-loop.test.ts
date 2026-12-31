// tests/journeys/05-daily-loop.test.ts — BUILD §3, §9
//
// Journey: the evening tick picks the day's page and writes it → the customer is told and the veto window opens → the
// page goes out to their destination → twenty-four hours later ReachKit looks at it and says what it saw (JN-003).
//
// End to end, at the seams and no further in. Everything the product owns is real: the site clock, `generateDayPage`
// and its model steps through the real cost seam, §8's grounding read and hard rules, §7's supply, the telling, the veto
// token, the state machine and its guards, the claim, the hosted adapter, the publishing switch and ReachKit's stop,
// the 24-hour check, and the `published` mail through the real compose shell and send seam. Doubled, each at the last
// line of our own code: Anthropic (the SDK client `llm()` constructs); the live page and its
// robots and sitemap (`safeFetch` / `readRobots`); Resend (`__setVendorTransportForTesting`); Postgres (the storing
// PostgREST double the §9 suites share, plus §7's and §8's declared stores).
//
// **Both engine seams are real**: `activeSites()` is the tick's site list and `publishApproved()` the deliver edge, so
// this stays a journey rather than a copy of the engine; `tests/jobs/engine-daily.test.ts` owns the runner's plumbing.
// **The copy registry is a fixture**, as in journeys 02–04: `copy()` refuses an owner-owed key; `COPY` stays real.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureMail } from "./harness";
import { textRowOf } from "@/lib/measure/text-store";
import { actionsFor } from "@/app/(account)/app/calendar/actions";
import { fakeDb, installTransitionRpc, type FakeDb, type Row, installSiteSpendRpc } from "../publish/harness";
import { setBillingStore, setGenerateStore, setOpportunityStore, setStripe } from "../stores";

const db: FakeDb = fakeDb();

/** `fetches` with the chains the cost seam's cache read and §8's grounding read use, stored in the journey's own
 *  `db.tables`: the ledger below is the product's, and every cache read misses, since this journey spends fresh. */
function fetchesBuilder() {
  const filters: { op: string; column: string; value: unknown }[] = [];
  let verb: "select" | "insert" = "select";
  const self = {
    select: () => self,
    insert(values: Row) {
      verb = "insert";
      db.tables.get("fetches")?.push({ ...values });
      return self;
    },
    update: (values: Row) => ({ in: async (column: string, ids: unknown[]) => (db.rows("fetches").filter((row) => ids.includes(row[column])).forEach((row) => Object.assign(row, values)), { data: [], error: null }) }),
    eq(column: string, value: unknown) {
      filters.push({ op: "eq", column, value });
      return self;
    },
    in(column: string, values: readonly unknown[]) {
      filters.push({ op: "in", column, value: values });
      return self;
    },
    gt(column: string, value: unknown) {
      filters.push({ op: "gt", column, value });
      return self;
    },
    gte: (column: string, value: unknown) => (filters.push({ op: "gte", column, value }), self),
    order: () => self, limit: () => self, range: () => self,
    single: () => Promise.resolve({ data: null, error: null }),
    then(resolve: (value: { data: unknown[]; error: null }) => unknown) {
      if (verb === "insert") return Promise.resolve({ data: [], error: null }).then(resolve);
      const rows = (db.tables.get("fetches") ?? []).filter((row) =>
        filters.every((f) => {
          const value = row[f.column];
          if (f.op === "eq") return value === f.value;
          if (f.op === "in") return (f.value as unknown[]).includes(value);
          if (f.op === "gte") return String(value ?? "") >= String(f.value);
          // A cache read: nothing this journey asks for was ledgered
          // before it, so the freshness window matches nothing.
          return false;
        })
      );
      return Promise.resolve({ data: rows, error: null }).then(resolve);
    },
  };
  return self;
}

const client = {
  from: (table: string) =>
    table === "fetches" ? fetchesBuilder() : (db.client as { from(t: string): unknown }).from(table),
  rpc: (fn: string, args: Row) => (db.client as { rpc(f: string, a: Row): unknown }).rpc(fn, args),
};

vi.mock("@/lib/generate/pipeline/research", async (importOriginal) => (await import("./harness")).researchStandIn(importOriginal));
vi.mock("@/lib/db", () => ({ dbAdmin: () => client, db: () => client }));

vi.mock("@/lib/presentation/copy", async (importOriginal) => (await import("./harness")).copyByKey(importOriginal));

// ── The hosted address and the live page ────────────────────────────────

/** The hosted destination failing for now: §9's retryable failure, and what the retry sweep exists for (issue #200). */
const outage = { on: false };

/** Everything the four checks read at the live address. */
const livePage = {
  html: "",
  status: 200,
  sitemapHasIt: true,
};

const SITE_DOMAIN = "acme.example";
const LIVE_BASE = "https://content.acme.example";
const LIVE_PATH = "/best-project-management-software";
/** The search tonight's page is for. */
const TARGET_SEARCH = "project management software for small teams";

/** The job platform, doubled at its one door. */
const jobEvents: { name: string; data: Record<string, unknown> }[] = [];

vi.mock("@/jobs/client", async () => (await import("./harness")).jobsClient((name, data) => jobEvents.push({ name, data })));

vi.mock("@/lib/publish/destinations/registry", async (original) => {
  const { adapterFor } = await original<typeof import("@/lib/publish/destinations/registry")>();
  const down = async () => ({ ok: false as const, reason: "destination_unavailable" as const });
  return { adapterFor: (kind: "hosted") => (outage.on ? { ...adapterFor(kind)!, deliver: down } : adapterFor(kind)) };
});

vi.mock("@/lib/egress", () => ({
  resolvesInDns: async () => true,
  readRobots: async (origin: string) => ({
    ok: true,
    origin,
    readAt: new Date("2026-09-03T12:00:00.000Z"),
    disallowsAll: false,
    disallowedAgents: {},
    sitemaps: [`${LIVE_BASE}/sitemap.xml`],
    absent: false,
  }),
  safeFetch: async (url: string) => {
    const parsed = new URL(url);

    // The sitemap the 24-hour check reads.
    if (parsed.pathname.endsWith("sitemap.xml")) {
      const entries = livePage.sitemapHasIt
        ? `<url><loc>${LIVE_BASE}${LIVE_PATH}</loc></url>`
        : "";
      const xml = `<?xml version="1.0"?><urlset>${entries}</urlset>`;
      return { ok: true, status: 200, url, html: xml, bytes: xml.length, readAt: new Date("2026-09-03T12:00:00.000Z"), headers: { "content-type": "application/xml" } };
    }

    // The page itself, twenty-four hours after it went out.
    return {
      ok: livePage.status >= 200 && livePage.status < 300,
      status: livePage.status,
      url,
      html: livePage.html,
      bytes: livePage.html.length,
      readAt: new Date("2026-09-03T12:00:00.000Z"),
      headers: { "content-type": "text/html" },
    };
  },
}));

// ── Anthropic ───────────────────────────────────────────────────────────

const modelCalls: { task: string; tokens: number }[] = [];
const asText: Record<string, (list: unknown[]) => unknown>[] = [];
/** The duplicate check's answers in turn, and the searches it was asked about; with none left it names no page. */
const said: ("repeat" | "cut_off")[] = [], askedLive: string[] = [];

/** A page that passes every one of §8's deterministic rules: the brand is
 *  not named in the opening, the grounded passage is stated word for word
 *  and its source linked, and there is no quotation, rival figure, embedded
 *  markup or ranking numeral. */
const CLEAN_MARKDOWN = [
  "## Which project management software should a small team pick?",
  "",
  "A small team picks by how many people need a seat and how much of the work",
  "already lives in one place. Start by counting the people who will open it",
  "every day, then check what the plan you are looking at actually includes.",
  "",
  "Teams on the starter plan get 25 seats and unlimited projects for a flat",
  `monthly fee, per [the published pricing page](https://${SITE_DOMAIN}/pricing).`,
  "",
  "That number is the one worth checking first, because a seat limit is the",
  "constraint teams notice last and feel most.",
].join("\n");

const PAGE_BODY = {
  title: "Project management software for small teams: guests view free",
  question: "Which project management software should a small team pick?",
  slug: "best-project-management-software",
  description:
    "How to choose project management software for a small team: count the seats you actually need before you compare any plan's price.",
  bodyMarkdown: CLEAN_MARKDOWN,
};

vi.mock("@/lib/generate/pipeline/pack", async (importOriginal) => (await import("./harness")).packStandIn(importOriginal));

vi.mock("@anthropic-ai/sdk", () => {
  class FakeAnthropic {
    messages = {
      create: async (request: { system?: string; messages: { content: string }[]; tools?: { name: string }[] }) => {
        const input = request.messages[0]?.content ?? "";
        if (request.tools?.[0]?.name === "topic-same-question") {
          const { topics } = JSON.parse(input) as { topics: { i: number; search: string; ask?: true; live?: true }[] }, mine = topics.find((one) => one.ask)!, next = said.shift();
          askedLive.push(mine.search);
          return { content: [{ type: "text", text: JSON.stringify({ pairs: next === "repeat" ? [{ i: mine.i, sameAs: topics.find((one) => one.live)!.i }] : [], apart: [] }) }], stop_reason: next === "cut_off" ? "max_tokens" : "end_turn", usage: { input_tokens: 800, output_tokens: 40 } };
        }
        const asked = JSON.parse(request.system?.split("\n\n")[2] ?? input) as { task: string };
        modelCalls.push({ task: asked.task, tokens: input.length });
        // The one write call's answer: the page in its template's parts.
        const { partsFromPage } = await import("../generate/fixtures");
        const answer = partsFromPage(PAGE_BODY, "tool");
        for (const [key, text] of Object.entries(asText.shift() ?? {})) Object.assign(answer, { [key]: text(answer[key as keyof typeof answer] as unknown[]) });
        return {
          content: [{ type: "text", text: JSON.stringify(answer) }],
          usage: { input_tokens: 800, output_tokens: 400 },
        };
      },
    };
  }
  return { default: FakeAnthropic };
});

// ── The modules, after the fixtures above are in place ──────────────────

const { CAPS, VETO, PUBLISH_VERIFY_DELAY_H, PUBLISH_RETRY_BACKOFF_MIN } = await import("../../src/lib/config/constants");
const { isDraftDue, nextPublishDate, openDraftDays } = await import("../../src/jobs/site-clock");
const { localClock } = await import("../../src/lib/scan/weekly/week");
const engine = await import("../../src/jobs/engine");
const { generateDayPage, PageStopped } = await import("../../src/lib/generate");
const { pageForDay } = await import("../../src/lib/opportunities");
const { transition, toMachineDraft } = await import("../../src/lib/publish/machine");
const { publish } = await import("../../src/lib/publish/attempt");
const { issueVetoLink, tellingFor, toldCurrentPair } = await import("../../src/lib/publish/publishable");
const { becomesPublishable } = await import("../../src/lib/publish/publishable/predicate");
const { hashToken, redeemVeto } = await import("../../src/lib/publish/publishable/veto");
const { PUBLISHABLE_RULE } = await import("../../src/lib/publish/publishable/rule");
const { heldPages, resumeOrder, setPublishing } = await import("../../src/lib/publish/switch");
const { readCalendarFacts } = await import("../../src/app/(account)/app/calendar/store");
const { monthOf, dayKeyOf } = await import("../../src/app/(account)/app/calendar/dates");
const { CHECK_IDS } = await import("../../src/lib/publish/verify/checks");
const { dueRetries, retryDueAt } = await import("../../src/lib/publish/attempt/due");
const { MAX_RETRIES } = await import("../../src/lib/publish/attempt/retry");
const { onSubscriptionEvent, supabaseBillingStore } = await import("../../src/lib/account/billing");
const billingDoubles = await import("../account/billing/memory-store");
const { payingStore } = billingDoubles;
const { newStripeDouble, stripeDouble, subscriptionDouble } = await import("../account/stripe-double");
const { __setVendorTransportForTesting } = await import("../mail/resend-stub");
const { sendDraftReadyMail } = await import("../../src/lib/mail/draft-ready");
const { enterReview, dueApprovals } = await import("../../src/lib/publish/attempt/window");

const generateFixtures = await import("../generate/fixtures");
const opportunityDoubles = await import("../opportunities/memory-store");

// ── The one site, and its day ───────────────────────────────────────────

const SITE_ID = generateFixtures.SITE_ID;
const SCAN_ID = generateFixtures.SCAN_ID;
const USER_ID = "44444444-4444-4444-8444-444444444444";
const DEST_ID = "dest-journey-05";
const TIME_ZONE = "America/New_York";
const EMAIL = "founder@acme.example";

/** What the site's due hour is decided from: the column default publish
 *  time and the default window. */
const SITE_CLOCK = { timeZone: TIME_ZONE, publishTime: "09:00", vetoHours: VETO.defaultHours };
/** The hour the tick writes the page (issue 1337): 09:00 in New York, which
 *  in September is 13:00 UTC, a full window before the next day's publish
 *  time. */
const EVENING = new Date("2026-09-01T13:00:00.000Z");
/** The moment the page enters review, and the window opens: the tick's own
 *  hour. */
const TOLD_AT = EVENING;
/** The page the customer's own measurement already read. */
const SOURCE_HTML =
  "<html><body><h1>Pricing</h1><p>Teams on the starter plan get 25 seats and " +
  "unlimited projects for a flat monthly fee.</p><p>Larger teams talk to us.</p></body></html>";

let opportunities: ReturnType<typeof opportunityDoubles.newMemoryState>;
let generateStore: ReturnType<typeof generateFixtures.memoryStore>;

interface SentMail {
  to: string[];
  subject: string;
  html: string;
}
const inbox: SentMail[] = [];

/** §8's store and §9's are two views of one `drafts` table. Here they are
 *  two doubles, so the generation store is wrapped and its writes are
 *  mirrored into the row the machine, the claim and the veto all read.
 *  It is the join Postgres would have made, and it is the only thing this
 *  file arranges that production would not. */
function joinedGenerateStore(): ReturnType<typeof generateFixtures.memoryStore> {
  const inner = generateFixtures.memoryStore({
    site: { id: SITE_ID, domain: SITE_DOMAIN, category: "project management software", voiceText: null, doNotClaim: [], rivals: [], timeZone: "UTC" },
  });
  const insertDraft = inner.insertDraft.bind(inner);
  const patchDraft = inner.patchDraft.bind(inner), draftById = inner.draftById.bind(inner);
  // The machine moves the other view of the row.
  inner.draftById = async (id) => {
    const [row, moved] = [await draftById(id), db.rows("drafts").find((d) => d.id === id)];
    return row === null || moved === undefined ? row : { ...row, state: moved.state as string, transitions: moved.transitions, meta: moved.meta, scheduled_for: (moved.scheduled_for ?? null) as string | null };
  };

  inner.insertDraft = async (row) => {
    const id = await insertDraft(row);
    const machine = { publishable_since: null, veto_deadline: null, told: null, veto_token_hash: null, veto_token_expires_at: null };
    db.seed("drafts", [...db.rows("drafts"), { id, site_id: SITE_ID, opportunity_id: row.opportunity_id, state: row.state, title: row.title, body_md: row.body_md, meta: row.meta ?? {}, transitions: [], hard_rules_passed: false, ...machine, scheduled_for: row.scheduled_for }]);
    return id;
  };

  inner.patchDraft = async (draftId, patch) => {
    await patchDraft(draftId, patch);
    const row = db.rows("drafts").find((d) => d.id === draftId);
    if (row === undefined) return;
    // The columns §9 reads off the same row, copied as written.
    for (const column of ["state", "title", "body_md", "meta", "hard_rules_passed", "scheduled_for"]) {
      if (column in patch) row[column] = (patch as Record<string, unknown>)[column];
    }
  };

  return inner;
}

function theDraftRow(): Row {
  return db.rows("drafts")[0] ?? (() => { throw new Error("no draft was written"); })();
}

function machineDraft(): ReturnType<typeof toMachineDraft> {
  const row = theDraftRow();
  return toMachineDraft({
    id: row.id as string,
    site_id: SITE_ID,
    state: row.state as string,
    veto_deadline: (row.veto_deadline as string | null) ?? null,
    told: row.told ?? null,
    transitions: row.transitions ?? [],
    hard_rules_passed: (row.hard_rules_passed as boolean | null) ?? null,
    publishable_since: (row.publishable_since as string | null) ?? null,
    sites: { veto_hours: VETO.defaultHours, publish_time: null, timezone: TIME_ZONE },
  } as never);
}

/** The `fetches` rows this journey's own spend wrote — §8's ledger, keyed
 *  to the scan that grounds the page. */
function ledger(): { source: string; costCents: number }[] {
  return db
    .rows("fetches")
    .filter((row) => row.source !== "egress.safeFetch")
    .map((row) => ({ source: String(row.source), costCents: Number(row.cost_cents) }));
}

beforeEach(async () => {
  db.reset();
  installTransitionRpc(db);
  // Both day ledgers hold nothing yet; an unreadable one would refuse every paid call.
  db.rpcs.set("fetches_spend_since", () => 0);
  installSiteSpendRpc(db);
  modelCalls.length = said.length = askedLive.length = 0;
  inbox.length = 0;
  outage.on = false;
  jobEvents.length = 0;
  livePage.status = 200;
  livePage.sitemapHasIt = true;
  payingCustomer();

  db.seed("users", [{ id: USER_ID, email: EMAIL, notify: null }]);
  db.seed("sites", [{ id: SITE_ID, user_id: USER_ID, domain: SITE_DOMAIN, veto_hours: VETO.defaultHours, publish_time: null, publishing_enabled: true, timezone: TIME_ZONE, is_test: true }]);
  db.seed("destinations", [{ id: DEST_ID, site_id: SITE_ID, kind: "hosted", health: "ok", hostname: new URL(LIVE_BASE).host, hostname_state: "live", deleted_at: null }]);
  db.seed("drafts", []);
  db.seed("publications", []);
  // The scan that grounds the day's page, and the one own-document read the measurement ledgered for it.
  db.seed("scans", [{ id: SCAN_ID, site_id: SITE_ID }]);
  const readAt = new Date("2026-09-01T09:00:00.000Z").toISOString();
  const ownRead = { id: "fetch-own-1", scan_id: SCAN_ID, source: "egress.safeFetch", cache_key: `https://${SITE_DOMAIN}/pricing`, created_at: readAt, cost_cents: 0, payload: { url: `https://${SITE_DOMAIN}/pricing`, status: 200, html: SOURCE_HTML, bytes: SOURCE_HTML.length, readAt } };
  db.seed("fetches", [ownRead]);
  // §8 reads only the text the measurement kept as it wrote the read.
  db.seed("fetch_text", [{ fetch_id: ownRead.id, scan_id: SCAN_ID, text_version: "t1", ...textRowOf(ownRead.source, ownRead.payload) }]);

  opportunities = opportunityDoubles.newMemoryState({
    now: EVENING,
    profile: generateFixtures.report().market.kind === "unmeasured"
      ? null
      : (generateFixtures.report().market as { value: { profile: unknown } }).value.profile as never,
  });
  setOpportunityStore(opportunityDoubles.memoryStore(opportunities));

  generateStore = joinedGenerateStore();
  setGenerateStore(generateStore);

  await captureMail(inbox);
});

afterEach(() => {
  setGenerateStore(null);
  setOpportunityStore(null);
  __setVendorTransportForTesting(null);
  setBillingStore(null);
  setStripe(null);
});

// ── The day, in the order it happens ────────────────────────────────────

/** The opportunity §7 left for this site, which the evening tick picks from. */
async function seedOneOpportunity(search = TARGET_SEARCH, over: { type?: "refresh_page"; shortfall?: object } = {}): Promise<string> {
  const base = generateFixtures.opportunity();
  const seedRow = generateFixtures.opportunity({
    targetQuery: search,
    ...(search === TARGET_SEARCH ? {} : { targetRef: search.replace(/ /g, "-") }),
    ...(over.type === undefined ? {} : { type: over.type }),
    evidence: { ...base.evidence, query: search, ...(over.shortfall === undefined ? {} : { shortfall: over.shortfall }) } as typeof base.evidence,
    acceptance: { form: "top20", query: search },
  });
  const inserted = await opportunityDoubles.memoryStore(opportunities).insert({
    site_id: SITE_ID,
    scan_id: SCAN_ID,
    type: seedRow.type,
    family: seedRow.family,
    target_query: seedRow.targetQuery,
    page_type: seedRow.pageType ?? null,
    target_ref: seedRow.targetRef,
    proposed_slug: seedRow.targetRef,
    title: PAGE_BODY.title,
    volume: 1900,
    evidence: seedRow.evidence,
    acceptance: seedRow.acceptance,
    fit_band: seedRow.fitBand,
    business_fit: 3,
  });
  if (inserted.outcome !== "created") throw new Error("the fixture opportunity was refused");
  // The same row §7's store holds, as §9's delivery select reads its slug: two doubles joined under one id.
  db.seed("opportunities", [...db.rows("opportunities"), { id: inserted.row.id, proposed_slug: seedRow.targetRef }]);
  return inserted.row.id;
}

/** Steps 1–2 — the evening tick's own work for one site. */
async function generateTonightsPage(): Promise<string> {
  await seedOneOpportunity();
  const outcome = await generateDayPage({ siteId: SITE_ID, publishDate: nextPublishDate(EVENING, SITE_CLOCK) });
  if (!outcome.ok) throw new Error(`generation did not produce a page: ${JSON.stringify(outcome)}`);
  return outcome.draftId;
}

/** Step 3 — the edge into review as the evening tick's `enterReview` makes it: the deadline, the move and the
 *  draft-ready mail through the real send seam. The token is read out of the link that went to the inbox. */
async function enterReviewAndTell(draftId: string): Promise<{ token: string }> {
  expect(await enterReview({ draftId, at: TOLD_AT })).toEqual({ kind: "entered", told: true });
  expect(theDraftRow().veto_deadline).toBe(
    new Date(TOLD_AT.getTime() + VETO.defaultHours * 3_600_000).toISOString()
  );
  return { token: tokenFromInbox() };
}

/** The window running out, as the hourly publish tick sees it (issue 709):
 *  the page is approved by the system and offered for its attempt. This
 *  replaces the `transition(…, "approved")` the journey used to make by
 *  hand at the due moment. */
async function closeTheWindow(draftId: string, at: Date): Promise<void> {
  expect(await dueApprovals(at)).toEqual([{ draftId, destinationId: DEST_ID }]);
  expect(theDraftRow().state).toBe("approved");
}

/** The stop link as it left, read out of the last `draft-ready` mail. */
function tokenFromInbox(): string {
  const mails = inbox.filter((mail) => mail.subject.startsWith("mail.draftReady"));
  const last = mails[mails.length - 1];
  if (last === undefined) throw new Error("no draft-ready mail was sent");
  const href = /href="([^"]*\/veto\/[^"]*)"/.exec(last.html)?.[1];
  if (href === undefined) throw new Error(`the draft-ready mail carried no stop link: ${last.html}`);
  return decodeURIComponent(href.slice(href.lastIndexOf("/") + 1));
}

/** The first publish time at or after the window runs out — the moment
 *  §9's `publishable_and_due` guard opens, read from the predicate rather
 *  than guessed at, so this journey and the engine agree on one clock. */
function whenItIsDue(): Date {
  const answer = becomesPublishable(machineDraft());
  if (!answer.publishable) throw new Error("the page never became publishable");
  return new Date(answer.at.getTime() + 60_000);
}

const JOURNEY_TIMEOUT_MS = 30_000;

/** This founder pays: the rule is `hasActiveAccess()`'s. */
function payingCustomer(): void {
  setBillingStore(payingStore(() => true, supabaseBillingStore()));
}

describe("the daily loop: pick → generate → tell → publish → +24h check (JN-003)", () => {
  it("the tick is due in the site's own hour, and the page it prepares publishes on its date", async () => {
    // The gate is the site's own hour and never UTC (ADR-060).
    expect(localClock(EVENING, TIME_ZONE).hour).toBe(9);
    expect(isDraftDue(EVENING, SITE_CLOCK)).toBe(true);
    expect(isDraftDue(new Date(EVENING.getTime() + 3_600_000), SITE_CLOCK)).toBe(false);
    expect(isDraftDue(new Date(EVENING.getTime() - 3_600_000), SITE_CLOCK)).toBe(false);
    // A full window before the publish date's own publish time.
    expect(nextPublishDate(EVENING, SITE_CLOCK)).toBe("2026-09-02");

    const selection = await engine.activeSites();
    expect(selection).toEqual({ sites: [{ siteId: SITE_ID, ...SITE_CLOCK }] });
    expect(selection.sites.filter((site) => isDraftDue(EVENING, site))).toHaveLength(1);

    // And a site the customer has stopped is not prepared a page at all —
    // the discriminating half, because a list that returned every row would
    // pass the assertion above.
    await setPublishing(SITE_ID, false);
    expect((await engine.activeSites()).sites).toEqual([]);
    await setPublishing(SITE_ID, true);
    expect((await engine.activeSites()).sites).toHaveLength(1);

    // Nor is a site with an outstanding invoice, until `invoice.paid` records it paid: the next tick drafts.
    const billing = billingDoubles.newMemoryBilling();
    billing.users.push(billingDoubles.account({ id: USER_ID, plan_status: "past_due" }));
    billing.sites.push(billingDoubles.site({ id: SITE_ID, user_id: USER_ID }));
    setBillingStore(billingDoubles.memoryBillingStore(billing));
    expect((await engine.activeSites()).sites).toEqual([]);
    const subscription = subscriptionDouble({ id: `sub_${USER_ID}`, customer: `cus_${USER_ID}`, periodEnd: new Date(Date.now() + 30 * 86_400_000) });
    setStripe(stripeDouble({ ...newStripeDouble(), subscriptions: new Map([[`sub_${USER_ID}`, subscription]]) }));
    const paid = { id: "evt_paid", type: "invoice.paid", data: { object: { lines: { data: [{ period: { end: Date.now() / 1000 + 30 * 86_400 } }] }, parent: { type: "subscription_details", subscription_details: { subscription } } } } };
    expect(await onSubscriptionEvent(paid as never)).toEqual({ applied: true });
    expect((await engine.activeSites()).sites).toHaveLength(1);
  });

  it(
    "pick → generate: one page, grounded in the customer's own measured text, inside CAP_DRAFT, and one when run twice",
    async () => {
      const draftId = await generateTonightsPage();

      const row = theDraftRow();
      expect(row.id).toBe(draftId);
      expect(row.state).toBe("generating");
      expect(String(row.body_md)).toContain("Teams on the starter plan get 25 seats");
      // §8 hard rule 1: the fact is the customer's own, carried with the page it was read from — never re-fetched.
      const stored = generateStore.rows.get(draftId);
      expect((stored?.grounded_fact as { url: string } | null)?.url).toBe(
        `https://${SITE_DOMAIN}/pricing`
      );
      // The battery's own record, written on every run: an empty list is "a battery ran and found nothing".
      expect(stored?.rule_failures).toEqual([]);
      expect(row.hard_rules_passed).toBe(true);

      // One model call writes the page, ledgered against the scan that grounds it, and the day inside §8's cap.
      expect(modelCalls).toHaveLength(1);
      const rows = ledger();
      // The research step is stood in for here (no test reaches a vendor),
      // so the write call is the day's one paid row, beside its research held at 0¢.
      expect(rows.map((r) => [r.source, r.costCents > 0])).toEqual([["generate.research.held", false], ["generate.write", true]]);
      const spent = rows.reduce((total, r) => total + r.costCents, 0);
      expect(spent).toBeLessThanOrEqual(CAPS.DRAFT_C);
      // The draft's own spend stays the draft's: nothing wrote to the scan, and the paid row names the draft the database sums it into.
      expect(db.queries.filter((q) => q.table === "scans" && q.verb === "update")).toEqual([]);
      expect(db.rows("fetches").filter((r) => Number(r.cost_cents) > 0).map((r) => r.draft_id)).toEqual([draftId]);
      // Run twice for one date: one page, and one meta.citations, the same both times.
      const citations = (stored?.meta as { citations?: { sentences: unknown[] } }).citations;
      expect(citations?.sentences.length).toBeGreaterThan(0);
      expect(await generateDayPage({ siteId: SITE_ID, publishDate: nextPublishDate(EVENING, SITE_CLOCK) })).toEqual({ ok: false, because: "already_drafted" });
      expect([db.rows("drafts").length, (generateStore.rows.get(draftId)?.meta as { citations?: unknown }).citations]).toEqual([1, citations]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it("the owner's test write: off the list it is refused before spend, and on it the topic is read, never planned", async () => {
    await seedOneOpportunity();
    const [before, steps] = [JSON.stringify(opportunities.rows), [] as string[]];
    const { writeTestDraft } = await import("../../src/lib/generate/test-draft");
    const write = (siteId: string) => writeTestDraft({ siteId, publishDate: nextPublishDate(EVENING, SITE_CLOCK), key: `draft:${siteId}:test:1`, now: EVENING, step: (name, body) => (steps.push(name), body()) });
    expect([await write("site-off-the-list"), steps]).toEqual([{ outcome: "not_a_test_site", draftId: null }, ["record"]]);
    // The seeded row is unplanned: the date's own run would plan the week, and a test write leaves the plan as it is.
    expect(await write(SITE_ID)).toEqual({ outcome: "no_opportunity", draftId: null });
    expect([JSON.stringify(opportunities.rows), ledger(), generateStore.rows.size]).toEqual([before, [], 0]);
  });

  it(
    "the veto window: the page enters review and the customer is told",
    async () => {
      const draftId = await generateTonightsPage();

      // Untold before any window has opened.
      const before = await transition(draftId, "in_review", { kind: "system", job: "draft/generate" }, {
        at: TOLD_AT,
      });
      expect(before.ok).toBe(true);
      expect(toldCurrentPair(machineDraft()).told).toBe(false);

      const stopAction = await issueVetoLink(draftId, TOLD_AT);
      expect(stopAction.token).toBe(""); // no deadline stamped yet: no interval to offer

      // #45's stamp, and the telling it makes possible.
      const deadline = new Date(TOLD_AT.getTime() + VETO.defaultHours * 3_600_000);
      theDraftRow().veto_deadline = deadline.toISOString();
      const link = await issueVetoLink(draftId, TOLD_AT);
      expect(link.token).not.toBe("");
      expect(link.expiresAt?.toISOString()).toBe(deadline.toISOString());

      const draft = machineDraft();
      const telling = await tellingFor({ draft, stopAction: link });
      if (telling.kind !== "interval") throw new Error("an autopilot site with a window is told an interval");
      expect(telling.copy).toBe("mail.draftReady.autopilotWindow");
      expect(telling.stopAction.token).toBe(link.token);
      // The telling is a **mail**, and the record follows the send (#174).
      const inboxBefore = inbox.length;
      const told = await sendDraftReadyMail({ draftId, at: TOLD_AT });
      expect(told.sent).toBe(true);
      expect(toldCurrentPair(machineDraft()).told).toBe(true);

      const mails = inbox.filter((mail) => mail.subject.startsWith("mail.draftReady"));
      expect(inbox.length).toBe(inboxBefore + 1);
      expect(mails).toHaveLength(1);
      expect(mails[0]!.to).toEqual([EMAIL]);
      expect(mails[0]!.html).toContain("mail.draftReady.autopilotWindow");

      // §12's "title, why-data" (#183). The page the mail is about is
      // named, and it is named **through the GeneratedText label** — the
      // one carrier model text reaches a customer by. The title never
      // appears in the subject, which is a registry key.
      const written = theDraftRow().title as string;
      expect(mails[0]!.html).toContain("generated.page.written");
      expect(mails[0]!.html).toContain(written);
      expect(mails[0]!.subject.startsWith("mail.draftReady")).toBe(true);
      // The subject names no title: a model-written title is said only in the heading, under its label.
      expect(mails[0]!.subject).not.toContain(written);

      // And why §7 chose it: the search it targets and how often it is
      // searched, read from the evidence stored at creation. This journey
      // measured that volume once, in the deep pass — the mail states that
      // number and does not go and ask again.
      expect(mails[0]!.html).toContain("mail.draftReady.fact.search");
      expect(mails[0]!.html).toContain("mail.draftReady.why.volume");
      // The one veto link, which the database accepts: the sender mints the token it sends, so the row's hash is
      // the hash of what reached the inbox, and the link minted by hand above is superseded.
      expect(hashToken(tokenFromInbox())).toBe(theDraftRow().veto_token_hash);

      // The window is the site's own — `VETO.defaultHours` from the moment
      // the page entered review — and the moment named in the telling is
      // the first publish time at or after it, never earlier.
      expect(link.expiresAt!.getTime() - TOLD_AT.getTime()).toBe(VETO.defaultHours * 3_600_000);
      const inside = becomesPublishable(machineDraft());
      expect(inside.publishable).toBe(true);
      if (!inside.publishable) throw new Error("unreachable");
      expect(inside.at.getTime()).toBeGreaterThanOrEqual(deadline.getTime());
      expect(telling.publishesAt.getTime()).toBe(inside.at.getTime());

    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "the stop link in that telling stops the page, and nothing is published",
    async () => {
      const draftId = await generateTonightsPage();
      const { token } = await enterReviewAndTell(draftId);

      const opportunityId = String(theDraftRow().opportunity_id);
      // SPEC §7 (2026-09-15, issue 712): the written draft queued it.
      expect(opportunities.rows.find((row) => row.id === opportunityId)?.status).toBe("queued");

      const redeemed = await redeemVeto(token, { kind: "customer", userId: USER_ID }, new Date(TOLD_AT.getTime() + 3_600_000));
      expect(redeemed).toEqual({ ok: true, draftId });
      expect(theDraftRow().state).toBe("skipped");
      // And the stop dismissed it: tomorrow's tick does not write the topic
      // the customer just said no to.
      expect(opportunities.rows.find((row) => row.id === opportunityId)?.status).toBe("dismissed");

      // Single use, and a skipped page has no edge to publishing at all.
      const again = await redeemVeto(token, { kind: "customer", userId: USER_ID }, new Date(TOLD_AT.getTime() + 7_200_000));
      expect(again.ok).toBe(false);
      const moved = await transition(draftId, "publishing", { kind: "system", job: "publish/execute" });
      expect(moved).toMatchObject({ ok: false, refused: "not_a_transition" });
      expect(db.rows("publications")).toEqual([]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "the window runs out and the page goes out once, at the customer's own address",
    async () => {
      const draftId = await generateTonightsPage();
      await enterReviewAndTell(draftId);

      const at = whenItIsDue();
      await closeTheWindow(draftId, at);

      const result = await publish({
        draftId,
        destination: "hosted",
        by: { kind: "system", job: "publish/execute" },
        at,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("unreachable");
      expect(theDraftRow().state).toBe("published");

      // The outcome is recorded as it happened, and the 24-hour check is
      // due because the delivery came back with an address — never because
      // of the destination's kind.
      const publication = db.rows("publications")[0];
      expect(publication?.delivery_state).toBe("delivered");
      expect(String(publication?.live_url)).toBe(`${LIVE_BASE}${LIVE_PATH}`);
      const due = new Date(String(publication?.verify_due_at)).getTime() - at.getTime();
      expect(due).toBe(PUBLISH_VERIFY_DELAY_H * 3_600_000);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "the stop hold: a page prepared before a stop is still there, in the state it was in",
    async () => {
      const draftId = await generateTonightsPage();
      await enterReviewAndTell(draftId);
      const at = whenItIsDue();
      await closeTheWindow(draftId, at);

      // The customer switches publishing off. It is read where the decision
      // is made, so no attempt begins.
      await setPublishing(SITE_ID, false);
      const held = await publish({
        draftId,
        destination: "hosted",
        by: { kind: "system", job: "publish/execute" },
        at,
      });
      expect(held.ok).toBe(false);
      if (held.ok) throw new Error("unreachable");
      expect(held.reason).toBe("held");
      // Held is the absence of an edge, not an eleventh state.
      expect(theDraftRow().state).toBe("approved");
      expect(db.rows("publications")).toEqual([]);

      const pages = await heldPages(SITE_ID);
      expect(pages.count).toBe(1);
      expect(await resumeOrder(SITE_ID)).toEqual([draftId]);

      // ReachKit's own stop is the second reason no attempt begins, in the same set and order; `reachKitStopped()`
      // reads `KILL_SWITCH`, bound once at module load, so the journey drives it through the machine's declared dependency.
      await setPublishing(SITE_ID, true);
      const stopped = await publish({
        draftId,
        destination: "hosted",
        by: { kind: "system", job: "publish/execute" },
        at,
        deps: {
          claimRecheckOutstanding: async () => false,
          outstandingMatch: async () => null,
          reachKitStopped: async () => true,
          isPublishingOn: async () => true,
          hasCeilingRoom: async () => true,
          destinationWorking: async () => true,
          rule: PUBLISHABLE_RULE,
        },
      });
      expect(stopped).toMatchObject({ ok: false, reason: "held" });
      expect(theDraftRow().state).toBe("approved");
      expect((await heldPages(SITE_ID)).count).toBe(1);
      expect(await resumeOrder(SITE_ID)).toEqual([draftId]);

      // And when both stops lift, the same page resumes, in the state it was held in.
      const out = await publish({
        draftId,
        destination: "hosted",
        by: { kind: "system", job: "publish/execute" },
        at,
      });
      expect(out.ok).toBe(true);
      expect(theDraftRow().state).toBe("published");
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "a failed delivery is claimed again on the clock, and the last retry brings the page to rest",
    async () => {
      const draftId = await generateTonightsPage();
      await enterReviewAndTell(draftId);
      const at = whenItIsDue();
      await closeTheWindow(draftId, at);

      // SPEC §3: unpaid, the due page waits where it is and the calendar names no time; paid, the next tick attempts it.
      const billing = billingDoubles.newMemoryBilling();
      const pastDue = () => (billing.users[0] = billingDoubles.account({ id: USER_ID, plan_status: "past_due" }));
      pastDue();
      billing.sites.push(billingDoubles.site({ id: SITE_ID, user_id: USER_ID }));
      setBillingStore(billingDoubles.memoryBillingStore(billing));
      expect(await engine.publishApproved({ draftId, destinationId: DEST_ID })).toEqual({ degraded: "held:unpaid" });
      expect(theDraftRow().state).toBe("approved");
      expect((await readCalendarFacts({ site: { siteId: SITE_ID, timeZone: TIME_ZONE }, month: monthOf(dayKeyOf(at, TIME_ZONE)), now: at })).customerChangeHoldsPages).toBe("unpaid");
      const subscription = subscriptionDouble({ id: `sub_${USER_ID}`, customer: `cus_${USER_ID}`, periodEnd: new Date(Date.now() + 30 * 86_400_000) });
      setStripe(stripeDouble({ ...newStripeDouble(), subscriptions: new Map([[`sub_${USER_ID}`, subscription]]) }));
      const pay = async (id: string) => expect(await onSubscriptionEvent({ id, type: "invoice.paid", data: { object: { lines: { data: [{ period: { end: Date.now() / 1000 + 30 * 86_400 } }] }, parent: { type: "subscription_details", subscription_details: { subscription } } } } } as never)).toEqual({ applied: true });
      await pay("evt_paid_1");

      // The destination is unavailable. §9: "Failed publish: back in the queue with a written reason."
      outage.on = true;
      const failed = await engine.publishApproved({ draftId, destinationId: DEST_ID });
      expect(failed).toEqual({ degraded: "publish:destination_unavailable" });
      expect(theDraftRow().state).toBe("failed");
      const publication = db.rows("publications")[0]!;
      expect(publication.delivery_state).toBe("failed");
      // Nothing is queued for a page that did not go out.
      expect(jobEvents).toEqual([]);

      // The moment the retry falls due is the schedule's own, read off the
      // row the claim wrote — there is no `retry_due_at` column, and that
      // is what keeps one home for the backoff (#200).
      const claimedAt = new Date(String(publication.claimed_at));
      const dueAt = retryDueAt(claimedAt, publication.attempt_no as number);
      expect(dueAt).toEqual(
        new Date(claimedAt.getTime() + (PUBLISH_RETRY_BACKOFF_MIN[0] ?? 5) * 60_000)
      );

      // The tick offers nothing a minute early, and offers this page on
      // the moment — which is the whole of what #200 adds: before it, a
      // page that failed once never tried again unless a person acted.
      expect(await dueRetries(new Date((dueAt as Date).getTime() - 60_000))).toEqual([]);
      expect(await dueRetries(dueAt as Date)).toEqual([
        { draftId, destinationId: DEST_ID },
      ]);

      // The stop holds a retry rather than cancelling it (§9): the sweep asks no switch and goes on offering the page,
      // the claim refuses the attempt, nothing moves, and it is offered again once publishing is back on.
      await setPublishing(SITE_ID, false);
      expect(await dueRetries(dueAt as Date)).toEqual([{ draftId, destinationId: DEST_ID }]);
      expect(await engine.publishApproved({ draftId, destinationId: DEST_ID })).toEqual({
        degraded: "held:switch_off",
      });
      expect(theDraftRow().state).toBe("failed");
      await setPublishing(SITE_ID, true);
      // A due retry is held the same way while the site is unpaid, and goes out on the tick after payment.
      pastDue();
      expect(await engine.publishApproved({ draftId, destinationId: DEST_ID })).toEqual({ degraded: "held:unpaid" });
      expect(theDraftRow().state).toBe("failed");
      await pay("evt_paid_2");

      // The tick re-enters through the same seam an approval does, and the site is answering again.
      outage.on = false;
      const retried = await engine.publishApproved({ draftId, destinationId: DEST_ID });
      expect(retried).toEqual({ done: true });
      expect(theDraftRow().state).toBe("published");
      // One row, not two: the retry re-claimed the row it already had.
      expect(db.rows("publications")).toHaveLength(1);
      // The delivery sends no event: the hourly tick reads the check it owes off the row.
      expect(jobEvents).toEqual([]);

      // Claimed and delivered, so the tick offers it no more.
      expect(await dueRetries(new Date((dueAt as Date).getTime() + 86_400_000))).toEqual([]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "the last permitted retry brings the page to rest needing the customer, through the machine's own edge",
    async () => {
      const draftId = await generateTonightsPage();
      await enterReviewAndTell(draftId);
      const at = whenItIsDue();
      await closeTheWindow(draftId, at);

      outage.on = true;
      // §9's "retry x3": the first attempt plus three retries, and the
      // fourth failure is the one that comes to rest. Each is entered
      // through the same seam, because the tick has no other.
      for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt += 1) {
        const outcome = await engine.publishApproved({ draftId, destinationId: DEST_ID });
        expect(outcome, `attempt ${attempt}`).toEqual({
          degraded: "publish:destination_unavailable",
        });
      }

      expect(theDraftRow().state).toBe("needs_attention");
      // needs_attention leaves the opportunity queued: a page waiting on its delivery is neither offered twice nor dismissed.
      const opportunityId = String(theDraftRow().opportunity_id);
      expect(opportunities.rows.find((row) => row.id === opportunityId)?.status).toBe("queued");
      // The reason it stopped is on the page's own history, written by the machine and not by the tick.
      const moves = (theDraftRow().transitions as { to: string; reason?: string }[]) ?? [];
      expect(moves.at(-1)).toMatchObject({
        to: "needs_attention",
        reason: "retries_exhausted",
      });
      expect(actionsFor({ page: { state: "needs_attention", stage: "needs_you", draftId, enteredReview: true, liveUrl: null, needsYou: { kind: "delivery" } } } as unknown as Parameters<typeof actionsFor>[0]).find((action) => action.kind === "link" && action.href.startsWith("/app/settings"))).toMatchObject({ href: "/app/settings/pages#publishing" });
      expect(db.rows("publications")).toHaveLength(1);

      // Owner O7: the tick lets it rest a day, re-attempts it as itself, and past seven days leaves it to the customer.
      expect(await Promise.all([3_600_000, 86_400_000, 8 * 86_400_000].map((ms) => dueRetries(new Date(Date.now() + ms))))).toEqual([[], [{ draftId, destinationId: DEST_ID, by: { kind: "system", job: "publish/retry" } }], []]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "+24h: ReachKit looks at the page, records what it saw, and tells the customer either way",
    async () => {
      const draftId = await generateTonightsPage();
      await enterReviewAndTell(draftId);
      const at = whenItIsDue();
      await closeTheWindow(draftId, at);
      const published = await publish({
        draftId,
        destination: "hosted",
        by: { kind: "system", job: "publish/execute" },
        at,
      });
      if (!published.ok) throw new Error("the page did not go out");

      // The live page, as the check finds it a day later.
      livePage.html = `<html><head><title>${PAGE_BODY.title}</title></head><body>${String(db.rows("drafts").find((d) => d.id === draftId)?.body_md)}</body></html>`;

      // The hourly tick runs the check the moment it is due, sending no event.
      await engine.runDueChecks(new Date(Date.parse(String(db.rows("publications")[0]?.verify_due_at))));

      // One recorded check, in the column whose null is what makes the row due.
      const row = db.rows("publications")[0];
      const stored = row?.verify as
        | { outcome?: string; checks?: Record<string, unknown> }
        | undefined;
      expect(stored?.outcome).toBe("found");
      // The four checks §9 promises, produced in the `found` arm and in no other.
      expect(Object.keys(stored?.checks ?? {}).sort()).toEqual([...CHECK_IDS].sort());

      // And it runs once, ever: a second call finds the outcome recorded
      // and reaches neither the page nor the mail again, and the sweep asks no more.
      const second = await engine.verifyLive({ publicationId: published.publicationId });
      expect(second).toEqual({ done: true });
      expect(inbox.filter((mail) => mail.subject.startsWith("mail.published"))).toHaveLength(1);
      await engine.runDueChecks(new Date());
      expect(jobEvents).toHaveLength(0);

      // The telling that goes with it: one mail, to the account that owns the site, in every arm of the check.
      const mails = inbox.filter((mail) => mail.subject.startsWith("mail.published"));
      expect(mails[0]?.to).toEqual([EMAIL]);
    },
    JOURNEY_TIMEOUT_MS
  );

  it(
    "and the calendar carries the page the tick wrote, in the state it is in",
    async () => {
      const draftId = await generateTonightsPage();
      await enterReviewAndTell(draftId);

      const now = new Date("2026-09-02T15:00:00.000Z");
      const month = monthOf(dayKeyOf(now, TIME_ZONE));
      const facts = await readCalendarFacts({
        site: { siteId: SITE_ID, timeZone: TIME_ZONE },
        month,
        now,
      });

      // The date the evening tick wrote the page for carries that page, in the state §9 has it in, not a planned placeholder.
      const page = facts.drafts.find((draft) => draft.draftId === draftId);
      expect(page).toBeDefined();
      expect(page?.state).toBe("in_review");
      expect(page?.scheduledFor).toBe(nextPublishDate(EVENING, SITE_CLOCK));
      // Its own veto window, read off the row the telling was composed from.
      expect(page?.vetoDeadline).not.toBeNull();
      // And §7's account of why the page exists travels with it, unchanged from the day supply chose it.
      expect(page?.why.search).toBe(TARGET_SEARCH);

      // The engine's held set counts every publishable page not attempted, this one included, but a held page only
      // vacates a date it has already missed; this date has not come round, so the page is drawn on its own (#175).
      expect((await heldPages(SITE_ID)).count).toBe(1);
      expect(facts.heldDays).toEqual([]);
      expect(facts.customerChangeHoldsPages).toBeNull();
    },
    JOURNEY_TIMEOUT_MS
  );

  it("issue #792 — a day ledger nobody can read spends nothing: tonight's page makes no model call", async () => {
    db.rpcs.delete("fetches_spend_since"); // the read answers an error
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await seedOneOpportunity();
      const outcome = await generateDayPage({ siteId: SITE_ID, publishDate: nextPublishDate(EVENING, SITE_CLOCK) });
      expect(outcome.ok).toBe(false);
      expect(modelCalls).toHaveLength(0);
      expect(ledger()).toEqual([]);
      const events = warned.mock.calls.map((c) => String(c[0]));
      expect(events.some((line) => line.includes("daily_spend_unreadable"))).toBe(true);
    } finally {
      warned.mockRestore();
    }
  }, JOURNEY_TIMEOUT_MS);

  it(
    "issue #792 — publications that cannot be counted hold the page, and the next tick publishes it once",
    async () => {
      const draftId = await generateTonightsPage();
      await enterReviewAndTell(draftId);
      const at = whenItIsDue();
      await closeTheWindow(draftId, at);

      db.unreadable.add("publications");
      const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      let held: Awaited<ReturnType<typeof publish>>;
      try {
        held = await publish({
          draftId,
          destination: "hosted",
          by: { kind: "system", job: "publish/execute" },
          at,
        });
        expect(warned.mock.calls.map((c) => String(c[0])).some((l) => l.includes("publish_ceiling_unreadable"))).toBe(true);
      } finally {
        warned.mockRestore();
      }
      expect(held).toEqual({ ok: false, reason: "held", heldBy: "ceiling_unreadable" });
      expect(theDraftRow().state).toBe("approved");

      // The read comes back: the next attempt counts nothing published today and the page goes out once.
      db.unreadable.delete("publications");
      const result = await publish({
        draftId,
        destination: "hosted",
        by: { kind: "system", job: "publish/execute" },
        at,
      });
      expect(result.ok).toBe(true);
      expect(theDraftRow().state).toBe("published");
      expect(db.rows("publications")).toHaveLength(1);
    },
    JOURNEY_TIMEOUT_MS
  );
  it.each([["writes its spare through the one loop: one page on the date", 0], ["has no room for its spare where the stopped write took the last of it", 1]] as const)("a day whose first topic is stopped by the customer %s", async (_ends, full) => {
    const { WRITE_AND_FIX_CENTS } = await import("../../src/lib/generate/cost"), date = nextPublishDate(EVENING, SITE_CLOCK), insert = generateStore.insertDraft;
    const { ids: [first, spare], row } = await committed(date, ["task tracking for agencies", TARGET_SEARCH], 1);
    generateStore.insertDraft = async (draft) => (draft.opportunity_id === first ? ((row(first!).status = "dismissed"), Promise.reject(new PageStopped(first!))) : insert(draft));
    if (full) { db.seed("drafts", [{ id: "stopped", site_id: SITE_ID, state: "skipped", scheduled_for: null, meta: { gaveUpDate: date } }]); db.seed("fetches", [{ id: "earlier", scan_id: SCAN_ID, site_id: SITE_ID, draft_id: "stopped", activity: "draft", source: "earlier", cost_cents: CAPS.DRAFT_C - WRITE_AND_FIX_CENTS - 0.01, created_at: EVENING.toISOString() }]); }
    expect(await engine.generateDraft({ siteId: SITE_ID, publishDate: date, now: EVENING })).toEqual(full ? { degraded: `generate:no_room;tried:${first}=customer_stop` } : { done: true, instead: expect.stringContaining(`next:tried:${first}=customer_stop`) }); expect(db.rows("drafts").filter((d) => d.id !== "stopped").map((d) => [d.opportunity_id, d.scheduled_for])).toEqual(full ? [] : [[spare, date]]);
  }, JOURNEY_TIMEOUT_MS);
  it("a link to another page is one line of a live page's See also list, added once at no cost, and no other byte changes", async () => {
    const { addLinkBacks } = await import("../../src/lib/generate/link-back"), liveId = await generateTonightsPage(), live = generateStore.rows.get(liveId)!, at = `https://${SITE_DOMAIN}/live`, url = `https://${SITE_DOMAIN}/newer`;
    const meta = live.meta as { pack: object }, profile = { job: null, products: [], audience: [], promises: ["Your crew is set up in 37 days."], vocabulary: [] }; // A live title that states the business's own figure never refuses a link.
    Object.assign(live, { title: `${live.title} in 37 Days`, meta: { ...meta, pack: { ...meta.pack, profile } }, body_md: `${live.body_md!.trimEnd()}\n\nSee also:\n\n- [Crew pricing](https://${SITE_DOMAIN}/pricing)\n- [Crew guide](https://${SITE_DOMAIN}/guide)\n` }); Object.assign(db.rows("drafts").find((d) => d.id === liveId)!, { state: "published" });
    db.seed("publications", [{ id: "pub-live", site_id: SITE_ID, draft_id: liveId, destination_id: DEST_ID, live_url: at, published_at: EVENING.toISOString(), unpublished_at: null }]);
    generateStore.liveVersionAt = async () => ({ draft: live, publishedAt: EVENING });
    const id = await seedOneOpportunity("seat plans", { type: "refresh_page", shortfall: { kind: "due", cause: "link", link: { url, title: "Seat plans for crews" } } }), row = opportunities.rows.find((each) => each.id === id)!;
    for (const each of [row, db.rows("opportunities").find((o) => o.id === id)!]) Object.assign(each, { site_id: SITE_ID, type: "refresh_page", status: "open", target_ref: at });
    const before = modelCalls.length, run = async () => [(await addLinkBacks({ siteId: SITE_ID, now: EVENING })).length, modelCalls.length - before];
    expect([await run(), await run()]).toEqual([[1, 0], [0, 0]]);
    const version = db.rows("drafts").find((d) => d.id !== liveId)!, line = `- [Seat plans for crews](${url})\n`, [left, right] = String(version.body_md).split(line);
    expect([version.state, version.scheduled_for, left! + right!]).toEqual(["in_review", null, live.body_md]);
  }, JOURNEY_TIMEOUT_MS);
  const movesOf = (row: { transitions?: unknown }) => (row.transitions as { from: string; to: string; reason?: string }[]).map((move) => [move.from, move.to, move.reason]);
  it("an interrupted write is stopped and its date freed, and the next tick writes the day again: one page on the date", async () => {
    const [date, later, cut] = [nextPublishDate(EVENING, SITE_CLOCK), new Date(EVENING.getTime() + 3 * 3_600_000), await seedOneOpportunity("task tracking for agencies")];
    // The run was cut off with its row on the date in `generating`, and a tick in between recorded the day drafted.
    const cutId = await generateStore.insertDraft({ site_id: SITE_ID, opportunity_id: cut, state: "generating", title: null, body_md: null, grounded_fact: null, attribution: null, scheduled_for: date } as never);
    Object.assign(generateStore.rows.get(cutId)!, { created_at: EVENING.toISOString() });
    db.seed("drafts", [...db.rows("drafts"), { id: "draft-before", site_id: SITE_ID, state: "published", transitions: [], scheduled_for: "2026-08-31" }]);
    await engine.recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "drafted", reason: null, at: EVENING });
    const missed = async () => (await engine.missedDays(openDraftDays(later, SITE_CLOCK).map((day) => ({ siteId: SITE_ID, ...day })))).map((day) => day.publishDate);
    expect([await missed(), await engine.stopLeftPage({ siteId: SITE_ID, draftId: cutId, scheduledFor: date, interrupted: true, why: "step_failed:interrupted" }, later), await missed()]).toEqual([[], { done: true }, [date]]);
    expect((await seedOneOpportunity(), await engine.generateDraft({ siteId: SITE_ID, publishDate: date, now: later }))).toEqual({ done: true });
    const row = db.rows("drafts").find((d) => d.id === cutId)!;
    expect([movesOf(row), row.scheduled_for, db.rows("drafts").filter((d) => d.scheduled_for === date).length]).toEqual([[["generating", "skipped", "step_failed:interrupted"]], null, 1]);
  }, JOURNEY_TIMEOUT_MS);
  it("a list sent as text is read, and one still unread is logged without its text and bought once", async () => {
    const opportunityId = await seedOneOpportunity();
    const day = { siteId: SITE_ID, publishDate: nextPublishDate(EVENING, SITE_CLOCK) }, warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    asText.push({ faq: (list) => `${JSON.stringify(list)} and more` });
    expect([await generateDayPage(day), modelCalls.length, warned.mock.calls.map((c) => String(c[0])).filter((line) => line.includes("write_list_unread"))]).toEqual([expect.objectContaining({ because: "step_failed", step: "write" }), 1, [expect.stringMatching(/^\{"event":"write_list_unread","list":"faq","why":"json","length":\d+\}$/)]]);
    asText.push({ sections: (list) => JSON.stringify(list.map((s, i) => (i === 1 ? { ...(s as object), heading: null } : i % 2 ? s : { ...(s as object), block: "steps" }))).replace(/\\n/g, "\n"), takeaways: JSON.stringify, faq: JSON.stringify });
    expect([await generateDayPage(day), warned.mock.calls.map((c) => String(c[0])).filter((line) => line.includes("write_section_dropped"))]).toEqual([expect.objectContaining({ ok: true }), ['{"event":"write_section_dropped","section":"sections[1].heading","was":"null"}']]);
    const written = async (takeaways: (list: unknown[]) => unknown) => (db.seed("drafts", []), setGenerateStore(joinedGenerateStore()), asText.push({ takeaways }), await generateDayPage({ ...day, opportunityId }), db.rows("drafts").map((row) => (/:::takeaways\n([\s\S]*?)\n:::/.exec(String(row.body_md))?.[1] ?? "").split("\n").map((line) => line.replace(/^- /, ""))));
    const items = generateFixtures.partsFromPage(PAGE_BODY, "tool").takeaways, lines = (event: string) => warned.mock.calls.map((c) => String(c[0])).filter((line) => line.includes(event));
    expect([await written((list) => list.map((text) => ({ text }))), await written((list) => `${list[0]}\n\n${list[1]}\n- ${list[2]}`), lines("write_list_refused"), (asText.push({ takeaways: () => [1, 2] }), await written(() => [1, 2]), db.rows("fetches").filter((row) => JSON.stringify(row.payload).includes("takeaways:invalid_union")).length), lines("write_list_refused")]).toEqual([[items], [items], [], 1, Array(2).fill('{"event":"write_list_refused","list":"takeaways","shape":"array<number>"}')]);
    warned.mockRestore();
  }, JOURNEY_TIMEOUT_MS);
  it("a write saved too late in its step owes its one fix call to the next step, made once however often that step runs", async () => {
    const real = Date.now.bind(Date), clock = { ahead: 0 }, late = vi.spyOn(Date, "now").mockImplementation(() => real() + clock.ahead);
    // Write 1 is refused at 78 s; write 2, saved at 170 s, claims a test nobody ran; the fix call answers clean.
    asText.push({ takeaways: () => { throw new Error(String((clock.ahead += 78_000))); } }, { sections: (list) => ((clock.ahead += 92_000), list.map((s, i) => (i === 0 ? { ...(s as object), body: `${(s as { body: string }).body} Our clients say it saved them a month of admin.` } : s))) });
    const owed = (await seedOneOpportunity(), await generateDayPage({ siteId: SITE_ID, publishDate: nextPublishDate(EVENING, SITE_CLOCK) }));
    const draftId = theDraftRow().id as string, step = async () => (await import("../../src/lib/generate/fix-step")).fixOwedPage({ draftId, now: EVENING });
    // The next step makes it and re-checks the page; a replay buys nothing, and one cut off before the page passed is the day's to stop.
    const fixes = [await step(), await step(), (Object.assign(generateStore.rows.get(draftId)!, { hard_rules_passed: false }), await step())];
    late.mockRestore();
    expect([owed, fixes, ["generate.write", "generate.fix"].map((source) => ledger().filter((row) => row.source === source).length), theDraftRow().state]).toEqual([{ ok: false, because: "fix_owed", draftId }, [{ ok: true, draftId }, { ok: true, draftId }, { ok: false, because: "step_failed", draftId, step: "fix" }], [2, 1], "generating"]);
  }, JOURNEY_TIMEOUT_MS);
  it("a passing page review refuses is stopped in the same run, never left being written", async () => {
    await seedOneOpportunity();
    db.seed("destinations", []);
    const ended = await engine.generateDraft({ siteId: SITE_ID, publishDate: nextPublishDate(EVENING, SITE_CLOCK), now: EVENING });
    expect([ended, theDraftRow().state, movesOf(theDraftRow())]).toEqual([{ degraded: "review:no_destination" }, "skipped", [["generating", "skipped", "review:no_destination"]]]);
  }, JOURNEY_TIMEOUT_MS);
  // A section that reports a testimonial nobody gave, which its fix call leaves standing.
  const invented = { sections: (list: unknown[]) => list.map((s, i) => ({ ...(s as object), heading: `Agency step ${i}`, body: `Agencies log client hours weekly and bill monthly, step ${i}. Our clients say it saved them a month of admin.` })) };
  /** The committed week: the first topic on the date, then its spares by place; what is left after them is off the week. */
  async function committed(date: string, searches: readonly string[], spares: number): Promise<{ ids: string[]; row: (id: string) => (typeof opportunities.rows)[number] }> {
    const ids: string[] = [], row = (id: string) => opportunities.rows.find((each) => each.id === id)!;
    for (const search of searches) ids.push(await seedOneOpportunity(search));
    await pageForDay(SITE_ID, date, EVENING);
    ids.forEach((id, i) => Object.assign(row(id), { plan_place: i <= spares ? i + 1 : null, planned_for: i === 0 ? date : null, plan_write_as: null, ready: true, unready_reason: null }));
    return { ids, row };
  }
  it.each([
    ["a software site", { category: "project management software", rivals: ["asana.com", "trello.com", "basecamp.com", "wrike.com"] }, "task tracking for agencies", TARGET_SEARCH],
    ["a bakery", { category: "bakery", rivals: ["goldencrust.com", "breadhouse.com", "flourmill.com", "ovenfresh.com"] }, "birthday cake delivery", "sourdough bread for cafes"],
  ] as const)("%s: a day whose topic is stopped with no spare left takes the next ranked new topic, once, whatever another date's page, an edit and a test draft spent in its window", async (_kind, site, stopped, next) => {
    const date = nextPublishDate(EVENING, SITE_CLOCK);
    Object.assign(generateStore.site!, site);
    const { ids: [first, last], row } = await committed(date, [stopped, next], 0), others = [{ id: "yesterday", state: "published", scheduled_for: "2026-08-31", meta: {} }, { id: "edit", state: "in_review", scheduled_for: null, meta: {} }, { id: "tested", state: "skipped", scheduled_for: null, meta: { test: true } }];
    for (const other of others) { db.rows("drafts").push({ ...other, site_id: SITE_ID, transitions: [] }); db.rows("fetches").push({ id: `spend-${other.id}`, scan_id: SCAN_ID, site_id: SITE_ID, draft_id: other.id, activity: "draft", source: "generate.write", cost_cents: CAPS.DRAFT_C, created_at: new Date(EVENING.getTime() + 60_000).toISOString() }); }
    asText.push(invented, invented);
    const ended = await engine.generateDraft({ siteId: SITE_ID, publishDate: date, now: EVENING }), drafts = db.rows("drafts").filter((d) => d.opportunity_id !== undefined), gone = drafts.find((d) => d.opportunity_id === first)!;
    expect([ended, drafts.filter((d) => d.scheduled_for === date).map((d) => [d.opportunity_id, d.state]), drafts.length, [gone.state, gone.scheduled_for, String(gone.body_md).includes("Our clients say it saved"), movesOf(gone)], row(first!).unready_reason])
      .toEqual([{ done: true, instead: `next:tried:${first}=rules:grounding;draft:${gone.id}` }, [[last, "in_review"]], 2, ["skipped", null, true, [["generating", "skipped", "rules:grounding"]]], "resting"]);
    // The day has its page, so nothing asks for it again.
    await engine.recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "drafted", reason: null, at: EVENING });
    expect(await engine.missedDays([{ siteId: SITE_ID, publishDate: date, hour: EVENING }])).toEqual([]);
  }, JOURNEY_TIMEOUT_MS);
  it("a day with nothing left to write says so with each topic it tried; one past its cap says no room, and its re-send writes one topic more", async () => {
    const date = nextPublishDate(EVENING, SITE_CLOCK), { DAY_PAGE_C } = await import("../../src/lib/generate/cost"), writes = () => ledger().filter((r) => r.source === "generate.write").length;
    const run = async () => (asText.push(invented, invented), String(((await engine.generateDraft({ siteId: SITE_ID, publishDate: date, now: EVENING })) as { degraded?: string }).degraded)), tried = (id: string) => `tried:${id}=rules:grounding;draft:${db.rows("drafts").find((d) => d.opportunity_id === id)?.id}`;
    const only = (await committed(date, ["task tracking for agencies"], 0)).ids[0]!;
    expect([await run(), writes()]).toEqual([`generate:no_opportunity;${tried(only)}`, 1]);
    db.seed("fetches", [...db.rows("fetches"), { id: "earlier", scan_id: SCAN_ID, site_id: SITE_ID, draft_id: db.rows("drafts").find((d) => d.opportunity_id === only)!.id, activity: "draft", source: "earlier", cost_cents: CAPS.DRAFT_C - 1, created_at: EVENING.toISOString() }]);
    const { ids } = await committed(date, ["client billing for studios", "shared calendars for crews", TARGET_SEARCH], 2);
    expect([await run(), writes()]).toEqual([`generate:no_room;${tried(ids[0]!)}`, 2]);
    expect([await run(), writes()]).toEqual([`generate:no_room;${tried(ids[1]!)}`, 3]);
    expect(ledger().reduce((sum, r) => sum + r.costCents, 0)).toBeLessThanOrEqual(CAPS.DRAFT_C + 2 * DAY_PAGE_C); // one page a delivery
  }, JOURNEY_TIMEOUT_MS);
  it.each([["the date", CAPS.DRAFT_C - 1], ["the site's day", CAPS.DAILY_SITE_C]] as const)("a date re-sent once %s spent its cap writes inside one page's room a context, and only the site's ceiling ends it", async (_spent, cents) => {
    const [date, { draftGenerate, dayEvent }, { DAY_PAGE_C }] = [nextPublishDate(EVENING, SITE_CLOCK), await import("../../src/jobs/draft-generate"), await import("../../src/lib/generate/cost"), await seedOneOpportunity()];
    db.seed("drafts", [{ id: "stopped", site_id: SITE_ID, state: "skipped", scheduled_for: null, meta: { gaveUpDate: date } }]); db.seed("fetches", [...db.rows("fetches"), ...[["failed", 150], ["rewrite", cents - 150]].map(([id, cost]) => ({ id, scan_id: SCAN_ID, site_id: SITE_ID, draft_id: "stopped", activity: "draft", source: "generate.write", cost_cents: cost, ...(cents === CAPS.DAILY_SITE_C ? {} : { created_at: new Date(EVENING.getTime() + 300_000).toISOString() }) }))]);
    await draftGenerate.perSubject!({ data: dayEvent({ siteId: SITE_ID, ...SITE_CLOCK }, { publishDate: date, hour: EVENING, again: true, rewrite: "retry" }).data, now: new Date(EVENING.getTime() + 540_000), step: (_name: string, body: () => Promise<unknown>) => body() } as never);
    const spent = ledger().reduce((sum, row) => sum + row.costCents, 0) - cents, ended = String(db.rows("draft_days").find((d) => d.publish_date === date)?.reason); expect(cents === CAPS.DAILY_SITE_C ? [modelCalls.length === 0, ended.endsWith(";ceiling:site")] : [db.rows("drafts").some((d) => d.scheduled_for === date && d.state === "in_review"), spent > 0 && spent <= 4 * DAY_PAGE_C]).toEqual([true, true]); // a delivery opens at most four contexts
  }, JOURNEY_TIMEOUT_MS);
  /** A page of the site that is live, written for `search`. */
  const goesLive = (search: string) => void (opportunities.livePages = [{ url: `${LIVE_BASE}/live`, title: "The live page", publishedAt: EVENING, row: generateFixtures.opportunity({ id: "live", targetQuery: search } as never) }]);
  it("a topic whose duplicate check is cut off twice gives the day to the next, each asked alone though a pass read it, and a day with no answer ends with that", async () => {
    const date = nextPublishDate(EVENING, SITE_CLOCK), { ids, row } = await committed(date, ["task tracking for agencies", TARGET_SEARCH], 1);
    for (const id of ids) Object.assign(row(id).evidence as object, { compared: 2 });
    goesLive("client reporting");
    const run = () => engine.generateDraft({ siteId: SITE_ID, publishDate: date, now: EVENING });
    said.push("cut_off", "cut_off", "cut_off", "cut_off");
    expect([await run(), db.rows("drafts").length]).toEqual([{ degraded: "generate:unread" }, 0]);
    askedLive.length = 0;
    said.push("cut_off", "cut_off");
    expect([await run(), askedLive, theDraftRow().opportunity_id, "asked" in (row(ids[0]!).evidence as object)]).toEqual([{ done: true }, ["task tracking for agencies", "task tracking for agencies", TARGET_SEARCH], ids[1], false]);
  }, JOURNEY_TIMEOUT_MS);
  it("a waiting page a live page has since answered is ended before its publish time and its date written once with another topic; unread, it waits", async () => {
    const date = nextPublishDate(EVENING, SITE_CLOCK), later = new Date(EVENING.getTime() + 3 * 3_600_000), { ids } = await committed(date, ["task tracking for agencies", TARGET_SEARCH], 1);
    const write = () => engine.generateDraft({ siteId: SITE_ID, publishDate: date, now: EVENING }), settled = async () => (await engine.settleRepeats([SITE_ID], later)).map((one) => one.ok && one.value);
    expect([await write(), askedLive]).toEqual([{ done: true }, []]);
    await engine.recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "drafted", reason: null, at: EVENING });
    const waiting = theDraftRow(), publishAt = new Date(EVENING.getTime() + 24 * 3_600_000), store = opportunityDoubles.memoryStore(opportunities);
    // The live pages cannot be read: nothing goes out, and nothing is ended.
    setOpportunityStore({ ...store, refreshPages: () => Promise.reject(new Error("timeout")) });
    expect([await settled(), (await dueApprovals(publishAt)).map((page) => page.held), waiting.state, waiting.scheduled_for]).toEqual([[{ degraded: "repeat:unread" }], ["live_unread"], "in_review", date]);
    setOpportunityStore(store);
    goesLive("client reporting");
    // Its customer's own words, and the free page they read, are theirs.
    for (const mark of [{ first_edited_at: "2026-09-01T14:00:00Z" }, { free_page: true }]) {
      const meta = waiting.meta;
      waiting.meta = { ...(meta as object), ...mark };
      expect([await settled(), askedLive]).toEqual([[], []]);
      waiting.meta = meta;
    }
    said.push("cut_off", "cut_off");
    expect([await settled(), waiting.state]).toEqual([[{ degraded: "repeat:unread" }], "in_review"]);
    said.push("repeat");
    expect([await settled(), await settled(), movesOf(waiting).at(-1), waiting.scheduled_for]).toEqual([[{ done: true }], [], ["in_review", "skipped", "repeats_live_page"], null]);
    const missed = async () => (await engine.missedDays(openDraftDays(later, SITE_CLOCK).map((day) => ({ siteId: SITE_ID, ...day })))).map((day) => day.publishDate);
    expect([await missed(), await write()]).toEqual([[date], { done: true }]);
    const asks = askedLive.length;
    await engine.recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "drafted", reason: null, at: later });
    expect([await settled(), await missed(), askedLive.length - asks, db.rows("drafts").filter((d) => d.scheduled_for === date).map((d) => [d.opportunity_id, d.state])]).toEqual([[], [], 0, [[ids[1], "in_review"]]]);
    expect((await dueApprovals(publishAt)).map((page) => page.held)).toEqual([undefined]);
  }, JOURNEY_TIMEOUT_MS);
  it("a day a harm stop left with no page is decided again by a newer weekly commit", async () => {
    const date = nextPublishDate(EVENING, SITE_CLOCK);
    await engine.recordDraftDay({ siteId: SITE_ID, publishDate: date, outcome: "no_page", reason: "generate:rules;topic:t;update:thin;harm_stop", at: EVENING });
    for (const [table, rows] of [["scans", [{ site_id: SITE_ID, tier: "weekly", status: "done", week_start: "2026-08-31", created_at: EVENING.toISOString() }]], ["ops_events", [{ kind: "week_research", site_id: SITE_ID, code: "2026-08-31", at: new Date(EVENING.getTime() + 3_600_000).toISOString() }]]] as const) db.seed(table, [...rows]);
    expect(await engine.missedDays([{ siteId: SITE_ID, publishDate: date }])).toEqual([{ siteId: SITE_ID, publishDate: date, again: true }]);
  });
});
