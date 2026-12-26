// SPEC §7 — the one ranked list: business fit, then the subject fewer pages hold, then integer points (`points.ts`), then band,
// volume, age and id, so two reads of the same rows give one order. The week takes it with its page types in turn (`choose.ts`).
//
// `unblock` never appears here: the store's `openRankable` excludes the Fix
// family. A `not-yet` target is ranked, with fewer points (`points.ts`).
import { NEW_SITE, PLAN_DEPTH, POINTS, SUBJECT } from "@/lib/config/constants";
import type { Profile } from "@/lib/market/questions/profile";
import type { MarketConclusion } from "@/lib/market/infer/types";
import type { OwnLivePage } from "../refresh";
import type { DraftedPage } from "../port";
import { readOpportunity, type OpportunityRow } from "../row";
import { opportunityStore } from "../store";
import { sameTopic } from "../cluster";
import { contentTypeOf, type ContentType } from "../content-type";
import { waitsForFootprint } from "../readiness";
import { kindPart, kindsOf, lastPublished, type JudgedVersion, type KindRecord } from "./kinds";
import { footprintOpen } from "@/lib/market/footprint";
import { pageTypeOf } from "../page-type";
import { OUTSIZED, type Opportunity, type PlaceRule, type PlanReason, type PointPart, type Ranked } from "../types";
import { fitOf, pointsOf, volumeOrder } from "./points";
import { ownSizeOf, proofOf } from "../winnability/bars";
import { addTimely, timelyReason } from "@/lib/hot/timely";
import { addDays, localDay } from "@/lib/scan/weekly/week";

/** A row with its points. */
export interface Scored {
  opportunity: Opportunity;
  points: number;
  parts: PlanReason["parts"];
  /** The pages on its subject that come before it: the site's own, then the rows ranked above it. */
  before?: number;
}

