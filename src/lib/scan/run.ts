// BUILD §4.1, §6.2, §6.3, §6.5: the one scan pipeline, tier a parameter. Six stages in `STAGES` order under the tier's cap,
// ending in one stored report or a failure that leaves the previous report untouched.
// It never branches on tier: `TierParameters` changes what it does, never which stages or formulas run. Cold start branches nothing:
// a domain the keyword database does not hold still completes its report.
// This file orders calls only: no arithmetic on a measured value, no parsing, no presentation, UI or app import.
// A ceiling gives back what was measured: sections start `unmeasured / not_attempted` and fill as stages complete, never a 0 nobody measured.
// Degradation never throws: a callee that raises becomes `undeterminable` at its stage. A pass `failed` only where it produced no report.
import { captureInBackground } from "@/lib/analytics";
import { CAPS } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import type { Locale } from "@/lib/locale/locales";
import { readStoredLocale } from "@/lib/locale/site";
import { withScanBounds, withStoredPassSpend } from "./ceilings";
import { parseDomain } from "./domain";
import { oneScan, readScanReport, type StoppedReason, type StoredReport, type Tier } from "./report";
import { emitEnding, type StageName } from "./stages";
import { storeCurrentReport, type ScanStatus } from "./store";
import { passParameters, type PassTier } from "./pass/tier";
import { freshSections } from "./pass/sections";
import { adoptClaimedRow, claimPassRow } from "./pass/row";
import { runStages } from "./pass/sequence";
import { composeReport, score } from "./pass/compose";
import { proofStore, provenForPass } from "@/lib/market/footprint";
import { DAY_MS } from "./weekly/week";
import { isTestCustomer } from "@/lib/test-customer/mark";
export { claimOnboardingPass } from "./pass/row";

// ── runScan ─────────────────────────────────────────────────────────────

export interface RunScanArgs {
  domain: string;
  siteId?: string;
  tier: PassTier;
  /** A site's first weekly pass (`passParameters` names its differences): setup's, and each *Measure again*. */
  first?: boolean;
  /** The row this pass writes to, where the caller claimed one: the weekly `(site_id, week_start)` row is the once-a-week guarantee,
   *  so the report goes into it rather than a second row. Absent, the pass generates its own id. */
  scanId?: string;
  /** The category the founder confirmed (`sites.category`): the market's seed ahead of the inferred one, its words joining
   *  the relevance guard's support set. Absent, the pass seeds from the profile. */
  category?: string;
  /** The site's stored country and language from setup: every vendor read is made in it. Absent, the pass reads it from the address and home page. */
  locale?: Locale;
  /** The founder's *Measure again now* also asks the tracked buyer prompts, so no founder waits for Monday to see a mention rate. */
  asksTrackedPrompts?: boolean;
  /** "Missing values omit the row, never repeat last week": the start of this pass's period (a weekly pass's site-local Monday).
   *  The site's documents, ranked rows and SERPs are served from cache only where read since, so every factor carries this pass's date. */
  measuredSince?: Date;
  /** Called as each stage is entered: `stages.ts`'s bus is in-process only, so a reader in another process (the onboarding progress screen)
   *  needs this durable write. Awaited, so stages are never reported out of order; a throw would stop the pass, so the caller swallows its own failures. */
  onStage?: (stage: StageName) => void | Promise<void>;
  /** The report of a pass the vendor refused for credit is stored `failed`, in the one write, so no reader ever sees it measured. */
  failsWhenFundsRefused?: true;
}

