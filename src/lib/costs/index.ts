// The cost seam. A cache hit is free and skips the caps; a miss reserves `costCents` against every ceiling before
// `run()`, and settles the ledgered figure afterwards: at the vendor's own charge where it reports one, else at an
// estimate never above the reservation. Reservations in flight
// accumulate, so concurrent calls are checked against the cap together.
//
// Three ceilings stand over a call: this pass's cap bounds one measurement, the product's day bounds the company's
// exposure, and the site's day (read off the scan row, so no caller can leave it out) keeps one customer from
// spending everyone else's day. Free work (a scan with no site) stops at its share of the product's day.
import { dbAdmin } from "@/lib/db";
// A cost context lives exactly as long as a scan, so it scopes the robots memo; `src/lib/egress/` decides what is in it.
import { withRobotsMemo } from "@/lib/egress/robots-memo";
import { CAPS, FREE_DAY_C } from "@/lib/config/constants";
import { killSwitchEngaged } from "@/jobs/kill-switch";
import { now } from "@/lib/config/now";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { pendingTask, readCache } from "./cache";
import { openDayLedger, openSiteDayLedger, readFreeDaySpendCents, type SiteDayLedger } from "./daily";
import { nameDraftOnRows, storeCollected, writeFetchRow } from "./ledger";
import { isFetchRefusal, isVendorFailure } from "./refusal";
import { publishVendorCredit } from "./sinks";
export {
  isFetchRefusal,
  isVendorFailure,
  refusalOf,
  type FetchRefusal,
  type FetchRefusalReason,
  type VendorFailure,
} from "./refusal";

export type CapName = "FREE" | "DEEP" | "WEEK" | "DRAFT" | "FIRST_PAGE" | "TOOL_FAQ";

/** Each cap's figure: what a context refuses a call against, and what `remainingCents()` reads. */
export const CAP_VALUES: Readonly<Record<CapName, number>> = {
  FREE: CAPS.FREE_C,
  DEEP: CAPS.DEEP_C,
  WEEK: CAPS.WEEK_C,
  DRAFT: CAPS.DRAFT_C,
  FIRST_PAGE: CAPS.FIRST_PAGE_C,
  TOOL_FAQ: CAPS.TOOL_FAQ_C,
};

/** What a context has ledgered and holds in flight. */
interface Tally {
  ledgered: number;
  inFlight: number;
}

/** The week's tally of each row a `WEEK` context is open on, so a step run inside another (the top-up inside the
 *  pass) spends from the same sum. */
const openWeeks = new Map<string, Tally>();

/** Why a call was refused. All refuse alike (`{ skipped: "cap" }`,
 *  degrade, never throw), so the reason is logged rather than returned. */
type CapReason = "test_customer" | "scan_unreadable" | "kill_switch" | "scan_cap" | "daily_ceiling" | "free_share" | "site_cap";

/** One line the first time a context refuses, naming the ceiling; a line per
 *  skipped call would bury it. */
function logCapHit(a: {
  reason: CapReason;
  source: string;
  cap: CapName;
  spentCents: number;
  ceilingCents: number;
  /** Whose cap, where the refusal is a site's, so the log says which customer. */
  siteId?: string;
}): void {
  console.warn(JSON.stringify({ event: "cap_hit", ...a }));
}

export interface CostContext {
  /** Which ceiling this context runs under. `src/lib/vendors/dataforseo/ai.ts`
   *  reads it to keep the free path at zero AI Optimization calls (BUILD
   *  §6.2/§6.3): no compile-time shape tells a free context from a paid one. */
  readonly cap: CapName;

