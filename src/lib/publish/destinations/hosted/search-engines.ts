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
//      `@/lib/measure/page-reading` from this week's stored report, the
//      reads counted on the page, and Google's reading; each closed week not yet on file goes to `publication_weeks`.
//
// Between passes `readWaitingPages` asks URL Inspection once a day for the pages Google is not known to have.
// A page not reached before its step's time ran out keeps its stored reading and is asked first the next time.
//
// Without credentials steps 1 and 5 still run, so the ladder shows what ReachKit can prove. 0¢: every call is free.
// It never throws: a refusal or failed read stores its reason on each hosted page, logs it once per host, and the verdicts and mail still run.
import { AI_BLOG_ENGINES, SEARCH_READING_WINDOW_D, SEARCH_SHOWN_LATELY_D, GSC_INSPECT, GSC_PROPERTIES_PER_ACCOUNT, HOSTED_SUBDOMAIN_LABEL, PREVIEW_HOST_SUFFIX, PROPERTY_NEW_D, UNCRAWLED_AFTER_D } from "@/lib/config/constants";
import { fanOut } from "@/jobs/fan-out";
import { gscClient, gscPool, type GscAccount, type GscRefusal, type GscSend } from "@/lib/vendors/gsc";
import { knownPlaces } from "@/lib/measure/known-places";
import { assembleReading, engineReadingOf, indexedOnOf, pageSearchOf, readingOf, statedOf, storedIndexed, uncrawled, withInspection, type GoogleReading, type GoogleUnread, type Inspection } from "@/lib/measure/page-reading";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { dbAdmin, type Json } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { readCells } from "../../reads/store";
import { closedWeeks, keepWeeks, pageWeeks, type WeekRow } from "../../reads/weeks";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { announceHosted, announceUnannounced, type AnnounceSend } from "./announce";
import { invalidateHosted } from "./cache";

/** `destinations.search_verification`. */
export interface SearchVerification {
  google?: { account: string; token: string; verifiedAt?: string; sitemapAt?: string; /** The pages the last daily step ran out of time for. */ left?: string[] };
}

