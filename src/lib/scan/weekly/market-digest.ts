// The week's section of the owner's daily digest. A site's first (deep) pass that found too little market is told on its own; weekly passes
// fold into one section, in the first digest after that Monday has ended in every zone (UTC−12 leaves it at Tuesday 12:00 UTC). Only that one
// week is ever due: a week the digest missed is not told late.
// Once: `scans.market_digest_at` is stamped on every weekly row read, only when the digest was accepted; a refusal stamps nothing and the
// next digest retries. `running` and `failed` rows are not read; one that later finishes too small is told in a later digest.
// The same section carries, each left out where its read fails and never holding the digest back: each paying site's daily-promise line
// (`./promise-week`), each measured week whose Monday mail did not go out, its visits and clicks (`./visits-week`) and its untold empty days; the week's cost (`./cost-week`); the passes a health check failed on;
// live hosted pages that fell in Google, and those not in it `UNCRAWLED_AFTER_D` days after going live; and each site's market changes and how many pages used.
import { UNCRAWLED_AFTER_D } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { isTestCustomer, MARK_LIKE } from "@/lib/test-customer/mark";
import { marketTooSmall, stoppedOnCeiling } from "../market-floor";
import { readStoredReport } from "../report";
import type { MarketWeek } from "@/lib/mail/templates/ops";
import type { WeekSection } from "@/lib/mail/ops/incident";
import type { UnhealthyPass } from "../health-record";
import type { CostWeek } from "./cost-week";
import type { PromiseWeek } from "./promise-week";
import type { VisitsWeek } from "./visits-week";
import { addDays, DAY_MS, localDay, mondayOf } from "./week";

interface DigestRow {
  id: string;
  report: unknown;
  site_id: string | null;
  digest_sent_at: string | null;
}

/** Each paying site's promise line (`./promise-week`), or `null` where none pays or it could not be read. */
async function promiseOf(weekStart: string): Promise<PromiseWeek | null> {
  try {
    const { readPromiseWeek } = await import("./promise-week");
    return await readPromiseWeek(addDays(weekStart, -7), weekStart);
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_promise_unread", error: error instanceof Error ? error.name : "unknown" }));
    return null;
  }
}

/** Each paying hosted site's visits and clicks (`./visits-week`), or `null` where none is hosted or they could not be read. */
async function visitsOf(weekStart: string): Promise<VisitsWeek | null> {
  try {
    const { readVisitsWeek } = await import("./visits-week");
    return await readVisitsWeek(addDays(weekStart, -7));
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_visits_unread", error: error instanceof Error ? error.name : "unknown" }));
    return null;
  }
}

type UntoldWeek = NonNullable<MarketWeek["untold"]>;

/** The week before `weekStart`'s days with no page that no alert was sent for, or `null` where there is none or they
 *  could not be read. */
async function untoldBefore(weekStart: string): Promise<UntoldWeek | null> {
  try {
    const { untoldMisses } = await import("@/lib/publish/daily");
    const days = await untoldMisses({ from: addDays(weekStart, -7), to: addDays(weekStart, -1) });
    if (days.length === 0) return null;
    const sites = await dbAdmin()
      .from("sites")
      .select("id, domain")
      .in("id", [...new Set(days.map((day) => day.siteId))]);
    if (sites.error) throw new Error(sites.error.message);
    const domains = new Map((sites.data ?? []).map((site) => [site.id, site.domain]));
    const told = days
      .filter((day) => !isTestCustomer(domains.get(day.siteId)))
      .map((day) => ({ domain: domains.get(day.siteId) ?? "unknown", date: day.publishDate, reason: day.reason }))
      .sort((a, b) => a.domain.localeCompare(b.domain) || a.date.localeCompare(b.date));
    return told.length === 0 ? null : told;
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_untold_unread", error: error instanceof Error ? error.name : "unknown" }));
    return null;
  }
}

type ChangesWeek = NonNullable<MarketWeek["changes"]>;

/** Each site's market changes the week before `weekStart` recorded, and how many of them that week's drafts use; `null`
 *  where no site recorded a week or they could not be read. */
async function changesBefore(weekStart: string): Promise<ChangesWeek | null> {
  try {
    const from = addDays(weekStart, -7);
    const { readMarketChanges } = await import("./store");
    const recorded = await readMarketChanges({ from, to: from });
    if (recorded.length === 0) return null;
    const [sites, drafts] = await Promise.all([
      everyRow(() => dbAdmin().from("sites").select("id, domain").order("id")),
      everyRow(() => dbAdmin().from("drafts").select("id, site_id, facts:meta->marketFacts").gte("created_at", `${from}T00:00:00Z`).lt("created_at", `${weekStart}T00:00:00Z`).order("id")),
    ]);
    if (sites.error || drafts.error) throw new Error((sites.error ?? drafts.error)!.message);
    const domains = new Map((sites.data ?? []).map((site) => [site.id, site.domain]));
    const weeks = recorded.filter((week) => !isTestCustomer(domains.get(week.siteId)));
    if (weeks.length === 0) return null;
    const urlsOf = (facts: unknown): unknown[] => (Array.isArray(facts) ? facts.map((fact) => (fact as { url?: unknown } | null)?.url) : []);
    return {
      weekStart: from,
      sites: weeks
        .map((week) => {
          const cited = new Set((drafts.data ?? []).filter((draft) => draft.site_id === week.siteId).flatMap((draft) => urlsOf(draft.facts)));
          const changes = week.changes as { claims?: { url?: unknown }[] }[];
          return { domain: domains.get(week.siteId) ?? "unknown", recorded: changes.length, used: changes.filter((change) => (change.claims ?? []).some((claim) => cited.has(claim.url))).length };
        })
        .sort((a, b) => a.domain.localeCompare(b.domain)),
    };
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_changes_unread", error: error instanceof Error ? error.name : "unknown" }));
    return null;
  }
}

