// The weekly pass's search-engine step for one site: ReachKit verifies every live hosted host in Google Search Console
// under its own account, with no customer step, and reads each page's way toward being found. Only Google is read.
// In order, once a week:
//
//   1. Every live hosted page the feed's hub never accepted is announced, once (`announceUnannounced`).
//   2. The host is verified (the meta method: the hosted index prints the
//      token stored on the destination) and its sitemap submitted. Each step
//      is stored as it lands, so a pass that stops half way resumes where it stopped.
//   3. Per page: URL Inspection, and impressions and clicks (by page alone) and best place by
//      query over `SEARCH_READING_WINDOW_D`; a property younger than `PROPERTY_NEW_D` gets URL Inspection only.
//   4. A hosted page Google has still not crawled `UNCRAWLED_AFTER_D` days after going live is announced again, once.
//   5. One `search_reading` per live page, assembled by
//      `@/lib/measure/page-reading` from the newest stored report, the
//      reads counted on the page, and Google's reading; each closed week not yet on file goes to `publication_weeks`.
//
// Without credentials steps 1 and 5 still run, so the ladder shows what ReachKit can prove. 0¢: every call is free.
// It never throws: a refusal or failed read stores its reason on each hosted page, logs it once per host, and the verdicts and mail still run.
import { AI_BLOG_ENGINES, SEARCH_READING_WINDOW_D, GSC_PROPERTIES_PER_ACCOUNT, PROPERTY_NEW_D, UNCRAWLED_AFTER_D } from "@/lib/config/constants";
import { gscClient, gscPool, type GscAccount, type GscRefusal, type GscSend } from "@/lib/vendors/gsc";
import { knownPlaces } from "@/lib/measure/known-places";
import { assembleReading, engineReadingOf, pageSearchOf, readingOf, statedOf, uncrawled, type GoogleReading, type GoogleUnread } from "@/lib/measure/page-reading";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
import { publishDb } from "../../db";
import { keepWeeks, pageWeeks, type WeekRow } from "../../reads/weeks";
import { announceHosted, announceUnannounced, type AnnounceSend } from "./announce";

const DAY_MS = 86_400_000;

/** `destinations.search_verification`. */
export interface SearchVerification {
  google?: { account: string; token: string; verifiedAt?: string; sitemapAt?: string };
}

export interface SearchEngineDeps {
  accounts?: readonly GscAccount[];
  gscSend?: GscSend;
  announce?: AnnounceSend;
}

interface DestinationRow {
  id: string;
  hostname: string | null;
  hostname_state: string | null;
  search_verification: SearchVerification | null;
}

interface PageRow {
  id: string;
  live_url: string | null;
  destination: string | null;
  published_at: string | null;
  acceptance: unknown;
  search_reading: unknown;
  drafts: { opportunities: { acceptance: unknown; target_query: string | null } | null } | null;
}

type ReadRow = { publication_id: string; day: string; engine: string; kind: string; hits: number };
const log = (event: string, fields: Record<string, unknown>): void => console.log(JSON.stringify({ event, ...fields }));

const day = (at: Date): string => at.toISOString().slice(0, 10);

/** The pool account a new host goes to: the first below the limit. */
async function pickAccount(accounts: readonly GscAccount[]): Promise<GscAccount | null> {
  const { data, error } = await publishDb()
    .from<{ search_verification: SearchVerification | null }>("destinations")
    .select("search_verification")
    .not("search_verification", "is", null);
  if (error !== null) return null;
  const held = new Map<string, number>();
  for (const row of data ?? []) {
    const account = row.search_verification?.google?.account;
    if (account !== undefined) held.set(account, (held.get(account) ?? 0) + 1);
  }
  return accounts.find((account) => (held.get(account.client_email) ?? 0) < GSC_PROPERTIES_PER_ACCOUNT) ?? null;
}

