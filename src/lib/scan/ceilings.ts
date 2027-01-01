// The two ceilings on one scan, its time and the spend cap, and exactly one `Ending` however it stops.
// Neither ceiling is raised at runtime and no partial result is computed from what a ceiling left: `withScanBounds` has no environment escape or per-scan exemption.
// Both are read between calls through `stopNow()`/`capHit()`, time first.
// `withScanBounds` opens its own cost context, so `capHit()` reaches it without a parameter.
import { CAP_VALUES, withCostContext, type CapName, type CostContext, type FetchRefusalReason } from "@/lib/costs";

/** A scan reaches exactly one ending. */
export type Ending =
  | { kind: "report"; complete: true; stoppedReason: "complete" }
  | { kind: "report"; complete: false; stoppedReason: "time_ceiling" | "spend_ceiling" }
  /** The body read nothing of the customer's own site and stopped there: `refusal` is the fetcher's reason, or `null` where the read raised
   *  (its reason is then the `stage_undeterminable` line). Never called `complete`. */
  | { kind: "report"; complete: false; stoppedReason: "site_unreadable"; refusal: FetchRefusalReason | null }
  | { kind: "no_report"; stoppedReason: "failed" };

/** The deadline every stage and multi-call step re-checks between calls, as `capHit()` is. */
export interface Bounds {
  expired(): boolean; // now ≥ startedAt + the pass's own ceiling
  remainingMs(): number;
  capHit(): boolean; // delegates to the CostContext
  /** Cents left before the pass's cap, so a step can ask whether its next purchase fits. */
  remainingCents(): number;
  stopNow(): "time_ceiling" | "spend_ceiling" | null;
  /** Called when the first stage could not read the site's home document. Not a ceiling: the pass ends `site_unreadable` where no ceiling fired first. */
  siteUnreadable(refusal: FetchRefusalReason | null): void;
  /** What `siteUnreadable` recorded, or `undefined` where it was never called. */
  unreadable(): { refusal: FetchRefusalReason | null } | undefined;
}

// The generation a scan's cache reads are keyed against; bumping it ages out every cached read, which is then bought again.
export const SCAN_POLICY_VERSION = 1;

/** The slice of `CostContext` a `Bounds` needs, so `makeBounds` cannot reach `recordFetch`. */
interface CapReader {
  capHit(): boolean;
  spentCents(): number;
  readonly cap: CapName;
}

/** The clock is a parameter here, never a global read inside the methods, so a test can build `Bounds` on a fake clock. */
function makeBounds(a: {
  startedAt: Date;
  ceilingS: number;
  clock: () => Date;
  cost: CapReader;
  holdBackCents: number;
}): Bounds {
  const deadlineMs = a.startedAt.getTime() + a.ceilingS * 1000;
  let unreadable: { refusal: FetchRefusalReason | null } | undefined;
  const bounds: Bounds = {
    expired(): boolean {
      return a.clock().getTime() >= deadlineMs;
    },
    remainingMs(): number {
      return Math.max(0, deadlineMs - a.clock().getTime());
    },
    capHit(): boolean {
      return a.cost.capHit();
    },
    remainingCents(): number {
      return Math.max(0, CAP_VALUES[a.cost.cap] - a.holdBackCents - a.cost.spentCents());
    },
    stopNow(): "time_ceiling" | "spend_ceiling" | null {
      if (bounds.expired()) return "time_ceiling";
      if (bounds.capHit()) return "spend_ceiling";
      return null;
    },
    siteUnreadable(refusal: FetchRefusalReason | null): void {
      unreadable = { refusal };
    },
    unreadable() {
      return unreadable;
    },
  };
  return bounds;
}

/** Runs `body` and settles one `Ending`: a ceiling fired → incomplete report whatever `body` did;
 *  `siteUnreadable` → `site_unreadable`; resolved → complete; threw with no ceiling → `no_report` `failed`. */
async function runBounded<T>(
  a: { startedAt: Date; ceilingS: number; cost: CostContext; holdBackCents: number },
  body: (b: Bounds, c: CostContext) => Promise<T>
): Promise<{ result: T | null; ending: Ending }> {
  const bounds = makeBounds({
    startedAt: a.startedAt,
    ceilingS: a.ceilingS,
    clock: () => new Date(),
    cost: a.cost,
    holdBackCents: a.holdBackCents,
  });

  try {
    const result = await body(bounds, a.cost);
    const stopped = bounds.stopNow();
    if (stopped) return { result, ending: { kind: "report" as const, complete: false as const, stoppedReason: stopped } };
    const unread = bounds.unreadable();
    return unread
      ? {
          result,
          ending: {
            kind: "report" as const,
            complete: false as const,
            stoppedReason: "site_unreadable" as const,
            refusal: unread.refusal,
          },
        }
      : { result, ending: { kind: "report" as const, complete: true as const, stoppedReason: "complete" as const } };
  } catch {
    const stopped = bounds.stopNow();
    return stopped
      ? { result: null, ending: { kind: "report" as const, complete: false as const, stoppedReason: stopped } }
      : { result: null, ending: { kind: "no_report" as const, stoppedReason: "failed" as const } };
  }
}

/** One line per ending: `stoppedReason`, elapsed ms, cents and whether the cost context degraded. The figures leave this module only here. */
function logEnding(a: { scanId: string; ending: Ending; elapsedMs: number; cost: CostContext }): void {
  console.log(
    JSON.stringify({
      event: "scan_ending",
      scanId: a.scanId,
      stoppedReason: a.ending.stoppedReason,
      ...(a.ending.stoppedReason === "site_unreadable" ? { refusal: a.ending.refusal } : {}),
      elapsedMs: a.elapsedMs,
      costCents: a.cost.spentCents(),
      degraded: a.cost.degraded(),
    })
  );
}

/** Runs one pass inside its two ceilings, in its own cost context. */
export async function withScanBounds<T>(
  a: {
    scanId: string;
    startedAt: Date;
    cap: CapName;
    /** The pass's time ceiling: `TIMING.paidPassCeilingS`. */
    ceilingS: number;
    priorCents?: number;
    /** Cents of the cap the stages leave for the spend after the stored report. */
    holdBackCents?: number;
  },
  body: (b: Bounds, c: CostContext) => Promise<T>
): Promise<{ result: T | null; ending: Ending }> {
  return withCostContext(
    {
      scanId: a.scanId,
      cap: a.cap,
      policyVersion: SCAN_POLICY_VERSION,
      ...(a.priorCents === undefined ? {} : { priorCents: a.priorCents }),
      holdBackCents: a.holdBackCents ?? 0,
    },
    async (cost) => {
      const outcome = await runBounded(
        {
          startedAt: a.startedAt,
          ceilingS: a.ceilingS,
          cost,
          holdBackCents: a.holdBackCents ?? 0,
        },
        body
      );
      logEnding({ scanId: a.scanId, ending: outcome.ending, elapsedMs: Date.now() - a.startedAt.getTime(), cost });
      return outcome;
    }
  );
}

/** The context a paid pass spends in once its report is stored (the §6.3 opportunity typing): keyed to the pass's row, so it counts in `scans.cost_cents` and against the same cap. */
export function withStoredPassSpend<T>(
  a: { scanId: string; cap: CapName; holdBackCents?: number },
  body: (c: CostContext) => Promise<T>
): Promise<T> {
  return withCostContext(
    { scanId: a.scanId, cap: a.cap, policyVersion: SCAN_POLICY_VERSION, rollUp: "add", holdBackCents: a.holdBackCents ?? 0 },
    body
  );
}
