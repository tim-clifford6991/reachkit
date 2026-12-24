// The addresses a site's own sitemaps list.
import type { CostContext } from "@/lib/costs";
import { elementsOf } from "@/lib/measure/parse";
import { absoluteUrl } from "./crawl-address";
import { isGone, ledger, type BoundedReader } from "./crawl-reader";

/** `absent` is a read with nothing in it (a 404, or a document with no
 *  `<loc>`); `unreadable` is a read that did not come back, or a sitemap
 *  robots.txt declares in a form not read here (gzip, plain text, a feed). */
export type SitemapState = "found" | "absent" | "unreadable";

/** How many sitemap documents one crawl will read: the site's own
 *  declarations from `robots.txt`, plus the conventional address, plus one
 *  level of children where those turn out to be a sitemap index. Bounded
 *  here rather than pinned in `constants.ts` because it is this module's
 *  own discovery budget and no customer promise is stated over it: a site
 *  whose index lists forty child sitemaps still has a hundred-page bound,
 *  and the frontier is full long before the tenth child is read. */
const MAX_SITEMAP_DOCUMENTS = 8;

const SITEMAP_INDEX_RE = /<sitemapindex\b/i;

/** The site's own sitemaps: what `robots.txt` declared, plus the
 *  conventional address, plus one level of children where a document turns
 *  out to be an index. Every read is ledgered like any other own document.
 *  A site with no sitemap simply yields nothing here, and the internal-link
 *  walk is the whole of its discovery. */
export async function sitemapUrls(
  c: CostContext,
  a: { homeUrl: string; sitemaps: readonly string[] },
  reader: BoundedReader
): Promise<{ urls: readonly string[]; state: SitemapState }> {
  const queue: string[] = [];
  const requested = new Set<string>();
  const push = (url: string): void => {
    if (requested.has(url) || requested.size >= MAX_SITEMAP_DOCUMENTS) return;
    requested.add(url);
    queue.push(url);
  };

  for (const declared of a.sitemaps) push(declared);
  const conventional = absoluteUrl("/sitemap.xml", a.homeUrl);
  if (conventional !== null) push(conventional);

  const found: string[] = [];
  let declaresOne = false;
  let unreadable = false;
  let index = 0;
  while (index < queue.length) {
    if (reader.expired() || reader.bytesLeft() <= 0) break;
    const url = queue[index++];
    if (url === undefined) break;

    const { outcome } = await reader.read(url);
    if (outcome === "aborted") {
      index--;
      break;
    }
    const stored = await ledger(c, url, outcome);
    if (stored === null) {
      // A 404 or 410 is a plain "no sitemap here". Anything else — a
      // timeout, a refusal, a server error — is a read that did not come
      // back, and says nothing about whether one exists.
      if (!isGone(outcome)) unreadable = true;
      continue;
    }

    const locs = locElements(stored.html);
    if (locs.length === 0 && a.sitemaps.includes(url)) unreadable = true;
    if (SITEMAP_INDEX_RE.test(stored.html)) {
      if (locs.length > 0) declaresOne = true;
      for (const child of locs) push(child);
      continue;
    }
    if (locs.length > 0) declaresOne = true;
    for (const loc of locs) found.push(loc);
  }
  // A deadline or the byte bound that cut the queue short leaves addresses
  // unread.
  if (index < queue.length) unreadable = true;
  const state: SitemapState = declaresOne ? "found" : unreadable ? "unreadable" : "absent";
  return { urls: found, state };
}

/** `<loc>` values, in document order. */
function locElements(xml: string): readonly string[] {
  const out: string[] = [];
  for (const loc of elementsOf(xml, ["loc"])) {
    if (loc.attrs !== "") continue; // a sitemap's `<loc>` carries none
    const value = decodeEntities(loc.inner.trim());
    if (value.length > 0) out.push(value);
  }
  return out;
}

/** The five named entities a sitemap's `<loc>` realistically carries, plus
 *  numeric references. The HTML a page carries is read by `node-html-parser`. */
function decodeEntities(value: string): string {
  // A CDATA wrapper is XML's quoting and no part of the address.
  const bare = value.startsWith("<![CDATA[") && value.endsWith("]]>") ? value.slice(9, -3).trim() : value;
  return bare
    .replace(/&(?:amp|AMP);/g, "&")
    .replace(/&(?:lt|LT);/g, "<")
    .replace(/&(?:gt|GT);/g, ">")
    .replace(/&(?:quot|QUOT);/g, '"')
    .replace(/&(?:apos|#0*39);/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d{1,6});/g, (_whole, code: string) => String.fromCodePoint(Number(code)));
}
