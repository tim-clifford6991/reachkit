// scripts/page/ledger.ts — the run's money (`npm run page`).
//
// The product's own ledger writes three database rows a call, and this box
// has no production database, so the run supplies the `CostContext` itself:
// the same arithmetic in the same order, with the writes removed. A call is
// checked against its reservation before it is made, settles at what the
// vendor reported and never above the reservation, and holds its reservation
// until then. A refused fetch and an unbilled vendor failure settle at zero.
// An answer is served again only inside the run that bought it.
import { CAPS } from "@/lib/config/constants";
import { isFetchRefusal, isVendorFailure, type CostContext } from "@/lib/costs";
import { appendSpend } from "../spend-log.mjs";

/** One run's cost context, its settled calls and their total. Two ceilings hold: the run's cap and the page's own `CAPS.DRAFT_C`. */
export function pageLedger(runCapCents: number): { cost: CostContext; rows: readonly { source: string; costCents: number }[]; spentCents: () => number } {
  const cap = Math.min(runCapCents, CAPS.DRAFT_C);
  const rows: { source: string; costCents: number }[] = [];
  const bought = new Map<string, { payload: unknown; at: Date }>();
  let settledCents = 0;
  let inFlightReserved = 0;
  let degraded = false;
  const held = (): number => settledCents + inFlightReserved;

  const cost: CostContext = {
    cap: "DRAFT",

    async recordFetch<P>(call: {
      source: string;
      cacheKey: string;
      freshnessDays: number;
      costCents: number;
      settleCents?: (payload: P) => number;
      billedCents?: () => number | undefined;
      run: () => Promise<P>;
    }): Promise<
      // `storedAt` is when a served row was bought: `null` exactly where `fresh`.
      { payload: P; fresh: boolean; costCents: number; storedAt: Date | null } | { skipped: "cap" }
    > {
      const key = `${call.source}|${call.cacheKey}`, had = call.freshnessDays > 0 ? bought.get(key) : undefined;
      if (had !== undefined) return { payload: had.payload as P, fresh: false, costCents: 0, storedAt: had.at };
      if (held() + call.costCents > cap) {
        degraded = true;
        return { skipped: "cap" };
      }

      inFlightReserved += call.costCents;
      try {
        const payload = await call.run();
        const unpaid = isFetchRefusal(payload) || (isVendorFailure(payload) && !payload.billed);
        const settled = unpaid ? 0 : Math.min(call.settleCents?.(payload) ?? call.costCents, call.costCents);
        if (!isFetchRefusal(payload) && !isVendorFailure(payload)) bought.set(key, { payload, at: new Date() });
        settledCents += settled;
        appendSpend({ script: "page", source: call.source, cents: settled, billed: call.billedCents?.() });
        rows.push({ source: call.source, costCents: settled });
        return { payload, fresh: true, costCents: settled, storedAt: null };
      } finally {
        inFlightReserved -= call.costCents;
      }
    },

    capHit: () => held() >= cap,
    spentCents: held,
    degraded: () => degraded,
  };

  return { cost, rows, spentCents: () => settledCents };
}
