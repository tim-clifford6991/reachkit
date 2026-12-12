// SPEC §7 — the one ranked list: business fit, then `ai_gap`, then integer points (`points.ts`), then band, volume, age and
// id, so two reads of the same rows give one order. The week is the top of that list and keeps no rule of mix, pace
// or cluster: the highest-value topics are written first, even of one type or one topic.
//
// `unblock` never appears here: the store's `openRankable` excludes the Fix
// family. A `not-yet` target is ranked, with fewer points (`points.ts`).
//
// **A ready `fix_page` is placed, not scored** (SPEC §9, owner ruling
// 2026-09-14): it goes immediately ahead of the first Write row in its
// cluster, and while clusters are not derived, ahead of the first Write row.
import { PLAN_DEPTH } from "@/lib/config/constants";
import type { Profile } from "@/lib/market/questions/profile";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { pastRefreshFloor } from "../derive/known";
import type { OwnLivePage } from "../refresh";
import { opportunityStore, readOpportunity, type DraftedPage, type OpportunityRow } from "../store";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { sameTopic } from "../cluster";
import { contentTypeOf } from "../content-type";
import { waitsForFootprint } from "../readiness";
import { suppressionOf, type NotWorkingVerdict } from "../suppression";
import { footprintOpen } from "@/lib/market/footprint";
import { pageTypeOf } from "../page-type";
import { OUTSIZED, type Opportunity, type PlaceRule, type PlanReason, type PointPart, type Ranked } from "../types";
import { fitOf, POINTS, pointsOf, underHalfIndexed, unindexedFirst, volumeOrder, type Seen } from "./points";
import { addTimely, timelyReason } from "@/lib/hot/timely";

/** A site ranking fewer than `rankedBelow` searches is new, and its own offering or asked questions earn `points` (R31). */
export const NEW_SITE = Object.freeze({ rankedBelow: 30, points: 1 });

/** A row with its points. */
export interface Scored {
  opportunity: Opportunity;
  points: number;
  parts: PlanReason["parts"];
}

/** Winnable before reach before outsized, so a tie in points goes to what the site can win now. */
const bandOrder = (o: Opportunity): number => (o.fitBand === "winnable" ? 2 : o.fitBand === OUTSIZED ? 0 : 1);
/** An unindexed page's update while under half indexed, then highest first by fit, `ai_gap`, points, band and measured volume,
 *  then the older row, then id. */
function byRank(a: Scored, b: Scored): number {
  const key = (s: Scored) => [Number(unindexedFirst(s)), fitOf(s.opportunity), Number(s.parts.some((part) => part.part === "ai_gap")), s.points, bandOrder(s.opportunity), volumeOrder(s.opportunity), -s.opportunity.createdAt.getTime()];
  const [x, y] = [key(a), key(b)];
  const first = x.findIndex((value, n) => value !== y[n]);
  if (first >= 0) return y[first]! - x[first]!;
  return a.opportunity.id < b.opportunity.id ? -1 : a.opportunity.id > b.opportunity.id ? 1 : 0;
}

/** What the order reads besides the points. */
export interface Rotation {
  /** The stored top tens, by which two rows are one topic. */
  topTens?: ReadonlyMap<string, readonly string[]>;
}

/** Every row by fit, then `ai_gap`, then points, highest first. Pure. */
export function orderRanked(scored: readonly Scored[]): Ranked[] {
  return [...scored].sort(byRank).map((entry) => ({ opportunityId: entry.opportunity.id, reason: { points: entry.points, parts: entry.parts, rule: actionOf(entry) ?? "best", ...timelyReason(entry) } }));
}

/** What a new site writes first (R31): a new page on its own offering, or on a question buyers were seen asking, that does
 *  not compare products. */
function newSiteLed(o: Opportunity): boolean {
  if ((o.family !== "write" && o.family !== "earn") || contentTypeOf(o) === "listicle") return false;
  return (o.evidence?.family === "write" && o.evidence.askedBeside !== undefined) || pageTypeOf(o) === "product";
}

/** The refresh cause a row stores; stored jsonb: a row missing a field reads as not having it. */
const causeOf = ({ evidence }: Opportunity) => (evidence?.family === "improve" && evidence.shortfall?.kind === "due" ? evidence.shortfall.cause : null);

/** What a page's own results planned, where they planned this row. */
function actionOf(entry: Scored): PlaceRule | null {
  const cause = causeOf(entry.opportunity);
  if (cause === "close") return "stalled near page one: gap refresh";
  if (cause === "unmet") return "not moving: refreshed once";
  return entry.opportunity.family === "write" && entry.parts.some((part) => part.part === "linked_by_ai") ? "linked by AI: one more in its cluster" : null;
}

const DAY_MS = 86_400_000;

/** The first day, as a count of days, that the week plans: the day after the latest drafted date, never before `at`'s own. */
export function firstOpenDay(drafted: readonly DraftedPage[], at: Date): number {
  const days = drafted.map((page) => Math.floor(Date.parse(`${page.date}T00:00:00Z`) / DAY_MS) + 1);
  return Math.max(Math.floor(at.getTime() / DAY_MS), ...days);
}

