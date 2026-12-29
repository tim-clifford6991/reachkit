// SPEC §7 — a row's integer points, each part read off what the row and
// the site's stored answers already hold. Pure, and a leaf: the week's
// commit, the supply count and the free report's first page all score here.
import { POINTS, RISING_QUARTERLY_PCT, TOPIC_FIT } from "@/lib/config/constants";
import { measuredVolume } from "../intent";
import { OUTSIZED, type Opportunity, type PlanReason } from "../types";

/** A search up by `RISING_QUARTERLY_PCT` or more on the quarter, or a question first seen this week. Stored jsonb: a
 *  missing field is not rising. */
export function isRising(evidence: Opportunity["evidence"] | null | undefined): boolean {
  if (evidence?.family !== "write" && evidence?.family !== "earn") return false;
  const quarterly = evidence.trend?.quarterly;
  return (typeof quarterly === "number" && quarterly >= RISING_QUARTERLY_PCT) || (evidence.family === "write" && evidence.askedBeside?.newSince != null);
}

/** The fit a row scores in: one no pass has judged as a judged 2, neither lifted nor dropped. */
export const fitOf = (o: Pick<Opportunity, "businessFit">): number => o.businessFit ?? 2;

/** The group it ranks in: 2 and 3 are one, and 1 and 0 wait behind it. */
export const fitGroup = (o: Pick<Opportunity, "businessFit">): number => Math.min(fitOf(o), 2);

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

function demandOf(o: Scorable): PlanReason["parts"] {
  const volume = measuredVolume(o.volume ?? null) ?? 0;
  const n = POINTS.demand.steps.filter((step) => volume >= step).length;
  if (n > 0) return [{ part: "demand", n, volume }];
  return o.evidence?.family === "write" && o.evidence.askedBeside !== undefined ? [{ part: "demand", n: POINTS.demand.asked }] : [];
}

/** The row's points and the parts they sum from, in a fixed order. */
export function pointsOf(o: Scorable): Omit<PlanReason, "rule"> {
  const fit = fitOf(o);
  const demand = demandOf(o);
  const parts: PlanReason["parts"] = [...(fit < 2 ? [] : [{ part: "fit" as const, n: fit >= TOPIC_FIT.top ? POINTS.topFit : 0, fit }]), ...demand];
  if (isRising(o.evidence)) parts.push({ part: "rising", n: POINTS.rising });
  // Too big for the site today ranks lower however many search for it, and is still written when nothing ranks above it.
  if (o.fitBand === OUTSIZED) parts.push({ part: "outsized", n: demand[0] === undefined ? POINTS.outsized.alone : POINTS.outsized.keeps - demand[0].n });
  return { points: parts.reduce((sum, part) => sum + part.n, 0), parts };
}

/** A measured volume orders a tie; an unmeasured one ranks below any. */
export function volumeOrder(o: Pick<Opportunity, "volume">): number {
  return measuredVolume(o.volume ?? null) ?? -1;
}
