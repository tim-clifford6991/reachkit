// SPEC §7 — what one page is for, copied off its opportunity's stored evidence: read by the day pane and the draft screen
// alike, so the two cannot disagree. Values only; the words are the copy registry's.
import type { Measured } from "@/lib/measure/measured";
// By file, never through the barrel: a screen that names these types must not pull the engine's store.
import type { Choice } from "@/lib/opportunities/derive/explain";
import type { TargetEngine } from "@/lib/opportunities/types";

export interface PageTarget {
  /** The search this page is written to win. */
  search: string;
  /** Searches a month, as the pass measured it. */
  volume: Measured<number>;
  /** Where each answer engine stood, in the order the pass carried them. */
  engines: readonly TargetEngine[];
}

/** `null` for a Fix, which has no market target at all. */
export function pageTargetOf({ evidence }: Choice): PageTarget | null {
  return evidence.family === "fix" ? null : { search: evidence.query, volume: evidence.volume, engines: evidence.target?.engines ?? [] };
}