  /** Cache-first, ledger-always. `fresh` false means the payload came from
   *  cache and cost nothing. An empty payload is a miss, except to a
   *  `sameScan` call in the scan that bought it and to an `emptyHolds` one. */
  recordFetch<P>(call: {
    source: string; // vendor endpoint or model id
    cacheKey: string;
    freshnessDays: number;
    /** The **reservation**: the most this call can cost, known before it
     *  runs, plus whatever `run` adds through `more`. The cap is checked
     *  against each, so no call is made against money the context has not got. */
    costCents: number;
    /** Optional **settlement**, where a vendor's documented rule makes the
     *  charge a function of the response. `settled <= reserved` is enforced,
     *  not trusted: more is clamped and logged, since the cap never
     *  authorised the excess. */
    settleCents?: (payload: P) => number;
    /** What the vendor says it charged for this call, in cents, asked once
     *  `run` has answered. Stored as `fetches.billed_cents`, and the call
     *  settles at it, above the reservation too. `undefined` where the
     *  response carried no charge, which is stored as null and never as a guess. */
    billedCents?: () => number | undefined;
    /** A stored answer this caller must not be served: read past, so the call is bought again. */
    unusable?: (payload: unknown) => boolean;
    /** Served first from this context's own scan, whatever the window and `[]` included: what one pass bought is not bought twice. */
    sameScan?: true;
    /** A stored `[]` is this call's answer for its whole window, not a miss. */
    emptyHolds?: true;
    /** A narrower purse's word on a purchase, asked only on a cache miss. */
    mayBuy?: () => boolean;
    /** `more` adds `cents` to this call's reservation under the same three ceilings, or refuses and answers false.
     *  A stand-in context may pass none. */
    run: (more?: (cents: number) => Promise<boolean>) => Promise<P>;
  }): Promise<
    { payload: P; fresh: boolean; costCents: number; storedAt: Date | null } | { skipped: "cap" }
  >;
  // The returned `costCents` is the settled figure where one was
  // supplied, the reservation otherwise — one number, and it is the one
  // the row carries.
  //
  // `storedAt` is when the served row was bought, non-`null` exactly when `fresh` is `false` (SPEC §2).

  /** True once any of the three ceilings is reached. Re-checked between calls
   *  in any multi-call step. */
  capHit(): boolean;
  spentCents(): number;
  degraded(): boolean;
  /** True once a vendor refused a call of this context for lack of credit.
   *  Absent on a stand-in context, which is never refused. */
  fundsRefused?(): boolean;
  /** A paid queued task a call on a key left out since `since`, which a later ask reads instead of posting again, and
   *  `keep`, which stores that read on the row the post wrote. Absent on a stand-in context, which always posts. */
  queued?: {
    held(source: string, cacheKey: string, since: Date): Promise<{ id: string; taskId: string; storedAt: Date } | null>;
    keep(rowId: string, payload: unknown): Promise<void>;
  };

  /** The draft this context's calls are for, once it has a row.
   *  The calls made since the context opened, or since the last `null`,
   *  that name no draft are named for it, and so is every call after it, so
   *  `drafts.cost_cents` is the ledger's sum over the draft. `null` starts
   *  the next page, which has no row yet: one day's context may try a
   *  second topic. Present on a draft's context (`rollUp: "none"`); a
   *  stand-in context may leave it out. */
  forDraft?(draftId: string | null): Promise<void>;
}

/** A hundred-thousandth of a cent: under any price a vendor lists, over what turning its dollars into cents leaves behind. */
const COST_TOLERANCE_C = 1e-5;

/** The log line for a settlement the seam clamped rather than trusted. */
function logClampedSettlement(source: string, reservedCents: number, proposedCents: number): void {
  console.warn(
    JSON.stringify({
      event: "cost_settlement_clamped",
      source,
      reservedCents,
      proposedCents,
    })
  );
}

