// BUILD §4.5 — Overview's facts, for a real signed-in account.
//
// The other half of `provider.ts`: what `readOverview` assembles from. It
// measures nothing, buys nothing and creates nothing — every value is a
// projection of rows another block already wrote, or the honest statement
// that no such row exists yet.
//
//   waitingPage   the page the shell's *Waiting for you* card names
//   lastLive      §9's live `publications`
//   supply        §7's own count — `supplyDepth`
//   connect       the hosted destination's host, while it waits or is broken
//   waiting       §9's `needs_attention` drafts
//   siteIssues    SPEC §9's technical issues the customer fixes, from the standing report
import { SUPPLY_SHORT_BELOW } from "@/lib/config/constants";
import { cutAtWord } from "@/lib/presentation/cut";
import { now as clock } from "@/lib/config/now";
import { dbAdmin } from "@/lib/db";
import { standingReport } from "@/lib/scan/deep/report";
import { lastPageLive, readPublications } from "@/lib/measure/publications";
import type { CopyKey } from "@/lib/presentation/copy";
import { openingTextOf } from "@/lib/presentation/first-lines";
import type { AddressWaiting, OverviewFacts, Supply } from "./model";
import { outsideOf } from "@/lib/publish/ceilings";
import { needsYouOf } from "@/lib/publish/record/needs-you";
import type { State } from "@/lib/publish/types";
import type { SupplyState } from "@/lib/opportunities/plan";
import { issuesReading, waitingIssues, type IssuesReading, type WaitingDraft } from "./alerts";
import type { WaitingPageFacts } from "./waiting";
import type { WaitingPage as ShellWaitingPage } from "../_shell/model";
import { inDemo, spare } from "../_session/demo";

/** How much of a page's opening its preview shows. */
const LEAD_MAX_CHARS = 220;

export interface OverviewSite {
  siteId: string;
  timeZone: string;
  /** The site's domain — where its free report, and the fix lines, live. */
  domain: string;
}

/** When a page last went live and still stands; a version that corrects, links or edits a live page is none.
 *  `null` where nothing has gone live or the read could not answer. */
async function lastLiveOf(siteId: string): Promise<Date | null> {
  const { data } = await readPublications(siteId);
  const newest = lastPageLive(data ?? []);
  if (newest === undefined) return null;
  const at = new Date(newest.published_at);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** What the card shows of the shell's chosen page beyond its title and time: its opening, whether it updates a page
 *  the site has (the opportunity's stored family), and where readers reach it. */
async function waitingPageFacts(siteId: string, review: ShellWaitingPage): Promise<WaitingPageFacts> {
  const [{ data }, readerHost] = await Promise.all([
    dbAdmin()
      .from("drafts")
      .select("body_md, free:meta->free_page, correction:meta->correction, opportunities(family)")
      .eq("id", review.draftId)
      .eq("site_id", siteId)
      .limit(1),
    readerHostOf(siteId),
  ]);
  const row = data?.[0];
  const family = row?.opportunities?.family;
  return {
    ...review,
    update: family === "improve" || family === "fix" || outsideOf({ correction: row?.correction }) !== undefined,
    lead: cutAtWord(openingTextOf(row?.body_md ?? ""), LEAD_MAX_CHARS),
    readerHost,
    free: row?.free === true,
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

/** The pages that came to rest needing the customer. */
async function waitingPages(siteId: string): Promise<readonly WaitingDraft[]> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    // `transitions` is why the page needs them, off the column §9 records every move on; `meta`, whose words it holds.
    .select("id, state, title, created_at, transitions, meta")
    .eq("site_id", siteId)
    // A fact's change is told once, in the Monday mail, never as one alert a page.
    .eq("state", "needs_attention").is("meta->correction", null);
  if (error !== null) throw new Error(`overview: waiting pages — ${error.message}`);
  return data.map((row) => ({
    title: row.title ?? "",
    since: new Date(row.created_at),
    cause: needsYouOf({ state: row.state as State, transitions: row.transitions, meta: row.meta }),
    href: `/app/draft/${row.id}`,
  }));
}

/**
 * The checks waiting on the customer, from the same report Overview's needs-you reads them from —
 * so an item there and the view it opens hold the same issues. No figures where no report is stored
 * yet.
 */
export async function readWaitingIssues(site: OverviewSite): Promise<IssuesReading> {
  const { report } = await standingReport(site);
  if (report === null) return issuesReading(null, null);
  return issuesReading(report.siteIssues, report.verdict.measuredAt);
}

const SUPPLY_KEY = {
  measured: "overview.supply.exhausted",
  unmeasured: "overview.supply.unmeasured",
  measuring: "overview.supply.measuring",
} as const satisfies Record<SupplyState, CopyKey>;

/** A zero is a market used up, one never measured, or one still being measured; only a read that answered may say which. */
async function supplyOf(siteId: string, unused: number | undefined): Promise<Supply> {
  if (unused === undefined) return { kind: "unread" };
  if (unused > 0) return unused < SUPPLY_SHORT_BELOW ? { kind: "said", key: "overview.supply.short" } : { kind: "quiet" };
  const { supplyState } = await import("@/lib/opportunities");
  const state = await supplyState(siteId).catch(spare(null));
  return state === null ? { kind: "unread" } : { kind: "said", key: SUPPLY_KEY[state] };
}

/** Everything §4.5 states about one real account, every read at once. */
export async function readOverviewFacts(site: OverviewSite, review: ShellWaitingPage | null): Promise<OverviewFacts> {
  const now = clock();
  const { supplyDepth } = await import("@/lib/opportunities");
  const [depth, waiting, { report }, waitingPage, connect, lastLive] = await Promise.all([
    supplyDepth(site.siteId, !inDemo()).catch(spare(null)),
    waitingPages(site.siteId),
    standingReport(site),
    review === null ? null : waitingPageFacts(site.siteId, review),
    // SPEC §5: the hosted address while it waits for its record, or once live and broken. No vendor call.
    addressWaiting(site.siteId),
    lastLiveOf(site.siteId),
  ]);
  return {
    today: now,
    waitingPage,
    lastLive,
    supply: await supplyOf(site.siteId, depth?.unused),
    connect,
    waiting,
    siteIssues: report === null ? 0 : waitingIssues(report.siteIssues, { measuredAt: report.verdict.measuredAt }).length,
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
