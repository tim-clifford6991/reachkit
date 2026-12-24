// What one document says once read: its text, its links, and whether it is a
// page of its own or an alias of another address.
import { type HTMLElement } from "node-html-parser";
import { parseMarkup } from "@/lib/markup";
import { SITE_PROFILE } from "@/lib/config/constants";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { unreadPageOf } from "@/lib/measure/blank-page";
import { prose } from "@/lib/measure/prose";
import { readPageFacts, type PageIssueFacts } from "@/lib/site-issues/facts";
import { absoluteUrl, dedupeKey, inScopeUrl, sameAddress, withoutQuery } from "./crawl-address";
import { hoursInMarkup } from "./knowledge/hours";
import { profilesOn } from "./profiles";
import { derivePurpose } from "./purpose";

/** One page the crawl read, before anything is decided about it. `text` is
 *  the page's visible text, cut to `SITE_PROFILE.PAGE_SAMPLE_CHARS` — the
 *  voice prompt's share of one page, never the whole document. */
export interface CrawledPage {
  url: string;
  title: string;
  h1: string;
  text: string;
  /** Why the page holds none of the site's words (`unreadPageOf`): no
   *  market is read off it. Absent on a page of the site's own. */
  unread?: "bot_protection" | "home_wordless";
  /** What SPEC §9's technical-issue checks read off this page. */
  facts: PageIssueFacts;
  /** The in-scope pages this page links to, as crawl identities
   *  (`dedupeKey`), once each. */
  links: readonly string[];
  /** Those of `links` this page reaches only through an anchor whose `rel`
   *  asks search engines not to follow it (`nofollow`, `sponsored`, `ugc`;
   *  issue 1511). Absent reads as none. */
  unfollowed?: readonly string[];
  /** Issue 1509: on a page whose purpose is `about` (an about or team
   *  page), its visible text at more length and the profile pages it links:
   *  what tells whether it names a page's author, and their own profiles. */
  about?: { text: string; profiles: readonly string[] };
  /** How long this crawl's own fetch of the document took, or `null` where
   *  no fetch was timed (a document handed over or served from the cache). */
  fetchMs: number | null;
  /** Issue 1550: a second timed read of a page whose first read reached
   *  `SITE_ISSUES.SLOW_PAGE_MS` — `null` where it did not come back. Absent
   *  on every page whose first read was quick or untimed. */
  againMs?: number | null;
  /** The opening hours its structured data gives; absent where it gives none. */
  hours?: readonly string[];
  /** Kept out of search on purpose, in no sitemap: a row, and no fault. */
  unlisted?: true;
}

/** Anchor `href`s, in document order, raw. Scope is decided by the caller
 *  so one rule serves sitemap entries and links alike. */
export function anchorHrefs(html: string): readonly string[] {
  return anchorsOf(html).map((anchor) => anchor.href);
}

/** A `rel` that asks search engines not to follow the link. */
const UNFOLLOWED_REL_RE = /(?:^|\s)(?:nofollow|sponsored|ugc)(?:\s|$)/i;

/** Every anchor's address, and whether its `rel` lets a search engine
 *  follow it. */
function anchorsOf(html: string | HTMLElement): readonly { href: string; followed: boolean }[] {
  const root = typeof html === "string" ? parseMarkup(html) : html;
  if (root === null) return [];
  return root.querySelectorAll("a[href]").flatMap((anchor) => {
    const href = (anchor.getAttribute("href") ?? "").trim();
    return href === "" ? [] : [{ href, followed: !UNFOLLOWED_REL_RE.test(anchor.getAttribute("rel") ?? "") }];
  });
}

/** The document's `<link rel="canonical">`, absolute; `null` where it
 *  declares none or one that is not an address. */
function canonicalOf(html: string, url: string): string | null {
  const link = (parseMarkup(html)?.querySelectorAll("link[rel]") ?? [])
    .find((tag) => /(?:^|\s)canonical(?:\s|$)/i.test(tag.getAttribute("rel") ?? ""));
  const value = (link?.getAttribute("href") ?? "").trim();
  return value === "" ? null : absoluteUrl(value, url);
}

/** Whether the document at `url` is a page of its own or an alias of
 *  another address. Its canonical decides; where it declares none, a query
 *  string is not part of a page's address, so a variant is an alias of the
 *  address without it. `of` is the address to read instead, `null` where
 *  that address is not on this site. */
export function aliasOf(url: string, html: string, site: string | null): { alias: false } | { alias: true; of: string | null } {
  const canonical = canonicalOf(html, url);
  if (canonical !== null) {
    if (sameAddress(canonical, url)) return { alias: false };
    return { alias: true, of: inScopeUrl(canonical, url, site) };
  }
  const path = withoutQuery(url);
  return path === null ? { alias: false } : { alias: true, of: path };
}

/** One read page, parsed. Never throws: a document that carries no title
 *  and no `h1` yields empty strings, which is the truth about it; `null`
 *  where the document was not read. */
export function pageOf(
  url: string,
  html: string,
  site: string | null,
  fetchMs: number | null,
  headers: Readonly<Record<string, string>> = {}
): CrawledPage | null {
  const root = parseMarkup(html);
  const facts = readPageFacts(url, html, headers["x-robots-tag"]);
  const read = prose(html);
  if (root === null || facts === null || read === null) return null;
  const { links, unfollowed } = linkSets(url, root, site);
  const title = firstText(root, "title");
  const h1 = firstText(root, "h1");
  const text = read.text;
  const about = derivePurpose({ url, title, h1 }) === "about";
  const unread = unreadPageOf(html);
  const hours = hoursInMarkup(root, url);
  return {
    url,
    title,
    h1,
    text: text.slice(0, SITE_PROFILE.PAGE_SAMPLE_CHARS),
    ...(unread === null ? {} : { unread }),
    facts,
    links,
    ...(hours.length === 0 ? {} : { hours }),
    ...(unfollowed.length === 0 ? {} : { unfollowed }),
    ...(about ? { about: { text: text.slice(0, SITE_PROFILE.ABOUT_TEXT_CHARS), profiles: profilesOn(html, url) } } : {}),
    fetchMs,
  };
}

/** The pages a document links to, and those it links only through an
 *  anchor search engines are asked not to follow. */
function linkSets(url: string, html: string | HTMLElement, site: string | null): { links: string[]; unfollowed: string[] } {
  const links = new Set<string>();
  const followed = new Set<string>();
  for (const anchor of anchorsOf(html)) {
    const target = inScopeUrl(anchor.href, url, site);
    const key = target === null ? null : dedupeKey(target);
    if (key === null) continue;
    links.add(key);
    if (anchor.followed) followed.add(key);
  }
  const own = dedupeKey(url);
  if (own !== null) links.delete(own);
  return { links: [...links], unfollowed: [...links].filter((key) => !followed.has(key)) };
}

/** The pages of `domain` a document links to, as crawl identities, once
 *  each: what the crawl's own rows carry, for a document it did not read. */
export function ownLinks(url: string, html: string, domain: string): readonly string[] {
  return linkSets(url, html, registrableDomain(domain)).links;
}

/** The first `selector` element's text, entities decoded, whitespace collapsed; "" where there is none. */
function firstText(root: HTMLElement, selector: string): string {
  return (root.querySelector(selector)?.text ?? "").replace(/\s+/g, " ").trim();
}
