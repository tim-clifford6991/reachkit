// BUILD §7 — the one door between the opportunity engine and Postgres: the only place in the engine that names a
// table or a column. `dbAdmin()`, not `db()`: RLS gives `opportunities` no insert or update policy, the engine runs in
// jobs with no `auth.uid()`, and every call below is scoped by an explicit `site_id` predicate instead.
import type { OwnLivePage, RefreshInputs } from "./refresh";
import type { DraftOnTopic } from "./drafted";
import type { KnowledgeDigest } from "@/lib/site-profile/knowledge/read";
import { AsyncLocalStorage } from "node:async_hooks";
import { revalidateTag } from "next/cache";
import { dbAdmin } from "@/lib/db";
import { canonicalUrl } from "@/lib/measure/page-reading";
import type { KnownPage } from "@/lib/known-content/types";
import type { Profile } from "@/lib/market/questions/profile";
import type { HostedOwnPages } from "@/lib/publish/destinations/hosted/own-page";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
import type { InventoryRow } from "@/lib/site-profile/types";
import type { MarketConclusion } from "@/lib/market/infer/types";
import type {
  Acceptance,
  BusinessFit,
  Evidence,
  Family,
  Opportunity,
  OpportunityStatus,
  OpportunityType,
  PageType,
  PlanReason,
  PlanWriteAs,
  TopicSource,
  UnreadyReason,
  Winnability,
} from "./types";
import { isSourceHost } from "@/lib/market/rivals/domains";
import { topTenRowsOf, topTensOf } from "./cluster";
import type { TopTenRead } from "./derive/top-ten-kind";
import type { AskedBeside } from "./derive/topics";
import type { NotWorkingVerdict } from "./suppression";

/** The row as `opportunities` stores it. `jsonb` members arrive parsed and
 *  with their dates still ISO strings — `readOpportunity` revives them. */
export interface OpportunityRow {
  id: string;
  site_id: string;
  scan_id: string;
  type: string;
  family: string;
  target_query: string | null;
  target_ref: string;
  proposed_slug: string | null;
  title: string | null;
  /** §10's denormalised integer for sorts; the measurement itself lives in `evidence`, which nothing derives back from it. */
  volume: number | null;
  evidence: unknown;
  acceptance: unknown;
  fit_band: string | null;
  business_fit?: number | null;
  source?: string | null;
  page_type?: string | null;
  effort: string | number;
  status: string;
  cluster_key: string | null;
  absorbed_queries: string[];
  /** The customer stopped this topic: it is never proposed again. */
  stopped?: boolean;
  ready: boolean;
  unready_reason: string | null;
  rest_until?: string | null;
  /** The week the last weekly pass committed: the row's place in it (0 first), the site-local date it is planned
   *  for (none for a spare), and the type it is written as where that is not its own. */
  plan_place?: number | null;
  planned_for?: string | null;
  plan_write_as?: PlanWriteAs | null;
  /** Why the commit placed it: its points, their parts and the rule. */
  plan_reason?: PlanReason | null;
  created_at: string;
}

/** What `persist` writes. Not `Opportunity`: `id`, `status` and
 *  `createdAt` are the database's to assign, and `status_changed_at` is
 *  its default. */
export interface OpportunityInsert {
  site_id: string;
  scan_id: string;
  type: OpportunityType;
  family: Family;
  target_query: string | null;
  target_ref: string;
  proposed_slug: string | null;
  title: string | null;
  volume: number | null;
  evidence: Evidence;
  acceptance: Acceptance;
  fit_band: Winnability | null;
  business_fit?: BusinessFit | null;
  source?: TopicSource | null;
  page_type?: PageType | null;
  effort: number;
  /** Optional because the database defaults both: a row nothing has clustered carries no cluster and no absorbed sibling. */
  cluster_key?: string | null;
  absorbed_queries?: readonly string[];
}

export type InsertOutcome =
  | { outcome: "created"; row: OpportunityRow }
  /** The partial unique index refused it: an equivalent open or queued
   *  opportunity already exists. A normal return, never an error — a
   *  weekly top-up re-deriving the same target must add nothing. */
  | { outcome: "duplicate" };

/** One row of a committed week (issue 1559). */
export interface PlanEntry {
  opportunityId: string;
  place: number;
  plannedFor: string | null; // the site-local date, `YYYY-MM-DD`; `null` for a spare
  writeAs: PlanWriteAs | null;
  reason: PlanReason;
  /** What the commit also writes on the row: the update a live page's twin becomes, or the searches it absorbed. */
  set?: Partial<Pick<OpportunityInsert, "type" | "family" | "target_ref" | "proposed_slug" | "title" | "effort" | "evidence" | "absorbed_queries">>;
}

/** One of the site's own pages, as `draftedPages` returns it. */
export interface DraftedPage {
  /** The site-local date the page holds, `YYYY-MM-DD`. */
  date: string;
  state: string;
  title: string | null;
  row: OpportunityRow;
  /** The type the page was written as (`drafts.meta.contentType`), where
   *  the draft records one (issue 1455). */
  writtenAs?: string | null;
}