/** What the week before `weekStart` cost, or `null` where it held nothing or
 *  could not be read. */
async function costBefore(weekStart: string): Promise<CostWeek | null> {
  try {
    const { readCostWeek } = await import("./cost-week");
    return await readCostWeek(addDays(weekStart, -7));
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_costs_unread", error: error instanceof Error ? error.name : "unknown" }));
    return null;
  }
}

/** The passes a health check failed on since the digest before this one fell due, or `null` where none or unreadable. */
async function unhealthyBefore(weekStart: string): Promise<UnhealthyPass[] | null> {
  try {
    const due = Date.parse(`${weekStart}T00:00:00.000Z`) + MONDAY_ENDS_EVERYWHERE_MS;
    const { unhealthyPassesBetween } = await import("../health-record");
    const passes = await unhealthyPassesBetween({ from: new Date(due - 7 * DAY_MS).toISOString(), to: new Date(due).toISOString() });
    return passes.length === 0 ? null : passes;
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_health_unread", error: error instanceof Error ? error.name : "unknown" }));
    return null;
  }
}

type UnmailedWeek = NonNullable<MarketWeek["unmailed"]>;

/** The week's measured passes whose Monday mail has not gone out, or `null` where there are none or they could not be read. */
async function unmailedOf(weekStart: string, rows: readonly DigestRow[]): Promise<UnmailedWeek | null> {
  try {
    const { unmailedWeeks } = await import("@/lib/mail/weekly/owed");
    const sites = await unmailedWeeks(weekStart, rows);
    return sites.length === 0 ? null : sites;
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_unmailed_unread", error: error instanceof Error ? error.name : "unknown" }));
    return null;
  }
}

type GoogleWeek = Pick<MarketWeek, "fell" | "uncrawled">;

/** Each site's live hosted pages that fell in Google, and those still not in it `UNCRAWLED_AFTER_D` days after the page first
 *  went live, whichever version stands. A part with no page is absent, and so are both where they could not be read. */
async function googleAt(now: Date): Promise<GoogleWeek> {
  try {
    const [{ addressOf, googleRead, keptOut, readingOf, uncrawled }, { fell }] = await Promise.all([import("@/lib/measure/page-reading"), import("@/lib/opportunities/verdicts/verdict")]);
    const [stored, sites] = await Promise.all([
      everyRow(() => dbAdmin().from("publications").select("id, site_id, live_url, published_at, unpublished_at, search_reading").eq("destination", "hosted").not("published_at", "is", null).order("published_at").order("id")),
      everyRow(() => dbAdmin().from("sites").select("id, domain").order("id")),
    ]);
    if (stored.error || sites.error) throw new Error((stored.error ?? sites.error)!.message);
    const domains = new Map((sites.data ?? []).map((site) => [site.id, site.domain]));
    // A link or a correction puts a new version at the address, so the oldest there dates the page.
    const first = new Map<string, string>();
    for (const row of stored.data ?? []) if (row.live_url !== null && !first.has(addressOf(row.live_url))) first.set(addressOf(row.live_url), row.published_at!);
    const pages = (stored.data ?? []).flatMap((row) => {
      const reading = readingOf(row.search_reading);
      return row.unpublished_at !== null || row.live_url === null || reading === null ? [] : [{ domain: domains.get(row.site_id) ?? "unknown", url: row.live_url, reading, published: first.get(addressOf(row.live_url))!, changed: row.published_at!.slice(0, 10) }];
    });
    const out = pages
      .filter(({ reading: { google }, published }) => Date.parse(published) <= now.getTime() - UNCRAWLED_AFTER_D * DAY_MS && (uncrawled(google) || keptOut(google) === true))
      .map(({ domain, url, reading: { google }, published }) => ({ domain, url, state: !uncrawled(google) ? ("left-out" as const) : keptOut(google) ? ("found" as const) : ("unknown" as const), published: published.slice(0, 10) }))
      .sort((a, b) => Number(b.state === "left-out") - Number(a.state === "left-out") || a.domain.localeCompare(b.domain) || a.published.localeCompare(b.published))
      .map(({ url, state, published }) => ({ url, state, published }));
    // A reading kept from an earlier week says nothing of last week.
    const shown = pages.filter(({ reading }) => Date.parse(reading.at) > now.getTime() - 7 * DAY_MS && (googleRead(reading.google)?.impressions ?? 0) > 0);
    const fallen = [...new Set(shown.map((page) => page.domain))].sort().flatMap((domain) => {
      const own = shown.filter((page) => page.domain === domain);
      const down = own.flatMap(({ url, reading, changed }) => {
        const fall = fell(reading);
        return fall === null ? [] : [{ url, ...fall, changed }];
      });
      return down.length === 0 ? [] : [{ domain, shown: own.length, pages: down.sort((a, b) => b.before - a.before) }];
    });
    return { ...(fallen.length === 0 ? {} : { fell: fallen }), ...(out.length === 0 ? {} : { uncrawled: out }) };
  } catch (error) {
    console.warn(JSON.stringify({ event: "market_digest_google_unread", error: error instanceof Error ? error.name : "unknown" }));
    return {};
  }
}