/** Each hosted page's Google reading, or the one reason the host was not read. */
async function readGoogle(a: {
  siteUrl: string;
  pages: readonly { url: string; search: string | null }[];
  now: Date;
  pool: { entries: number; accounts: readonly GscAccount[] };
  send?: GscSend;
  onRefused: (refusal: GscRefusal) => void;
  verification: SearchVerification;
  save: () => Promise<void>;
}): Promise<Map<string, GoogleReading> | GoogleUnread> {
  const { entries, accounts } = a.pool;
  if (accounts.length < entries) log("gsc_key_unreadable", { entries, usable: accounts.length });
  if (entries === 0) return "no_credentials";
  if (accounts.length === 0) return "bad_credentials";
  let held = a.verification.google;
  const account = accounts.find((candidate) => candidate.client_email === held?.account) ?? (await pickAccount(accounts));
  if (account === null) return "pool_full";
  const client = gscClient(account, a.send, a.onRefused);
  if (held === undefined || held.account !== account.client_email) {
    const token = await client.metaToken(a.siteUrl);
    if (token === null) return "no_token";
    held = { account: account.client_email, token };
    a.verification.google = held;
    await a.save();
  }
  if (held.verifiedAt === undefined) {
    if (!(await client.verify(a.siteUrl))) return "verify_refused";
    held.verifiedAt = a.now.toISOString();
    await a.save();
  }
  if (held.sitemapAt === undefined) {
    if (!(await client.addWithSitemap(a.siteUrl, `${a.siteUrl}sitemap.xml`))) return "sitemap_refused";
    held.sitemapAt = a.now.toISOString();
    await a.save();
  }

  const readings = new Map<string, GoogleReading>();
  if (a.now.getTime() - Date.parse(held.sitemapAt) < PROPERTY_NEW_D * DAY_MS) {
    for (const page of a.pages) {
      const inspected = await client.inspect(a.siteUrl, page.url);
      readings.set(page.url, { unread: "property_new", indexed: inspected?.indexed ?? null, lastCrawl: inspected?.lastCrawl ?? null, ...statedOf({ ...inspected }) });
    }
    return readings;
  }
  const start = day(new Date(a.now.getTime() - SEARCH_READING_WINDOW_D * DAY_MS));
  const totals = await client.performance(a.siteUrl, start, day(a.now), false);
  const rows = totals === null ? null : await client.performance(a.siteUrl, start, day(a.now));
  if (totals === null || rows === null) return "performance_unread";
  for (const page of a.pages) readings.set(page.url, engineReadingOf(totals, rows, page.url, page.search, await client.inspect(a.siteUrl, page.url)));
  return readings;
}