export interface OpportunityStore {
  insert(row: OpportunityInsert): Promise<InsertOutcome>;
  /** Open, non-`fix` rows for one site — the unused-supply set, and the set the ranking orders. `unblock` is excluded
   *  here, once, so no caller downstream has to restate the predicate. */
  openRankable(siteId: string): Promise<readonly OpportunityRow[]>;
  /** The count behind supply depth: open, not the Fix family, and ready (SPEC §6: an unready row is no day of supply). */
  countUnused(siteId: string): Promise<number>;
  /** Open, queued and done non-Fix rows a cluster collapse runs over, so a pass never plans a second page on a published topic. */
  clusterable(siteId: string): Promise<readonly OpportunityRow[]>;
  /** The ids of rows a draft was ever written from, published or not: the rows a pass's relevance prune never touches. */
  draftedOpportunityIds(siteId: string): Promise<ReadonlySet<string>>;
  /** When each row behind the site's live pages first went live, whatever its status: a published page's row may still read `queued`. */
  liveOpportunityIds?(siteId: string): Promise<ReadonlyMap<string, Date>>;
  /** The site's drafted pages, newest date first, at most `limit`: what a brief is told is covered, and where the week starts. */
  draftedPages(siteId: string, limit: number): Promise<readonly DraftedPage[]>;
  /** Q8: every draft of the site, newest first, with its row and what its pack's research read. Optional: absent reads none. */
  draftsOnTopics?(siteId: string): Promise<readonly DraftOnTopic[]>;
  /** The site's pages a tracked prompt's answer cited in the four weeks ending at `at`, from stored passes; nothing is bought. */
  citedPages(siteId: string, at: Date): Promise<readonly string[]>;
  /** The clusters of the site's live pages at any of `urls`. */
  clustersAt(siteId: string, urls: readonly string[]): Promise<readonly string[]>;
  /** The top tens the given scans bought, by `queryKey`, a later scan's over an earlier one's; never the whole report. */
  topTens(scanIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>;
  /** The same top tens with each result's domain, address and title, and when the scan bought them (issue 1506). */
  topTenRows(scanIds: readonly string[]): Promise<ReadonlyMap<string, TopTenRead>>;
  /** The "People also ask" and related searches of this site's research SERPs, each with its search, bought in the last `days`. */
  askedBeside(siteId: string, days: number): Promise<readonly AskedBeside[]>;
  /** The searches of this site's dismissed non-Fix rows, each with the volume it was dismissed at (`null` where none was
   *  measured), and whether the customer stopped it — a stopped row's absorbed searches with it. */
  dismissedSearches(siteId: string): Promise<readonly DismissedSearch[]>;
  /** Replaces the site's committed week with `entries`, keeping the rows dated after `keepAfter` where it is given. */
  commitPlan(siteId: string, entries: readonly PlanEntry[], keepAfter?: string): Promise<void>;
  /** The site's committed week, in place order, whatever each row's status is now. */
  plannedRows(siteId: string): Promise<readonly OpportunityRow[]>;
  /** The `week_start` of the site's last measured weekly pass, which names the commit it made; `null` before the first. */
  weeklyCommit(siteId: string): Promise<string | null>;
  /** Records the one recommit `date` allows; `false` where it is held. */
  claimRecommit(siteId: string, date: string): Promise<boolean>;
  /** Whether the site's market footprint was recorded open (SPEC §7 `no_footprint`; absent: never), and its one record. */
  footprintOpened?(siteId: string): Promise<boolean>;
  openFootprint?(siteId: string, row: string): Promise<void>;
  /** Each row's research as the cache holds it, at 0¢; absent, none is read and the week keeps the ranking's order. */
  researchHeld?(siteId: string, rows: readonly OpportunityRow[], now: Date): Promise<ReadonlyMap<string, import("@/lib/generate/standard").ResearchRead | null>>;
  /** SPEC §5: the search the free page of the scan the site was bought from was written for; absent or `null`, none. */
  freePageSearch?(siteId: string): Promise<string | null>;
  /** Writes a row's cluster and the searches it absorbed. */
  setCluster(opportunityId: string, clusterKey: string | null, absorbedQueries: readonly string[]): Promise<void>;
  /** The site's current stored report, or `null` where it has no readable one. */
  currentReport(siteId: string): Promise<StoredReport | null>;
  /** The moment the site's last non-`fix` opportunity left `open`, which is
   *  the moment supply hit zero. `null` where the site has never held one. */
  lastStatusChangeAt(siteId: string): Promise<Date | null>;
  /** Fallback for `exhaustedSince` on a site that has never held an
   *  opportunity: the completion time of its most recent completed scan, other than `except`. */
  latestCompletedScanAt(siteId: string, except?: string): Promise<Date | null>;
  byId(opportunityId: string): Promise<OpportunityRow | null>;
  byIds(opportunityIds: readonly string[]): Promise<OpportunityRow[]>;
  /** Open `fix_page` rows for one site, ready or not, oldest first — the
   *  rows readiness assesses, the ranking places and a week's scan retires. */
  openFixPages(siteId: string): Promise<readonly OpportunityRow[]>;
  /** Records whether a row passes readiness, with its reason when it does
   *  not. The two are written together, as the schema's biconditional asks. */
  setReadiness(opportunityId: string, reason: UnreadyReason | null): Promise<void>;
  /** The band a row carries, brought up to today's right-sizing law from
   *  the evidence already on it (issue 884). Written only where it changed,
   *  and never from a new measurement — `rebandFor` is arithmetic over
   *  stored numbers. */
  setFitBand(opportunityId: string, band: Winnability): Promise<void>;
  /** The volume a pass read for a row it already held unmeasured (SPEC §6,
   *  D64, issue 1301): the column, and the same figure in its evidence. */
  setVolume(opportunityId: string, volume: number, evidence: Evidence): Promise<void>;
  /** The row's evidence with the shape its stored results page gives it (`readiness.ts`), and its title where one is given. */
  setEvidence(opportunityId: string, evidence: Evidence, title?: string): Promise<void>;
  /** Stores the pass's business-fit judgement on a row it already held
   *  (issue 1134): judged once, read by readiness and the ranking. */
  setBusinessFit(opportunityId: string, fit: BusinessFit, source: TopicSource, pageType: PageType | null): Promise<void>;
  /** The site's structured market in force (`null` where none has been
   *  concluded) — what the fit is judged against — and the rivals it is
   *  measured against, as registrable domains; `quoted` marks the digest's passages no page says, for a caller that stores a fit fact. */
  marketFor(siteId: string, a?: { quoted: true }): Promise<{
    market: MarketConclusion | null;
    competitors: readonly string[];
    /** The site's tracked buyer prompts, the branded ones left out (issue 1208). Absent reads as none. */
    prompts?: readonly string[];
    /** The site's knowledge base as fit is shown it (issue 1133). Absent or `null` reads as none. */
    knowledge?: KnowledgeDigest | null;
    /** Where the business serves (`sites.market.area`, D67). Absent or `null` reads as nowhere named. */
    area?: MarketConclusion["serves"];
  }>;
  /** SPEC §6: every `not_working` verdict for one site, each joined through
   *  its publication to the opportunity the page was written for. One read
   *  on `page_verdicts (site_id, week_start)`; the window is applied by
   *  `suppressionOf`, because a retirement counts verdicts older than it. */
  notWorkingVerdicts(siteId: string): Promise<readonly NotWorkingVerdict[]>;
  /** A row whose acceptance test passed: its status moves to `done`. */
  markDone(opportunityId: string): Promise<void>;
  /** A row a draft was written from: `open` moves to `queued`, and no other
   *  status moves (SPEC §7, 2026-09-15 — issue 712). `true` says it moved. */
  markQueued(opportunityId: string): Promise<boolean>;
  /** A claim whose draft was never saved is given back: `queued` moves to `open` in one conditional update, and no other status moves. */
  reopenIfQueued(opportunityId: string): Promise<void>;
  /** A row whose draft the customer stopped: `open` or `queued` moves to
   *  `dismissed`, and `done` stays done (SPEC §7, 2026-09-15 — issue 712). */
  markDismissed(opportunityId: string, a?: { stopped: true }): Promise<void>;
  /** A planned page the customer stopped: `open` moves to `dismissed` in one
   *  conditional update, and `true` says it moved. */
  dismissIfOpen(opportunityId: string): Promise<boolean>;
  /** A row whose draft the generator stopped for the last time, or whose
   *  stopped draft the founder skipped (SPEC §7, D26, issue 1179): it is
   *  `open` and not ready (`resting`) until `until`. `open` and `queued`
   *  move; `done` and `dismissed` stay. */
  rest(opportunityId: string, until: Date): Promise<void>;
  /** A planned new page that becomes an update of a page the site already
   *  has (SPEC §7, D12, issue 1143): the row keeps its search, its status
   *  and its cluster, and takes the update's type, target and evidence. */
  becomeUpdate(opportunityId: string, update: Pick<OpportunityInsert, "type" | "family" | "target_ref" | "proposed_slug" | "title" | "effort" | "evidence"> & { plan_write_as?: null }): Promise<void>;
  /** The host the site's live hosted destination serves at, or `null`. */
  hostedHostFor(siteId: string): Promise<string | null>;
  /** The pages the site's hosted destination could update — its host and
   *  the slugs of ReachKit's live publications there (issue 781) — or `null`
   *  where the site's destination is not hosted. A read that fails updates
   *  nothing: an update is never made ready on a guess. */
  hostedOwnPages(siteId: string): Promise<HostedOwnPages | null>;
  /** The pages the crawl read of this domain (`site_profiles.inventory`) —
   *  the update candidates the Improve family matches to the market's
   *  questions (SPEC §7, 2026-09-16). Empty where no profile could be read:
   *  Improve then reads only the ranked urls, never a guessed page. */
  inventoryFor(domain: string): Promise<readonly InventoryRow[]>;
  /** The profile the ranking's intent term is classified against — §6.7's
   *  own, read out of the current report's `market` alone. `null` where it
   *  has none, which makes the ranking empty rather than guessed. */
  profileForSite(siteId: string): Promise<Profile | null>;
  /** SPEC §7 (2026-09-20, #928): the pages this site already has that are
   *  worth scoring against one planned topic — the database's own narrowing
   *  (full text, then trigram) over `known_content`. Empty where the index
   *  could not be read, which reads as "nothing is covered": an index that
   *  did not answer must never refuse a topic. */
  knownContentNear(a: { siteId: string; query: string }): Promise<readonly KnownPage[]>;
  /** SPEC §7 (2026-09-20, #928): re-reads the three sources of known content
   *  and writes what they say, before a pass derives. Never throws — a
   *  source that could not be read leaves its own rows as they were. */
  refreshKnownContent(a: {
    siteId: string;
    domain: string;
    inventory: readonly InventoryRow[];
  }): Promise<void>;
  /** SPEC §7 (*Pace*, issue 1139): the live pages ReachKit wrote for this
   *  site, each at its current version, and the two pools a newer fact is
   *  read from. */
  refreshInputs(siteId: string): Promise<RefreshInputs>;
  /** `refreshInputs`' pages without its pools, each marked where the customer stopped a refresh of it (never folded
   *  into an update): for the planners that read no text, the commit, a link back, a moved link and the hourly re-check. */
  refreshPages(siteId: string): Promise<readonly OwnLivePage[]>;
  /** SPEC §6 (D60, issue 1288): the prompts the site tracks today, which a
   *  topic's intent is matched against. */
  trackedPrompts(siteId: string): Promise<readonly { id: string; text: string }[]>;
}

// ── Reviving a row ──────────────────────────────────────────────────────

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function reviveDates(value: unknown): unknown {
  if (typeof value === "string") return ISO_INSTANT.test(value) ? new Date(value) : value;
  if (Array.isArray(value)) return value.map(reviveDates);
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, member] of Object.entries(value as Record<string, unknown>)) {
      out[key] = reviveDates(member);
    }
    return out;
  }
  return value;
}

