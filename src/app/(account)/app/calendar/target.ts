// SPEC §7 — a day's target: what its page is for (`PageTarget`) and the market around it, which only the calendar's store
// reads. Every word is the registry's.
import type { Measured } from "@/lib/measure/measured";
import type { PageTarget } from "../_shell/page-target";

/** Who answers this search today, and where they stand. A Write or an Earn
 *  target records the rival it is written to overtake; an Improve target is
 *  the customer's own page, so nobody else holds it and this is `null`. */
export interface BestRival {
  domain: string;
  /** The rival's own place, as the pass measured it. `Measured`, not a
   *  number: a rival nobody could place renders the dash beside its
   *  domain, never a `#0`. */
  position: Measured<number>;
}

export interface TargetFacts extends PageTarget {
  /** `null` where the target has no rival (an Improve page). */
  bestRival: BestRival | null;
  /** Where the site stands for this search; a measured zero is a site that holds no place. */
  youStand: Measured<number>;
}