export interface SearchEngineDeps {
  accounts?: readonly GscAccount[];
  gscSend?: GscSend;
  announce?: AnnounceSend;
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
const log = (event: string, fields: Record<string, unknown>): void => console.log(JSON.stringify({ event, ...fields }));

const day = (at: Date): string => at.toISOString().slice(0, 10);

/** The pool account a new host goes to: the first below the limit. */
async function pickAccount(accounts: readonly GscAccount[]): Promise<GscAccount | null> {
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select("search_verification")
    .not("search_verification", "is", null);
  if (error !== null) return null;
  const held = new Map<string, number>();
  for (const row of data ?? []) {
    const account = (row.search_verification as SearchVerification | null)?.google?.account;
    if (account !== undefined) held.set(account, (held.get(account) ?? 0) + 1);
  }
  return accounts.find((account) => (held.get(account.client_email) ?? 0) < GSC_PROPERTIES_PER_ACCOUNT) ?? null;
}

/** Asks URL Inspection about each page, `GSC_INSPECT.atOnce` at a time, and answers the pages not reached by `untilMs`. */
async function inspectPages<P extends { live_url: string }>(
  a: { client: ReturnType<typeof gscClient>; siteUrl: string; pages: readonly P[]; untilMs: number },
  keep: (page: P, inspected: Inspection | null) => void | Promise<void>
): Promise<P[]> {
  const left: P[] = [];
  await fanOut(a.pages, async (page) => {
    if (Date.now() >= a.untilMs) return void left.push(page);
    await keep(page, await a.client.inspect(a.siteUrl, page.live_url));
  }, GSC_INSPECT.atOnce);
  return left;
}

/** Each hosted page's Google reading, a page not reached by `untilMs` absent, or the one reason the host was not read. */
async function readGoogle(a: {
  siteUrl: string;
  pages: readonly { live_url: string; search: string | null }[];
  now: Date;
  untilMs: number;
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
  const ask = { client, siteUrl: a.siteUrl, pages: a.pages, untilMs: a.untilMs };
  if (a.now.getTime() - Date.parse(held.sitemapAt) < PROPERTY_NEW_D * DAY_MS) {
    await inspectPages(ask, (page, inspected) => {
      readings.set(page.live_url, { unread: "property_new", indexed: inspected?.indexed ?? null, lastCrawl: inspected?.lastCrawl ?? null, ...statedOf({ ...inspected }) });
    });
    return readings;
  }
  const start = day(new Date(a.now.getTime() - SEARCH_READING_WINDOW_D * DAY_MS));
  const totals = await client.performance(a.siteUrl, start, day(a.now), false);
  const rows = totals === null ? null : await client.performance(a.siteUrl, start, day(a.now));
  if (totals === null || rows === null) return "performance_unread";
  // Unread, nothing is said of being shown lately, so no place is taken for this week's and none is called absent.
  const lately = await client.performance(a.siteUrl, day(new Date(a.now.getTime() - (SEARCH_SHOWN_LATELY_D - 1) * DAY_MS)), day(a.now));
  await inspectPages(ask, (page, inspected) => {
    readings.set(page.live_url, engineReadingOf(totals, rows, page.live_url, page.search, inspected, lately));
  });
  return readings;
}

/** Whether a search names the business or its domain, however it is spaced or spelled; `undefined` where no name of it can be read. */
async function ownNameTest(siteId: string): Promise<((query: string) => boolean) | undefined> {
  try {
    const [{ opportunityStore }, { brandsOf }, { classifyIntent, ownBrandTokens }, { letters, spelledAlike }] = await Promise.all([import("@/lib/opportunities/store"), import("@/lib/opportunities/derive/topics"), import("@/lib/market/questions/select"), import("@/lib/spelling")]);
    const report = await opportunityStore().currentReport(siteId);
    if (report === null || report.market.kind === "unmeasured") return undefined;
    const { profile } = report.market.value;
    const own = [...ownBrandTokens(profile), ...brandsOf({ report, market: null }).own].filter((name) => letters(name) !== "");
    if (own.length === 0) return undefined;
    return (query) => {
      const words = query.normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");
      const runs = words.flatMap((_, from) => words.slice(from).map((_, more) => words.slice(from, from + more + 1).join("")));
      return classifyIntent(query, profile) === "own_brand" || runs.some((run) => own.some((name) => spelledAlike(run, name)));
    };
  } catch {
    return undefined;
  }
}

/** The site's hosted destination and its live host; `siteUrl` is the property Google is asked about, `null` where there is none to ask. */
async function propertyOf(siteId: string): Promise<{ id: string | null; host: string | null; siteUrl: string | null; verification: SearchVerification }> {
  const { data } = await dbAdmin().from("destinations").select("id, hostname, hostname_state, search_verification").eq("site_id", siteId).eq("kind", "hosted").is("deleted_at", null).limit(1);
  const row = data?.[0];
  const host = row?.hostname_state === "live" ? (row.hostname?.trim().toLowerCase() ?? null) : null;
  const siteUrl = host === null || host === "" || isTestCustomer(host) ? null : `https://${host}/`;
  return { id: row?.id ?? null, host, siteUrl, verification: { ...((row?.search_verification ?? {}) as SearchVerification) } };
}

/** The sites whose live hosted host has been taken to Google, those with pages left over from the last daily step first. */
export async function sitesOnGoogle(): Promise<readonly string[]> {
  const { data, error } = await everyRow(() => dbAdmin().from("destinations").select("id, site_id, search_verification").eq("kind", "hosted").eq("hostname_state", "live").is("deleted_at", null).not("search_verification", "is", null).order("id"));
  if (error !== null) throw new Error(error.message);
  const owed = (row: (typeof data)[number]): number => Number((row.search_verification as SearchVerification | null)?.google?.left !== undefined);
  return [...data].sort((x, y) => owed(y) - owed(x)).map((row) => row.site_id);
}

/** The daily step for one site: URL Inspection alone, for the live pages not known as indexed, on a host the weekly step
 *  has verified. A refused read writes nothing. The sites of one step share its time, counted from `startedMs`. Never throws. */
export async function readWaitingPages(a: { siteId: string; now: Date; startedMs?: number; deps?: SearchEngineDeps }): Promise<void> {
  try {
    const untilMs = (a.startedMs ?? Date.now()) + GSC_INSPECT.askMs;
    const { id: destinationId, host, siteUrl, verification } = await propertyOf(a.siteId);
    const { left: owed = [], ...held }: Partial<NonNullable<SearchVerification["google"]>> = verification.google ?? {};
    const account = (a.deps?.accounts ?? gscPool().accounts).find((candidate) => candidate.client_email === held.account);
    if (destinationId === null || siteUrl === null || account === undefined || held.sitemapAt === undefined) return;
    const db = dbAdmin();
    const { data, error } = await db.from("publications").select("id, live_url, search_reading").eq("site_id", a.siteId).eq("destination", "hosted").not("published_at", "is", null).is("unpublished_at", null);
    if (error !== null) throw new Error(error.message);
    const live = data.flatMap((row) => (row.live_url?.startsWith(siteUrl) ? [{ ...row, live_url: row.live_url }] : []));
    const waiting = live.filter((page) => !storedIndexed(page.search_reading)).sort((x, y) => Number(owed.includes(y.id)) - Number(owed.includes(x.id)));
    if (waiting.length === 0 && owed.length === 0) return;
    let refusal: GscRefusal | undefined;
    const client = gscClient(account, a.deps?.gscSend, (last) => (refusal = last));
    let read = 0, indexed = 0;
    const left = await inspectPages({ client, siteUrl, pages: waiting, untilMs }, async (page, inspected) => {
      if (inspected === null) return;
      const at = readingOf(page.search_reading)?.at;
      const write = db.from("publications").update({ search_reading: withInspection(page.search_reading, inspected, a.now) as Json }).eq("id", page.id);
      // Only over the reading it was made from: a weekly pass may have stored a newer one meanwhile.
      const { error: unstored } = await (at === undefined ? write.is("search_reading->>at", null) : write.eq("search_reading->>at", at));
      if (unstored !== null) {
        log("search_reading_unwritten", { publicationId: page.id, message: unstored.message });
        return;
      }
      read += 1;
      if (inspected.indexed) indexed += 1;
    });
    if (left.length + owed.length > 0) {
      const google = { ...held, ...(left.length === 0 ? {} : { left: left.map((page) => page.id) }) };
      await db.from("destinations").update({ search_verification: { ...verification, google } as Json }).eq("id", destinationId);
    }
    log("waiting_pages_read", { host, siteId: a.siteId, live: live.length, waiting: waiting.length, read, indexed, left: left.length, ...refusal });
    // The public footer gives an indexed article's place to one still waiting.
    if (indexed > 0 && host === `${HOSTED_SUBDOMAIN_LABEL}.${PREVIEW_HOST_SUFFIX}`) invalidateHosted({});
  } catch (error) {
    log("waiting_pages_failed", { siteId: a.siteId, message: String(error) });
  }
}

/** The weekly step for one site. Never throws. */
export async function readSearchEngines(a: { siteId: string; scanId?: string; now: Date; deps?: SearchEngineDeps }): Promise<void> {
  const deps = a.deps ?? {}, untilMs = Date.now() + GSC_INSPECT.askMs;
  try {
    await announceUnannounced({ siteId: a.siteId, at: a.now, ...(deps.announce === undefined ? {} : { send: deps.announce }) });

    const db = dbAdmin();
    const { data: pageRows, error } = await db.from("publications").select("id, live_url, destination, published_at, acceptance, search_reading, drafts(opportunities(acceptance, target_query))").eq("site_id", a.siteId).not("published_at", "is", null).is("unpublished_at", null).order("published_at", { ascending: false });
    if (error !== null) return;
    const pages = (pageRows ?? []).filter((row) => typeof row.live_url === "string") as (PageRow & { live_url: string })[];
    const { data: cells, error: readsError } = await readCells(a.siteId);
    // Bing's crawls are counted for the owner alone; Google's Found steps read only Google.
    const reads = cells?.filter((row) => row.engine !== "bing");
    // A version replaced or taken down inside a week was visited in it, so its weeks are folded beside the live pages'.
    const { data: gone, error: goneError } = await everyRow(() => db.from("publications").select("id, published_at, unpublished_at").eq("site_id", a.siteId).eq("destination", "hosted").not("published_at", "is", null).gte("unpublished_at", closedWeeks(a.now).at(-1)!).order("id"));
    if (goneError !== null) log("gone_weeks_unread", { siteId: a.siteId, message: goneError.message });
    const weeks: WeekRow[] = readsError !== null ? [] : (gone ?? []).flatMap((page) => pageWeeks({ siteId: a.siteId, page, reads: reads ?? [], reading: null, now: a.now }));
    // A site with no live page still has its weeks folded and its old ones trimmed.
    if (pages.length === 0) return await keepWeeks({ siteId: a.siteId, rows: weeks, now: a.now });

    const { id: destinationId, host, siteUrl, verification } = await propertyOf(a.siteId);

    const searchOf = (page: PageRow): string | null =>
      pageSearchOf(page.acceptance ?? page.drafts?.opportunities?.acceptance, page.drafts?.opportunities?.target_query);
    // Every live hosted page ends the pass with a reading or the reason it has none.
    let google: Map<string, GoogleReading> | GoogleUnread = "not_in_property";
    let refusal: GscRefusal | undefined;
    if (destinationId !== null && siteUrl !== null) {
      const save = async (): Promise<void> => void (await db.from("destinations").update({ search_verification: verification as Json }).eq("id", destinationId));
      google = await readGoogle({
        siteUrl,
        // The oldest reading first, so a page the last pass did not reach leads this one.
        pages: pages
          .filter((page) => page.live_url.startsWith(siteUrl))
          .map((page) => ({ live_url: page.live_url, search: searchOf(page), at: readingOf(page.search_reading)?.at ?? "" }))
          .sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0)),
        now: a.now,
        untilMs,
        pool: deps.accounts === undefined ? gscPool() : { entries: deps.accounts.length, accounts: deps.accounts },
        ...(deps.gscSend === undefined ? {} : { send: deps.gscSend }),
        onRefused: (last) => (refusal = last),
        verification,
        save,
      }).catch((): GoogleUnread => "performance_unread");
    }
    const left = new Set(typeof google === "string" || siteUrl === null ? [] : pages.filter((page) => page.live_url.startsWith(siteUrl) && !(google as Map<string, GoogleReading>).has(page.live_url)));
    const reached = pages.filter((page) => !left.has(page));
    const googleOf = (page: PageRow & { live_url: string }): GoogleReading | null => {
      if (page.destination !== "hosted") return null;
      if (typeof google === "string") return { unread: google };
      return google.get(page.live_url) ?? { unread: "not_in_property" };
    };
    const unread = new Map<string, number>();
    for (const page of reached) {
      const reason = googleOf(page)?.unread;
      if (reason !== undefined) unread.set(reason, (unread.get(reason) ?? 0) + 1);
    }
    for (const [reason, count] of unread) log("search_engine_unread", { reason, host, siteId: a.siteId, pages: count, ...refusal });
    if (typeof google !== "string") log("search_engine_read", { host, siteId: a.siteId, pages: google.size, left: left.size, ...refusal });

    // This week's own report only, since the reading is dated today; with none, Search Console alone.
    const { data: scans } = a.scanId === undefined ? { data: null } : await db.from("scans").select("report").eq("id", a.scanId).eq("site_id", a.siteId).limit(1);
    let report: StoredReport | null = null;
    try {
      report = scans?.[0]?.report == null ? null : knownPlaces(readStoredReport(scans[0].report));
    } catch {
      report = null;
    }

    const hitsOf = (id: string, kinds: readonly string[], engines?: readonly string[]): number =>
      (reads ?? []).filter((row) => row.publication_id === id && kinds.includes(row.kind) && (engines === undefined || engines.includes(row.engine))).reduce((sum, row) => sum + row.hits, 0);

    const dueAt = a.now.getTime() - UNCRAWLED_AFTER_D * DAY_MS;
    const due = reached
      .filter((page) => page.destination === "hosted" && uncrawled(googleOf(page)) && Date.parse(page.published_at ?? "") <= dueAt && readingOf(page.search_reading)?.reannounced === undefined)
      .map((page) => page.live_url);
    const reannounced = due.length > 0 && (await announceHosted({ siteId: a.siteId, urls: due, at: a.now, ...(deps.announce === undefined ? {} : { send: deps.announce }) }));
    if (reannounced) log("search_engine_reannounced", { host, siteId: a.siteId, pages: due.length });

    const named = await ownNameTest(a.siteId);
    // Its visits are still folded; the week holds no reading for it.
    if (readsError === null) for (const page of left) if (page.destination === "hosted") weeks.push(...pageWeeks({ siteId: a.siteId, page, reads: reads ?? [], reading: null, now: a.now }));
    for (const page of reached) {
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
          aiReads: counted ? hitsOf(page.id, ["answer_fetch"]) : null,
          // A Google search visit is a referral too, never one from AI.
          aiVisits: counted ? hitsOf(page.id, ["referral"], AI_BLOG_ENGINES) : null,
          google: googleOf(page),
          ...(named === undefined ? {} : { named }),
        },
        now: a.now,
      });
      const stamped = { ...reading, ...indexedOnOf(page.search_reading, reading.google?.indexed, a.now), ...(reannounced && due.includes(page.live_url) ? { reannounced: a.now.toISOString() } : {}) };
      const store = () => db.from("publications").update({ search_reading: stamped as unknown as Json }).eq("id", page.id);
      // Tried twice here, since the verdicts judge this week from the stored reading and nothing reads it again before Monday.
      const unstored = (await store()).error === null ? null : (await store()).error;
      if (unstored !== null) log("search_reading_unwritten", { publicationId: page.id, message: unstored.message });
      if (counted) weeks.push(...pageWeeks({ siteId: a.siteId, page, reads: reads ?? [], reading, now: a.now }));
    }
    await keepWeeks({ siteId: a.siteId, rows: weeks, now: a.now });
  } catch (error) {
    log("search_engines_failed", { siteId: a.siteId, message: String(error) });
  }
}