export interface DismissedSearch {
  query: string;
  volume: number | null;
  stopped: boolean;
}

/** A dismissed row's searches: its own, and a stopped topic's absorbed ones. */
export function dismissedSearchesOf(row: Pick<OpportunityRow, "target_query" | "volume" | "stopped" | "absorbed_queries">): DismissedSearch[] {
  const stopped = row.stopped === true;
  const queries = [row.target_query, ...(stopped ? (row.absorbed_queries ?? []) : [])];
  return queries.flatMap((query) => (query === null ? [] : [{ query, volume: row.volume, stopped }]));
}

/** The row as the engine reads it: the schema's check constraints keep each cast's closed set, and dates in `evidence`
 *  and `volume` are revived, so an explanation reads back with the dates it was measured on. */
export function readOpportunity(row: OpportunityRow): Opportunity {
  const stored = reviveDates(row.evidence) as Evidence;
  // A row stored before rivals left sources out can still name one as its holder.
  const evidence = stored.family === "write" && stored.rival != null && isSourceHost(stored.rival.domain) ? { ...stored, rival: null } : stored;
  return {
    id: row.id,
    siteId: row.site_id,
    scanId: row.scan_id,
    type: row.type as OpportunityType,
    family: row.family as Family,
    targetQuery: row.target_query,
    targetRef: row.target_ref,
    title: row.title,
    volume: evidence.family === "fix" ? null : evidence.volume,
    evidence,
    acceptance: reviveDates(row.acceptance) as Acceptance,
    fitBand: row.fit_band as Winnability | null,
    businessFit: (row.business_fit ?? null) as BusinessFit | null,
    source: (row.source ?? null) as TopicSource | null,
    pageType: (row.page_type ?? null) as PageType | null,
    effort: typeof row.effort === "number" ? row.effort : Number(row.effort),
    status: row.status as OpportunityStatus,
    clusterKey: row.cluster_key,
    absorbedQueries: row.absorbed_queries ?? [],
    ready: row.ready,
    unreadyReason: row.unready_reason as UnreadyReason | null,
    restUntil: typeof row.rest_until === "string" ? new Date(row.rest_until) : null,
    createdAt: new Date(row.created_at),
    ...(row.plan_reason == null ? {} : { planReason: row.plan_reason }),
  };
}

