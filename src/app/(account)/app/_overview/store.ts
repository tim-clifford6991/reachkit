// BUILD §4.5 — Overview's facts, for a real signed-in account.
//
// The other half of `provider.ts`: what `readOverview` assembles from when
// the account is a customer's rather than the reserved fixture account. It
// measures nothing, buys nothing and creates nothing — every value is a
// projection of rows another block already wrote, or the honest statement
// that no such row exists yet.
//
//   waitingPage   the page the shell's *Waiting for you* card names
//   lastLive      §9's live `publications`
//   supply        §7's own count — `supplyDepth`
//   connect       the hosted destination's host, while it waits or is broken
//   waiting       §9's `in_review` and `needs_attention` drafts, and SPEC §9's
//                 technical issues the customer fixes, from the standing report
import { SUPPLY_SHORT_BELOW } from "@/lib/config/constants";
import { now as clock } from "@/lib/config/now";
import { dbAdmin } from "@/lib/db";
import { readDeepReport } from "@/lib/scan/deep/report";
import { readPublications } from "@/lib/measure/publications";
import { readWeekScans, windowWeeks, type WeekReport } from "@/lib/scan/weekly";
import type { AddressWaiting, LastLive, OverviewFacts } from "./model";
import { needsYouOf } from "@/lib/publish/record/needs-you";
import type { State } from "@/lib/publish/types";
import { issuesReading, waitingIssues, type IssuesReading, type WaitingItem } from "./alerts";
import type { WaitingPageFacts } from "./waiting";
import type { WaitingPage as ShellWaitingPage } from "../_shell/model";
import { inDemo, spare } from "../_session/demo";

export interface OverviewSite {
  siteId: string;
  timeZone: string;
  /** The site's domain — where its free report, and the fix lines, live. */
  domain: string;
}

interface MinimalResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface MinimalQuery<T> extends PromiseLike<MinimalResult<T>> {
  select(columns: string): MinimalQuery<T>;
  eq(column: string, value: unknown): MinimalQuery<T>;
  in(column: string, values: readonly unknown[]): MinimalQuery<T>;
  is(column: string, value: null): MinimalQuery<T>;
  order(column: string, opts: { ascending: boolean }): MinimalQuery<T>;
  limit(count: number): MinimalQuery<T>;
}

interface MinimalClient {
  from<T>(table: string): MinimalQuery<T>;
}

function client(): MinimalClient {
  return dbAdmin() as unknown as MinimalClient;
}

/**
 * The page that went live last, and when (issue 1362) — the newest
 * publication still standing, and its draft's own title. `null` where nothing
 * has gone live or the read could not answer.
 */
async function lastLiveOf(siteId: string): Promise<LastLive | null> {
  const { data } = await readPublications(siteId);
  const newest = (data ?? [])
    .filter((row) => row.unpublished_at === null)
    .sort((x, y) => y.published_at.localeCompare(x.published_at))[0];
  if (newest === undefined) return null;
  const at = new Date(newest.published_at);
  if (Number.isNaN(at.getTime())) return null;
  const title = newest.drafts?.title;
  if (title === null || title === undefined || title.trim() === "") return null;
  return { title, at };
}

/** What the card shows of the shell's chosen page beyond its title and time: its opening, whether it updates a page
 *  the site has (the opportunity's stored family), and where readers reach it. */
async function waitingPageFacts(siteId: string, review: ShellWaitingPage): Promise<WaitingPageFacts> {
  const [{ data }, readerHost] = await Promise.all([
    client()
      .from<{ body_md: string | null; opportunities?: { family: string | null } | null }>("drafts")
      .select("body_md, opportunities(family)")
      .eq("id", review.draftId)
      .eq("site_id", siteId)
      .limit(1),
    readerHostOf(siteId),
  ]);
  const row = data?.[0];
  const family = row?.opportunities?.family;
  const { leadOf } = await import("./lead");
  return {
    ...review,
    update: family === "improve" || family === "fix",
    lead: leadOf(row?.body_md),
    readerHost,
  };
}

/** The address readers reach a page at, where the site's destination has one
 *  of its own (SPEC §5's hosted subdomain). `null` for a destination with no
 *  host to state, and never an empty string, which would read as an address. */
async function readerHostOf(siteId: string): Promise<string | null> {
  const { listDestinations } = await import("@/lib/publish/destinations");
  const destinations = await listDestinations(siteId).catch(spare([]));
  for (const destination of destinations) {
    const hostname = destination.hostname;
    if (typeof hostname === "string" && hostname.trim() !== "") return hostname;
  }
  return null;
}

/** §9's two states that wait on the customer. `needs_you` outranks
 *  `pending_veto` and `readAlerts` applies that order — this file supplies
 *  the items and chooses nothing. */
