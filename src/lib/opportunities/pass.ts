// What a paid pass does with what it measured: one derivation for both tiers, under the pass's own cap.
// The two winnability inputs are projected from the report here, so `derive/` never knows where a report comes from.
import { SUPPLY_SHORT_BELOW } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { siteLocale } from "@/lib/locale/site";
import { recordOpsEvent } from "@/lib/ops/events";
import { FREE_SCAN_POLICY_VERSION } from "@/lib/scan/ceilings";
import { storedRivalRows } from "@/lib/vendors/dataforseo/labs";
import type { StoredReport } from "@/lib/scan/report";
import { assessFixPages } from "./fix-page";
import { deriveOpportunities, type DeriveInput } from "./derive";
import { afterReadiness, shortfallOf } from "./derive/ledger";
import { assessReadiness } from "./readiness";
import { readOpportunity } from "./row";
import { opportunityStore } from "./store";
import { rankedCountsFromSizes, type RankedCounts } from "./winnability/counts";

/** Which pass is asking; a free scan has no site to hold supply for. */
export type PassTier = "deep" | "weekly";

export type PassOutcome = { tier: PassTier; added: number };

/** Rival sizing as winnability reads it; unsized is an empty lookup, so every domain reads `undeterminable`, never 0. */
export const rankedCountsOf = (report: StoredReport): RankedCounts => rankedCountsFromSizes(report.rivalSizes.kind === "unmeasured" ? [] : report.rivalSizes.value, report.verdict.measuredAt);

/** SPEC §6 *Where topics come from*: each competitor's ranked rows its sizing cached, 0¢; a miss reads as nothing read. */
export const cachedRivalRows = (siteId: string) => async (domains: readonly string[]): Promise<NonNullable<DeriveInput["rivalRows"]>> => {
  const locale = await siteLocale(siteId);
  const read = await Promise.all([...new Set(domains)].map(async (domain) => [domain, await storedRivalRows({ domain, locale, policyVersion: FREE_SCAN_POLICY_VERSION })] as const));
  return new Map(read.flatMap(([domain, rows]) => (rows === null ? [] : [[domain, rows] as const])));
};

/** The questions shown beside the free page the site was bought from; none where its buyer may never have read it. Unread, the pass plans without them. */
async function shownBeside(siteId: string): Promise<readonly string[]> {
  try {
    const bought = await (await import("@/lib/free-page/live")).boughtPage(siteId);
    if (bought === null || bought.unseen) return [];
    const { page } = bought;
    return [...page.nextQuestions, ...(page.laterQuestions ?? []).map((later) => later.question)];
  } catch (error) {
    console.warn(JSON.stringify({ event: "free_page_questions_unread", siteId, detail: String(error) }));
    return [];
  }
}

/** Derives and persists one pass's opportunities: a shorter week where supply runs out, never a padded one. */
export async function deriveForPass(
  c: CostContext,
  a: {
    tier: PassTier;
    siteId: string;
    report: StoredReport;
    /** Read by the weekly arm alone: the deep pass runs on a payment that has just cleared. */
    hasActiveAccess: boolean;
    /** The competitors' cached ranked rows (`cachedRivalRows`); absent, none are read. */
    rivalRows?: ReturnType<typeof cachedRivalRows>;
  }
): Promise<PassOutcome> {
  const store = opportunityStore();
  const [hostedHost, inventory] = await Promise.all([store.hostedHostFor(a.siteId), store.inventoryFor(a.report.domain)]);

  // Before the derivation, so the net-new rule reads this pass's index of the site and not last week's. Never throws.
  await store.refreshKnownContent({ siteId: a.siteId, inventory });

  // A market that cannot be read leaves only the searches the report read, never a pass that derives nothing.
  const { market, competitors } = await store.marketFor(a.siteId).catch(() => ({ market: null, competitors: [] as readonly string[] }));
  const { report } = a, searchRivals = report.rivals.kind === "measured" ? report.rivals.value.map((rival) => rival.domain) : [];
  const rivalRows = await a.rivalRows?.([...(market?.rivals.map((rival) => rival.domain) ?? []), ...competitors, ...searchRivals]).catch(() => undefined);

  // Fixes this scan shows cleared retire first, so a fixed page is not re-derived beside its closed row.
  await assessFixPages(a.siteId, { report: a.report });
  if (a.tier === "weekly" && !a.hasActiveAccess) return { tier: a.tier, added: 0 };

  // One derivation over fixed measurements; a pass with no money left spends none.
  const derived = c.capHit() ? null : await deriveOpportunities(c, { siteId: a.siteId, scanId: report.scanId, report, ownRanked: report.ownRanked, rankedCounts: rankedCountsOf(report), hostedHost, inventory, market, competitors, ...(a.tier === "weekly" ? {} : { shown: await shownBeside(a.siteId) }), ...(rivalRows === undefined ? {} : { rivalRows }) });
  // A deep pass changed what the site holds, so its next evening commits the week again.
  if (a.tier === "deep") await store.commitPlan(a.siteId, []);
  const added = derived?.created.length ?? 0;
  // Supply is what can fill a day once judged: readiness holds what never will before it is counted.
  if (derived !== null) await assessReadiness(a.siteId, { at: report.verdict.measuredAt });
  const rows = derived === null ? [] : (await store.openRankable(a.siteId)).map(readOpportunity), supply = derived === null ? null : afterReadiness(derived.supply, rows);
  // `spentCents` tells a spent reserve (at the cap) from a day or site ceiling (below it), which `capHit()` lumps.
  const derivation = supply === null ? { derived: "not_run" as const, because: "spend_ceiling" as const, spentCents: c.spentCents() } : { derived: added, ...supply };
  // Rows, not log lines: the runtime log drops a long request's tail, and the daily check tells a thin pass from a dry source.
  await recordOpsEvent("supply_pass", { tier: a.tier, added, ...derivation }, a.report.scanId, a.siteId);
  if (supply !== null && supply.have < SUPPLY_SHORT_BELOW) await recordOpsEvent("supply_short", shortfallOf(supply.sources, rows), String(SUPPLY_SHORT_BELOW - supply.have), a.siteId);
  return { tier: a.tier, added };
}
