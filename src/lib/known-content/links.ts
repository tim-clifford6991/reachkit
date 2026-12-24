// SPEC §7 (2026-09-20, #928) — "New pages link to known content where it
// helps the reader", and "the existing page is linked from related pages".
//
// Which of the pages the site already has a new page may link to. Pure, and
// five conditions, each of which is a way a link can be wrong rather than a
// preference:
//
//   **Live.** A draft of ours in review is a topic the site holds and is
//   not an address: linking to one is a link to
//   nothing. `live` and an address, both.
//
//   **On this site.** Every candidate's host must be the customer's own
//   domain or a subdomain of it — the hosted destination serves from one.
//   This is what makes "never another site's pages" a property of the code:
//   a row of somebody else's could only get into the index through a source
//   that read it, and this refuses it again on the way out.
//
//   **Not itself.** A page does not link to itself, so an Improve target's
//   own address is dropped.
//
//   **Not a legal page.** A privacy notice answers no reader's question. Our
//   own pages are never one, whatever their subject.
//
//   **Related.** Its title or a heading shares a subject word with the page
//   being written; an unrelated page is never offered to fill the list.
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
import type { KnownPage } from "./types";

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

function vetted(page: KnownPage, q: LinkQuery, self: string | null): page is KnownPage & { url: string } {
  if (!page.live || page.url === null || page.title.trim() === "") return false;
  if (!onSite(page.url, q.domain)) return false;
  if (page.source === "site" && derivePurpose({ url: page.url, title: page.title, h1: "" }) === "legal") return false;
  const key = urlKey(page.url);
  return key !== null && key !== self;
}

/**
 * The known pages a page about `about` may link to, best first.
 *
 * This is the function #973's `guidesBlock()` mint is given "which pages"
 * from: every entry is vetted, published and on the customer's own site.
 */
export function knownLinkTargets(pages: readonly KnownPage[], q: LinkQuery): KnownLink[] {
  const self = q.selfUrl == null ? null : urlKey(q.selfUrl);
  const seen = new Set<string>();
  const subject = [...topicWords(q.about)];
  const related = (page: KnownPage): boolean => [page.title, ...page.headings.slice(0, KNOWN_CONTENT.HEADINGS_COMPARED)].some((text) => [...topicWords(text)].some((held) => subject.some((word) => sameWord(word, held))));
  return pages
    .filter((page) => vetted(page, q, self))
    .filter(related)
    .map((page) => ({
      page,
      score: Math.max(
        topicSimilarity(q.about, page.title),
        ...page.headings.slice(0, KNOWN_CONTENT.HEADINGS_COMPARED).map((h) => topicSimilarity(q.about, h))
      ),
    }))
    .sort(
      (x, y) =>
        y.score - x.score ||
        (y.page.publishedAt?.getTime() ?? 0) - (x.page.publishedAt?.getTime() ?? 0)
    )
    .filter(({ page }) => {
      const key = urlKey(page.url ?? "");
      if (key === null || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, Math.min(q.max ?? KNOWN_CONTENT.LINKS_MAX, KNOWN_CONTENT.LINKS_MAX))
    .map(({ page }) => ({ url: page.url as string, label: page.title.trim(), source: page.source }));
}