export async function withCostContext<T>(
  ctx: {
    scanId: string;
    cap: CapName;
    policyVersion: number;
    /** What the context spends as: `"scan"`, the default, is the pass itself. No context writes `scans.status`, which the
     *  report's store does, or a `cost_cents`, which the ledger's triggers sum.
     *
     *  `"none"` is a draft's, or a week's step named by `activity`: it spends beside the scan it is keyed to.
     *
     *  `"add"` is spend against a row outside the pass that closes it, such
     *  as setup's rival suggestion: the row's `cost_cents` counts against the cap. */
    rollUp?: "scan" | "add" | "none";
    /** Spend already ledgered against this row by an earlier context: the
     *  claimed onboarding row carries setup's rival suggestion.
     *  It counts against this cap. `rollUp: "add"` reads it from the row instead. */
    priorCents?: number;
    /** The draft this context spends for, where it already has
     *  a row — an edit, or a rewrite of the date's row. */
    draftId?: string;
    /** Cents of the cap this context may not spend, so a later context on the same row still has them. */
    holdBackCents?: number;
    /** The ledger activity of a context that writes no roll-up and is not a draft's. */
    activity?: "topup" | "weekly";
  },
  body: (cost: CostContext) => Promise<T>
): Promise<T> {
  const capValue = CAP_VALUES[ctx.cap] - (ctx.holdBackCents ?? 0);
  // The site is read off the row, never taken as an argument: a cap a caller could omit is one it could walk past.
  const row = await readScanRow(ctx.scanId);
  if (ctx.rollUp === "add" && row.costCents === null) {
    // Counting an unreadable row as nothing would open with headroom already spent.
    throw new Error(`withCostContext: could not read ${ctx.scanId}'s cost: ${row.unreadable}`);
  }
  const joined = ctx.cap === "WEEK" ? openWeeks.get(ctx.scanId) : undefined;
  const tally: Tally = joined ?? {
    ledgered:
      ctx.rollUp === "add"
        ? (row.costCents ?? 0)
        : (ctx.priorCents ?? (ctx.cap === "WEEK" && ctx.rollUp === "none" ? await weekSpentCents(ctx.scanId, row) : 0)),
    inFlight: 0,
  };
  if (ctx.cap === "WEEK" && joined === undefined) openWeeks.set(ctx.scanId, tally);
  let isDegraded = false;
  // Read now and again before every paid call; `daily.ts` says what an unreadable ledger means.
  const day = await openDayLedger(now());
  // `null` for a free scan: no customer to charge, and its bounds are checked at the door in `admission.ts`.
  const site: SiteDayLedger | null =
    row.siteId === null ? null : await openSiteDayLedger(row.siteId, now());
  let capHitLogged = false;
  let freeShareSpent = false;
  // An unreadable row also has no site, and is no evidence the pass is free.
  const free = row.unreadable === null && row.siteId === null;
  let refusedForFunds = false;
  // A context that writes no roll-up is a draft's, and its rows say so; any other's activity the database reads off the scan.
  const isDraft = ctx.rollUp === "none" && ctx.activity === undefined;
  let draftId = ctx.draftId;
  /** This context's rows written while no draft was named. */
  let unnamed: string[] = [];

  function refuse(reason: CapReason, source: string, ceilingCents: number): false {
    isDegraded = true;
    if (!capHitLogged) {
      capHitLogged = true;
      logCapHit({
        reason,
        source,
        cap: ctx.cap,
        spentCents:
          reason === "daily_ceiling"
            ? day.spentCents()
            : reason === "site_cap"
              ? (site?.spentCents() ?? 0)
              : spentCents(),
        ceilingCents,
        ...(reason === "site_cap" && site !== null ? { siteId: site.siteId } : {}),
      });
    }
    return false;
  }

  /** The test customer buys nothing, and a scan nobody can read may be its. */
  const never = row.unreadable !== null ? "scan_unreadable" : isTestCustomer(row.domain) ? "test_customer" : null;

  function spentCents(): number {
    return tally.ledgered + tally.inFlight;
  }

  /** Reserves `cents` under all three ceilings, or refuses. The last check and the reservation share one tick, so
   *  calls in flight together never all pass the check before any of them has reserved. */
  async function reserve(source: string, cents: number): Promise<boolean> {
    // The one place spend is stopped, so a paid path nobody guarded is still held.
    if (never !== null) {
      if (never === "test_customer" && !capHitLogged) await (await import("@/lib/test-customer/stored")).unstored(source, row.domain!);
      return refuse(never, source, 0);
    }
    if (killSwitchEngaged()) return refuse("kill_switch", source, 0);
    // The product's day outranks this pass's headroom. Re-read so a pass beside this one is counted, with this
    // pass's in-flight calls added; this call may still carry the day over, and that crossing is the alert.
    await day.refresh(now());
    if (day.ceilingReached(tally.inFlight)) return refuse("daily_ceiling", source, day.ceilingCents());

    // Free work stops at its share of the day, so strangers never spend what paying customers need; read only once
    // the whole day has reached that share, since free spend is part of it. An unreadable figure holds the call.
    if (free && day.spentCents() + tally.inFlight >= FREE_DAY_C) {
      const free = await readFreeDaySpendCents(now());
      if (free === null || free + tally.inFlight >= FREE_DAY_C) {
        freeShareSpent = true;
        return refuse("free_share", source, FREE_DAY_C);
      }
    }

    // Then this site's share, re-read the same way; refusing only here leaves every other site's call untouched.
    if (site !== null) {
      await site.refresh(now());
      if (site.capReached(tally.inFlight)) return refuse("site_cap", source, CAPS.DAILY_SITE_C);
    }

    // Checked against the reservation: the settlement does not exist yet.
    if (spentCents() + cents > capValue) return refuse("scan_cap", source, capValue);
    tally.inFlight += cents;
    return true;
  }

  const cost: CostContext = {
    cap: ctx.cap,

    async recordFetch<P>(call: {
      source: string;
      cacheKey: string;
      freshnessDays: number;
      costCents: number;
      settleCents?: (payload: P) => number;
      billedCents?: () => number | undefined;
      unusable?: (payload: unknown) => boolean;
      sameScan?: true;
      emptyHolds?: true;
      mayBuy?: () => boolean;
      run: (more?: (cents: number) => Promise<boolean>) => Promise<P>;
    }): Promise<
      { payload: P; fresh: boolean; costCents: number; storedAt: Date | null } | { skipped: "cap" }
    > {
      // A hit never reaches the vendor, so there is nothing for the cap to protect.
      const key = {
        source: call.source,
        cacheKey: call.cacheKey,
        policyVersion: ctx.policyVersion,
        freshnessDays: call.freshnessDays,
        ...(call.unusable ? { unusable: call.unusable } : {}),
        ...(call.emptyHolds ? { emptyHolds: call.emptyHolds } : {}),
      };
      const own = call.sameScan === true ? await readCache({ ...key, scanId: ctx.scanId }) : null;
      const cached = own ?? (call.sameScan === true && call.freshnessDays === 0 ? null : await readCache(key));
      if (cached) {
        return { payload: cached.payload as P, fresh: false, costCents: 0, storedAt: cached.storedAt };
      }

      // Held in flight until the settlement reaches the ledger, so the money is always in one of the two figures
      // `spentCents()` sums. The `finally` releases it on every path.
      if (call.mayBuy?.() === false || !(await reserve(call.source, call.costCents))) return { skipped: "cap" };
      let reservedCents = call.costCents;
      const more = async (cents: number): Promise<boolean> => {
        if (!(await reserve(call.source, cents))) return false;
        reservedCents += cents;
        return true;
      };
      // Vendor failures come back as a payload, not a raise, so one clock times both.
      const startedMs = Date.now();
      try {
        const payload = await call.run(more);

        let settledCents = reservedCents;
        if (isFetchRefusal(payload)) {
          // A refused fetch bought nothing, whatever was reserved for it.
          settledCents = 0;
        } else if (isVendorFailure(payload) && !payload.billed) {
          // A failure the vendor does not charge for, by the call site's word, is ledgered at 0 cents.
          settledCents = 0;
          if (payload.funds === true && !refusedForFunds) {
            refusedForFunds = true;
            // One line a run, so an empty account reads as the cause and not as a blank week.
            console.warn(JSON.stringify({ event: "vendor_funds_refused", scanId: ctx.scanId, source: call.source, failure: payload.vendorFailure }));
            // Two vendors are paid through here, and only the model seam's own word for it is `funds`.
            publishVendorCredit(payload.vendorFailure === "funds" ? "Anthropic" : "DataForSEO");
          }
        } else if (call.settleCents) {
          const proposedCents = call.settleCents(payload);
          if (proposedCents > reservedCents) {
            // A settlement never raises a charge.
            logClampedSettlement(call.source, reservedCents, proposedCents);
          } else {
            settledCents = proposedCents;
          }
        }

        const billedCents = call.billedCents?.();
        // The vendor's own charge is what was spent, so every cap counts it, over or under the estimate.
        if (billedCents !== undefined) {
          if (billedCents - settledCents > COST_TOLERANCE_C) console.warn(JSON.stringify({ event: "vendor_cost_mismatch", source: call.source, ledgeredCents: settledCents, vendorCents: billedCents }));
          settledCents = billedCents;
        }
        const rowId = crypto.randomUUID();
        const namedDraft = draftId;
        await writeFetchRow({
          id: rowId,
          scanId: ctx.scanId,
          source: call.source,
          cacheKey: call.cacheKey,
          policyVersion: ctx.policyVersion,
          reservedCents,
          costCents: settledCents,
          payload,
          durationMs: Date.now() - startedMs,
          ...(billedCents === undefined ? {} : { billedCents }),
          ...(isDraft ? { activity: "draft" as const } : ctx.activity === undefined ? {} : { activity: ctx.activity }),
          ...(isDraft && namedDraft !== undefined ? { draftId: namedDraft } : {}),
        });
        if (isDraft && namedDraft === undefined) {
          // The draft may have been named while this row was being written.
          if (draftId === undefined) unnamed.push(rowId);
          else await nameDraftOnRows([rowId], draftId);
        }
        tally.ledgered += settledCents;
        // The day's total moves by what was actually ledgered, and `add`
        // publishes the crossing if this is the call that made one. The
        // site's total moves with it, by its own cap and its own crossing.
        day.add(settledCents);
        site?.add(settledCents);

        return { payload, fresh: true, costCents: settledCents, storedAt: null };
      } finally {
        tally.inFlight -= reservedCents;
      }
    },

    capHit(): boolean {
      // A step stops on the first refusal, and the pass ends `spend_ceiling` (`src/lib/scan/ceilings.ts`).
      return killSwitchEngaged() || spentCents() >= capValue || day.ceilingReached() || freeShareSpent || (site?.capReached() ?? false);
    },

    spentCents,

    degraded(): boolean {
      return isDegraded;
    },

    fundsRefused(): boolean {
      return refusedForFunds;
    },

    queued: { held: (source, cacheKey, since) => pendingTask(source, cacheKey, since), keep: (rowId, payload) => storeCollected(rowId, payload) },

    ...(isDraft
      ? {
          async forDraft(id: string | null): Promise<void> {
            draftId = id ?? undefined;
            if (id === null) return;
            const rows = unnamed;
            unnamed = [];
            await nameDraftOnRows(rows, id);
          },
        }
      : {}),
  };

  // A close writes no status: the row ends in the one write that stores its report, so it never reads `done` without one.
  return withRobotsMemo(() => body(cost)).finally(() => {
    if (joined === undefined && openWeeks.get(ctx.scanId) === tally) openWeeks.delete(ctx.scanId);
  });
}

