// BUILD §7 — what the opportunity engine asks of its store. `store.ts` answers it from Postgres.
import type { OwnLivePage } from "./refresh";
import type { DraftOnTopic } from "./drafted";
import type { KnowledgeDigest } from "@/lib/site-profile/knowledge/read";
import type { KnownPage } from "@/lib/known-content/types";
import type { Profile } from "@/lib/market/questions/profile";
import type { HostedOwnPages } from "@/lib/publish/destinations/hosted/own-page";
import type { StoredReport } from "@/lib/scan/report";
import type { InventoryRow } from "@/lib/site-profile/types";
import type { MarketConclusion } from "@/lib/market/infer/types";
import type { BusinessFit, Evidence, PageType, PlanReason, PlanWriteAs, TopicSource, UnreadyReason, Winnability } from "./types";
import type { DismissedSearch, OpportunityInsert, OpportunityRow } from "./row";
import type { TopTenRead } from "./derive/top-ten-kind";
import type { AskedBeside } from "./derive/topics";
import type { JudgedVersion } from "./rank/kinds";

export type InsertOutcome =
  | { outcome: "created"; row: OpportunityRow }
  /** The partial unique index refused it: an equivalent open or queued
   *  opportunity already exists. A normal return, never an error — a
   *  weekly top-up re-deriving the same target must add nothing. */
  | { outcome: "duplicate" };

/** One row of a committed week. */
export interface PlanEntry {
  opportunityId: string;
  place: number;
  plannedFor: string | null; // the site-local date, `YYYY-MM-DD`; `null` for a spare
  writeAs: PlanWriteAs | null;
  reason: PlanReason;
  /** What the commit also writes on the row: the update a live page's twin becomes, or the searches it absorbed. */
  set?: Partial<Pick<OpportunityInsert, "type" | "family" | "target_ref" | "proposed_slug" | "title" | "evidence" | "absorbed_queries">>;
}

