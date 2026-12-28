// What a stored report keeps of a market read off a page that named nothing
// of the business: a field that names nothing is taken out of its profile,
// and a market read off a home page that held none of the site's words is
// withdrawn. Pure, read at 0¢ by the re-score (`rescore.ts`).
import { HOME_WORDLESS } from "@/lib/measure/blank-page";
import { BOT_PROTECTION, isProtectionName } from "@/lib/measure/challenge";
import { unmeasured, type Measured } from "@/lib/measure/measured";
import { isPlaceholder, withoutPlaceholders } from "@/lib/measure/placeholder";
import type { Profile } from "@/lib/market/questions/profile-types";
import { readAsProtection } from "./challenged";
import type { ReportChange, RescoreReport, RescoreScan } from "./rescore";
import type { ScanRef, SiteWrite, StoredSiteRow } from "./rescore-port";
import type { Row } from "./rescore-row";
import type { StoredReport } from "./report";
import { marketStands } from "./sections";

/** The stored profile with every field that names nothing taken out: a placeholder, or a protection page's words. `null` where no profile is stored. */
export function clearedProfileOf(r: RescoreReport): Record<string, unknown> | null {
  if (r.market.kind === "unmeasured") return null;
  const profile: unknown = r.market.value.profile;
  if (profile === null || typeof profile !== "object") return null;
  return withoutPlaceholders(profile as Profile, (text) => isPlaceholder(text) || isProtectionName(text, r.domain)) as unknown as Record<string, unknown>;
}

/** A market read off a home page that held none of the site's words (a protection's page, or one that says nothing) is withdrawn with why,
 *  and so is the page proposed from it, so the next requested scan reads the market from its listing. One read from the listing stands. `null` where nothing is withdrawn. */
export function withdrawnMarketOf(
  r: RescoreReport & Partial<Pick<StoredReport, "marketFrom" | "freePage">>,
  scan: Pick<RescoreScan, "home" | "rendered">,
  at: Date
): ReportChange[] | null {
  if (r.market.kind === "unmeasured" || r.marketFrom === "search") return null;
  const because = unreadBecause(r, scan);
  if (because === null) return null;
  const changes: ReportChange[] = [{ path: ["market"], value: unmeasured("undeterminable", at, because) }];
  if (r.freePage !== null) changes.push({ path: ["freePage"], value: null });
  return changes;
}

/**
 * Presence, unmeasured with why, where the report's market — as stored or as
 * withdrawn in this pass — was read off no words of the site's own: none is
 * counted over its searches. A home read as a protection's page keeps its own
 * rule (`unreadByProtection`). `undefined` where the market stands or was
 * left unmeasured for another reason.
 */
export function withdrawnPresenceOf(r: RescoreReport, withdrawn: readonly ReportChange[] | null, protection: boolean, at: Date): Measured<number> | undefined {
  if (protection || (r.onPage.kind === "unmeasured" && r.onPage.because === BOT_PROTECTION)) return undefined;
  const market = (withdrawn?.find((c) => c.path[0] === "market")?.value ?? r.market) as RescoreReport["market"];
  if (marketStands({ market }) || market.kind !== "unmeasured") return undefined;
  return market.because === BOT_PROTECTION || market.because === HOME_WORDLESS ? unmeasured("undeterminable", at, market.because) : undefined;
}

/** A paid site's market withdrawn, with why and the site it is. */
export interface SiteWithdrawal extends SiteWrite {
  domain: string;
  because: string;
}

/**
 * A paid site's market adopted off a home read that held none of the site's
 * words, by the rule above: its market and category are withdrawn, kept as
 * they were under `market.withdrawn`, and its next scheduled pass reads them
 * again. The founder's category, and a market read from the listing, stand.
 */
export function withdrawnSitesOf(sites: readonly StoredSiteRow[], rows: readonly Row[], o: { at: Date; by: string }): SiteWithdrawal[] {
  return sites.flatMap((site) => {
    const market = site.market;
    if (market === null || market.categoryOverridden === true || market.current == null) return [];
    const adopted = adoptingScan(site, rows.map((r) => r.scan));
    const row = rows.find((r) => r.scan === adopted);
    if (row === undefined || (row.report as Partial<Pick<StoredReport, "marketFrom">>).marketFrom === "search") return [];
    const because = unreadBecause(row.report, row.read);
    if (because === null) return [];
    const previous = { category: site.category ?? null, current: market.current, competitors: site.competitors };
    const withdrawn = { previous, because, at: o.at.toISOString(), by: o.by };
    return [{ id: site.id, domain: site.domain, because, category: null, competitors: site.competitors, was: site.competitors, market: { ...market, current: null, pending: null, withdrawn } }];
  });
}

/** The scan whose pass adopted the site's market: the one its last change of
 *  category names, else its own newest, or the domain's public one. */
export function adoptingScan<S extends ScanRef>(site: StoredSiteRow, scans: readonly S[]): S | undefined {
  const change = site.market?.lastChange as { scanId?: unknown; category?: unknown } | null | undefined;
  if (typeof change?.scanId === "string" && change.category != null) return scans.find((s) => s.id === change.scanId);
  return scans.find((s) => s.siteId === site.id && s.isCurrent) ?? scans.find((s) => s.siteId === null && s.domain === site.domain && s.isCurrent);
}

/** Why the home read the market came from held none of the site's words. */
function unreadBecause(r: RescoreReport, scan: Pick<RescoreScan, "home" | "rendered">): string | null {
  if (r.onPage.kind === "unmeasured") return r.onPage.because === BOT_PROTECTION ? BOT_PROTECTION : null;
  if (scan.home === null) return null;
  if (readAsProtection({ home: scan.home, rendered: scan.rendered })) return BOT_PROTECTION;
  return scan.home.facts.wordless === true && !readAsDrawn(scan.home, scan.rendered) ? HOME_WORDLESS : null;
}

/** Whether a rendered read since this home read drew the site, whose text the
 *  profile was then read from. */
function readAsDrawn(home: { created_at: string }, rendered: RescoreScan["rendered"]): boolean {
  const since = new Date(home.created_at).getTime();
  return rendered.some((row) => new Date(row.created_at).getTime() >= since && row.facts.drawn);
}