export async function runScan(a: RunScanArgs): Promise<{ scanId: string; status: ScanStatus; fundsRefused?: true }> {
  const parameters = passParameters(a.tier, a.first === true);
  // A first pass keeps the stored `deep` label on its row, report and reads, so new rows and stored ones read alike.
  const tier: Tier = a.first === true ? "deep" : a.tier;
  const startedAt = new Date();

  const parsed = parseDomain(a.domain);
  if (!parsed.ok) {
    logPass({ scanId: "", tier, stoppedReason: "failed", status: "failed", because: parsed.problem });
    return { scanId: "", status: "failed" };
  }
  const domain = parsed.domain;

  // 1. The row this pass writes to.
  let scanId: string;
  let priorCents = 0;
  if (parameters.adoptsClaim) {
    const claimed = await adoptClaimedRow({
      tier,
      ...(a.scanId === undefined ? {} : { scanId: a.scanId }),
      ...(a.siteId === undefined ? {} : { siteId: a.siteId }),
    });
    if (claimed === null) {
      logPass({ scanId: "", tier, stoppedReason: "failed", status: "failed", because: "no_claimed_slot" });
      return { scanId: "", status: "failed" };
    }
    scanId = claimed.id;
    const carried = Number(claimed.costCents ?? 0);
    priorCents = Number.isFinite(carried) ? carried : 0;
  } else if (a.scanId !== undefined) {
    scanId = a.scanId;
    // A weekly row taken back after a failure keeps the week's one budget; a fresh row reads 0.
    priorCents = await readSpentCents(scanId);
  } else {
    scanId = crypto.randomUUID();
    const { claimed } = await claimPassRow({
      scanId,
      domain,
      tier,
      ...(a.siteId === undefined ? {} : { siteId: a.siteId }),
    });
    if (!claimed) throw new Error(`runScan: the scan row ${scanId} already exists`);
  }

  // The test customer is measured by nobody: its scan is one our own site already has.
  if (isTestCustomer(domain)) return (await import("@/lib/test-customer/stored")).storedScan({ scanId, domain, tier, ...(a.siteId === undefined ? {} : { siteId: a.siteId }), ...(a.onStage === undefined ? {} : { onStage: a.onStage }) });

  // One of the product events, as the pass begins: not awaited, since no analytics vendor gets a second of the pass. The subject is hashed in the seam.
  captureInBackground("scan_started", { subject: domain, tier });

  // 2. The pass. `sections` lives out here so a ceiling that discards the body's return still gives back what was measured; `spend` holds the context.
  // A paying site is measured in its stored country and language; one with none is read in stage one and stored there.
  const storedLocale =
    a.locale ?? (a.siteId === undefined ? null : await readStoredLocale(a.siteId).catch(() => null));

  const sections = freshSections(startedAt);
  const spend = { cents: 0, degraded: false, fundsRefused: false };
  const { ending } = await withScanBounds(
    {
      scanId,
      startedAt,
      cap: parameters.cap,
      ceilingS: parameters.ceilingS,
      priorCents,
      holdBackCents: parameters.pricingReserveC + parameters.afterC,
    },
    async (bounds, cost) => {
      try {
        await runStages({
          scanId,
          bounds,
          cost,
          domain,
          tier,
          parameters,
          sections,
          startedAt,
          ...(a.siteId === undefined ? {} : { siteId: a.siteId }),
          ...(a.onStage === undefined ? {} : { onStage: a.onStage }),
          ...(a.category === undefined ? {} : { category: a.category }),
          ...(storedLocale === null ? {} : { locale: storedLocale }),
          ...(a.asksTrackedPrompts === true ? { asksTrackedPrompts: true } : {}),
          ...(a.measuredSince === undefined
            ? {}
            : { sinceDays: Math.max(0, (startedAt.getTime() - a.measuredSince.getTime()) / DAY_MS) }),
        });
      } finally {
        spend.cents = cost.spentCents();
        spend.degraded = cost.degraded();
        spend.fundsRefused = cost.fundsRefused?.() === true;
      }
    }
  );
  // 3. Assemble from whatever the stages reached, and store.
  const stoppedReason: StoppedReason = ending.stoppedReason;
  // From here the report is being composed, so a stage still in flight writes nothing more; set after the bounds settle so late answers are in.
  // The card and the score's AI input are one read: a SERP read that nothing scored is counted here, since scoring buys nothing.
  if (sections.aiAnswers === null && sections.serps.some((serp) => serp.kind !== "unmeasured")) {
    score({ domain, sections, parameters });
  }
  sections.sealed = true;
  const measuredUnder = sections.concludedCategory ?? a.category;
  const composed = composeReport({
    scanId,
    domain,
    tier,
    ...(measuredUnder === undefined ? {} : { category: measuredUnder }),
    stoppedReason,
    sections,
    startedAt,
  });
  // Stored once per pass, before the card that is sized by it.
  const proven = await provenForPass(await proofStore(), { ...(a.siteId === undefined ? {} : { siteId: a.siteId }), report: composed.report, market: sections.market }).catch(() => undefined);
  if (proven !== undefined) composed.report.proven = proven;
  // The ending is published after the row is stored, never before: it makes the browser resolve the address again, and before the store
  // that races the write. The `finally` ends the stream even when the store raises, and then says there is no report.
  // Kept with the pass so its late reads can tell a pass a cap held back from one whose reads were only still out.
  composed.report.capRefused = spend.degraded;
  let stored: { scanId: string; status: ScanStatus } | undefined;
  try {
    stored = await storeCurrentReport({
      report: composed.report,
      ...(a.siteId === undefined ? {} : { siteId: a.siteId }),
      drivers: composed.drivers,
      degraded: spend.degraded || composed.sectionMissing,
      ...(a.failsWhenFundsRefused === true && spend.fundsRefused ? { failed: true } : {}),
      costCents: spend.cents,
    });
  } finally {
    await emitEnding(scanId, stored === undefined || stored.status === "failed" ? { kind: "no_report", stoppedReason: "failed" } : ending);
  }

  logPass({
    scanId,
    tier,
    stoppedReason,
    status: stored.status,
    // How much of the battery this pass measured, so "ten of twelve" is a fact in the log.
    serpsMeasured: composed.report.serps.filter((serp) => serp.kind !== "unmeasured").length,
    serpsAsked: composed.report.serps.length,
    // A pass whose market was never read did not simply end: `marketUnread` names the step it stopped at, by its `ScanInput`.
    because:
      ending.stoppedReason === "site_unreadable"
        ? (ending.refusal ?? "stage_undeterminable")
        : composed.marketTooSmall
          ? "market_too_small"
          : composed.marketUnread !== null
            ? `${composed.marketUnread}_unmeasured`
            : "pass_ended",
  });

  // 4. A pass that found too little market tells the owner at once where its parameters say `immediate`; `digest` waits for Monday.
  // Imported at the call; `reportIncident` never throws.
  if (composed.marketTooSmall && a.siteId !== undefined && parameters.marketTooSmallAlert === "immediate") {
    const { reportIncident } = await import("@/lib/mail/ops");
    await reportIncident({ occasion: "market-too-small", scanId, tier });
  }
  // A pass the vendor refused for credit measured nothing it can stand on; its caller decides what that leaves.
  return { ...stored, ...(spend.fundsRefused ? { fundsRefused: true as const } : {}) };
}