/** Winnable before reach before outsized, so a tie in points goes to what the site can win now. */
const bandOrder = (o: Opportunity): number => (o.fitBand === "winnable" ? 2 : o.fitBand === OUTSIZED ? 0 : 1);
/** Highest first by fit, fewest pages `before` on its subject, points, band and measured volume, then the older row, then id. */
function byRank(a: Scored, b: Scored): number {
  const key = (s: Scored) => [fitOf(s.opportunity), -(s.before ?? 0), s.points, bandOrder(s.opportunity), volumeOrder(s.opportunity), -s.opportunity.createdAt.getTime()];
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

export const subjectOf = (row: { evidence: unknown } | undefined): string => (row?.evidence as { subject?: string } | null)?.subject ?? "";

/** The pages each subject holds among `rows`; the rows no pass has named one for count as one subject. */
export function subjectsHeld(rows: readonly { evidence: unknown }[], held: ReadonlyMap<string, number> = new Map()): Map<string, number> {
  const out = new Map(held);
  for (const row of rows) out.set(subjectOf(row), (out.get(subjectOf(row)) ?? 0) + 1);
  return out;
}

/** A page that never went live, or no longer is, holds no subject. */
const NOT_A_PAGE: ReadonlySet<string> = new Set(["skipped", "failed", "unpublished"]);

/** Every row in `byRank`'s order. Pure. */
export function orderRanked(scored: readonly Scored[]): Ranked[] {
  return [...scored].sort(byRank).map((entry) => ({ opportunityId: entry.opportunity.id, reason: { points: entry.points, parts: entry.parts, rule: actionOf(entry) ?? "best", ...timelyReason(entry) } }));
}

/** What a new site writes first (R31): a new page on its own offering, or on a question buyers were seen asking, that does
 *  not compare products. */
function newSiteLed(o: Opportunity): boolean {
  if ((o.family !== "write" && o.family !== "earn") || contentTypeOf(o) === "listicle") return false;
  return (o.evidence?.family === "write" && o.evidence.askedBeside !== undefined) || pageTypeOf(o) === "product";
}

/** What a page's own results planned, where they planned this row. */
function actionOf(entry: Scored): PlaceRule | null {
  return entry.opportunity.family === "write" && entry.parts.some((part) => part.part === "linked_by_ai") ? "linked by AI: one more in its cluster" : null;
}

/** The first date the week plans: the day after the latest drafted date, never before `at`'s own in the site's `zone`. */
export function firstOpenDay(drafted: readonly DraftedPage[], at: Date, zone: string): string {
  return [localDay(at, zone), ...drafted.map((page) => addDays(page.date, 1))].sort().at(-1)!;
}

/** How many of the next `days` days the week's commit fills ("pages left", the low-supply finding), read from the
 *  rows, profile and top tens alone: an unready row is not counted, nor one a live page `covers` (`liveTwinIds`), and a
 *  topic another row covers (`sameTopic`) counts once. */
export async function writableDays(siteId: string, covered: ReadonlySet<string>): Promise<number> {
  const [open, profile] = await Promise.all([opportunityStore().openRankable(siteId), opportunityStore().profileForSite(siteId)]);
  const rows = open.filter((row) => !covered.has(row.id));
  const { scored, rotation } = rankingOf({ rows, profile, topTens: await topTensFor(rows) });
  return countWritable(scored, rotation, PLAN_DEPTH);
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
  profile: Profile | null;
  /** The top tens already stored for the eligible rows' searches. */
  topTens: ReadonlyMap<string, readonly string[]>;
  /** The clusters of the site's own pages a stored answer cited. */
  linkedClusters?: readonly string[];
  /** The searches the site ranks for, as its current report counts them;
   *  `null` or absent where no report is read, ordered as an established site. */
  ownRanked?: number | null;
  /** The site's concluded market and its live pages of ours, which the commit joins one topic by; absent joins nothing. */
  market?: MarketConclusion | null;
  live?: readonly OwnLivePage[];
  /** `false` while the site's market footprint is closed; absent reads it open. */
  footprint?: boolean;
  /** How the site's live pages of each content type are judged; absent lifts and lowers none. */
  kinds?: ReadonlyMap<ContentType, KindRecord>;
  /** When the site last put a page of each content type live (`lastPublished`); absent, every type is as due. */
  published?: ReadonlyMap<ContentType, number>;
  /** The pages each subject already holds (`subjectsHeld`); absent holds none. */
  subjects?: ReadonlyMap<string, number>;
}

/** Why a row the store holds open takes no place in the list. */
export type Rejection = "unready";

/** Whether a row may take a place, or why not: the stored readiness column, so the column, the screens and this order
 *  cannot disagree. Pure. */
export function eligible(row: OpportunityRow): Rejection | null {
  return row.ready ? null : "unready";
}

/** The site's rows and context the list reads — of the rows `only` names, where it is given (a
 * week's spares). */
export async function loadRanking(siteId: string, at: Date, only?: ReadonlySet<string>, record = false): Promise<RankLoad> {
  const store = opportunityStore();
  const [rows, profile, cited, report, market, live, judged, drafted] = await Promise.all([
    store.openRankable(siteId),
    store.profileForSite(siteId),
    // A window that cannot be read lifts no topic: the order is the one before it.
    store.citedPages(siteId, at).catch(() => [] as readonly string[]),
    // A report that cannot be read orders the site as an established one.
    Promise.resolve()
      .then(() => store.currentReport(siteId))
      .catch(() => null),
    // An unreadable market or set of live pages joins no topic.
    store.marketFor(siteId).then((read) => read.market, () => null),
    Promise.resolve().then(() => store.refreshPages(siteId)).catch(() => [] as readonly OwnLivePage[]),
    // Verdicts that cannot be read move no row.
    Promise.resolve().then(() => store.judgedVersions(siteId)).catch(() => [] as readonly JudgedVersion[]),
    // Pages that cannot be read count for no subject.
    Promise.resolve().then(() => store.draftedPages(siteId, SUBJECT.recentPages)).catch(() => [] as readonly DraftedPage[]),
  ]);
  const ownRanked = report === null ? null : ownSizeOf(report.ownRanked, proofOf(report));
  // A live page's own searches too, so a twin by its top ten is found at the commit.
  const topTens = await topTensFor(rows, only, live.map((page) => page.row.scanId));
  // A cluster that cannot be read earns no page.
  const linkedClusters = cited.length === 0 ? [] : await store.clustersAt(siteId, cited).catch(() => [] as readonly string[]);
  // Read only where a row could take the penalty; an unreadable footprint reads closed.
  const footprint = !rows.some((row) => waitsForFootprint(readOpportunity(row))) || (await footprintOpen(store, siteId, { report, market, record }).catch(() => false));
  return { rows, profile, topTens, linkedClusters, ownRanked, market, live, footprint, kinds: kindsOf(judged), published: lastPublished(judged), subjects: subjectsHeld(drafted.filter((page) => page.date > addDays(localDay(at, "UTC"), -SUBJECT.recentPages) && !NOT_A_PAGE.has(page.state)).map((page) => page.row)) };
}

/** The stored top tens of the eligible rows' scans and of the `live` ones. */
export function topTensFor(rows: readonly OpportunityRow[], only?: ReadonlySet<string>, live: readonly string[] = []) {
  return opportunityStore().topTens([...new Set([...rows.filter((row) => named(row, only) && eligible(row) === null).map((row) => row.scan_id), ...live])]);
}

function named(row: { id: string }, only: ReadonlySet<string> | undefined): boolean {
  return only === undefined || only.has(row.id);
}

/** The eligible rows scored, what the order reads besides the points, and each row left out with its reason. Pure. */
export function rankingOf(
  load: RankLoad & { at?: Date; keep?: ReadonlyMap<string, string> },
  only?: ReadonlySet<string>
): {
  scored: Scored[];
  rotation: Rotation;
  rejected: { opportunityId: string; reason: Rejection }[];
} {
  const rejected: { opportunityId: string; reason: Rejection }[] = [];
  const keep = (row: OpportunityRow) => {
    const reason = eligible(row);
    if (reason !== null) rejected.push({ opportunityId: row.id, reason });
    return reason === null;
  };
  const mixed = load.rows.filter((row) => named(row, only) && keep(row)).map(readOpportunity);
  if (mixed.length === 0) return { scored: [], rotation: {}, rejected };

  const scored: Scored[] = mixed.map((opportunity) => ({ opportunity, ...pointsOf(opportunity) }));
  const add = (part: PointPart, n: number, entries: readonly (Scored | undefined)[]) => entries.forEach((entry) => entry !== undefined && ((entry.parts = [...entry.parts, { part, n }]), (entry.points += n)));
  // A cluster an AI answer linked earns one more page: its best new page.
  for (const cluster of new Set(load.linkedClusters ?? [])) add("linked_by_ai", POINTS.linkedByAi, [scored.filter((entry) => entry.opportunity.family === "write" && entry.opportunity.clusterKey === cluster).sort(byRank)[0]]);
  if (load.ownRanked != null && load.ownRanked < NEW_SITE.rankedBelow) add("new_site", NEW_SITE.points, scored.filter((each) => newSiteLed(each.opportunity)));
  addTimely(scored, load.at);
  // What the Monday verdicts steer: a kind working for the site ranks higher, one that is not lower, never held.
  for (const entry of scored) {
    const part = kindPart(contentTypeOf(entry.opportunity), load.kinds);
    if (part !== null) [entry.parts, entry.points] = [[...entry.parts, part], entry.points + part.n];
  }
  // A new list or comparison while the site ranks for nothing on its market ranks lower, never waits.
  if (load.footprint === false) add("no_footprint", POINTS.noFootprint, scored.filter((each) => waitsForFootprint(each.opportunity)));
  // An order, never a limit: each subject's rows keep theirs, and those the week already dated come before the rest.
  let subjects = new Map(load.subjects);
  const dated = (entry: Scored) => Number(load.keep?.has(entry.opportunity.id) === true);
  for (const entry of [...scored].sort((a, b) => dated(b) - dated(a) || byRank(a, b))) {
    entry.before = subjects.get(subjectOf(entry.opportunity)) ?? 0;
    subjects = subjectsHeld([entry.opportunity], subjects);
  }
  return { scored, rotation: { topTens: load.topTens }, rejected };
}