/** The two facts the row this context spends against holds: what it has
 *  already been charged, and whose site it belongs to.
 *
 *  `costCents` is `null` where the row could not be read — the `"add"`
 *  roll-up raises on that, for the reason its own caller states. `siteId`
 *  is `null` for a row that carries no site (every free scan). A row that
 *  could not be read holds every call: it may be the test customer's. */
async function readScanRow(
  scanId: string
): Promise<{ costCents: number | null; siteId: string | null; tier: string | null; domain: string | null; unreadable: string | null }> {
  const read = () => dbAdmin().from("scans").select("cost_cents, site_id, tier, domain").eq("id", scanId).limit(1);
  // Read twice before it is unreadable: an unread row buys nothing, and one dropped read is no reason to stop a pass.
  let { data, error } = await read();
  if (data?.[0] === undefined) ({ data, error } = await read());
  const row = data?.[0];
  if (error !== null || row === undefined) {
    const reason = error?.message ?? "no such scan";
    console.warn(JSON.stringify({ event: "scan_row_unreadable", scanId, reason }));
    return { costCents: null, siteId: null, tier: null, domain: null, unreadable: reason };
  }
  const cents = Number(row.cost_cents ?? 0);
  return { costCents: Number.isFinite(cents) ? cents : 0, siteId: row.site_id === "" ? null : (row.site_id ?? null), tier: row.tier ?? null, domain: row.domain ?? null, unreadable: null };
}

/** What the row's week has spent: a weekly pass's row is all week; another row (a deep pass's) counts only the
 *  week's steps keyed to it. An unreadable ledger holds the step, since unknown spend is not room. */
async function weekSpentCents(scanId: string, row: { costCents: number | null; tier: string | null }): Promise<number> {
  if (row.tier === "weekly") return row.costCents ?? CAPS.WEEK_C;
  const { data, error } = await dbAdmin().from("fetches").select("cost_cents").eq("scan_id", scanId).in("activity", ["weekly", "topup"]);
  if (error) {
    console.warn(JSON.stringify({ event: "week_ledger_unreadable", scanId, reason: error.message }));
    return CAPS.WEEK_C;
  }
  return ((data ?? []) as { cost_cents?: unknown }[]).reduce((sum, r) => sum + (Number(r.cost_cents) || 0), 0);
}
