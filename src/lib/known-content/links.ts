// SPEC §7 — "New pages link to known content where it helps the reader".
//
// Which of the pages the site already has a new page may link to. Pure, and
// four conditions, each of which is a way a link can be wrong rather than a
// preference:
//
//   **On this site.** Every candidate's host must be the customer's own
//   domain or a subdomain of it — the hosted destination serves from one.
//
//   **Not itself.** A page does not link to itself, so an update's own
//   address is dropped.
//
//   **Not a legal page.** A privacy notice answers no reader's question. Our
//   own pages are never one, whatever their subject.
//
//   **Related.** Its title shares a subject word with the page being
//   written; an unrelated page is never offered to fill the list.
//
// Ranked by how much the candidate's words share with the page being
// written, then newest first — a link earns its place by being about
// something near, and between two equally near pages the newer one is the
// better read.
import { KNOWN_CONTENT } from "@/lib/config/constants";
import { onSite, urlKey } from "@/lib/generate/links/select";
import { sameWord } from "@/lib/generate/links/text";
import { topicWords } from "@/lib/generate/rules/gaps";
import { derivePurpose } from "@/lib/site-profile/purpose";
import { topicSimilarity } from "./similarity";
import type { KnownPage } from "./store";

/** One link a page may carry: an address and the words to link with, which
 *  are the page's own title and never a sentence of ours. */
export interface KnownLink {
  url: string;
  label: string;
  source: KnownPage["source"];
}

export interface LinkQuery {
  /** The customer's own domain. Nothing outside it is a candidate. */
  domain: string;
  /** What the page being written is about — its target search, its title,
   *  or both. */
  about: string;
  /** The address of the page being written, where it has one. */
  selfUrl?: string | null;
  /** How many links to offer. Bounded by `KNOWN_CONTENT.LINKS_MAX`. */
  max?: number;
}

function vetted(page: KnownPage, q: LinkQuery, self: string | null): boolean {
  if (page.title.trim() === "") return false;
  if (!onSite(page.url, q.domain)) return false;
  if (page.source === "site" && derivePurpose({ url: page.url, title: page.title, h1: "" }) === "legal") return false;
  const key = urlKey(page.url);
  return key !== null && key !== self;
}

/**
 * The known pages a page about `about` may link to, best first.
 *
 * This is the function `guidesBlock()` is given "which pages" from: every entry is vetted,
 * live and on the customer's own site.
 */
export function knownLinkTargets(pages: readonly KnownPage[], q: LinkQuery): KnownLink[] {
  const self = q.selfUrl == null ? null : urlKey(q.selfUrl);
  const seen = new Set<string>();
  const subject = [...topicWords(q.about)];
  const related = (page: KnownPage): boolean => [...topicWords(page.title)].some((held) => subject.some((word) => sameWord(word, held)));
  return pages
    .filter((page) => vetted(page, q, self))
    .filter(related)
    .map((page) => ({ page, score: topicSimilarity(q.about, page.title) }))
    .sort(
      (x, y) =>
        y.score - x.score ||
        (y.page.publishedAt?.getTime() ?? 0) - (x.page.publishedAt?.getTime() ?? 0)
    )
    .filter(({ page }) => {
      const key = urlKey(page.url);
      if (key === null || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, Math.min(q.max ?? KNOWN_CONTENT.LINKS_MAX, KNOWN_CONTENT.LINKS_MAX))
    .map(({ page }) => ({ url: page.url, label: page.title.trim(), source: page.source }));
}

