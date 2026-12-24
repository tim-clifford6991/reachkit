// SPEC §9 — the nine technical-issue checks, over what the crawl read.
//
// Pure and total: no fetch, no clock, no store. The input is the site
// profile's one crawl (nothing beyond its set is read) and the access rules
// the measurement already parsed; the output is always nine issues in
// `SITE_CHECKS` order, each either a count with the set it was measured over
// or a reason it could not run.
//
// Severity, owner ruling 2026-09-14: a zero is "Nothing to fix"; a site-wide
// fault is "Critical" whenever present; a per-page count is "Worth fixing"
// from one and "Critical" at `SITE_ISSUES.CRITICAL_PAGE_SHARE` of its set.
import { AI_READER_AGENTS, SITE_ISSUES } from "@/lib/config/constants";
import type { Measured } from "@/lib/measure/measured";
import type { RobotsPolicy } from "@/lib/egress/types";
import { identityOf, type Identity } from "@/lib/business/identity";
import type { PageIssueFacts } from "./facts";
import {
  SITE_CHECKS,
  type CouldNotRun,
  type IssueSeverity,
  type IssueUnit,
  type SiteCheck,
  type SiteIssue,
  type SiteIssuesSection,
} from "./types";

/** One crawled page, as the checks need it. `links` are the in-scope pages
 *  it links to, as crawl identities; `fetchMs` is how long the crawl's own
 *  fetch took, `null` where the document came from the cache; `againMs` is
 *  the second read of a page whose first was slow (issue 1550). */
export interface CheckedPage {
  key: string;
  title: string;
  facts: PageIssueFacts;
  links: readonly string[];
  fetchMs: number | null;
  againMs?: number | null;
  unlisted?: true;
}

export interface CrawlReading {
  /** Row one is the home page. */
  pages: readonly CheckedPage[];
  /** In-scope addresses the crawl fetched that answered with an HTTP error,
   *  by crawl identity. */
  brokenKeys: ReadonlySet<string>;
  /** Every in-scope address the crawl fetched, read or broken. */
  fetchedKeys: ReadonlySet<string>;
  sitemap: "found" | "absent" | "unreadable";
  stoppedBy: "complete" | "page_cap" | "byte_cap" | "time_budget";
}

type Blocked = readonly string[];

/** The crawl's own outcome, as the checks read it. Structural, so this module
 *  does not import the crawl that imports its facts reader. */
export function readingOf(crawl: {
  pages: readonly {
    url: string;
    title: string;
    facts: PageIssueFacts;
    links: readonly string[];
    fetchMs: number | null;
    againMs?: number | null;
    unlisted?: true;
  }[];
  fetched: readonly string[];
  broken: readonly string[];
  sitemap: CrawlReading["sitemap"];
  stoppedBy: CrawlReading["stoppedBy"];
}): CrawlReading {
  return {
    pages: crawl.pages.map((page) => ({
      key: page.url,
      title: page.title,
      facts: page.facts,
      links: page.links,
      fetchMs: page.fetchMs,
      ...(page.againMs === undefined ? {} : { againMs: page.againMs }),
      ...(page.unlisted === undefined ? {} : { unlisted: page.unlisted }),
    })),
    fetchedKeys: new Set(crawl.fetched),
    brokenKeys: new Set(crawl.broken),
    sitemap: crawl.sitemap,
    stoppedBy: crawl.stoppedBy,
  };
}

function couldNot(check: SiteCheck, because: CouldNotRun): SiteIssue {
  return { check, ran: false, because };
}

function perPage(
  check: SiteCheck,
  affected: readonly string[] | number,
  over: number,
  unit: IssueUnit = "pages",
  parts?: { missing: number; duplicate: number }
): SiteIssue {
  const count = typeof affected === "number" ? affected : affected.length;
  const pages = typeof affected === "number" ? null : affected;
  const severity: IssueSeverity =
    count === 0
      ? "nothing_to_fix"
      : over > 0 && count / over >= SITE_ISSUES.CRITICAL_PAGE_SHARE
        ? "critical"
        : "worth_fixing";
  return { check, ran: true, count, over, unit, severity, pages, ...(parts ? { parts } : {}) };
}