/** One of the site's own pages, as `draftedPages` returns it. */
export interface DraftedPage {
  /** The site-local date the page holds, `YYYY-MM-DD`. */
  date: string;
  state: string;
  title: string | null;
  row: OpportunityRow;
  /** The first date the next page can be for, where the draft names one, as a site's first page does. */
  nextFrom?: string | null;
  /** The type the page was written as (`drafts.meta.contentType`), where the draft records one. */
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
  /** Forgets every open topic's fit, so the pass's fit call scores it for the market now in force. */
  rejudgeOpen?(siteId: string): Promise<void>;
  /** The site's drafted pages, newest date first, at most `limit`: what a brief is told is covered, and where the week starts. */
  draftedPages(siteId: string, limit: number): Promise<readonly DraftedPage[]>;
  /** The zone the site's days are read in. */
  siteZone(siteId: string): Promise<string>;
  /** Q8: every draft of the site, newest first, with its row and what its pack's research read. Optional: absent reads none. */
  draftsOnTopics?(siteId: string): Promise<readonly DraftOnTopic[]>;
  /** The site's pages a tracked prompt's answer cited in the four weeks ending at `at`, from stored passes; nothing is bought. */
  citedPages(siteId: string, at: Date): Promise<readonly string[]>;
  /** The clusters of the site's live pages at any of `urls`. */
  clustersAt(siteId: string, urls: readonly string[]): Promise<readonly string[]>;
  /** The top tens the given scans bought, by `queryKey`, a later scan's over an earlier one's; never the whole report. */
  topTens(scanIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>;
  /** The same top tens with each result's domain, address and title, and when the scan bought them. */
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
  openFootprint?(siteId: string, row: import("@/lib/market/footprint").FootprintRow): Promise<void>;
  /** Each row's research as the cache holds it, at 0¢; absent, none is read and the week keeps the ranking's order. */
  researchHeld?(siteId: string, rows: readonly OpportunityRow[], now: Date): Promise<ReadonlyMap<string, import("@/lib/generate/standard").ResearchRead | null>>;
  /** SPEC §5: the search the free page of the scan the site was bought from was written for; absent or `null`, none. */
  freePageSearch?(siteId: string): Promise<string | null>;
  /** The free page its buyer put on their own website, as the live page of its question; absent or `null`, none. */
  freePageLive?(siteId: string): Promise<OwnLivePage | null>;
  /** Writes a row's cluster and the searches it absorbed. */
  setCluster(opportunityId: string, clusterKey: string | null, absorbedQueries: readonly string[]): Promise<void>;
  /** The site's current stored report, or `null` where it has no readable one; a screen names the `only` parts it shows. */
  currentReport<K extends keyof StoredReport = keyof StoredReport>(siteId: string, only?: readonly K[]): Promise<Pick<StoredReport, K> | null>;
  /** The moment the site's last non-`fix` opportunity left `open`, which is
   *  the moment supply hit zero. `null` where the site has never held one. */
  lastStatusChangeAt(siteId: string): Promise<Date | null>;
  /** Fallback for `exhaustedSince` on a site that has never held an
   *  opportunity: the completion time of its most recent completed scan, other than `except`. */
  latestCompletedScanAt(siteId: string, except?: string): Promise<Date | null>;
  byId(opportunityId: string): Promise<OpportunityRow | null>;
  byIds(opportunityIds: readonly string[]): Promise<OpportunityRow[]>;
  /** Open `fix_page` rows for one site, ready or not, oldest first — the
   *  rows readiness assesses and a week's scan retires. */
  openFixPages(siteId: string): Promise<readonly OpportunityRow[]>;
  /** Records whether a row passes readiness, with its reason when it does
   *  not. The two are written together, as the schema's biconditional asks. */
  setReadiness(opportunityId: string, reason: UnreadyReason | null): Promise<void>;
  /** The band a row carries, brought up to today's right-sizing law from its stored numbers (`rebandFor`), or worked out
   * from the first volume read for it (`measuredBand`). Written only where it changed. */
  setFitBand(opportunityId: string, band: Winnability): Promise<void>;
  /** The volume a pass read for a row it already held unmeasured (SPEC §6): the column, and the
   * same figure in its evidence. */
  setVolume(opportunityId: string, volume: number, evidence: Evidence): Promise<void>;
  /** The row's evidence with the shape its stored results page gives it (`readiness.ts`), and its title where one is given. */
  setEvidence(opportunityId: string, evidence: Evidence, title?: string): Promise<void>;
  /** Stores the pass's business-fit judgement on a row it already held: judged once, read by
   * readiness and the ranking. */
  setBusinessFit(opportunityId: string, fit: BusinessFit, source: TopicSource, pageType: PageType | null): Promise<void>;
  /** The site's structured market in force (`null` where none has been
   *  concluded) — what the fit is judged against — and the rivals it is
   *  measured against, as registrable domains; `quoted` marks the digest's passages no page says, for a caller that stores a fit fact. */
  marketFor(siteId: string, a?: { quoted: true }): Promise<{
    market: MarketConclusion | null;
    competitors: readonly string[];
    /** The site's knowledge base as fit is shown it. Absent or `null` reads as none. */
    knowledge?: KnowledgeDigest | null;
    /** Where the business serves (`sites.market.area`). Absent or `null` reads as nowhere named. */
    area?: MarketConclusion["serves"];
    /** When the market in force was concluded. Absent or `null` reads as never changed. */
    adoptedAt?: string | null;
  }>;
  /** SPEC §6: each live version of the site's pages, oldest first, with its row and its own latest Monday verdict. */
  judgedVersions(siteId: string): Promise<readonly JudgedVersion[]>;
  /** A row whose acceptance test passed: its status moves to `done`. */
  markDone(opportunityId: string): Promise<void>;
  /** A row a draft was written from: `open` moves to `queued`, and no other status moves (SPEC §7).
   * `true` says it moved. */
  markQueued(opportunityId: string): Promise<boolean>;
  /** A claim whose draft was never saved is given back: `queued` moves to `open` in one conditional update, and no other status moves. */
  reopenIfQueued(opportunityId: string): Promise<void>;
  /** A row whose draft the customer stopped: `open` or `queued` moves to `dismissed`, and `done`
   * stays done (SPEC §7). */
  markDismissed(opportunityId: string, a?: { stopped: true }): Promise<void>;
  /** A planned page the customer stopped: in one conditional update `open` moves to `dismissed`, a row a pass dismissed
   *  meanwhile keeps the stop too, and `true` says it was recorded. */
  stopUnwritten(opportunityId: string): Promise<boolean>;
  /** A row whose draft the generator stopped for the last time, or whose stopped draft the founder
   * skipped (SPEC §7): it is `open` and not ready (`resting`) until `until`. `open` and `queued`
   * move; `done` and `dismissed` stay. */
  rest(opportunityId: string, until: Date): Promise<void>;
  /** The host the site's live hosted destination serves at, or `null`. */
  hostedHostFor(siteId: string): Promise<string | null>;
  /** The pages the site's hosted destination could update — its host and the slugs of ReachKit's
   * live publications there — or `null` where the site's destination is not hosted. A read that
   * fails updates nothing: an update is never made ready on a guess. */
  hostedOwnPages(siteId: string): Promise<HostedOwnPages | null>;
  /** The pages the crawl read of this domain (`site_profiles.inventory`) — the update candidates
   * the Improve family matches to the market's questions (SPEC §7). Empty where no profile could
   * be read: Improve then reads only the ranked urls, never a guessed page. */
  inventoryFor(domain: string): Promise<readonly InventoryRow[]>;
  /** The profile the ranking's intent term is classified against — §6.7's
   *  own, read out of the current report's `market` alone. `null` where it
   *  has none, which makes the ranking empty rather than guessed. */
  profileForSite(siteId: string): Promise<Profile | null>;
  /** SPEC §7: the pages this site already has that are worth scoring against one planned topic —
   * the database's own narrowing (full text, then trigram) over `known_content`. Empty where the
   * index could not be read, which reads as "nothing is covered": an index that did not answer
   * must never refuse a topic. */
  knownContentNear(a: { siteId: string; query: string }): Promise<readonly KnownPage[]>;
  /** SPEC §7: re-reads both sources of known content and writes what they say, before a pass
   * derives. Never throws — a source that could not be read leaves its own rows as they were. */
  refreshKnownContent(a: { siteId: string; inventory: readonly InventoryRow[] }): Promise<void>;
  /** The live pages ReachKit wrote for this site, each at its current version and marked with the customer's hold on it. */
  refreshPages(siteId: string): Promise<readonly OwnLivePage[]>;
}
