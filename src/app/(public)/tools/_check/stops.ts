// What can keep a home page off Google, by Google's own documented rules: whether it opens, whether robots.txt lets
// Googlebot read it, whether it asks not to be listed, and which address it names as its main one.
// https://developers.google.com/search/docs/essentials/technical
import type { HTMLElement } from "node-html-parser";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { parseMarkup } from "@/lib/markup";
import { readPageFacts } from "@/lib/site-issues";
import { ADDRESS_MAX, linesOf, tooFewWords, wordsIn } from "./lines";
import type { SitePage } from "./read";
import { letsIn, type SiteRules } from "./site";

/** One thing that can keep the page off Google, the most certain first. */
export type Stop =
  | { readonly kind: "rules" }
  | { readonly kind: "noindex" }
  | { readonly kind: "canonical"; readonly address: string }
  /** Google also runs a page's scripts, so little text as served is a likely cause and not a certain one. */
  | { readonly kind: "words"; readonly words: number };

export interface Stops {
  readonly stops: readonly Stop[];
  readonly words: number;
  /** Google stops reading a site whose robots.txt answers with a server error, and we cannot tell for how long it has. */
  readonly rulesUnread: boolean;
}

/** The tool's answer about one website. */
export interface Listed extends Stops {
  readonly url: string;
  /** The site's rules keep our reader out, so only they were read. */
  readonly closed: boolean;
  readonly noSitemap: boolean;
}

/** The other website a page names as its main address. Google ignores a canonical outside the head, and two that disagree. */
function otherSite(root: HTMLElement, url: string): string | null {
  const named = new Set<string>();
  for (const link of root.querySelectorAll("head link[rel]")) {
    if (!/(?:^|\s)canonical(?:\s|$)/i.test(link.getAttribute("rel") ?? "")) continue;
    const href = link.getAttribute("href") ?? "";
    if (href.length > ADDRESS_MAX) continue;
    try {
      named.add(new URL(href.trim(), url).toString());
    } catch {
      // An address no browser reads names nothing.
    }
  }
  const [address] = named;
  if (named.size !== 1 || address === undefined) return null;
  const site = registrableDomain(address);
  return site !== null && site !== registrableDomain(url) ? address : null;
}

/** `null` where the page could not be parsed, so nothing is claimed of it. */
export function whatStopsGoogle(home: SitePage, rules: SiteRules): Stops | null {
  const root = parseMarkup(home.html);
  const facts = readPageFacts(home.url, home.html, home.headers["x-robots-tag"]);
  if (root === null || facts === null) return null;
  const text = linesOf(root).join("\n");
  const words = wordsIn(text);
  const address = otherSite(root, home.url);
  const stops: Stop[] = [];
  if (!letsIn(rules, "Googlebot", home.url)) stops.push({ kind: "rules" });
  if (facts.noindex) stops.push({ kind: "noindex" });
  if (address !== null) stops.push({ kind: "canonical", address });
  if (tooFewWords(text)) stops.push({ kind: "words", words });
  return { stops, words, rulesUnread: !rules.ok };
}