function samePool(a: string | null, b: string | null): boolean {
  return a === null || b === null || a === b;
}

/** Oldest first, each ahead of the first Write row of its pool. Pure. */
export function placeFixPages(scored: readonly Scored[], fixes: readonly Opportunity[]): Ranked[] {
  const ordered = orderRanked(scored);
  const byId = new Map(scored.map((entry) => [entry.opportunity.id, entry.opportunity]));
  const pending = [...fixes].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const out: Ranked[] = [];
  for (const entry of ordered) {
    const opportunity = byId.get(entry.opportunityId);
    if (opportunity?.family === "write") {
      for (let i = 0; i < pending.length; ) {
        const fix = pending[i]!;
        if (samePool(fix.clusterKey, opportunity.clusterKey)) {
          out.push({ opportunityId: fix.id, reason: { points: 0, parts: [], rule: "fix ahead of its cluster" } });
          pending.splice(i, 1);
        } else {
          i += 1;
        }
      }
    }
    out.push(entry);
  }
  for (const fix of pending) out.push({ opportunityId: fix.id, reason: { points: 0, parts: [], rule: "fix, no page to precede" } });
  return out;
}

/** The site's open, rankable opportunities in ranked order. */
export async function rankOpen(siteId: string, at: Date = new Date(), only?: ReadonlySet<string>): Promise<Ranked[]> {
  const { scored, fixes } = rankingOf(await loadRanking(siteId, at, only), only);
  return placeFixPages(scored, fixes);
}

/** How many of the next `days` days the week's commit fills ("pages left", the low-supply finding), read from the
 *  rows, profile and top tens alone: an unready row is not counted, a topic another row covers (`sameTopic`) counts
 *  once, and a Fix takes no day. */
export async function writableDays(siteId: string, days: number = PLAN_DEPTH): Promise<number> {
  const [rows, profile] = await Promise.all([opportunityStore().openRankable(siteId), opportunityStore().profileForSite(siteId)]);
  const { scored, rotation } = rankingOf({ rows, fixRows: [], profile, cited: [], topTens: await topTensFor(rows) });
  return countWritable(scored, rotation, days);
}

/** `writableDays` over rows already read. Pure. */
export function countWritable(scored: readonly Scored[], rotation: Rotation, days: number): number {
  const topTens = rotation.topTens ?? new Map<string, readonly string[]>();
  const kept: Scored[] = [];
  for (const entry of [...scored].sort(byRank)) {
    if (!kept.some((held) => sameTopic(held.opportunity, entry.opportunity, topTens))) kept.push(entry);
  }
  return Math.min(kept.length, days);
}

/** What the one list is ordered from, as the store holds it. */
export interface RankLoad {
  rows: readonly OpportunityRow[];
  fixRows: readonly OpportunityRow[];
  profile: Profile | null;
  /** The site's own pages a stored answer cited (issue 1146). */
  cited: readonly string[];
  /** The top tens already stored for the eligible rows' searches (#1181). */
  topTens: ReadonlyMap<string, readonly string[]>;
  /** The clusters of the site's own pages a stored answer cited. */
  linkedClusters?: readonly string[];
  /** The searches the site ranks for, as its current report counts them;
   *  `null` or absent where no report is read, ordered as an established site. */
  ownRanked?: number | null;
  /** The site's concluded market and its live pages of ours, which the commit joins one topic by; absent joins nothing. */
  market?: MarketConclusion | null;
  live?: readonly OwnLivePage[];
  /** The refreshes held back by §6's floor, by id. */
  floored?: readonly string[];
  /** `false` while the site's market footprint is closed; absent reads it open. */
  footprint?: boolean;
  /** Owned URLs whose update was judged not working in two weeks; absent retires none. */
  retired?: ReadonlySet<string>;
  /** Fewer than half of the site's older hosted pages are indexed (`underHalfIndexed`); absent is not. */
  underHalf?: boolean;
}

/** Why a row the store holds open takes no place in the list. */
export type Rejection = "unready" | "refresh_floor";

/** Whether a row may take a place, or why not: the stored readiness column, so the column, the screens and this order
 *  cannot disagree. Pure. */
export function eligible(row: OpportunityRow): Rejection | null {
  return row.ready ? null : "unready";
}

/** The site's rows and context the list reads — of the rows `only` names,
 *  where it is given (a week's spares, issue 1559). */
