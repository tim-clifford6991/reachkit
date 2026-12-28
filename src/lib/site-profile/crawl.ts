// SPEC.md §2 Rules ("The scan builds the site profile") · §5 · §9.
//
// The bounded read of a customer's own site: the order its pages are read in,
// and when to stop. It stores nothing, decides nothing about what a page is
// for (`purpose.ts`) and asks no model (`summary.ts`).
//
// One frontier, in the site's own order: the home page's links, then the
// sitemap, then each read page's links. A site with no sitemap is read by its
// links alone.
//
// **Fetched in parallel, ledgered one at a time.** The cost seam
// (`src/lib/costs/index.ts`) tracks one in-flight reservation, so concurrent
// `recordFetch` calls would race it, and a hundred pages read one by one would
// not fit `SITE_PROFILE.CRAWL_MS`. Each batch is fetched through the port
// together, then each outcome is recorded in turn, at zero cents.
//
// **Stopping is a fact, not a failure.** The crawl ends when the frontier is
// exhausted, at its page cap, at `CRAWL_MAX_BYTES` or at `CRAWL_MS`, says
// which, and returns exactly what it read.
//
// **One row per page the site means to be found.** A query-string variant is
// a row only when its own canonical keeps the query; a document whose
// canonical names another address is an alias, and that address is read
// instead. A `noindex` page is no row unless it is the home page or the
// sitemap lists it, the contradiction §9's `noindex` check names. One variant
// of a path is read to learn which it is and its siblings are dropped unread,
// so a gallery's forty filters cost one fetch, not forty.
import { SITE_ISSUES, SITE_PROFILE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { outsideMarket } from "@/lib/locale/read";
import type { Locale } from "@/lib/locale/locales";
import { OWN_FETCH_OPTS } from "@/lib/measure/own-fetch";
import { parseOnPage } from "@/lib/measure/parse";
import { dedupeKey, inScopeUrl, skipped, withoutQuery } from "./crawl-address";
import { aliasOf, anchorHrefs, pageOf, type CrawledPage } from "./crawl-page";
import { BoundedReader, DEFAULT_PORTS, isGone, ledger, readHome, type CrawlPorts } from "./crawl-reader";
import { sitemapUrls, type SitemapState } from "./crawl-sitemaps";
import { isReadForFacts } from "./knowledge/priority";

export type { CrawlPorts };

export interface CrawlOutcome {
  pages: readonly CrawledPage[];
  /** In-scope addresses found, whether or not they were read. The screen
   *  never shows this; it is what tells a reader of the ledger that a stop
   *  at the cap left pages behind rather than exhausting the site. */
  discovered: number;
  stoppedBy: "complete" | "page_cap" | "byte_cap" | "time_budget";
  /** Every in-scope address this crawl fetched, read or not, by identity. */
  fetched: readonly string[];
  /** The fetched addresses whose page is not there (`isGone`). A timeout or
   *  a refusal is not a broken page and is in neither list. */
  broken: readonly string[];
  /** Whether the site declares a sitemap this crawl could read. */
  sitemap: SitemapState;
  /** The home document this crawl read, handed over or cache-first, so the profile reads the
   * published site name off it on every tier. `null` where the home page could not be read. */
  homeHtml: string | null;
}

export interface CrawlArgs {
  domain: string;
  homeUrl: string;
  /** The home address on the website's other name, where the pass found that alone answers. */
  openedAt?: string;
  homeHtml: string | null;
  /** Left out where no pass read robots.txt: the crawl then asks the one at the address the site opened at. */
  sitemaps?: readonly string[];
  /** Hosts this crawl records links to and never reads: the hosts ReachKit serves pages at
   * (`known-content/ours.ts`, without `www.`). Their pages are ours, so they do not spend the
   * site's page budget. */
  skipHosts?: ReadonlySet<string>;
  /** The market the pass measures. On a site split by market, the crawl reads that market's section
   * and the unprefixed pages only. */
  locale?: Locale;
  maxPages?: number; // a free pass reads fewer pages than a paid one
}

/**
 * Reads up to `a.maxPages` (default `SITE_PROFILE.MAX_PAGES`) pages of one site, once.
 *
 * `homeHtml` is the home document the measurement pass already fetched and
 * ledgered: it is row one and is never read a second time. `sitemaps` are
 * the declarations `robots.txt` carried, which `readRobots` parses and
 * nothing has ever fetched until now.
 */
export async function crawlSite(
  c: CostContext,
  a: CrawlArgs,
  ports: CrawlPorts = DEFAULT_PORTS
): Promise<CrawlOutcome> {
  const reader = new BoundedReader(ports, Date.now() + SITE_PROFILE.CRAWL_MS);
  try {
    return await crawl(c, a, reader);
  } finally {
    reader.close();
  }
}

async function crawl(c: CostContext, a: CrawlArgs, reader: BoundedReader): Promise<CrawlOutcome> {
  const site = registrableDomain(a.domain);
  const maxPages = a.maxPages ?? SITE_PROFILE.MAX_PAGES;

  const seen = new Set<string>();
  const pages: CrawledPage[] = [];

  // Row one, and the whole of a sitemap-less site's discovery, is the home
  // document. The caller hands it over where it already holds the markup;
  // where it does not — the measurement pass carries the home page's
  // *rendered text*, not its HTML, and the document itself is private to
  // `src/lib/measure` — this reads it cache-first under the very key that
  // pass ledgered it with, so the ordinary path is a cache hit that costs
  // nothing and touches no network.
  //
  // A home document that cannot be read at all ends the crawl with no
  // pages. The pass must not fail because a profile could not be built:
  // an unreadable home page is already the scan's own `site_unreadable`
  // ending (§2), and this returns the empty fact rather than throwing a
  // second one on top of it.
  const home =
    a.homeHtml !== null && a.homeHtml !== ""
      ? { url: a.openedAt ?? a.homeUrl, html: a.homeHtml, fetchMs: null, headers: undefined, openedAt: a.openedAt }
      : await readHome(c, a.homeUrl, reader);
  if (home === null) {
    return {
      pages: [],
      discovered: 0,
      stoppedBy: "complete",
      fetched: [],
      broken: [],
      sitemap: "unreadable",
      homeHtml: null,
    };
  }
  // The home document is held like any other, whoever fetched it.
  reader.hold(Buffer.byteLength(home.html, "utf8"));

  // Buyers in the measured market read its section, so the others' pages
  // never reach the profile, the inventory or the link targets.
  const outside = a.locale === undefined ? () => false : outsideMarket({ domain: a.domain, html: home.html, measured: a.locale });

  // The site's pace, from the home origin's own document.
  await reader.paceBy(home.url);

  const fetched = new Set<string>();
  const broken = new Set<string>();
  // The identities already decided, by the address the document was finally served from — one row
  // per real page, however many addresses redirect to it, and one decision per address that is no
  // row at all.
  const rows = new Set<string>();
  // Whether a path's query addresses a page of its own: `keep` where a
  // variant's canonical carried its query, `drop` where it did not.
  const queries = new Map<string, "keep" | "drop">();
  const homeKey = dedupeKey(home.url);
  if (homeKey !== null) {
    seen.add(homeKey);
    fetched.add(homeKey);
    rows.add(homeKey);
  }
  // The home page is row one whatever it says about itself: a `noindex`
  // home is the site-wide fault §9 names, never a page skipped.
  const homePage = pageOf(home.url, home.html, site, home.fetchMs, home.headers);
  if (homePage === null) return { pages: [], discovered: 0, stoppedBy: "complete", fetched: [], broken: [], sitemap: "unreadable", homeHtml: null };
  pages.push(homePage);

  // The frontier, in discovery order: the pages the business put on its
  // home page come first in any language, and those no fact is read from wait in `last`.
  const frontier: string[] = [];
  const last: string[] = [];
  const enqueue = (raw: string, from: string): void => {
    const url = inScopeUrl(raw, from, site);
    if (url === null || skipped(url, a.skipHosts) || outside(url)) return;
    const key = dedupeKey(url);
    if (key === null || seen.has(key)) return;
    seen.add(key);
    (isReadForFacts(url) ? frontier : last).push(url);
  };

  // Up to `n` addresses off the front of the frontier. A query variant of a
  // path already known to ignore its query is dropped unread, and a batch
  // carries one variant of an undecided path — the rest wait for what that
  // one says.
  const take = (n: number): string[] => {
    const out: string[] = [];
    const held: string[] = [];
    const probing = new Set<string>();
    while (out.length < n && frontier.length + last.length > 0) {
      const url = frontier.shift() ?? last.shift();
      if (url === undefined) break;
      const path = withoutQuery(url);
      if (path !== null) {
        const decided = queries.get(path);
        if (decided === "drop") continue;
        if (decided === undefined) {
          if (probing.has(path)) {
            held.push(url);
            continue;
          }
          probing.add(path);
        }
      }
      out.push(url);
    }
    frontier.unshift(...held);
    return out;
  };

  for (const href of anchorHrefs(home.html)) enqueue(href, home.url);
  const sitemap = await sitemapUrls(c, { homeUrl: home.openedAt ?? a.homeUrl, sitemaps: a.sitemaps ?? (await reader.sitemapsOf(home.url)) }, reader);
  // What the site itself asks to have indexed: the pages its sitemap lists.
  const listed = new Set<string>();
  for (const url of sitemap.urls) {
    const inScope = inScopeUrl(url, home.url, site);
    const key = inScope === null ? null : dedupeKey(inScope);
    if (key !== null) listed.add(key);
    enqueue(url, home.url);
  }

  let stoppedBy: CrawlOutcome["stoppedBy"] = "complete";
  // A page refused only because its share of a batch's bytes was too small
  // for it is read again alone, with the whole of what is left. Only if it
  // does not fit that either has the byte bound stopped the crawl.
  const alone: string[] = [];

  while (frontier.length + last.length > 0 || alone.length > 0) {
    if (pages.length >= maxPages) {
      stoppedBy = "page_cap";
      break;
    }
    if (reader.expired()) {
      stoppedBy = "time_budget";
      break;
    }
    if (reader.bytesLeft() <= 0) {
      stoppedBy = "byte_cap";
      break;
    }
    // Out of money: every further `recordFetch` would skip, so the crawl
    // stops reading and reports what it read. The pass's own bounds are
    // what decide whether the scan continues at all (`scan/ceilings.ts`);
    // this is only about not prefetching documents nothing will ledger.
    if (c.capHit()) break;

    const room = maxPages - pages.length;
    const candidates =
      alone.length > 0 ? alone.splice(0, 1) : take(Math.min(reader.concurrency(), room));

    // A path the site's robots.txt disallows is never read. It stays discovered — it is the site's
    // page — and is not fetched.
    const batch: string[] = [];
    for (const url of candidates) {
      if (await reader.allows(url)) batch.push(url);
    }
    if (batch.length === 0) continue;

    // Phase one: the network, in parallel, each read held to its share of
    // the bytes left and aborted at the deadline.
    const share = Math.floor(reader.bytesLeft() / batch.length);
    const outcomes = await Promise.all(batch.map((url) => reader.read(url, share)));

    // Phase two: the ledger, strictly one at a time (see the header).
    for (const { url, outcome, fetchMs } of outcomes) {
      // A read the crawl itself cut short — at its deadline, or at its share
      // of the byte bound — is a fact about this crawl, not about the page,
      // and is neither ledgered nor counted.
      if (outcome === "aborted") {
        stoppedBy = "time_budget";
        continue;
      }
      if (!outcome.ok && outcome.reason === "too_large" && share < OWN_FETCH_OPTS.maxBytes) {
        if (batch.length > 1) alone.push(url);
        else stoppedBy = "byte_cap";
        continue;
      }
      const key = dedupeKey(url);
      const stored = await ledger(c, url, outcome);
      if (key !== null && isGone(outcome)) {
        fetched.add(key);
        broken.add(key);
      }
      if (stored === null) continue;
      if (key !== null) fetched.add(key);
      // A redirect decides which page this is. A final address off the
      // customer's own site is not their page, and a final address that
      // already has a row is an alias of it: neither is a second row.
      const final = inScopeUrl(stored.url, stored.url, site);
      const finalKey = final === null ? null : dedupeKey(final);
      if (final === null || finalKey === null || rows.has(finalKey)) continue;
      rows.add(finalKey);
      seen.add(finalKey);
      // A document the ledger served from its window was not this fetch's
      // bytes, so this fetch's time is not its time.
      const timed = outcome.ok && outcome.readAt.toISOString() === stored.readAt ? fetchMs : null;
      const page = pageOf(stored.url, stored.html, site, timed, stored.headers);
      // An unread document names no page, so it settles nothing about its path's query.
      if (page === null) continue;
      // The document says which page it is. An alias is read at the address
      // it names, where that is on the site, and is no row here.
      const standing = aliasOf(final, stored.html, site);
      for (const address of [url, final]) {
        const path = withoutQuery(address);
        if (path !== null) queries.set(path, standing.alias ? "drop" : "keep");
      }
      if (standing.alias) {
        if (standing.of !== null) enqueue(standing.of, final);
        continue;
      }
      // Kept out of search on purpose: not the customer's content, and not
      // a page a check may count — unless the sitemap asks for it indexed.
      if (page.facts.noindex && !listed.has(finalKey)) {
        // The score's Content reads these rows, so only the form its own parser reads drops one.
        if (parseOnPage({ url: stored.url, html: stored.html })?.noindexAppliesToEveryReader) continue;
        page.unlisted = true;
      }
      pages.push(page);
      for (const href of anchorHrefs(stored.html)) enqueue(href, stored.url);
    }
    if (stoppedBy !== "complete") break;
  }

  if (stoppedBy === "complete" && pages.length >= maxPages) stoppedBy = "page_cap";

  // One slow read is not a slow page — a cold start reads the same. A page whose read reached the
  // bar is read once more, under the same bounds, and the checks count it only where both reads
  // agree.
  for (const page of pages) {
    if (page.fetchMs === null || page.fetchMs < SITE_ISSUES.SLOW_PAGE_MS) continue;
    if (reader.expired()) break;
    const again = await reader.read(page.url);
    page.againMs = again.outcome !== "aborted" && again.outcome.ok ? again.fetchMs : null;
  }

  return {
    pages,
    discovered: seen.size,
    stoppedBy,
    fetched: [...fetched],
    broken: [...broken],
    sitemap: sitemap.state,
    homeHtml: home.html,
  };
}