// ── The default, Postgres-backed store ──────────────────────────────────
//
// One cast boundary: the generated `Database` type lacks this table's newer
// columns and types `target_query` as non-nullable, which Fix rows are not.

interface QueryResult<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
}

export interface MinimalQueryBuilder<T> extends PromiseLike<QueryResult<T>> {
  select(columns: string): MinimalQueryBuilder<T>;
  insert(rows: object): MinimalQueryBuilder<T>;
  update(values: object): MinimalQueryBuilder<T>;
  eq(column: string, value: string | boolean): MinimalQueryBuilder<T>;
  neq(column: string, value: string): MinimalQueryBuilder<T>;
  is(column: string, value: boolean | null): MinimalQueryBuilder<T>;
  not(column: string, operator: string, value: null): MinimalQueryBuilder<T>;
  in(column: string, values: readonly unknown[]): MinimalQueryBuilder<T>;
  like(column: string, pattern: string): MinimalQueryBuilder<T>;
  or(filters: string): MinimalQueryBuilder<T>;
  gte(column: string, value: string): MinimalQueryBuilder<T>;
  order(column: string, options: { ascending: boolean }): MinimalQueryBuilder<T>;
  limit(count: number): MinimalQueryBuilder<T>;
}

/** `page_verdicts` embedded through `publications → drafts → opportunities`,
 *  the three foreign keys the baseline declares. */
interface NotWorkingRow {
  week_start: string;
  publications: {
    drafts: { opportunities: { cluster_key: string | null; family: string; target_ref: string } | null } | null;
  } | null;
}

export interface MinimalClient {
  from<T>(table: string): MinimalQueryBuilder<T>;
}

/** The cast client, for the reads of this directory that are not the
 *  store's own (`refresh.ts`). */
export function untyped(): MinimalClient {
  return dbAdmin() as unknown as MinimalClient;
}

/** The tag the cached supply count reads under; every write here clears it for its site. */
export const supplyTag = (siteId: string): string => `supply:${siteId}`;

/** One row's columns written by id, only from a `from` status where given; whether it moved. A failure names the method. */
async function moveRow(method: string, opportunityId: string, values: object, from?: readonly string[]): Promise<boolean> {
  const query = untyped().from<{ site_id: string }>("opportunities").update(values).eq("id", opportunityId);
  const { data, error } = await (from === undefined ? query : query.in("status", from)).select("site_id");
  if (error) throw new Error(`opportunities.${method}: ${error.message}`);
  for (const row of data ?? []) supplyChanged(row.site_id);
  return (data ?? []).length > 0;
}
const updateRow = async (...a: Parameters<typeof moveRow>): Promise<void> => void (await moveRow(...a));

/** Never throws: outside a request (a suite, a script) there is no cache to clear, and the count's TTL bounds it. */
function supplyChanged(siteId: string): void {
  try {
    revalidateTag(supplyTag(siteId), { expire: 0 });
  } catch {}
}

/** Postgres' unique-violation class. The partial unique index raises it,
 *  and it is the one error this module reports as an outcome. */
const UNIQUE_VIOLATION = "23505";

/**
 * The rows, with an update's page named at the address it answers at **now**
 * (SPEC §7, 2026-09-18; issue 1182).
 *
 * An Improve row's `target_ref` — and the page its evidence names — is an
 * address copied off a page on the day the row was derived. Where that page
 * is one of the site's own hosted publications and its host has moved
 * since, the stored address names a host that serves nothing: readiness
 * would refuse the row as a page the destination cannot address, and the
 * calendar would name a dead link. So every read of a row goes through
 * here, and the address stays stored as it was written.
 *
 * A site with no Improve row costs no read, and a failure moves nothing.
 */