async function waitingItems(siteId: string): Promise<readonly WaitingItem[]> {
  const { data, error } = await client()
    .from<{
      id: string;
      state: string;
      title: string;
      created_at: string;
      veto_deadline: string | null;
      transitions: unknown;
      meta: unknown;
    }>("drafts")
    // `transitions` is why the page needs them, off the column §9 records every move on; `meta`, whose words it holds.
    .select("id, state, title, created_at, veto_deadline, transitions, meta")
    .eq("site_id", siteId)
    // A fact's change is told once, in the Monday mail, never as one alert a page.
    .in("state", ["in_review", "needs_attention"]).is("meta->correction", null)
    .order("created_at", { ascending: true });
  if (error !== null || data === null) return [];
  return data.map((row) => ({
    kind: row.state === "needs_attention" ? ("needs_you" as const) : ("pending_veto" as const),
    title: row.title,
    since: new Date(row.created_at),
    vetoDeadline: row.veto_deadline === null ? null : new Date(row.veto_deadline),
    // Issue 880: the page's own cause, so the alert states it and offers the act that matches.
    cause: needsYouOf({ state: row.state as State, transitions: row.transitions, meta: row.meta }),
    href: `/app/draft/${row.id}`,
  }));
}

/** The newest weekly report in the window, or the deep pass's where no weekly week has one — the report Overview's
 *  needs-you and the Technical issues view both read. The deep report is read only in that second case. */
async function standingReport(site: OverviewSite): Promise<WeekReport | null> {
  const weeks = windowWeeks(clock(), site.timeZone);
  const scans = await readWeekScans({ siteId: site.siteId, weekStarts: weeks });
  const latest = weeks.filter((week) => scans.get(week)?.report != null).at(-1);
  if (latest !== undefined) return scans.get(latest)?.report ?? null;
  return (await readDeepReport(site.siteId))?.report ?? null;
}

/**
 * Issue 1550: the checks waiting on the customer, from the same report
 * Overview's needs-you reads them from — so an item there and the view it
 * opens hold the same issues. No figures where no report is stored yet.
 */
export async function readWaitingIssues(site: OverviewSite): Promise<IssuesReading> {
  const report = await standingReport(site);
  if (report === null) return issuesReading(null, null);
  return issuesReading(report.siteIssues, report.verdict.measuredAt);
}

/** Everything §4.5 states about one real account, every read at once. */
export async function readOverviewFacts(site: OverviewSite, review: ShellWaitingPage | null): Promise<OverviewFacts> {
  const now = clock();
  const { supplyDepth, supplyState } = await import("@/lib/opportunities");
  const [depth, waiting, report, waitingPage, connect, lastLive] = await Promise.all([
    supplyDepth(site.siteId, !inDemo()),
    waitingItems(site.siteId),
    standingReport(site),
    review === null ? null : waitingPageFacts(site.siteId, review),
    // SPEC §5: the hosted address while it waits for its record, or once live and broken. No vendor call.
    addressWaiting(site.siteId),
    lastLiveOf(site.siteId),
  ]);
  // A zero is a market used up, one never measured, or one still being measured; only a read that answered may say which.
  const state = depth.unused === 0 ? await supplyState(site.siteId).catch(spare(null)) : null;

  return {
    today: now,
    waitingPage,
    lastLive,
    supply: {
      exhausted: depth.unused === 0 && state === "measured",
      unmeasured: depth.unused === 0 && state === "unmeasured",
      measuring: depth.unused === 0 && state === "measuring",
      short: depth.unused > 0 && depth.unused < SUPPLY_SHORT_BELOW,
      // Only the arrival itself knows the pass it came after fell short; an ordinary read is not that arrival.
      firstArrivalShortfall: false,
    },
    connect,
    waiting: [...waiting, ...issuesWaiting(report)],
  };
}

/**
 * SPEC §5: the hosted address while it waits for its DNS record, or once live
 * and its last check found it broken, with the one record that connects it.
 * `null` while it works, for a site with no hosted destination, for a host the
 * record would not name exactly, and where the read fails: a state the screen
 * cannot justify is one it does not draw.
 */
async function addressWaiting(siteId: string): Promise<AddressWaiting | null> {
  try {
    const { hostedHostFor } = await import("@/lib/publish/destinations/hosted/hostname");
    const host = await hostedHostFor(siteId);
    if (host === null || (host.state === "live" && host.ok)) return null;
    const [{ edgeForSite, recordForHost }, { env }] = await Promise.all([import("@/lib/publish/setup/cards"), import("@/lib/config/env")]);
    const record = recordForHost({ hostname: host.hostname, siteEdge: edgeForSite({ edge: env.HOSTED_EDGE_CNAME_TARGET, siteId, since: host.since }) });
    return record === null ? null : { hostname: host.hostname, record, checkedAt: host.checkedAt, since: host.since, broken: host.state === "live", reason: host.reason };
  } catch (error) {
    return spare(null)(error);
  }
}

/** SPEC §9 on the dashboard (#572): the customer's own open issues from the
 *  standing report. A fault fixed before Monday reads as a zero on that report
 *  and so is not here. Nothing is re-checked for the screen. */
function issuesWaiting(report: WeekReport | null): readonly WaitingItem[] {
  if (report === null) return [];
  return waitingIssues(report.siteIssues, { measuredAt: report.verdict.measuredAt });
}
