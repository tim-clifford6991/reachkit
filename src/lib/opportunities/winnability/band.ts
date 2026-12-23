// BUILD §7 — qualifying, and the three bands.
//
// §7: "a Write target qualifies only if its top-10 contains at least one
// domain whose ranked count ≤ max(500, 5× customer's). Bands
// (Winnable/Reach/Not-yet)".
//
// Only a `measured` or `zero` count is held against a bar (see `counts.ts`); an
// all-`unmeasured` top ten is not a strong one, and lowers nothing.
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
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import type { Winnability } from "../types";
import { difficultyCeiling, difficultyFootprint, qualifyingBar, qualifyingDemand, winnableBar, winnableDemand, winnableDifficulty, type Proof } from "./bars";

/** The smallest ranked count anyone could read in a top ten, which every bar is held against; `unmeasured` where none was read. */
export function smallestCount(counts: readonly Measured<number>[], at: Date): Measured<number> {
  const values = counts.flatMap((count) => (count.kind === "unmeasured" ? [] : [count.value]));
  return values.length === 0 ? unmeasured("undeterminable", at) : measured(Math.min(...values), at);
}

/** The competition band: `winnable` where the smallest count clears the tighter bar, `reach` the qualifying one, else `not-yet`. */
function competitionBand(smallest: number, ownRanked: number): Winnability {
  if (smallest <= winnableBar(ownRanked)) return "winnable";
  return smallest <= qualifyingBar(ownRanked) ? "reach" : "not-yet";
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

/** A target's right-sized band. A top ten nobody could size says nothing, so the search's own size stands; a sized one
 *  raises a measured difficulty inside the ceiling, and lowers a demand band. */
export function rightSizedBand(a: { topTen: Measured<number> | undefined; ownRanked: number; proven: Proof; volume: number | null; difficulty?: number | null }): Winnability {
  const size = searchBand(a);
  if (size === "not-yet" || a.topTen === undefined || a.topTen.kind === "unmeasured") return size;
  const competition = competitionBand(a.topTen.value, a.ownRanked);
  return (a.difficulty ?? null) === null ? lower(competition, size) : higher(competition, size);
}
