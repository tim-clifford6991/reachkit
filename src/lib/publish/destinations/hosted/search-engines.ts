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
//      An address moved or merged away in the last `RESTORE_WITHIN_D` days that holds impressions, while the page it
//      301s to holds none, serves the version the move took down again, once (SPEC §7, the machine's `RESTORE_EARNING`),
//      and the page it went into answers 301 to it where both are one question.
//      An update that lost the index, or half its address's Google days in its first 7 after Google crawled it, is taken down, once.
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
import { addressOf as pageAddress, assembleReading, engineReadingOf, pageSearchOf, readingOf, statedOf, uncrawled, type GoogleReading, type GoogleUnread } from "@/lib/measure/page-reading";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
import { moveAddress } from "../../attempt/move";
import { publishDb } from "../../db";
import { RESTORE_EARNING, transition } from "../../machine";
import { holdsOf } from "../../take-down/standing";
import type { TransitionRecord } from "../../types";
import { keepWeeks, pageWeeks, type WeekReading, type WeekRow } from "../../reads/weeks";
import { announceHosted, announceUnannounced, type AnnounceSend } from "./announce";
import { invalidateHosted } from "./cache";
import { addressOf, slugOf, type AddressRow } from "./moved";

const DAY_MS = 86_400_000;
const RESTORE_WITHIN_D = 90, VISITS_READ = 14;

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
  /** Restores the addresses Google still shows, from the window's measured days. */
  restore: (totals: readonly Day[]) => Promise<void>;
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
  await a.restore(totals);
  for (const page of a.pages) readings.set(page.url, engineReadingOf(totals, rows, page.url, page.search, await client.inspect(a.siteUrl, page.url)));
  return readings;
}

interface HostedRow {
  id: string;
  draft_id: string;
  live_url: string | null;
  published_at: string | null;
  unpublished_at: string | null;
  merged_into: string | null;
  search_reading: unknown;
  drafts: {
    state?: string;
    meta?: Record<string, unknown> | null;
    transitions?: unknown;
    opportunities: { family: string | null; target_ref: string | null; target_query: string | null; cluster_key: string | null } | null;
  } | null;
}

type Week = { publication_id: string; week_start: string; reading: WeekReading };
type Day = { page: string; date: string; impressions: number };
const restoredBy = (transitions: unknown, last = false): boolean => Array.isArray(transitions) && (transitions as Partial<TransitionRecord>[]).slice(last ? -1 : 0).some((move) => move?.reason === RESTORE_EARNING);

/** Each address moved or merged away within `RESTORE_WITHIN_D` days that Google shows, where the live page it 301s to
 *  shows nothing, serves its newest version the move took down again, and the page it went into answers 301 to it where
 *  both are one question. Then an update that cost its address the index or half its impressions gives way to the version
 *  before it. The machine refuses a second restore and a held page's move, so no page is restored beside a held one. */