/** A pass whose supply step threw: an error line the runtime errors show, and one ops event the daily check reads. Never throws. */
export async function reportSupplyFailed(a: { scanId: string; siteId?: string }, error: unknown): Promise<void> {
  console.error(JSON.stringify({ event: "after_report_failed", scanId: a.scanId, because: error instanceof Error ? error.message : String(error) }));
  const { failureCode, recordOpsEvent } = await import("@/lib/ops/events");
  await recordOpsEvent("after_report_failed", a.scanId, failureCode(error), a.siteId ?? null);
}

/** The work a paid pass does with its stored report, on its own money: a context under the tier's cap opening on the row's `cost_cents`.
 *  The onboarding pass calls it as its own step and reads the report back; a row with none opens nothing. */
export async function spendOnStoredReport(
  a: { scanId: string; tier: PassTier; first?: boolean; /** Leaves the topics' reserve, for work that runs before them. */ beforeSupply?: true },
  body: (a: { report: StoredReport; cost: CostContext }) => Promise<void>
): Promise<void> {
  const report = await readScanReport(a.scanId);
  // What the test customer's scan would lead to came with it.
  if (report === null || isTestCustomer(report.domain)) return;
  const { cap, afterC, pricingReserveC } = passParameters(a.tier, a.first === true);
  await withStoredPassSpend({ scanId: a.scanId, cap, holdBackCents: afterC + (a.beforeSupply === true ? pricingReserveC : 0) }, (cost) =>
    body({ report, cost })
  );
}

/** What one scan row has spent: an unreadable total is not a zero. */
async function readSpentCents(scanId: string): Promise<number> {
  const row = await oneScan<{ cost_cents: number | string | null }>("cost_cents", "id", scanId);
  const spent = Number(row?.cost_cents);
  return Number.isFinite(spent) ? spent : CAPS.FREE_C;
}

function logPass(fields: {
  scanId: string;
  tier: Tier;
  stoppedReason: StoppedReason;
  status: ScanStatus;
  /** How much of the battery this pass measured; absent where it ended before the twelve were asked. */
  serpsMeasured?: number;
  serpsAsked?: number;
  because: string;
}): void {
  console.log(JSON.stringify({ event: "scan_pass", ...fields }));
}