function siteWide(
  check: SiteCheck,
  count: number,
  over: number,
  unit: IssueUnit,
  pages: readonly string[] | null = null
): SiteIssue {
  return {
    check,
    ran: true,
    count,
    over,
    unit,
    severity: count === 0 ? "nothing_to_fix" : "critical",
    pages,
  };
}

/** Whitespace-collapsed and ASCII case-folded, so "Pricing " and "pricing"
 *  are one title. */
function normalise(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/** Pages with the value missing, and pages sharing a non-empty value with
 *  another page. A page is counted once. */
function missingOrDuplicate(
  pages: readonly CheckedPage[],
  valueOf: (page: CheckedPage) => string
): { affected: readonly string[]; missing: number; duplicate: number } {
  const seen = new Map<string, number>();
  for (const page of pages) {
    const key = normalise(valueOf(page));
    if (key !== "") seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const affected: string[] = [];
  let missing = 0;
  let duplicate = 0;
  for (const page of pages) {
    const key = normalise(valueOf(page));
    if (key === "") missing++;
    else if ((seen.get(key) ?? 0) > 1) duplicate++;
    else continue;
    affected.push(page.key);
  }
  return { affected, missing, duplicate };
}

/** SPEC §9, 2026-09-29 (D14): answer readers the access rules block, plus
 *  pages whose own snippet control keeps them out of an AI answer. A blocked
 *  reader is site-wide, so Critical whenever present; with none blocked the
 *  pages follow the per-page steps. `pages` holds the snippet-controlled
 *  pages, and `over` is the readers and the pages together. */
function aiReaders(robots: Measured<RobotsPolicy>, blocked: Blocked, pages: readonly CheckedPage[]): SiteIssue {
  if (robots.kind === "unmeasured") return couldNot("ai_readers_blocked", "access_rules_unreadable");
  const unquotable = pages.filter((p) => p.facts.snippetBlocked === true).map((p) => p.key);
  const count = blocked.length + unquotable.length;
  const severity: IssueSeverity =
    count === 0
      ? "nothing_to_fix"
      : blocked.length > 0 || unquotable.length / pages.length >= SITE_ISSUES.CRITICAL_PAGE_SHARE
        ? "critical"
        : "worth_fixing";
  return {
    check: "ai_readers_blocked",
    ran: true,
    count,
    over: AI_READER_AGENTS.length + pages.length,
    unit: "ai_readers",
    severity,
    pages: unquotable,
  };
}

/** Who runs the site, over every crawled page: the strongest kind any page
 *  states (`identityOf`'s order), on the first page that states it. Absent
 *  where a page was read without the reading and none stated one. */
function siteIdentity(pages: readonly CheckedPage[]): Pick<SiteIssuesSection, "identity"> {
  const stated = pages.flatMap((p) => (p.facts.identity ? [{ ...p.facts.identity, page: p.key }] : []));
  const best = identityOf(stated.map((i) => i.type));
  if (best !== null) return { identity: stated.find((i) => i.type === best.type) ?? null };
  return pages.every((p) => p.facts.identity === null) ? { identity: null } : {};
}

/** What the report says of who runs the site. */
export type IdentityReading = { kind: "found"; type: Identity["type"] } | { kind: "none" } | { kind: "not_measured" };

/** The section's reading; on a report written before it was kept, the home
 *  page's stored types. A type there is found, and none is not measured,
 *  because no other page's types were kept. */
export function identityReading(section: SiteIssuesSection | null, homeTypes: readonly string[] | null): IdentityReading {
  if (section?.identity === null) return { kind: "none" };
  if (section?.identity !== undefined) return { kind: "found", type: section.identity.type };
  const home = homeTypes === null ? null : identityOf(homeTypes);
  return home === null ? { kind: "not_measured" } : { kind: "found", type: home.type };
}

/**
 * The nine checks.
 *
 * `crawl` is `null` where the pass never reached the crawl or it raised;
 * `blockedAgents` is the report's own list of blocked answer readers, read
 * from the same access rules, never recounted here.
 */
export function checkSite(a: {
  crawl: CrawlReading | null;
  robots: Measured<RobotsPolicy>;
  blockedAgents: Blocked;
}): SiteIssuesSection {
  const readers = aiReaders(a.robots, a.blockedAgents, a.crawl?.pages ?? []);

  if (a.crawl === null || a.crawl.pages.length === 0) {
    const because: CouldNotRun = a.crawl === null ? "crawl_not_run" : "no_pages_read";
    return {
      pagesChecked: 0,
      checkedPages: [],
      stoppedBy: a.crawl === null ? "not_run" : a.crawl.stoppedBy,
      issues: SITE_CHECKS.map((check) => (check === "ai_readers_blocked" ? readers : couldNot(check, because))),
    };
  }

  const { pages } = a.crawl;
  const total = pages.length;

  const titles = missingOrDuplicate(pages, (p) => p.title);
  const descriptions = missingOrDuplicate(pages, (p) => p.facts.metaDescription);
  const keysOf = (list: readonly CheckedPage[]): readonly string[] => list.map((p) => p.key);

  // A `noindex` home page is the whole site kept out of search.
  const noindexed = keysOf(pages.filter((p) => p.facts.noindex && p.unlisted !== true));
  const noindex =
    pages[0]?.facts.noindex === true
      ? siteWide("noindex_pages", noindexed.length, total, "pages", noindexed)
      : perPage("noindex_pages", noindexed, total);

  const sitemap =
    a.crawl.sitemap === "unreadable"
      ? couldNot("sitemap", "sitemap_unreadable")
      : siteWide("sitemap", a.crawl.sitemap === "absent" ? 1 : 0, 1, "site");

  // Issue 1550: slow only where two reads agree, and the time is kept — the
  // quicker of the two, so the figure is one both reads reached.
  const timed = pages.filter((p) => p.fetchMs !== null);
  const slowPages = timed.flatMap((p) =>
    (p.fetchMs ?? 0) >= SITE_ISSUES.SLOW_PAGE_MS && (p.againMs ?? 0) >= SITE_ISSUES.SLOW_PAGE_MS
      ? [{ key: p.key, ms: Math.min(p.fetchMs ?? 0, p.againMs ?? 0) }]
      : []
  );
  const slow =
    timed.length === 0
      ? couldNot("slow_pages", "no_timed_reads")
      : {
          ...perPage("slow_pages", slowPages.map((p) => p.key), timed.length),
          ms: slowPages.map((p) => p.ms),
        };

  // Internal link targets, counted once each, over the targets the crawl
  // actually fetched. A target beyond the crawl's set is never guessed at.
  const linked = new Set<string>();
  for (const page of pages) for (const key of page.links) linked.add(key);
  const checkedTargets = [...linked].filter((key) => a.crawl?.fetchedKeys.has(key));
  const brokenTargets = checkedTargets.filter((key) => a.crawl?.brokenKeys.has(key));
  const broken =
    linked.size > 0 && checkedTargets.length === 0
      ? couldNot("broken_links", "no_links_checked")
      : {
          ...perPage("broken_links", brokenTargets, checkedTargets.length, "links"),
          from: keysOf(pages.filter((p) => p.links.some((key) => a.crawl?.brokenKeys.has(key) && a.crawl.fetchedKeys.has(key)))),
        };

  const issues: Record<SiteCheck, SiteIssue> = {
    page_titles: perPage("page_titles", titles.affected, total, "pages", {
      missing: titles.missing,
      duplicate: titles.duplicate,
    }),
    meta_descriptions: perPage("meta_descriptions", descriptions.affected, total, "pages", {
      missing: descriptions.missing,
      duplicate: descriptions.duplicate,
    }),
    noindex_pages: noindex,
    sitemap,
    slow_pages: slow,
    broken_links: broken,
    phone_usability: perPage("phone_usability", keysOf(pages.filter((p) => !p.facts.phoneViewport)), total),
    structured_data: perPage("structured_data", keysOf(pages.filter((p) => p.facts.schemaTypes === 0)), total),
    ai_readers_blocked: readers,
  };

  return {
    pagesChecked: total,
    checkedPages: pages.map((p) => p.key),
    stoppedBy: a.crawl.stoppedBy,
    issues: SITE_CHECKS.map((check) => issues[check]),
    ...siteIdentity(pages),
  };
}