/** The weekly step for one site. Never throws. */
export async function readSearchEngines(a: { siteId: string; now: Date; deps?: SearchEngineDeps; again?: boolean }): Promise<void> {
  const deps = a.deps ?? {};
  try {
    await announceUnannounced({ siteId: a.siteId, at: a.now, ...(deps.announce === undefined ? {} : { send: deps.announce }) });

    const db = publishDb();
    const { data: pageRows, error } = await db.from<PageRow>("publications").select("id, live_url, destination, published_at, acceptance, search_reading, drafts(opportunities(acceptance, target_query))").eq("site_id", a.siteId).not("published_at", "is", null).is("unpublished_at", null).order("published_at", { ascending: false });
    if (error !== null) return;
    const pages = (pageRows ?? []).filter((row): row is PageRow & { live_url: string } => typeof row.live_url === "string");
    // A refresh leaves older versions live at one address; only the newest, which the edge serves, keeps weeks.
    const newestAt = new Map(pages.slice().reverse().map((page) => [page.live_url, page.id]));
    // A site with no live page still has its old weeks trimmed.
    if (pages.length === 0) return await keepWeeks({ siteId: a.siteId, rows: [], now: a.now });

    const { data: destinations } = await db.from<DestinationRow>("destinations").select("id, hostname, hostname_state, search_verification").eq("site_id", a.siteId).eq("kind", "hosted").is("deleted_at", null).limit(1);
    const destination = destinations?.[0];
    const host = destination?.hostname_state === "live" ? (destination.hostname?.trim().toLowerCase() ?? null) : null;

    const searchOf = (page: PageRow): string | null =>
      pageSearchOf(page.acceptance ?? page.drafts?.opportunities?.acceptance, page.drafts?.opportunities?.target_query);
    // Every live hosted page ends the pass with a reading or the reason it has none.
    let google: Map<string, GoogleReading> | GoogleUnread = "not_in_property";
    let refusal: GscRefusal | undefined;
    const siteUrl = host === null || host === "" ? null : `https://${host}/`;
    if (destination !== undefined && siteUrl !== null) {
      const verification: SearchVerification = { ...(destination.search_verification ?? {}) };
      const save = async (): Promise<void> => void (await db.from("destinations").update({ search_verification: verification }).eq("id", destination.id));
      google = await readGoogle({
        siteUrl,
        pages: pages.filter((page) => page.live_url.startsWith(siteUrl)).map((page) => ({ url: page.live_url, search: searchOf(page) })),
        now: a.now,
        pool: deps.accounts === undefined ? gscPool() : { entries: deps.accounts.length, accounts: deps.accounts },
        ...(deps.gscSend === undefined ? {} : { send: deps.gscSend }),
        onRefused: (last) => (refusal = last),
        verification,
        save,
      }).catch((): GoogleUnread => "performance_unread");
    }
    const googleOf = (page: PageRow & { live_url: string }): GoogleReading | null => {
      if (page.destination !== "hosted") return null;
      if (typeof google === "string") return { unread: google };
      return google.get(page.live_url) ?? { unread: "not_in_property" };
    };
    const unread = new Map<string, number>();
    for (const page of pages) {
      const reason = googleOf(page)?.unread;
      if (reason !== undefined) unread.set(reason, (unread.get(reason) ?? 0) + 1);
    }
    for (const [reason, count] of unread) log("search_engine_unread", { reason, host, siteId: a.siteId, pages: count, ...refusal });
    if (typeof google !== "string") log("search_engine_read", { host, siteId: a.siteId, pages: google.size, ...refusal });

    const { data: scans } = await db
      .from<{ report: unknown }>("scans")
      .select("report")
      .eq("site_id", a.siteId)
      .not("report", "is", null)
      .order("created_at", { ascending: false })
      .limit(1);
    let report: StoredReport | null = null;
    try {
      report = scans?.[0]?.report == null ? null : knownPlaces(readStoredReport(scans[0].report));
    } catch {
      report = null;
    }

    const { data: reads, error: readsError } = await db
      .from<ReadRow>("publication_reads")
      .select("publication_id, day, engine, kind, hits")
      .eq("site_id", a.siteId)
      // Bing's crawls are counted for the owner alone; Google's Found steps read only Google.
      .neq("engine", "bing");
    const hitsOf = (id: string, kinds: readonly string[], engines?: readonly string[]): number =>
      (reads ?? []).filter((row) => row.publication_id === id && kinds.includes(row.kind) && (engines === undefined || engines.includes(row.engine))).reduce((sum, row) => sum + row.hits, 0);

    const dueAt = a.now.getTime() - UNCRAWLED_AFTER_D * DAY_MS;
    const due = pages
      .filter((page) => page.destination === "hosted" && uncrawled(googleOf(page)) && Date.parse(page.published_at ?? "") <= dueAt && readingOf(page.search_reading)?.reannounced === undefined)
      .map((page) => page.live_url);
    const reannounced = due.length > 0 && (await announceHosted({ siteId: a.siteId, urls: due, at: a.now, ...(deps.announce === undefined ? {} : { send: deps.announce }) }));
    if (reannounced) log("search_engine_reannounced", { host, siteId: a.siteId, pages: due.length });

    const weeks: WeekRow[] = [];
    for (const page of pages) {
      // Reads are counted on the pages ReachKit serves; elsewhere they are not measured.
      const counted = page.destination === "hosted" && readsError === null;
      const reading = assembleReading({
        before: readingOf(page.search_reading),
        report,
        page: {
          id: page.id,
          liveUrl: page.live_url,
          search: searchOf(page),
          crawled: hitsOf(page.id, ["crawl"]) > 0,
          aiReads: counted ? hitsOf(page.id, ["answer_fetch", "index_fetch"]) : null,
          // A Google search visit is a referral too, never one from AI.
          aiVisits: counted ? hitsOf(page.id, ["referral"], AI_BLOG_ENGINES) : null,
          google: googleOf(page),
        },
        now: a.now,
      });
      const stamped = reannounced && due.includes(page.live_url) ? { ...reading, reannounced: a.now.toISOString() } : reading;
      await db.from("publications").update({ search_reading: stamped }).eq("id", page.id);
      if (counted && newestAt.get(page.live_url) === page.id) weeks.push(...pageWeeks({ siteId: a.siteId, page, reads: reads ?? [], reading, now: a.now }));
    }
    // So one address counts once, an older live version gives up the weeks its address's newest, counted version holds.
    const superseded = pages.flatMap((page) => {
      const top = pages.find((other) => other.id === newestAt.get(page.live_url));
      return top === undefined || top === page || top.destination !== "hosted" || readsError !== null || top.published_at === null ? [] : [{ id: page.id, until: top.published_at }];
    });
    await keepWeeks({ siteId: a.siteId, rows: weeks, now: a.now, again: a.again === true, superseded });
  } catch (error) {
    log("search_engines_failed", { siteId: a.siteId, message: String(error) });
  }
}
