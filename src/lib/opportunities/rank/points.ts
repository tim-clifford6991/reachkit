// SPEC §7 — a row's integer points, each part read off what the row and
// the site's stored answers already hold. Pure, and a leaf: the week's
// commit, the supply count and the free report's first page all score here.
import { POINTS, RISING_QUARTERLY_PCT, WRITE_VOLUME_FLOOR_PER_MONTH } from "@/lib/config/constants";
import { measuredVolume } from "../intent";
import { OUTSIZED, type Opportunity, type PlanReason } from "../types";

/** A search up by `RISING_QUARTERLY_PCT` or more on the quarter, or a question first seen this week. Stored jsonb: a
 *  missing field is not rising. */
export function isRising(evidence: Opportunity["evidence"] | null | undefined): boolean {
  if (evidence?.family !== "write" && evidence?.family !== "earn") return false;
  const quarterly = evidence.trend?.quarterly;
  return (typeof quarterly === "number" && quarterly >= RISING_QUARTERLY_PCT) || (evidence.family === "write" && evidence.askedBeside?.newSince != null);
}

/** The fit a row ranks and scores in: one no pass has judged as a judged 2, neither lifted nor dropped. */
export const fitOf = (o: Pick<Opportunity, "businessFit">): number => o.businessFit ?? 2;

/** A topic a judgement freed from a page near it, and no pass has scored yet. */
export const freedUnscored = (o: Pick<Opportunity, "businessFit"> & { evidence?: Opportunity["evidence"] | null }): boolean => (o.businessFit ?? null) === null && (o.evidence?.uncovered?.length ?? 0) > 0;

/** How far behind every other row an unscored topic comes, filling only what they leave: 1 once a judgement freed it, 2 where it was
 *  found before the market in force (`adoptedAt`), unless the running week `keep`s its date; else 0. */
export const ranksLast = (o: Pick<Opportunity, "id" | "businessFit" | "createdAt" | "evidence">, { adoptedAt, keep }: { adoptedAt?: string | null; keep?: ReadonlyMap<string, string> }): 0 | 1 | 2 =>
  freedUnscored(o) ? 1 : (o.businessFit ?? null) === null && adoptedAt != null && o.createdAt < new Date(adoptedAt) && keep?.has(o.id) !== true ? 2 : 0;

type Scorable = Pick<Opportunity, "businessFit" | "volume"> & {
  evidence?: Opportunity["evidence"] | null;
  fitBand?: Opportunity["fitBand"];
};

function demandOf(o: Scorable): number {
  const volume = measuredVolume(o.volume ?? null);
  if (volume !== null && volume >= WRITE_VOLUME_FLOOR_PER_MONTH) return POINTS.demand.measured;
  const askedBeside = o.evidence?.family === "write" && o.evidence.askedBeside !== undefined;
  return volume !== null || askedBeside ? POINTS.demand.asked : 0;
}

/** The row's points and the parts they sum from, in a fixed order. */
export function pointsOf(o: Scorable): Omit<PlanReason, "rule"> {
  const parts: PlanReason["parts"] = [];
  const fit = POINTS.fit[fitOf(o)] ?? 0;
  if (fit > 0) parts.push({ part: "fit", n: fit });
  const demand = demandOf(o);
  if (demand > 0) parts.push({ part: "demand", n: demand });
  if (isRising(o.evidence)) parts.push({ part: "rising", n: POINTS.rising });
  // Too big for the site today ranks lower, and is still written when nothing ranks above it.
  if (o.fitBand === OUTSIZED) parts.push({ part: "outsized", n: POINTS.outsized });
  return { points: parts.reduce((sum, part) => sum + part.n, 0), parts };
}

/** A measured volume orders a tie; an unmeasured one ranks below any. */
export function volumeOrder(o: Pick<Opportunity, "volume">): number {
  return measuredVolume(o.volume ?? null) ?? -1;
}
