// The pricing page a home document names and how a stored page read is read,
// apart from `index.ts` so the re-score, which reaches no network and loads no vendor, reads them
// as a pass does.
import { parseMarkup } from "@/lib/markup";
import { hostOf } from "@/lib/host";
import { pagePathAlternation } from "@/lib/locale/language";
import { BOT_PROTECTION, notTheSiteOf } from "./challenge";
import { measured, measuredZero, unmeasured, type Measured } from "./measured";
import { isStoredDocument, type StoredDocument } from "./own-fetch";
import { MARKUP_OPTIONS, parseOnPage, type OnPageFacts } from "./parse";

/** A read document as its facts: `zero` when it parsed to nothing (no headings, no visible text). */
export function factsOf(document: StoredDocument, at: Date): Measured<OnPageFacts> {
  const facts = parseOnPage({ url: document.url, html: document.html });
  if (facts === null) return unmeasured("undeterminable", at);
  const isEmpty = facts.headings === 0 && facts.visibleChars === 0;
  return isEmpty ? measuredZero(facts, at) : measured(facts, at);
}

/** A document's facts and its markup; a document too large to read is read as one that could not be read. */
export function readOf(document: StoredDocument, at: Date): { facts: Measured<OnPageFacts>; html: string | null } {
  const facts = factsOf(document, at);
  return { facts, html: facts.kind === "unmeasured" ? null : document.html };
}

/** Re-stamps a read's `at` to the pass's one date. The document's own
 *  `readAt` survives in the `fetches` row; the verdict carries one date. */
export function stampedAt<T>(m: Measured<T>, at: Date): Measured<T> {
  return m.kind === "unmeasured" ? { kind: "unmeasured", reason: m.reason, at } : { kind: m.kind, value: m.value, at };
}

// ── Pricing-page detection over the home document's own links ───────────
//
// BUILD §6.4: "no crawling — the page set is only URLs we already hold … or construct by name". The
// pricing page is the one page §6.7 step 1 reads beside the home, found by its link on the home
// document: the first anchor on the same host, `www.` or not, whose path's last segment is a
// pricing word. Deterministic — document order, first match. The other supported languages name the
// same page in their own words.
const PRICING_PATH_RE = new RegExp(`(?:^|/)(?:pricing|prices?|plans|${pagePathAlternation("pricing")})/?$`, "i");

export function detectPricingUrl(html: string, homeUrl: string): string | null {
  let home: URL;
  try {
    home = new URL(homeUrl);
  } catch {
    return null;
  }
  for (const anchor of parseMarkup(html, MARKUP_OPTIONS)?.querySelectorAll("a[href]") ?? []) {
    const href = anchor.getAttribute("href") ?? "";
    if (!href) continue;
    try {
      const resolved = new URL(href, home);
      if (hostOf(resolved.hostname) !== hostOf(home.hostname)) continue;
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (!PRICING_PATH_RE.test(resolved.pathname)) continue;
      resolved.hash = "";
      const candidate = resolved.toString();
      if (candidate === home.toString()) continue;
      return candidate;
    } catch {
      // Not a resolvable URL — never a candidate, never a throw.
    }
  }
  return null;
}

export function homeUrlOf(domain: string): string {
  return `https://${domain}/`;
}

/** A stored own-document read (`fetches.payload`) as the facts Content reads
 *  off it, mapped as a pass maps its own read: a refusal, a protection's
 *  page or an error answer is no reading of the site. Dated `at`. */
export function storedFactsOf(payload: unknown, at: Date): Measured<OnPageFacts> {
  if (!isStoredDocument(payload)) return unmeasured("undeterminable", at);
  const not = notTheSiteOf(payload);
  if (not !== null) return unmeasured("undeterminable", at, not.kind === "protection" ? BOT_PROTECTION : undefined);
  return stampedAt(factsOf(payload, at), at);
}
