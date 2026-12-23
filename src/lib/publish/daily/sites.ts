// BUILD §11, §9 — `draft/generate`'s site list (BP-014). The hour is not decided here: ADR-060's `isDraftDue` in
// `src/jobs/site-clock.ts` gates every row this returns, so one clock rule has one home. A candidate has:
//   1. a zone, since inventing UTC would publish at the wrong time of day;
//   2. `publishing_enabled`, since a page for a customer who pressed stop is spend they did not want; held pages stay put;
//   3. a live destination row, whatever its health (SPEC §5): the page waits in review, and `destination_working` decides at publish;
//   4. active access, from the gate the weekly tick asks (ADR-050, one rule, one reader); grace is `hasActiveAccess()`'s alone.
// Two statements per tick whatever the number of sites, and the gate asked once, for the survivors.
// The gate fails closed: a site whose access cannot be read is not selected, and the next tick asks again.
import { publishDb } from "../db";
import { toPublishingSettings } from "../settings/settings";

/** One candidate, with the zone, publish time and veto window its due hour is decided from. */
export interface DailySite {
  readonly siteId: string;
  readonly timeZone: string;
  /** `HH:mm`, read in `timeZone`. */
  readonly publishTime: string;
  /** The governing window: never below a day. */
  readonly vetoHours: number;
}

export interface DailySelection {
  readonly sites: readonly DailySite[];
}

interface SiteRow {
  id: string;
  timezone: string | null;
  veto_hours?: number | null;
  publish_time?: string | null;
}

interface DestinationSiteRow {
  site_id: string;
}

export async function sitesForDailyTick(): Promise<DailySelection> {
  const allSites = await publishDb()
    .from<SiteRow>("sites")
    .select("id, timezone, veto_hours, publish_time")
    .eq("publishing_enabled", true)
    .not("timezone", "is", null);
  if (allSites.error !== null) {
    throw new Error(`publish/daily: could not read the sites: ${allSites.error.message}`);
  }

  const withAZone = (allSites.data ?? []).filter(
    (row): row is SiteRow & { timezone: string } => typeof row.timezone === "string" && row.timezone.length > 0
  );
  if (withAZone.length === 0) {
    logSelection({ sites: 0, withDestination: 0, paying: 0 });
    return { sites: [] };
  }

  const destinations = await publishDb()
    .from<DestinationSiteRow>("destinations")
    .select("site_id")
    .in(
      "site_id",
      withAZone.map((row) => row.id)
    )
    .is("deleted_at", null);
  if (destinations.error !== null) {
    throw new Error(`publish/daily: could not read the destinations: ${destinations.error.message}`);
  }

  // Somewhere for the page to go; health is not read, since a waiting destination still gets pages to review.
  const hasDestination = new Set((destinations.data ?? []).map((row) => row.site_id));
  const candidates = withAZone
    .filter((row) => hasDestination.has(row.id))
    .map((row): DailySite => {
      const { publishTime, vetoHours } = toPublishingSettings({
        timezone: row.timezone,
        veto_hours: row.veto_hours ?? null,
        publish_time: row.publish_time ?? null,
      });
      return { siteId: row.id, timeZone: row.timezone, publishTime, vetoHours };
    });
  if (candidates.length === 0) {
    logSelection({ sites: withAZone.length, withDestination: 0, paying: 0 });
    return { sites: [] };
  }

  // ADR-050's one reader, imported at the call: billing's store parses the environment when it loads.
  const { sitesWithActiveAccess } = await import("@/lib/account/billing");
  const paying = await sitesWithActiveAccess(candidates.map((site) => site.siteId));

  const paid = candidates.filter((site) => paying.has(site.siteId));
  logSelection({
    sites: withAZone.length,
    withDestination: candidates.length,
    paying: paid.length,
  });
  return { sites: paid };
}

/** One line per tick, counts only. */
function logSelection(fields: { sites: number; withDestination: number; paying: number }): void {
  console.log(JSON.stringify({ event: "daily_site_selection", ...fields }));
}