/** Monday 00:00 → Tuesday 12:00 UTC: the moment Monday has ended in UTC−12. */
const MONDAY_ENDS_EVERYWHERE_MS = 36 * 60 * 60 * 1000;

/** The latest Monday, as `YYYY-MM-DD`, that has ended in every zone. */
export function lastEndedMonday(now: Date): string {
  return mondayOf(localDay(now.getTime() - MONDAY_ENDS_EVERYWHERE_MS, "UTC"));
}

/** A `failed` row is not a measured pass, and a later retry retakes it. */
const FINISHED = ["done", "degraded"] as const;

/** One page of rows per digest, and few enough for the stamp to name them in one address: a larger week is finished by the next digests. */
const ROWS_PER_DIGEST = 400;

/**
 * Reads the due week's unread weekly passes: the ids of those that found too little market, each paying site's promise line and what
 * that week cost. `null` when no week is due; `settle` stamps every row it read, called once the digest was accepted.
 */
export async function marketWeekSection(now: Date): Promise<WeekSection> {
  const weekStart = lastEndedMonday(now);
  const { data, error } = await dbAdmin()
    .from("scans")
    .select("id, report, site_id, digest_sent_at")
    .eq("tier", "weekly")
    .eq("week_start", weekStart)
    .not("domain", "like", MARK_LIKE)
    .in("status", FINISHED)
    .is("market_digest_at", null)
    .limit(ROWS_PER_DIGEST);
  if (error) throw new Error(`marketWeekSection: could not read the week's passes: ${error.message}`);
  const rows = data ?? [];
  if (rows.length === 0) return null;

  const tooSmall: string[] = [];
  for (const row of rows) {
    if (row.report === null || row.report === undefined) continue;
    try {
      const report = readStoredReport(row.report);
      // A pass a ceiling stopped did not finish reading its market.
      if (marketTooSmall(report.questions) && !stoppedOnCeiling(report.stoppedReason)) tooSmall.push(row.id);
    } catch {
      // A report this build cannot read is not a market this digest can judge.
      console.warn(JSON.stringify({ event: "market_digest_unreadable_report", scanId: row.id }));
    }
  }

  const promise = await promiseOf(weekStart);
  const unmailed = await unmailedOf(weekStart, rows);
  const visits = await visitsOf(weekStart);
  const untold = await untoldBefore(weekStart);
  const costs = await costBefore(weekStart);
  const unhealthy = await unhealthyBefore(weekStart);
  const google = await googleAt(now);
  const changes = await changesBefore(weekStart);
  const told = tooSmall.length > 0 || promise !== null || unmailed !== null || visits !== null || untold !== null || costs !== null || unhealthy !== null || Object.keys(google).length > 0 || changes !== null;
  const week: MarketWeek = {
    weekStart,
    scanIds: tooSmall,
    ...(promise === null ? {} : { promise }),
    ...(unmailed === null ? {} : { unmailed }),
    ...(visits === null ? {} : { visits }),
    ...(untold === null ? {} : { untold }),
    ...(costs === null ? {} : { costs }),
    ...(unhealthy === null ? {} : { unhealthy }),
    ...google,
    ...(changes === null ? {} : { changes }),
  };
  const ids = rows.map((row) => row.id);
  return {
    week: told ? week : null,
    async settle() {
      const stamped = await dbAdmin()
        .from("scans")
        .update({ market_digest_at: now.toISOString() })
        .in("id", ids)
        .is("market_digest_at", null);
      if (stamped.error) throw new Error(`marketWeekSection: could not stamp the week: ${stamped.error.message}`);
      console.log(JSON.stringify({ event: "market_digest", weekStart, read: ids.length, tooSmall: tooSmall.length, promiseSites: promise?.sites.length ?? 0, unmailed: unmailed?.length ?? 0, visitsSites: visits?.sites.length ?? 0, untold: untold?.length ?? 0, costs: costs !== null, drifting: costs?.drift?.sources.length ?? 0, unhealthy: unhealthy?.length ?? 0, fell: google.fell?.length ?? 0, uncrawled: google.uncrawled?.length ?? 0, changesSites: changes?.sites.length ?? 0 }));
    },
  };
}
