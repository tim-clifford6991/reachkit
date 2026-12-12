// SPEC §7 — a row's integer points, each part read off what the row and
// the site's stored answers already hold. Pure, and a leaf: the week's
// commit, the supply count and the free report's first page all score here.
import { CLOSE_PAGE_POSITION_BAND, INDEXED_SHARE_AGE_DAYS, WRITE_VOLUME_FLOOR_PER_MONTH } from "@/lib/config/constants";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { measuredVolume } from "../intent";
import { urlKey } from "../suppression";
import { OUTSIZED, type Opportunity, type PlanReason, type Shortfall } from "../types";

/** The points each part is worth (owner ruling of 2026-10-19, "all as
 *  recommended"). A part that does not apply is not stored. */
export const POINTS = Object.freeze({
  fit: { 3: 3, 2: 1 } as Readonly<Record<number, number>>,
  demand: { measured: 2, asked: 1 },
  aiGap: 2,
  rising: 2,
  nearPageOne: 3,
  linkedByAi: 1,
  notMoving: 0,
  outsized: -2,
  noFootprint: -2,
  notWorking: -2,
});

/** The quarterly change in searches, in percent, from which a search is rising. */
export const RISING_QUARTERLY_PCT = 30;

/** A search up by `RISING_QUARTERLY_PCT` or more on the quarter, or a question first seen this week. Stored jsonb: a
 *  missing field is not rising. */
export function isRising(evidence: Opportunity["evidence"] | null | undefined): boolean {
  if (evidence?.family !== "write" && evidence?.family !== "earn") return false;
  const quarterly = evidence.trend?.quarterly;
  return (typeof quarterly === "number" && quarterly >= RISING_QUARTERLY_PCT) || (evidence.family === "write" && evidence.askedBeside?.newSince != null);
}

/** The fit a row ranks and scores in: one no pass has judged as a judged 2, neither lifted nor dropped. */
export const fitOf = (o: Pick<Opportunity, "businessFit">): number => o.businessFit ?? 2;

/** What the parts read beyond the row: the site's own pages a stored AI answer linked (canonical addresses). */
export interface Seen {
  cited: ReadonlySet<string>;
  /** Owned URLs whose update was judged not working in two weeks (`suppressionOf`); absent retires none. */
  retired?: ReadonlySet<string>;
}

type Scorable = Pick<Opportunity, "businessFit" | "volume" | "source" | "targetQuery"> & Partial<Pick<Opportunity, "family" | "targetRef">> & {
  evidence?: Opportunity["evidence"] | null;
  fitBand?: Opportunity["fitBand"];
};

function improveOf(o: Scorable): { shortfall: Shortfall | undefined; pageUrl: string | undefined } | null {
  // Stored jsonb: a row missing a field reads as not having it, never throws.
  const evidence = o.evidence as Record<string, unknown> | null | undefined;
  if (evidence?.family !== "improve") return null;
  return { shortfall: evidence.shortfall as Shortfall | undefined, pageUrl: evidence.pageUrl as string | undefined };
}

function demandOf(o: Scorable): number {
  const volume = measuredVolume(o.volume ?? null);
  if (volume !== null && volume >= WRITE_VOLUME_FLOOR_PER_MONTH) return POINTS.demand.measured;
  const askedBeside = o.evidence?.family === "write" && o.evidence.askedBeside !== undefined;
  return volume !== null || askedBeside ? POINTS.demand.asked : 0;
}

function aiGapOf(o: Scorable): boolean {
  return o.source === "ai_gap" || (o.evidence?.family === "earn" && o.evidence.source?.surface === "ai_answer");
}

export function nearPageOne(o: Scorable): boolean {
  const improve = improveOf(o);
  const shortfall = improve?.shortfall;
  if (shortfall?.kind === "due") return shortfall.cause === "close";
  if (shortfall?.kind !== "position") return false;
  const position = shortfall.position;
  return position?.kind === "measured" && position.value >= CLOSE_PAGE_POSITION_BAND.min && position.value <= CLOSE_PAGE_POSITION_BAND.max;
}

/** The row's points and the parts they sum from, in a fixed order. */
export function pointsOf(o: Scorable, seen: Seen): Omit<PlanReason, "rule"> {
  const parts: PlanReason["parts"] = [];
  const fit = POINTS.fit[fitOf(o)] ?? 0, { shortfall: due, pageUrl } = improveOf(o) ?? {};
  if (fit > 0) parts.push({ part: "fit", n: fit });
  const demand = demandOf(o);
  if (demand > 0) parts.push({ part: "demand", n: demand });
  if (aiGapOf(o)) parts.push({ part: "ai_gap", n: POINTS.aiGap });
  if (isRising(o.evidence)) parts.push({ part: "rising", n: POINTS.rising });
  if (nearPageOne(o)) parts.push({ part: "near_page_one", n: POINTS.nearPageOne });
  if (typeof pageUrl === "string" && seen.cited.has(canonicalUrl(pageUrl))) parts.push({ part: "linked_by_ai", n: POINTS.linkedByAi });
  // Stored though it adds nothing: it is why the refresh is in the list.
  if (due?.kind === "due" && due.cause === "unmet") parts.push({ part: "not_moving", n: POINTS.notMoving });
  if (due?.kind === "due" && due.cause === "snippet" && typeof due.shown === "number") parts.push({ part: "shown_no_visits", n: 0, shown: due.shown });
  // Too big for the site today ranks lower, and is still written when nothing ranks above it.
  if (o.fitBand === OUTSIZED) parts.push({ part: "outsized", n: POINTS.outsized });
  if (o.family !== "fix" && o.targetRef !== undefined && seen.retired?.has(urlKey(o.targetRef))) parts.push({ part: "not_working", n: POINTS.notWorking });
  return { points: parts.reduce((sum, part) => sum + part.n, 0), parts };
}

/** SPEC §7 (owner, 2026-12-11): fewer than half of the site's hosted pages `INDEXED_SHARE_AGE_DAYS` old or more that URL
 *  Inspection read are indexed. A site with none read is not under half. */
export function underHalfIndexed(live: readonly { publishedAt: Date; shown?: { indexed?: boolean | null } }[], at: Date): boolean {
  const read = live.filter((page) => typeof page.shown?.indexed === "boolean" && at.getTime() - page.publishedAt.getTime() >= INDEXED_SHARE_AGE_DAYS * 86_400_000);
  return read.filter((page) => page.shown!.indexed).length * 2 < read.length;
}

/** The update of an unindexed page that comes before every new page while the site is under half indexed. */
export const unindexedFirst = (reason: Pick<PlanReason, "parts">): boolean => reason.parts.some((part) => part.part === "unindexed_first");

/** A measured volume orders a tie; an unmeasured one ranks below any. */
export function volumeOrder(o: Pick<Opportunity, "volume">): number {
  return measuredVolume(o.volume ?? null) ?? -1;
}