async function atCurrentHost<T extends { family: string; target_ref: string; evidence?: unknown }>(siteId: string, rows: readonly T[]): Promise<T[]> {
  if (!rows.some((row) => row.family === "improve")) return [...rows];
  let now: (url: string) => string;
  try {
    const { storedAddressesNow } = await import("@/lib/publish/destinations/hosted/store");
    now = await storedAddressesNow(siteId);
  } catch {
    return [...rows];
  }
  return rows.map((row) => {
    if (row.family !== "improve") return row;
    const targetRef = now(row.target_ref);
    if (targetRef === row.target_ref) return row;
    return { ...row, target_ref: targetRef, evidence: evidenceAt(row.evidence, now) };
  });
}

/** The two places an Improve row's evidence repeats its page's address. */
function evidenceAt(evidence: unknown, now: (url: string) => string): unknown {
  if (typeof evidence !== "object" || evidence === null) return evidence;
  const held = evidence as { pageUrl?: unknown; shortfall?: { page?: { url?: unknown } } };
  const page = held.shortfall?.page;
  return {
    ...held,
    ...(typeof held.pageUrl === "string" ? { pageUrl: now(held.pageUrl) } : {}),
    ...(typeof page?.url === "string"
      ? { shortfall: { ...held.shortfall, page: { ...page, url: now(page.url) } } }
      : {}),
  };
}

export const COLUMNS =
  "id, site_id, scan_id, type, family, target_query, target_ref, proposed_slug, " +
  "title, volume, evidence, acceptance, fit_band, business_fit, source, page_type, effort, status, cluster_key, " +
  "absorbed_queries, ready, unready_reason, rest_until, plan_place, planned_for, plan_write_as, plan_reason, created_at";

/** Rows by id in one read, each at its own site's current host; an id with no row is left out. */
async function rowsById(ids: readonly string[]): Promise<OpportunityRow[]> {
  const { data, error } = await untyped().from<OpportunityRow>("opportunities").select(COLUMNS).in("id", [...ids]);
  if (error) throw new Error(`opportunities.byIds: ${error.message}`);
  const sites = [...new Set((data ?? []).map((row) => row.site_id))];
  return (await Promise.all(sites.map((site) => atCurrentHost(site, (data ?? []).filter((row) => row.site_id === site))))).flat();
}

