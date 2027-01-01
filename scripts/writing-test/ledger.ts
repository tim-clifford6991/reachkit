// scripts/writing-test/ledger.ts — the run's one purse. Every call is written down before it is made at the most it can
// cost, and again at what it cost, so a run that dies counts what it had out in full and the next one starts from there.
// The cap is judged on what is spent and everything still out, across all versions. An answer is kept and served again.
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isFetchRefusal, isVendorFailure, type CostContext } from "@/lib/costs";
import { appendSpend } from "../spend-log.mjs";
import type { LedgerRow } from "../page/ledger";

interface Line { id: string; at: string; source: string; out?: number; cost?: number; refused?: number }

export interface Purse {
  context: CostContext;
  rows: LedgerRow[];
  /** Spent, with every call that never came back counted in full. */
  spentCents(): number;
}

export function purse(dir: string, capCents: number, stub: boolean): Purse {
  const file = path.join(dir, "ledger.jsonl"), calls = path.join(dir, "calls");
  mkdirSync(calls, { recursive: true });
  const open = new Map<string, number>(), rows: LedgerRow[] = [];
  let settled = 0;
  for (const line of existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []) {
    const row = JSON.parse(line) as Line;
    if (row.out !== undefined) open.set(row.id, (open.get(row.id) ?? 0) + row.out);
    if (row.cost !== undefined) { open.delete(row.id); settled += row.cost; }
  }
  const total = (): number => settled + [...open.values()].reduce((sum, cents) => sum + cents, 0);
  const write = (row: Omit<Line, "at">): void => appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`);
  const reserve = (id: string, source: string, cents: number): boolean => {
    if (total() + cents > capCents) { write({ id, source, refused: cents }); return false; }
    open.set(id, (open.get(id) ?? 0) + cents);
    write({ id, source, out: cents });
    return true;
  };

  const context: CostContext = {
    cap: "DRAFT",
    async recordFetch<P>(call: Parameters<CostContext["recordFetch"]>[0]) {
      const kept = path.join(calls, `${createHash("sha256").update(`${call.source}|${call.cacheKey}`).digest("hex").slice(0, 32)}.json`);
      const had = existsSync(kept) ? (JSON.parse(readFileSync(kept, "utf8")) as { payload: P }).payload : undefined;
      if (had !== undefined && call.unusable?.(had) !== true) return { payload: had, fresh: false, costCents: 0, storedAt: new Date() };
      const free = call.costCents === 0, id = randomUUID(), startedAt = Date.now();
      if (!free && !reserve(id, call.source, call.costCents)) return { skipped: "cap" as const };
      // A call that throws stays out at its reservation: the vendor may have billed it.
      const payload = await call.run(async (cents) => reserve(id, call.source, cents));
      const failed = isVendorFailure(payload), unbilled = isFetchRefusal(payload) || (failed && !payload.billed);
      const cost = unbilled ? 0 : Math.max((call.settleCents as ((p: unknown) => number) | undefined)?.(payload) ?? call.costCents, call.billedCents?.() ?? 0);
      if (!free) {
        open.delete(id);
        settled += cost;
        write({ id, source: call.source, cost });
        if (!stub) appendSpend({ script: "writing-test", source: call.source, cents: cost, billed: call.billedCents?.() });
        rows.push({ draft: 1, source: call.source, reservedCents: call.costCents, costCents: cost, tokensIn: null, tokensOut: null, durationMs: Date.now() - startedAt });
      }
      const outcome = (payload as { parseOutcome?: string } | null)?.parseOutcome;
      if (!unbilled && !failed && (outcome === undefined || outcome === "success")) writeFileSync(kept, JSON.stringify({ source: call.source, payload }));
      return { payload: payload as P, fresh: true, costCents: cost, storedAt: null };
    },
    capHit: () => total() >= capCents,
    spentCents: total,
    degraded: () => false,
  } as CostContext;
  return { context, rows, spentCents: total };
}
