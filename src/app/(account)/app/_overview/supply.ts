// BUILD §4.5 — the one supply statement Overview may make.
//
// "Supply is the cap: never invent an opportunity to fill a day; the calendar is never padded." A
// day with no page is a fact about the market, not a failure, and this screen says it once.
//
// **One key, never two.** The conditions are resolved in a fixed order,
// strongest claim first, and exactly one key comes back: "there is nothing
// left" already implies "there is not much left".
//
// **The stopped-work statement is not this file's.** "Nothing worth publishing" is a proven arm,
// never the fallback; an unattributed empty day is ReachKit's own stop, and the arbiter for that
// fact is the shared empty-account resolver (§4.6). Overview reads it and defines no second one — a
// second derivation is exactly how two screens come to state different reasons for the same empty
// day. Until that resolver lands, the caller passes the fact in.
import type { CopyKey } from "@/lib/presentation/copy";

/** The conditions, and nothing else. No thresholds live here: they are `supplyDepth`'s (§7), read
 * and passed in. */
export interface SupplyFacts {
  exhausted: boolean;
  /** Zero supply over a market that was never measured — the current scan derived no questions, or
   * the site never held an opportunity. Never true alongside `exhausted`; neither is true where
   * the distinction could not be read. */
  unmeasured: boolean;
  /** Zero supply while the market is still being measured — the current pass stopped on a ceiling.
   * Never true alongside the two above. */
  measuring: boolean;
  short: boolean;
}

export interface SupplyStatement {
  key: CopyKey;
  vars: Record<string, string>;
}

/** The resolution order, strongest claim first. Written once, as data, so
 *  the order is a value a test can read rather than the shape of an
 *  if-chain someone could reorder without noticing. */
export const SUPPLY_PRECEDENCE = [
  { when: "measuring", key: "overview.supply.measuring" },
  { when: "exhausted", key: "overview.supply.exhausted" },
  { when: "unmeasured", key: "overview.supply.unmeasured" },
  { when: "short", key: "overview.supply.short" },
] as const satisfies readonly { when: keyof SupplyFacts; key: CopyKey }[];

export function readSupplyStatement(facts: SupplyFacts): SupplyStatement | undefined {
  for (const row of SUPPLY_PRECEDENCE) {
    if (facts[row.when]) return { key: row.key, vars: {} };
  }
  return undefined;
}
