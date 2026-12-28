// BUILD §6.5 — the daily ceilings: what the whole product, and what one
// site, may spend in one UTC day, over and above what any one pass may
// spend.
//
// The day is UTC: one figure for the whole product has no customer to be local to. Each ledger is `fetches`,
// summed exactly in `numeric` cents by the database. A ledger that cannot be read is not room to spend: the call
// degrades, `*_spend_unreadable` says why, and the owner is told once a day. The alerts leave through `./sinks`, which the boot registers,
// since `src/lib/costs` sits below `src/lib/mail`; nothing registered means nothing is told, never a throw.
import { CAPS, DAILY_PRODUCT_CEILING, SPEND_ALERT_AT } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { publishLedgerUnreadable, publishSpendAlert, type FreeScanBound, type LedgerUnreadable, type SpendCrossing } from "./sinks";

export {
  type FreeScanBound,
  type LedgerUnreadable,
  type SpendAlert,
  type SpendCrossing,
} from "./sinks";

/** The two figures in cents, derived from the day's ceiling so the
 *  warning can never drift away from what it warns about. */
export function alertThresholdsCents(
  ceilingCents: number
): { readonly warn: number; readonly ceiling: number } {
  return {
    warn: ceilingCents * SPEND_ALERT_AT.warn,
    ceiling: ceilingCents * SPEND_ALERT_AT.ceiling,
  };
}

/** The day's ceiling for this many paying sites. */
export function dayCeilingCents(payingSites: number): number {
  return DAILY_PRODUCT_CEILING.baseC + DAILY_PRODUCT_CEILING.perPayingSiteC * payingSites;
}

/** How many sites had active access at `at`. Billing registers it at boot:
 *  this module sits below billing and cannot ask it directly. */
export type PayingSiteCounter = (at: Date) => Promise<number>;

/** On `globalThis` for the reason the alert sink is: one process, one slot,
 *  whichever bundle registered it. The hour's count is cached beside it. */
const CEILING = Symbol.for("reachkit.costs.dayCeiling");
interface CeilingState {
  counter: PayingSiteCounter | null;
  cached: { hour: number; cents: Promise<number | null> } | null;
  /** The last count that could be read, and its UTC day. */
  known: { day: number; cents: number } | null;
}
const ceilingSlot = globalThis as { [CEILING]?: CeilingState };
const HOUR_MS = 3_600_000;

function ceilingState(): CeilingState {
  return (ceilingSlot[CEILING] ??= { counter: null, cached: null, known: null });
}

export function registerPayingSiteCounter(next: PayingSiteCounter | null): void {
  ceilingSlot[CEILING] = { counter: next, cached: null, known: null };
}

async function countDayCeiling(at: Date): Promise<number | null> {
  const counter = ceilingState().counter;
  // A process without billing has no paying sites to count: the base day, decided rather than failed.
  if (counter === null) {
    const ceilingCents: number = DAILY_PRODUCT_CEILING.baseC;
    console.info(JSON.stringify({ event: "daily_ceiling", at: at.toISOString(), payingSites: null, ceilingCents }));
    return ceilingCents;
  }
  try {
    const payingSites = await counter(at);
    if (!Number.isInteger(payingSites) || payingSites < 0) {
      throw new Error(`paying-site count was ${String(payingSites)}`);
    }
    const ceilingCents = dayCeilingCents(payingSites);
    console.info(JSON.stringify({ event: "daily_ceiling", at: at.toISOString(), payingSites, ceilingCents }));
    return ceilingCents;
  } catch (error) {
    console.warn(JSON.stringify({ event: "daily_ceiling_unreadable", reason: String(error), ceilingCents: unreadCeilingCents(at) }));
    return null;
  }
}

/** The ceiling while the count cannot be read: the day's last one that could, else the base figure, so a failed read never raises it. */
function unreadCeilingCents(at: Date): number {
  const { known } = ceilingState();
  return known?.day === dayStartedAt(at).getTime() ? known.cents : DAILY_PRODUCT_CEILING.baseC;
}

/** The product's ceiling for the UTC day `now` falls in, in cents: the sites paying now, counted once an hour and cached.
 *  A count that cannot be read is asked again on the next call. */
export async function readDayCeilingCents(now: Date): Promise<number> {
  const state = ceilingState();
  const hour = Math.floor(now.getTime() / HOUR_MS);
  if (state.cached?.hour !== hour) state.cached = { hour, cents: countDayCeiling(now) };
  const entry = state.cached;
  const cents = await entry.cents;
  if (cents !== null) {
    if (state.cached === entry) state.known = { day: dayStartedAt(now).getTime(), cents };
    return cents;
  }
  if (state.cached === entry) state.cached = null;
  return unreadCeilingCents(now);
}

/** Midnight UTC of the day `now` falls in — the instant the day's ledger
 *  is summed from. */
