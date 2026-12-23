// BUILD §7 — the two winnability bars.
//
// §7, verbatim: "a Write target qualifies only if its top-10 contains at
// least one domain whose ranked count ≤ max(500, 5× customer's)". That is
// the qualifying bar. The band inside it — Winnable rather than Reach — is
// the same shape one notch tighter, `max(100, 2× customer's)`.
//
// Each bar takes one number and nothing else, so no per-customer bar can arrive (tuning per customer is a §17 non-goal).
//
// The numbers are `WINNABILITY`'s and are imported, never restated.
import { WINNABILITY } from "@/lib/config/constants";
import type { Measured } from "@/lib/measure/measured";

/** `max(500, 5 × ownRanked)` — the bar a Write target must clear at all. */
export function qualifyingBar(ownRanked: number): number {
  return Math.max(WINNABILITY.qualifyFloor, WINNABILITY.qualifyMultiple * ownRanked);
}

/** `max(100, 2 × ownRanked)` — the tighter bar that separates Winnable
 *  from Reach.
 *
 *  The strict inequality `winnableBar(r) < qualifyingBar(r)` holds for
 *  every `ownRanked >= 0` and is asserted as a property, not assumed: it is
 *  the only reason the Reach band is reachable at all, and it is what would
 *  catch someone raising `WINNABILITY.nearFloor` to the qualifying floor. */
export function winnableBar(ownRanked: number): number {
  return Math.max(WINNABILITY.nearFloor, WINNABILITY.nearMultiple * ownRanked);
}

// The demand side (SPEC §0 *Footprint*): over a search's monthly volume, scaled by the biggest search the site has proven,
// so a site is offered what it has shown it can place for. Read only where the vendor measured no difficulty.

/** `max(300, 4 × proven)` searches a month: above it, a search of unmeasured difficulty is outsized. */
export function qualifyingDemand(proven: number): number {
  return Math.max(WINNABILITY.demandFloor, WINNABILITY.provenMultiple * proven);
}

/** `max(100, proven)` searches a month: the demand under which a target is Winnable rather than Reach. */
export function winnableDemand(proven: number): number {
  return Math.max(WINNABILITY.demandNearFloor, proven);
}

/** What a site has proven (§0 *Footprint*): its biggest proven search's volume and how many searches it has proven. */
export type Proof = { volume: number; count: number };

/** The proof a report stored; none on a report stored before it was kept. */
export const proofOf = (report: { proven?: Partial<Proof> | null } | null | undefined): Proof => ({ volume: report?.proven?.volume ?? 0, count: report?.proven?.count ?? 0 });

/** The site's own size: the vendor's count, or the searches it has proven (Search Console's included) where the vendor
 *  does not hold it. A stored `zero` is not held either. */
export const ownSizeOf = (ownRanked: Measured<number>, proof: Proof): number => (ownRanked.kind === "measured" ? ownRanked.value : proof.count);

/** What the difficulty ceilings scale with: the vendor's count or the searches proven, whichever is larger. */
export const difficultyFootprint = (ownRanked: number, proof: Proof): number => Math.max(ownRanked, proof.count);

// The difficulty side (SPEC §6, owner walk 2026-09-17, issue 858). Volume
// alone let a 1 000/mo head term owned by zapier.com through for a site
// ranking for three keywords; the vendor's keyword difficulty is the
// measurement of how hard that top ten is, and it scales with the site's
// footprint on a log scale because the vendor's own score is one.

function difficultyBar(floor: number, ownRanked: number): number {
  const scaled = floor + WINNABILITY.difficultyPerDecade * Math.log10(1 + Math.max(0, ownRanked));
  return Math.min(WINNABILITY.difficultyMax, Math.round(scaled));
}

/** `30 + 10 × log10(1 + ownRanked)`, at most 100 — the hardest search (by
 *  the vendor's 0–100 keyword difficulty) a site may be offered at all. */
export function difficultyCeiling(ownRanked: number): number {
  return difficultyBar(WINNABILITY.difficultyFloor, ownRanked);
}

/** `15 + 10 × log10(1 + ownRanked)`, at most 100 — the difficulty under
 *  which a search is Winnable rather than Reach. */
export function winnableDifficulty(ownRanked: number): number {
  return difficultyBar(WINNABILITY.difficultyNearFloor, ownRanked);
}