export function supabaseOpportunityStore(): OpportunityStore {
  return {
    async insert(row) {
      const { data, error } = await untyped().from<OpportunityRow>("opportunities").insert(row).select(COLUMNS);
      if (error) {
        if (error.code === UNIQUE_VIOLATION) return { outcome: "duplicate" };
        throw new Error(`opportunities.insert: ${error.message}`);
      }
      const created = data?.[0];
      if (!created) throw new Error("opportunities.insert: the insert returned no row");
      supplyChanged(created.site_id);
      return { outcome: "created", row: created };
    },

    async openRankable(siteId) {
      const { data, error } = await untyped().from<OpportunityRow>("opportunities").select(COLUMNS).eq("site_id", siteId)
        .eq("status", "open").neq("family", "fix").order("created_at", { ascending: true });
      if (error) throw new Error(`opportunities.openRankable: ${error.message}`);
      return atCurrentHost(siteId, data ?? []);
    },

    async countUnused(siteId) {
      const { data, error } = await untyped().from<{ id: string; type: string; target_query: string | null }>("opportunities").select("id, type, target_query")
        .eq("site_id", siteId).eq("status", "open").eq("ready", true).neq("family", "fix");
      if (error) throw new Error(`opportunities.countUnused: ${error.message}`);
      return (data ?? []).length;
    },

    async clusterable(siteId) {
      const { data, error } = await untyped().from<OpportunityRow>("opportunities").select(COLUMNS).eq("site_id", siteId)
        .in("status", ["open", "queued", "done"]).neq("family", "fix").order("created_at", { ascending: true });
      if (error) throw new Error(`opportunities.clusterable: ${error.message}`);
      return atCurrentHost(siteId, data ?? []);
    },

    async draftedOpportunityIds(siteId) {
      const { data, error } = await untyped().from<{ opportunity_id: string | null }>("drafts").select("opportunity_id").eq("site_id", siteId);
      if (error) throw new Error(`opportunities.draftedOpportunityIds: ${error.message}`);
      return new Set((data ?? []).flatMap((draft) => draft.opportunity_id ?? []));
    },

    async liveOpportunityIds(siteId) {
      const { data, error } = await untyped().from<{ published_at: string; drafts: { opportunity_id: string | null } | null }>("publications").select("published_at, drafts(opportunity_id)")
        .eq("site_id", siteId).not("published_at", "is", null).not("live_url", "is", null).is("unpublished_at", null).order("published_at", { ascending: false });
      if (error) throw new Error(`opportunities.liveOpportunityIds: ${error.message}`);
      return new Map((data ?? []).flatMap((page) => (page.drafts?.opportunity_id == null ? [] : [[page.drafts.opportunity_id, new Date(page.published_at)] as const])));
    },

    async draftedPages(siteId, limit) {
      const { data, error } = await untyped()
        .from<{
          scheduled_for: string | null;
          state: string;
          title: string | null;
          written_as: string | null;
          opportunities: OpportunityRow | null;
        }>("drafts")
        .select(`scheduled_for, state, title, written_as:meta->>contentType, opportunities(${COLUMNS})`)
        .eq("site_id", siteId)
        // A descending order puts a row with no date first.
        .not("scheduled_for", "is", null)
        .order("scheduled_for", { ascending: false })
        .limit(limit);
      if (error) throw new Error(`opportunities.draftedPages: ${error.message}`);
      const pages = (data ?? []).flatMap((draft) =>
        draft.scheduled_for === null || draft.opportunities === null
          ? []
          : [{ date: draft.scheduled_for, state: draft.state, title: draft.title, writtenAs: draft.written_as ?? null, row: draft.opportunities }]
      );
      const rows = await atCurrentHost(
        siteId,
        pages.map((page) => page.row)
      );
      return pages.map((page, index) => ({ ...page, row: rows[index] ?? page.row }));
    },

    async draftsOnTopics(siteId) {
      type Row = { id: string; created_at: string; state: string; transitions: unknown; rivals: unknown; claims: unknown; products: unknown; searches: unknown; opportunities: OpportunityRow | null };
      const { data, error } = await untyped()
        .from<Row>("drafts")
        .select(`id, created_at, state, transitions, rivals:meta->pack->business->rivals, claims:meta->pack->claims, products:meta->pack->products, searches:meta->pack->target->searches, opportunities(${COLUMNS})`)
        .eq("site_id", siteId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(`opportunities.draftsOnTopics: ${error.message}`);
      const { draftOnTopic } = await import("./drafted");
      return (data ?? []).flatMap((d) => (d.opportunities === null ? [] : [draftOnTopic(d, readOpportunity(d.opportunities))]));
    },

    async citedPages(siteId, at) {
      // Lazy: the weekly reader reaches the db and the report module.
      const [{ readPromptWindow }, { weekStartFor }, { readSiteZone }] = await Promise.all([
        import("@/lib/scan/weekly/prompts"),
        import("@/lib/scan/weekly/week"),
        import("@/lib/scan/weekly/store"),
      ]);
      const zone = await readSiteZone(siteId);
      if (zone === null) return [];
      const window = await readPromptWindow({ siteId, zone, weekStart: weekStartFor({ at, zone }) });
      return [...new Set(window.weeks.flatMap((week) => week.samples.flatMap((sample) => sample.ownUrls)))];
    },

    async clustersAt(siteId, urls) {
      const { data, error } = await untyped()
        .from<{ live_url: string | null; drafts: { opportunities: { cluster_key: string | null } | null } | null }>("publications")
        .select("live_url, drafts(opportunities(cluster_key))")
        .eq("site_id", siteId)
        .not("live_url", "is", null)
        .is("unpublished_at", null);
      if (error) throw new Error(`opportunities.clustersAt: ${error.message}`);
      // An AI answer links the address a page answers at now (issue 1182).
      const { storedAddressesNow } = await import("@/lib/publish/destinations/hosted/store");
      const now = await storedAddressesNow(siteId);
      const wanted = new Set(urls.map(canonicalUrl));
      const keys = (data ?? []).flatMap((row) => {
        const key = row.drafts?.opportunities?.cluster_key ?? null;
        if (key === null || row.live_url === null) return [];
        return wanted.has(canonicalUrl(row.live_url)) || wanted.has(canonicalUrl(now(row.live_url))) ? [key] : [];
      });
      return [...new Set(keys)];
    },

    async topTens(scanIds) {
      return new Map((await reportsOf(scanIds, "topTens")).flatMap((report) => [...topTensOf(report)]));
    },

    async topTenRows(scanIds) {
      return new Map((await reportsOf(scanIds, "topTenRows")).flatMap((report) => [...topTenRowsOf(report)].map(([query, read]) => [query, { at: new Date(report.created_at), ...read }] as const)));
    },

    async askedBeside(siteId, days) {
      const since = new Date(Date.now() - days * 86_400_000).toISOString();
      const { data, error } = await untyped()
        .from<{ cache_key: string; created_at: string; paa: unknown; related: unknown; listedPaa: unknown; listedRelated: unknown }>("fetches")
        // The two lists only, from a stored SERP object or the vendor's one-row list: the rest of the SERP never leaves the database.
        .select("cache_key, created_at, paa:payload->peopleAlsoAsk, related:payload->relatedSearches, listedPaa:payload->0->peopleAlsoAsk, listedRelated:payload->0->relatedSearches")
        .or(`site_id.eq.${siteId},site_id.is.null`) // free-scan rows have no site_id yet; both use idx_fetches_site_day
        .like("cache_key", `%|site:${siteId}|paa`).gte("created_at", since);
      if (error) throw new Error(`opportunities.askedBeside: ${error.message}`);
      const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
      return (data ?? []).flatMap((row) => {
        const term = row.cache_key.split("|")[0] ?? "";
        return term === "" ? [] : [{ term, peopleAlsoAsk: strings(row.listedPaa ?? row.paa), related: strings(row.listedRelated ?? row.related), at: new Date(row.created_at) }];
      });
    },

    async dismissedSearches(siteId) {
      const { data, error } = await untyped()
        .from<Pick<OpportunityRow, "target_query" | "volume" | "stopped" | "absorbed_queries">>("opportunities")
        .select("target_query, volume, stopped, absorbed_queries")
        .eq("site_id", siteId).eq("status", "dismissed").neq("family", "fix");
      if (error) throw new Error(`opportunities.dismissedSearches: ${error.message}`);
      return (data ?? []).flatMap(dismissedSearchesOf);
    },

    setCluster: (opportunityId, clusterKey, absorbedQueries) => updateRow("setCluster", opportunityId, { cluster_key: clusterKey, absorbed_queries: [...absorbedQueries] }),

    async lastStatusChangeAt(siteId) {
      const { data, error } = await untyped().from<{ status_changed_at: string }>("opportunities").select("status_changed_at")
        .eq("site_id", siteId).neq("family", "fix").order("status_changed_at", { ascending: false }).limit(1);
      if (error) throw new Error(`opportunities.lastStatusChangeAt: ${error.message}`);
      const at = data?.[0]?.status_changed_at;
      return at === undefined ? null : new Date(at);
    },

    async latestCompletedScanAt(siteId, except) {
      const completed = untyped().from<{ created_at: string }>("scans").select("created_at").eq("site_id", siteId).in("status", ["done", "degraded"]);
      const { data, error } = await (except === undefined ? completed : completed.neq("id", except)).order("created_at", { ascending: false }).limit(1);
      if (error) throw new Error(`opportunities.latestCompletedScanAt: ${error.message}`);
      const at = data?.[0]?.created_at;
      return at === undefined ? null : new Date(at);
    },

    byId: async (opportunityId) => (await rowsById([opportunityId]))[0] ?? null,
    byIds: rowsById,

    async openFixPages(siteId) {
      const { data, error } = await untyped().from<OpportunityRow>("opportunities").select(COLUMNS)
        .eq("site_id", siteId).eq("status", "open").eq("type", "fix_page").order("created_at", { ascending: true });
      if (error) throw new Error(`opportunities.openFixPages: ${error.message}`);
      return data ?? [];
    },

    setFitBand: (opportunityId, band) => updateRow("setFitBand", opportunityId, { fit_band: band }),

    setVolume: (opportunityId, volume, evidence) => updateRow("setVolume", opportunityId, { volume, evidence }),

    setEvidence: (opportunityId, evidence, title) => updateRow("setEvidence", opportunityId, title === undefined ? { evidence } : { evidence, title }),

    setBusinessFit: (opportunityId, fit, source, pageType) => updateRow("setBusinessFit", opportunityId, { business_fit: fit, source, page_type: pageType }),

    async marketFor(siteId, a) {
      const { readSiteMarket } = await import("@/lib/market/infer/stored");
      const site = await readSiteMarket(siteId);
      const { readPromptSet } = await import("@/lib/market/prompts/store");
      // A site with no set yet, or one that could not be read, has none.
      const prompts = await readPromptSet(siteId)
        .then((set) => set.prompts.filter((prompt) => prompt.kind !== "branded").map((prompt) => prompt.text))
        .catch(() => []);
      // SPEC §6 (2026-09-29, issue 1133): the knowledge base beside it. A
      // read that fails is `null` (`readKnowledgeBase` never throws).
      const { readKnowledgeBase, knowledgeDigest, quotedDigest } = await import("@/lib/site-profile/knowledge/read");
      const base = site == null ? null : await readKnowledgeBase({ siteId, domain: site.domain });
      const knowledge = base === null ? null : a?.quoted ? await quotedDigest(siteId, knowledgeDigest(base)) : knowledgeDigest(base);
      // SPEC §6 (D49, issue 1270): topics are derived from the market's
      // searched terms and the founder's own answer about who buys, so a
      // label nobody searches never reaches a page's subject.
      const current = site?.stored.current ?? null;
      const { spokenMarket } = await import("@/lib/market/infer/terms");
      const { readBusinessEdits } = await import("@/lib/site-profile/business/edits");
      const buyers = current === null ? null : await readBusinessEdits(siteId).then((edits) => edits.answers.buyers ?? null).catch(() => null);
      const market = current === null ? null : spokenMarket(current, buyers);
      return { market, competitors: site?.competitors ?? [], prompts, knowledge, area: site?.stored.area?.place ?? null };
    },

    async commitPlan(siteId, entries, keepAfter) {
      const placed = untyped()
        .from<OpportunityRow>("opportunities")
        .update({ plan_place: null, planned_for: null, plan_write_as: null, plan_reason: null })
        .eq("site_id", siteId)
        .not("plan_place", "is", null);
      const cleared = await (keepAfter === undefined ? placed : placed.or(`planned_for.is.null,planned_for.lte.${keepAfter}`));
      if (cleared.error) throw new Error(`opportunities.commitPlan: ${cleared.error.message}`);
      for (const entry of entries) {
        const { error } = await untyped()
          .from<OpportunityRow>("opportunities")
          .update({ plan_place: entry.place, planned_for: entry.plannedFor, plan_write_as: entry.writeAs, plan_reason: entry.reason, ...entry.set })
          .eq("id", entry.opportunityId)
          .eq("site_id", siteId);
        if (error) throw new Error(`opportunities.commitPlan: ${error.message}`);
      }
    },

    async plannedRows(siteId) {
      const { data, error } = await untyped().from<OpportunityRow>("opportunities").select(COLUMNS)
        .eq("site_id", siteId).not("plan_place", "is", null).order("plan_place", { ascending: true });
      if (error) throw new Error(`opportunities.plannedRows: ${error.message}`);
      return atCurrentHost(siteId, data ?? []);
    },
    async weeklyCommit(siteId) {
      const { data, error } = await untyped().from<{ week_start: string }>("scans").select("week_start")
        .eq("site_id", siteId).eq("tier", "weekly").not("week_start", "is", null).in("status", ["done", "degraded"]).order("week_start", { ascending: false }).limit(1);
      if (error) throw new Error(`opportunities.weeklyCommit: ${error.message}`);
      return data?.[0]?.week_start ?? null;
    },
    claimRecommit: async (siteId, date) => (await import("@/lib/ops/events")).claimOpsEvent("week_recommitted", siteId, date, date),
    footprintOpened: async (siteId) => (await import("@/lib/ops/events")).opsEventHeld("market_footprint", siteId, "open"),
    researchHeld: async (siteId, rows, now) => (await import("@/lib/generate/research-queue")).researchHeld(siteId, rows, now),
    freePageSearch: async (siteId) => (await import("@/lib/mail/leads/store")).freePageSearch(siteId),
    openFootprint: async (siteId, row) => void (await (await import("@/lib/ops/events")).claimOpsEvent("market_footprint", siteId, "open", row)),

    setReadiness: (opportunityId, reason) => updateRow("setReadiness", opportunityId, { ready: reason === null, unready_reason: reason }),

    async notWorkingVerdicts(siteId) {
      const { data, error } = await untyped()
        .from<NotWorkingRow>("page_verdicts")
        .select("week_start, publications(drafts(opportunities(cluster_key, family, target_ref)))")
        .eq("site_id", siteId)
        .eq("verdict", "not_working")
        .order("week_start", { ascending: false });
      if (error) throw new Error(`opportunities.notWorkingVerdicts: ${error.message}`);
      const judged = (data ?? []).map((row) => ({
        week: row.week_start,
        o: row.publications?.drafts?.opportunities ?? null,
      }));
      // A retired page is compared with a row's own target, and the rows
      // are read at the current host — so this one is too.
      const held = judged.flatMap(({ o }) => (o === null ? [] : [o]));
      const now = await atCurrentHost(siteId, held);
      const targetOf = new Map(held.map((o, index) => [o, now[index]?.target_ref ?? o.target_ref]));
      return judged.map(({ week, o }) => ({
        week,
        clusterKey: o?.cluster_key ?? null,
        family: (o?.family as Family | undefined) ?? null,
        targetRef: o === null ? null : (targetOf.get(o) ?? null),
      }));
    },

    markDone: (opportunityId) => updateRow("markDone", opportunityId, { status: "done" }),

    markQueued: (opportunityId) => moveRow("markQueued", opportunityId, { status: "queued" }, ["open"]),

    reopenIfQueued: (opportunityId) => updateRow("reopenIfQueued", opportunityId, { status: "open" }, ["queued"]),

    markDismissed: (opportunityId, a) =>
      updateRow("markDismissed", opportunityId, { status: "dismissed", ...(a?.stopped ? { stopped: true } : {}) }, ["open", "queued"]),

    dismissIfOpen: (opportunityId) => moveRow("dismissIfOpen", opportunityId, { status: "dismissed", stopped: true }, ["open"]),

    rest: (opportunityId, until) =>
      updateRow("rest", opportunityId, { status: "open", rest_until: until.toISOString(), ready: false, unready_reason: "resting" }, ["open", "queued"]),

    becomeUpdate: (opportunityId, update) => updateRow("becomeUpdate", opportunityId, update),

    async hostedHostFor(siteId) {
      const { data, error } = await untyped()
        .from<{ hostname: string | null }>("destinations")
        .select("hostname")
        .eq("site_id", siteId)
        .eq("kind", "hosted")
        .is("deleted_at", null)
        .limit(1);
      if (error) throw new Error(`opportunities.hostedHostFor: ${error.message}`);
      return data?.[0]?.hostname ?? null;
    },

    hostedOwnPages: (siteId) => import("@/lib/publish/destinations/hosted/store").then((m) => m.hostedOwnPagesOfSite(siteId)).catch(() => ({ host: "", slugs: [] })),

    async knownContentNear(a) {
      try {
        const { knownContentNear } = await import("@/lib/known-content");
        return await knownContentNear(a);
      } catch {
        // Nothing is covered, rather than everything refused: see the
        // interface's own note.
        return [];
      }
    },

    async refreshKnownContent(a) {
      try {
        const { refreshKnownContentFor } = await import("@/lib/known-content");
        await refreshKnownContentFor(a);
      } catch {
        // `refreshKnownContentFor` logs what it could not read; a pass does
        // not fail because a customer's blog did not answer.
      }
    },

    refreshInputs: async (siteId) => (await import("./refresh")).readRefreshInputs(siteId),
    refreshPages: async (siteId) => import("./refresh").then(async ({ addressKey, ownLivePages, stoppedRefreshes }) => { const [pages, stopped] = await Promise.all([ownLivePages(siteId), stoppedRefreshes(siteId)]); return pages.map((page) => ({ ...page, stopped: stopped.has(addressKey(page.url)) })); }),
    trackedPrompts: async (siteId) => (await (await import("@/lib/market/prompts/store")).readPromptSet(siteId)).prompts,

    inventoryFor: (domain) => import("@/lib/site-profile/store").then(async (m) => (await m.readSiteProfile(domain))?.inventory ?? []).catch(() => []),

    async profileForSite(siteId) {
      const market = (await currentOf<{ market: StoredReport["market"] | null }>(siteId, "market:report->market"))?.market;
      return market == null || market.kind === "unmeasured" ? null : market.value.profile;
    },

    currentReport: currentReportOf,
  };
}

async function currentOf<T>(siteId: string, columns: string): Promise<T | undefined> {
  const { data, error } = await untyped().from<T>("scans").select(columns).eq("site_id", siteId).is("is_current", true).limit(1);
  if (error) throw new Error(`opportunities.currentScan: ${error.message}`);
  return data?.[0];
}

async function currentReportOf(siteId: string): Promise<StoredReport | null> {
  const blob = (await currentOf<{ report: unknown }>(siteId, "report"))?.report;
  return blob === undefined || blob === null ? null : readStoredReport(blob);
}

let store: OpportunityStore | null = null;
/** A dry run's store for the calls inside it alone, so a concurrent request still writes through the real one. */
export const storeScope = new AsyncLocalStorage<OpportunityStore>();

/** Lazily constructed, so importing this module does not construct a database client. */
export function opportunityStore(): OpportunityStore {
  return storeScope.getStore() ?? (store ??= supabaseOpportunityStore());
}

/** One opportunity by id: a restarted draft is written again for the one it was written for. */
export async function opportunityById(opportunityId: string): Promise<Opportunity | null> {
  const row = await opportunityStore().byId(opportunityId);
  return row === null ? null : readOpportunity(row);
}

/** The suites' one door in; `null` restores the real one. */
export function setOpportunityStore(next: OpportunityStore | null): void {
  store = next;
}

/** The stored bought results of the scans, oldest first, so a later scan's top ten wins; only `topTens` joins on the page questions, so only it reads them. */
async function reportsOf(scanIds: readonly string[], what: "topTens" | "topTenRows") {
  if (scanIds.length === 0) return [];
  const { data, error } = await untyped().from<Pick<StoredReport, "questions" | "serps"> & Partial<Pick<StoredReport, "pageQuestions">> & { created_at: string }>("scans").select(`questions:report->questions, serps:report->serps, ${what === "topTens" ? "pageQuestions:report->pageQuestions, " : ""}created_at`).in("id", [...scanIds]).order("created_at", { ascending: true });
  if (error) throw new Error(`opportunities.${what}: ${error.message}`);
  return data ?? [];
}
