// BUILD §7 — qualifying, and the three bands.
//
// §7: "a Write target qualifies only if its top-10 contains at least one
// domain whose ranked count ≤ max(500, 5× customer's). Bands
// (Winnable/Reach/Not-yet)".
//
// Only a `measured` or `zero` count can satisfy a bar (see `counts.ts`), so an
// all-`unmeasured` top ten does not qualify; `assess()` says which of the two it was.
//
// Right-sizing (SPEC §0 *Footprint*): where the vendor measured no difficulty, `demandBand` measures the search against the
// biggest search the site has proven; the band is the lower of it and the competition's, and above the limit it is outsized.
//
// Difficulty (SPEC §6, owner walk 2026-09-17, issue 858): the vendor's own
// keyword difficulty for the search, where it gave one, decides alone: above the site's
// difficulty ceiling the search is outsized, and its volume never is. At or
// under it, difficulty is a measurement of that very top ten — so it bands
// the competition where the top ten's ranked counts could not be read (the
// small domains of a long-tail SERP are never sized), and a top ten of
// giants whose pages are weak for this search is not read as unwinnable.
import type { Measured } from "@/lib/measure/measured";
import type { Winnability } from "../types";
import { difficultyCeiling, difficultyFootprint, qualifyingBar, qualifyingDemand, winnableBar, winnableDemand, winnableDifficulty, type Proof } from "./bars";

/** The smallest count a bar can be compared against; a `zero` count is real and satisfies every bar. */
function smallestComparable(counts: readonly Measured<number>[]): number | null {
  const values = counts.flatMap((count) => (count.kind === "unmeasured" ? [] : [count.value]));
  return values.length === 0 ? null : Math.min(...values);
}

/** True where at least one top-ten domain has a readable ranked count at or
 *  under the qualifying bar. */
export function qualifies(a: {
  top10RankedCounts: readonly Measured<number>[];
  ownRanked: number;
}): boolean {
  const smallest = smallestComparable(a.top10RankedCounts);
  return smallest !== null && smallest <= qualifyingBar(a.ownRanked);
}

/** The band: `winnable` where the smallest readable count clears the tighter bar, `reach` the qualifying one,
 *  `not-yet` otherwise, a top ten nobody could read included. */
export function bandWinnability(a: {
  top10RankedCounts: readonly Measured<number>[];
  ownRanked: number;
}): Winnability {
  const smallest = smallestComparable(a.top10RankedCounts);
  if (smallest === null) return "not-yet";
  if (smallest <= winnableBar(a.ownRanked)) return "winnable";
  if (smallest <= qualifyingBar(a.ownRanked)) return "reach";
  return "not-yet";
}

/** One search's demand band: `winnable` to `winnableDemand`, `reach` to `qualifyingDemand`, `not-yet` (outsized) above. */
export function demandBand(a: { volume: number; proven: Proof }): Winnability {
  if (a.volume <= winnableDemand(a.proven.volume)) return "winnable";
  if (a.volume <= qualifyingDemand(a.proven.volume)) return "reach";
  return "not-yet";
}

/** One search's difficulty band, `null` where unmeasured: `winnable` to `winnableDifficulty`, `reach` to `difficultyCeiling`. */
export function difficultyBand(a: { difficulty?: number | null; ownRanked: number; proven: Proof }): Winnability | null {
  if (a.difficulty === undefined || a.difficulty === null) return null;
  const footprint = difficultyFootprint(a.ownRanked, a.proven);
  if (a.difficulty <= winnableDifficulty(footprint)) return "winnable";
  if (a.difficulty <= difficultyCeiling(footprint)) return "reach";
  return "not-yet";
}

/** One search's size with no top ten read: its measured difficulty alone, else its volume, else `winnable`. */
export function searchBand(a: { volume: number | null; difficulty?: number | null; ownRanked: number; proven: Proof }): Winnability {
  return difficultyBand(a) ?? (a.volume === null ? "winnable" : demandBand({ volume: a.volume, proven: a.proven }));
}

const ORDER: readonly Winnability[] = ["not-yet", "reach", "winnable"];

function lower(a: Winnability, b: Winnability): Winnability {
  return ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b;
}

function higher(a: Winnability, b: Winnability): Winnability {
  return ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b;
}

/** The competition band: the top ten's ranked counts, raised by the
 *  search's own difficulty where the vendor measured one. */
function competitionBand(a: { top10RankedCounts: readonly Measured<number>[]; ownRanked: number; proven: Proof; difficulty?: number | null }): Winnability {
  const counts = bandWinnability(a);
  const difficulty = difficultyBand(a);
  return difficulty === null ? counts : higher(counts, difficulty);
}

/** A target's right-sized band: its competition band, lowered by its demand band only where no difficulty was measured. */
export function rightSizedBand(a: {
  top10RankedCounts: readonly Measured<number>[];
  ownRanked: number;
  proven: Proof;
  volume: number;
  difficulty?: number | null;
}): Winnability {
  const difficulty = difficultyBand(a);
  if (difficulty === null) return lower(bandWinnability(a), demandBand(a));
  return difficulty === "not-yet" ? "not-yet" : competitionBand(a);
}

/** Why a target did not qualify, or the band it qualified into. One call,
 *  so a derivation never has to decide for itself which of the two
 *  rejection counters a failure belongs in.
 *
 *  `outsized` is the search's difficulty above the site's ceiling, or, where none was measured, its demand. Neither failure drops a target: `bandOf` gives the band it ranks in. */
export type Assessment =
  | { qualified: true; band: Winnability }
  | { qualified: false; because: "outsized" | "not_yet" | "unmeasured_top10" };

export function assess(a: {
  top10RankedCounts: readonly Measured<number>[];
  ownRanked: number;
  proven: Proof;
  volume: number;
  difficulty?: number | null;
}): Assessment {
  const difficulty = difficultyBand(a);
  if ((difficulty ?? demandBand(a)) === "not-yet") return { qualified: false, because: "outsized" };
  // A measured difficulty inside the ceiling is a reading of this top ten:
  // the search qualifies on it, whatever the counts could or could not say.
  if (difficulty !== null) return { qualified: true, band: rightSizedBand(a) };
  const smallest = smallestComparable(a.top10RankedCounts);
  if (smallest === null) return { qualified: false, because: "unmeasured_top10" };
  if (!qualifies(a)) return { qualified: false, because: "not_yet" };
  return { qualified: true, band: rightSizedBand(a) };
}

/** The band an assessed target ranks in: below the bars, or over a top ten nobody could size, it ranks last with the outsized. */
export function bandOf(verdict: Assessment): Winnability {
  return verdict.qualified ? verdict.band : "not-yet";
}