async function restoreShown(a: { siteId: string; totals: readonly Day[] | null; now: Date; send?: AnnounceSend }): Promise<void> {
  const db = publishDb();
  const { data, error } = await db
    .from<HostedRow>("publications")
    .select("id, draft_id, live_url, published_at, unpublished_at, merged_into, search_reading, drafts(state, meta, transitions, opportunities(family, target_ref, target_query, cluster_key))")
    .eq("site_id", a.siteId)
    .eq("destination", "hosted");
  if (error !== null || data === null) return;
  const rows: AddressRow[] = data.map((row) => ({ ...row, updates: row.drafts?.opportunities?.family === "improve" ? row.drafts.opportunities.target_ref : null }));
  const shown = (url: string): number => (a.totals ?? []).filter((row) => pageAddress(row.page) === pageAddress(url)).reduce((sum, row) => sum + row.impressions, 0);
  const left = data.filter((row) => a.totals !== null && row.live_url !== null && row.unpublished_at !== null && Date.parse(row.unpublished_at) >= a.now.getTime() - RESTORE_WITHIN_D * DAY_MS);
  const by = { kind: "system", job: "weekly/refresh" } as const, holdAt = await holdsOf(a.siteId);
  // An address a restore changed this pass is read again next week, from its new rows.
  const changed = new Set<string>();
  const holderOf = (slug: string): HostedRow | undefined => {
    const address = addressOf(rows, slug), holder = address.state === "moved" ? data.find((row) => row.id === address.publicationId) : undefined;
    return holder?.live_url == null || holdAt({ ...holder.drafts, url: holder.live_url }) !== null || restoredBy(holder.drafts?.transitions) ? undefined : holder;
  };
  const live = data.filter((row) => row.live_url !== null && row.published_at !== null && row.unpublished_at === null).sort((x, y) => y.published_at!.localeCompare(x.published_at!));
  const restoredAt = (slug: string): boolean => data.some((row) => (slugOf(row.live_url ?? "") === slug && restoredBy(row.drafts?.transitions)) || slugOf(readingOf(row.search_reading)?.restored ?? "") === slug);
  /** Serves a version whose draft took the restore edge, or takes `down` an update whose did, and 301s the page it went into to it where both are one question. */
  const serve = async (slug: string, version: HostedRow, holder: HostedRow | undefined, impressions: number | null, down = false): Promise<void> => {
    const served = await db.from<{ id: string }>("publications").update({ unpublished_at: down ? a.now.toISOString() : null }).eq("id", version.id);
    if (served.error !== null && served.error !== undefined) return log("search_engine_restore_row_refused", { siteId: a.siteId, publicationId: version.id, message: served.error.message });
    invalidateHosted({ siteId: a.siteId, publicationId: version.id });
    // A restore is news to Google like an update: the version serving again is dated and announced now.
    const back = down ? live.find((row) => row.id !== version.id && slugOf(row.live_url!) === slug) : undefined;
    if (back !== undefined) await Promise.all([db.from("drafts").update({ meta: { ...back.drafts?.meta, datedAs: a.now.toISOString() } }).eq("id", back.draft_id), announceHosted({ siteId: a.siteId, urls: [back.live_url!], at: a.now, ...(a.send === undefined ? {} : { send: a.send }) })]);
    changed.add(slug).add(slugOf(holder?.live_url ?? "") ?? "");
    // A move is the same page at a new address; a merge's two pages stay two unless they answer one question.
    const [was, into] = [version.drafts?.opportunities, holder?.drafts?.opportunities];
    const sameKey = (x?: string | null, y?: string | null): boolean => (x ?? "").trim() !== "" && x!.trim().toLowerCase() === (y ?? "").trim().toLowerCase();
    const oneQuestion = holder?.live_url != null && (version.merged_into === null || sameKey(was?.cluster_key, into?.cluster_key) || sameKey(was?.target_query, into?.target_query));
    if (oneQuestion) await moveAddress({ from: holder.live_url!, to: { publicationId: version.id, url: version.live_url! }, at: a.now, by, merge: true });
    log("search_engine_restored", { siteId: a.siteId, reason: RESTORE_EARNING, address: version.live_url, impressions, from: holder?.live_url ?? null, redirected: oneQuestion, tookDown: down ? version.id : null });
  };
  // A restore stopped between the edge and the row: the row is made to match its draft now, whatever its age.
  for (const version of data.filter((row) => row.live_url !== null && (row.unpublished_at !== null) === (row.drafts?.state === "published") && restoredBy(row.drafts?.transitions, true))) {
    const slug = slugOf(version.live_url!);
    if (slug !== null && !changed.has(slug)) await serve(slug, version, holderOf(slug), shown(version.live_url!), version.drafts?.state !== "published");
  }
  for (const slug of new Set(left.map((row) => slugOf(row.live_url!)))) {
    if (slug === null || changed.has(slug)) continue;
    const holder = holderOf(slug);
    if (holder?.live_url == null || shown(holder.live_url) > 0 || changed.has(slugOf(holder.live_url) ?? "")) continue;
    const version = left.filter((row) => slugOf(row.live_url!) === slug).sort((x, y) => (y.published_at ?? "").localeCompare(x.published_at ?? ""))[0]!;
    const impressions = shown(version.live_url!);
    const back = await transition(version.draft_id, "published", by, { at: a.now, reason: RESTORE_EARNING, earning: { impressions, restoredBefore: restoredAt(slug) } });
    if (back.ok) await serve(slug, version, holder, impressions);
  }
  // An update whose first 7 complete days after Google's first counted crawl of it (or 3 days after it went live) lost what its
  // address held the 7 days before, at least `VISITS_READ`: Search Console's days, or counted Google visits where it was not read.
  const [{ data: weeks }, { data: reads }] = await Promise.all([db.from<Week>("publication_weeks").select("publication_id, week_start, reading").eq("site_id", a.siteId).not("reading", "is", null).order("week_start", { ascending: true }), db.from<ReadRow>("publication_reads").select("publication_id, day, engine, kind, hits").eq("site_id", a.siteId).eq("engine", "google")]);
  const days = a.totals?.map((row) => ({ slug: slugOf(row.page), at: Date.parse(row.date), n: row.impressions })) ?? (reads ?? []).filter((row) => row.kind === "referral").map((row) => ({ slug: slugOf(data.find((page) => page.id === row.publication_id)?.live_url ?? ""), at: Date.parse(row.day), n: row.hits }));
  // Search Console's newest day is its last complete one; a counted day is complete once it has passed.
  const through = a.totals === null ? Date.parse(day(a.now)) : Math.max(0, ...days.map((row) => row.at + DAY_MS));
  for (const slug of new Set(live.map((row) => slugOf(row.live_url!)))) {
    const [update, before] = live.filter((row) => slugOf(row.live_url!) === slug);
    if (slug === null || before === undefined || changed.has(slug)) continue;
    const went = Date.parse(update!.published_at!.slice(0, 10)), crawls = (reads ?? []).filter((row) => row.publication_id === update!.id && row.kind === "crawl").map((row) => Date.parse(row.day));
    const crawled = crawls.length > 0 ? Math.min(...crawls) : went + 3 * DAY_MS, done = crawled + 8 * DAY_MS <= through, ready = done && went - 7 * DAY_MS >= Date.parse(day(a.now)) - SEARCH_READING_WINDOW_D * DAY_MS;
    const sum = (s: string | null, from: number): number => days.filter((row) => row.slug === s && row.at >= from && row.at < from + 7 * DAY_MS).reduce((n, row) => n + row.n, 0);
    const held = sum(slug, went - 7 * DAY_MS), loss = (s: string | null): number | null => (ready && sum(s, went - 7 * DAY_MS) >= VISITS_READ ? 1 - sum(s, crawled + DAY_MS) / sum(s, went - 7 * DAY_MS) : null);
    // A loss counts only at twice the median loss, over the same days, of the site's other addresses.
    const own = loss(slug), base = [...new Set(days.map((row) => row.slug))].filter((s) => s !== slug).map(loss).filter((d): d is number => d !== null).sort((x, y) => x - y);
    const was = (weeks ?? []).filter((week) => week.publication_id === before.id && week.week_start < update!.published_at!).at(-1), now = (weeks ?? []).filter((week) => week.publication_id === update!.id).at(-1);
    // Said once, the week its 14 days complete: too few reads before it, or days older than the window kept.
    if (done && crawled + 15 * DAY_MS > through && own === null) log("search_engine_restore_unread", { siteId: a.siteId, address: update!.live_url, reason: ready ? "few_reads" : "window_passed", reads: held, floor: VISITS_READ, searchConsole: a.totals !== null });
    if (!(was?.reading.indexed === true && now?.reading.indexed === false) && !(own !== null && own >= 0.5 && base.length > 0 && own >= base[(base.length - 1) >> 1]! + base[base.length >> 1]!)) continue;
    const down = await transition(update!.draft_id, "unpublished", by, { at: a.now, reason: RESTORE_EARNING, earning: { impressions: held, restoredBefore: restoredAt(slug) } });
    if (down.ok) await serve(slug, update!, undefined, held, true);
  }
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
    // A failed restore leaves the week's Google reading standing; a host Search Console did not read restores from counted visits.
    let restored = false;
    const restore = (totals: readonly Day[] | null): Promise<void> => ((restored = true), restoreShown({ siteId: a.siteId, totals, now: a.now, ...(deps.announce === undefined ? {} : { send: deps.announce }) }).catch((error: unknown) => log("search_engine_restore_failed", { siteId: a.siteId, message: String(error) })));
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
        restore,
      }).catch((): GoogleUnread => "performance_unread");
    }
    if (destination !== undefined && !restored) await restore(null);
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