export function dayStartedAt(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** How long until the ceiling lifts, in elapsed seconds, never a clock time:
 *  the shape every refusal in `admission.ts` promises. */
export function secondsUntilDayRollsOver(now: Date): number {
  const next = dayStartedAt(now).getTime() + DAY_MS;
  return Math.max(0, Math.ceil((next - now.getTime()) / 1000));
}

/** Whether a day's ledger standing at `spentCents` has reached the
 *  ceiling. `>=`, so the ceiling is a figure the product spends *up to*,
 *  never through. */
export function ceilingReached(spentCents: number, ceilingCents: number): boolean {
  return spentCents >= alertThresholdsCents(ceilingCents).ceiling;
}

/**
 * Which crossing, if any, moving from `beforeCents` to `afterCents` made.
 *
 * Pure, and the whole of the at-most-once rule: a crossing belongs to the
 * one call whose own spend carried the day's total over the line, so
 * nothing has to remember that an alert was sent. A call large enough to
 * pass both lines at once reports the ceiling — the more serious of the
 * two, and the one that changes what the product does.
 */
export function crossingOf(
  beforeCents: number,
  afterCents: number,
  ceilingCents: number
): SpendCrossing | null {
  const { warn, ceiling } = alertThresholdsCents(ceilingCents);
  if (beforeCents < ceiling && afterCents >= ceiling) return "ceiling";
  if (beforeCents < warn && afterCents >= warn) return "warn";
  return null;
}

/**
 * What the whole product has spent since midnight UTC, in cents.
 *
 * `null` means the ledger could not be read — not zero. The caller decides
 * what an unreadable ledger means, and every caller here decides the same
 * thing: nothing is spent on a number nobody has.
 */
export async function readDaySpendCents(now: Date): Promise<number | null> {
  try {
    const { data, error } = await dbAdmin().rpc("fetches_spend_since", {
      p_since: dayStartedAt(now).toISOString(),
    });
    if (error) {
      logUnreadable(error.message, "read-failed", now);
      return null;
    }
    const spent = Number(data);
    if (!Number.isFinite(spent)) {
      logUnreadable(`fetches_spend_since returned ${String(data)}`, "not-a-number", now);
      return null;
    }
    return spent;
  } catch (error) {
    logUnreadable(String(error), "threw", now);
    return null;
  }
}

function logUnreadable(reason: string, cause: LedgerUnreadable["cause"], at: Date): void {
  console.warn(JSON.stringify({ event: "daily_spend_unreadable", reason }));
  publishLedgerUnreadable({ ledger: "product", cause, at });
}

/**
 * The day's ledger as one pass sees it: read when a cost context opens, and
 * again before every paid call, so what every other pass has ledgered since
 * is counted. What this pass has in flight the caller hands in.
 */
export interface DayLedger {
  /** The day's total as this pass last read it, plus what it has ledgered
   *  since. */
  spentCents(): number;
  /** Reads the day's total again, for the day `at` falls in. */
  refresh(at: Date): Promise<void>;
  /** The day's ceiling, in cents, as this pass last read it. */
  ceilingCents(): number;
  /** Whether the day's ceiling is reached, counting `pendingCents` this
   *  pass has reserved and not yet ledgered — the seam's refusal. Always
   *  true where the ledger could not be read on its last read. A stop is
   *  published however the ceiling was met: it can drop below the spend. */
  ceilingReached(pendingCents?: number): boolean;
  /** Records `cents` against the day and publishes a crossing if this is
   *  the spend that made one. */
  add(cents: number): void;
}

export async function openDayLedger(now: Date): Promise<DayLedger> {
  let readable = false;
  let spent = 0;
  let ceiling: number = DAILY_PRODUCT_CEILING.baseC;
  let day = dayStartedAt(now).getTime();
  /** The day and ceiling this pass last told as reached, so its refused calls tell it once. */
  let told = "";

  function tell(crossed: SpendCrossing): void {
    const ceilingCents = alertThresholdsCents(ceiling).ceiling;
    if (crossed === "ceiling") {
      if (told === `${day} ${ceilingCents}`) return;
      told = `${day} ${ceilingCents}`;
    }
    publishSpendAlert({ crossed, spentCents: spent, ceilingCents });
  }

  async function refresh(at: Date): Promise<void> {
    const [read, ceilingCents] = await Promise.all([readDaySpendCents(at), readDayCeilingCents(at)]);
    ceiling = ceilingCents;
    readable = read !== null;
    if (read === null) return;
    // Within one day the total only grows. A read that began before this
    // pass's last ledgered call and answered after it must not take that
    // call back out — the crossing it made would be made, and told, twice.
    const readDay = dayStartedAt(at).getTime();
    spent = readDay === day ? Math.max(spent, read) : read;
    day = readDay;
  }

  await refresh(now);

  return {
    spentCents: () => spent,
    ceilingCents: () => ceiling,
    refresh,
    ceilingReached(pendingCents = 0): boolean {
      if (!readable) return true;
      const reached = ceilingReached(spent + pendingCents, ceiling);
      if (reached) tell("ceiling");
      return reached;
    },
    add(cents: number): void {
      // No alert off a figure nobody has.
      if (!readable) return;
      const before = spent;
      spent += cents;
      const crossed = crossingOf(before, spent, ceiling);
      if (crossed !== null) tell(crossed);
    },
  };
}

/** What free work (calls on a scan with no site) has spent since midnight UTC, in cents; `null` where unreadable. */
export async function readFreeDaySpendCents(now: Date): Promise<number | null> {
  try {
    const { data, error } = await dbAdmin().rpc("fetches_free_spend_since", { p_since: dayStartedAt(now).toISOString() });
    if (error) {
      logUnreadable(error.message, "read-failed", now);
      return null;
    }
    const spent = Number(data);
    return Number.isFinite(spent) ? spent : null;
  } catch (error) {
    logUnreadable(String(error), "threw", now);
    return null;
  }
}

// ── The per-site ceiling ───────────────────────────────────────────────

/** Whether a site's day, standing at `spentCents`, has reached its own
 *  cap. `>=`, like the product's: a figure spent up to, never through. */
export function siteCeilingReached(spentCents: number): boolean {
  return spentCents >= CAPS.DAILY_SITE_C;
}

/** The site crossing, by the same at-most-once rule the product's uses: it
 *  belongs to the one call whose own spend carried this site's total over
 *  its cap, so nothing has to remember that an alert was sent. There is no
 *  warn line for a site — one figure, one crossing. */
export function siteCrossingOf(beforeCents: number, afterCents: number): SpendCrossing | null {
  return beforeCents < CAPS.DAILY_SITE_C && afterCents >= CAPS.DAILY_SITE_C ? "ceiling" : null;
}

/**
 * What one site has spent since midnight UTC, in cents.
 *
 * `null` means the ledger could not be read — not zero, and the caller
 * decides the same thing every caller of `readDaySpendCents` decides:
 * nothing is spent on a number nobody has.
 */
export async function readSiteDaySpendCents(siteId: string, now: Date): Promise<number | null> {
  try {
    const { data, error } = await dbAdmin().rpc("fetches_site_spend_since", {
      p_site_id: siteId,
      p_since: dayStartedAt(now).toISOString(),
    });
    if (error) {
      logSiteUnreadable(siteId, error.message, "read-failed", now);
      return null;
    }
    const spent = Number(data);
    if (!Number.isFinite(spent)) {
      logSiteUnreadable(siteId, `fetches_site_spend_since returned ${String(data)}`, "not-a-number", now);
      return null;
    }
    return spent;
  } catch (error) {
    logSiteUnreadable(siteId, String(error), "threw", now);
    return null;
  }
}

function logSiteUnreadable(siteId: string, reason: string, cause: LedgerUnreadable["cause"], at: Date): void {
  console.warn(JSON.stringify({ event: "site_spend_unreadable", siteId, reason }));
  publishLedgerUnreadable({ ledger: "site", cause, at });
}

/** One site's day, as one pass sees it. The shape of `DayLedger`, minus
 *  the warn line a site does not have, and plus `siteId` so the refusal
 *  and the alert can both name whose cap was reached. */
export interface SiteDayLedger {
  readonly siteId: string;
  spentCents(): number;
  refresh(at: Date): Promise<void>;
  /** Whether this site's cap is reached, counting `pendingCents` the pass
   *  has reserved and not yet ledgered. Always true where the site's total
   *  could not be read on its last read. */
  capReached(pendingCents?: number): boolean;
  add(cents: number): void;
}

export async function openSiteDayLedger(siteId: string, now: Date): Promise<SiteDayLedger> {
  let readable = false;
  let spent = 0;
  let day = dayStartedAt(now).getTime();

  async function refresh(at: Date): Promise<void> {
    const read = await readSiteDaySpendCents(siteId, at);
    readable = read !== null;
    if (read === null) return;
    // Within one day a site's total only grows — the same reason the
    // product's read takes the larger of the two figures.
    const readDay = dayStartedAt(at).getTime();
    spent = readDay === day ? Math.max(spent, read) : read;
    day = readDay;
  }

  await refresh(now);

  return {
    siteId,
    spentCents: () => spent,
    refresh,
    capReached: (pendingCents = 0) => !readable || siteCeilingReached(spent + pendingCents),
    add(cents: number): void {
      if (!readable) return;
      const before = spent;
      spent += cents;
      if (siteCrossingOf(before, spent) === null) return;
      publishSpendAlert({
        crossed: "ceiling",
        spentCents: spent,
        ceilingCents: CAPS.DAILY_SITE_C,
        subject: { kind: "site", siteId },
      });
    },
  };
}

/**
 * The owner's telling that a free-path bound has been reached.
 *
 * The bounds are counts of scans, not sums of money, so what the alert
 * carries is what those counts hold back: `scans x CAPS.FREE_C`, the most
 * the admitted scans could have cost and the most the refused ones would
 * have. It is published by the one claim that filled the bound — the same
 * at-most-once rule the two spend crossings use — so a source that goes on
 * asking is refused in silence rather than mailing the owner per request.
 */
export function publishFreeScanBoundReached(bound: FreeScanBound, scans: number): void {
  const cents = scans * CAPS.FREE_C;
  publishSpendAlert({
    crossed: "ceiling",
    spentCents: cents,
    ceilingCents: cents,
    subject: { kind: "free-scan", bound },
  });
}