export async function loadRanking(siteId: string, at: Date, only?: ReadonlySet<string>, record = false): Promise<RankLoad> {
  const store = opportunityStore();
  const [open, profile, fixRows, cited, report, market, live, verdicts] = await Promise.all([
    store.openRankable(siteId),
    store.profileForSite(siteId),
    store.openFixPages(siteId),
    // A window that cannot be read lifts no update: the order is the one before it.
    store.citedPages(siteId, at).catch(() => [] as readonly string[]),
    // A report that cannot be read orders the site as an established one.
    Promise.resolve()
      .then(() => store.currentReport(siteId))
      .catch(() => null),
    // An unreadable market or set of live pages joins no topic.
    store.marketFor(siteId).then((read) => read.market, () => null),
    Promise.resolve().then(() => store.refreshPages(siteId)).catch(() => [] as readonly OwnLivePage[]),
    // Verdicts that cannot be read lower no row.
    Promise.resolve().then(() => store.notWorkingVerdicts(siteId)).catch(() => [] as readonly NotWorkingVerdict[]),
  ]);
  // §6's floor: a refresh of our page whose live version is younger than it takes no place; unreadable pages keep it.
  const young = (row: OpportunityRow) => row.type === "refresh_page" && live.some((page) => !pastRefreshFloor(page.publishedAt, at) && canonicalUrl(page.url) === canonicalUrl(row.target_ref));
  const rows = open.filter((row) => !young(row));
  // An unmeasured count is the cold-start 0, as the pass reads it.
  const ownRanked = report === null ? null : report.ownRanked.kind === "measured" ? report.ownRanked.value : 0;
  // A live page's own searches too, so a twin by its top ten is found at the commit.
  const topTens = await topTensFor(rows, only, live.map((page) => page.row.scanId));
  // A cluster that cannot be read earns no page.
  const linkedClusters = cited.length === 0 ? [] : await store.clustersAt(siteId, cited).catch(() => [] as readonly string[]);
  // Read only where a row could take the penalty; an unreadable footprint reads closed.
  const footprint = !rows.some((row) => waitsForFootprint(readOpportunity(row))) || (await footprintOpen(store, siteId, { report, market, record }).catch(() => false));
  return { rows, fixRows, profile, cited, topTens, linkedClusters, ownRanked, market, live, floored: open.filter(young).map((row) => row.id), footprint, retired: suppressionOf(verdicts).retiredUrls, underHalf: underHalfIndexed(live, at) };
}

function topTensFor(rows: readonly OpportunityRow[], only?: ReadonlySet<string>, live: readonly string[] = []) {
  return opportunityStore().topTens([...new Set([...rows.filter((row) => named(row, only) && eligible(row) === null).map((row) => row.scan_id), ...live])]);
}

function named(row: { id: string }, only: ReadonlySet<string> | undefined): boolean {
  return only === undefined || only.has(row.id);
}

/** The eligible rows scored, the ready fixes, what the order reads besides
 *  the points, and each row left out with its reason. Pure. */
export function rankingOf(
  load: RankLoad & { at?: Date },
  only?: ReadonlySet<string>
): {
  scored: Scored[];
  fixes: Opportunity[];
  rotation: Rotation;
  rejected: { opportunityId: string; reason: Rejection }[];
} {
  const rejected = (load.floored ?? []).map((opportunityId) => ({ opportunityId, reason: "refresh_floor" as Rejection }));
  const keep = (row: OpportunityRow) => {
    const reason = eligible(row);
    if (reason !== null) rejected.push({ opportunityId: row.id, reason });
    return reason === null;
  };
  const fixes = load.fixRows.filter((row) => named(row, only) && keep(row)).map(readOpportunity);
  const mixed = load.rows.filter((row) => named(row, only) && keep(row)).map(readOpportunity);
  if (mixed.length === 0) return { scored: [], fixes, rotation: {}, rejected };

  const seen: Seen = { cited: new Set(load.cited.map(canonicalUrl)), retired: load.retired };
  const scored = mixed.map((opportunity) => ({ opportunity, ...pointsOf(opportunity, seen) }));
  const add = (part: PointPart, n: number, entries: readonly (Scored | undefined)[]) => entries.forEach((entry) => entry !== undefined && ((entry.parts = [...entry.parts, { part, n }]), (entry.points += n)));
  // A cluster an AI answer linked earns one more page: its best new page.
  for (const cluster of new Set(load.linkedClusters ?? [])) add("linked_by_ai", POINTS.linkedByAi, [scored.filter((entry) => entry.opportunity.family === "write" && entry.opportunity.clusterKey === cluster).sort(byRank)[0]]);
  if (load.ownRanked != null && load.ownRanked < NEW_SITE.rankedBelow) add("new_site", NEW_SITE.points, scored.filter((each) => newSiteLed(each.opportunity)));
  addTimely(scored, load.at);
  // An order, never a stop: new pages keep every day these updates do not fill.
  if (load.underHalf === true) add("unindexed_first", 0, scored.filter((each) => causeOf(each.opportunity) === "not_indexed"));
  // A new list or comparison while the site ranks for nothing on its market ranks lower, never waits.
  if (load.footprint === false) add("no_footprint", POINTS.noFootprint, scored.filter((each) => waitsForFootprint(each.opportunity)));
  return { scored, fixes, rotation: { topTens: load.topTens }, rejected };
}
