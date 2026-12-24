// src/lib/market/infer/rival-home.ts — where a rival is kept (issue 1417),
// apart from the model calls in `./infer` so a stored rival set can be read
// again without loading them (issue 1426).
import { ownOf } from "@/lib/host";
import { isListingAddress, isOwnDomain, isPlatformDomain, nameSpellings, registrableDomain } from "@/lib/market/rivals/domains";
import { spelledAlike } from "@/lib/spelling";
import { evidenceDomains, type MarketEvidence } from "./evidence";

function isListed(domain: string): boolean {
  return isPlatformDomain(domain) || isListingAddress(domain);
}

/** Whether a listed domain is the named company's own: "CHECK24" at
 *  `check24.de`, "Google Calendar" at `google.com`, never "HabitNow" there. */
function ownsListed(rival: { domain: string; name: string }): boolean {
  const label = registrableDomain(rival.domain)?.split(".")[0] ?? "";
  const words = rival.name.trim().split(/\s+/);
  return label !== "" && words.some((_, i) => spelledAlike(words.slice(0, i + 1).join(""), label));
}

/**
 * Where a named product is kept (issue 1417): at its own domain, a listed
 * one too where the company is the listing itself, or — named at a store page, a directory entry or a platform — at the site the
 * evidence gives it (`ownSiteOf`), else nowhere (`null`). The conclusion
 * reads it for each candidate, and the re-score (issue 1426) for each rival
 * already stored.
 */
export function rivalHome(rival: { domain: string; name: string }, evidence: MarketEvidence): string | null {
  return isListed(rival.domain) && !ownsListed(rival) ? ownSiteOf(rival.name, evidence) : registrableDomain(rival.domain);
}

/**
 * A product's own site, where what this pass read gives one (issue 1417):
 * the address an answer links its name to, else a domain the answers cite
 * or the top tens hold whose name is its name. The one given most often,
 * the first given on a tie; never a listing, a platform or the site itself.
 * `null` where nothing read gives one.
 */
export function ownSiteOf(name: string, evidence: MarketEvidence): string | null {
  const wanted = nameSpellings(name).filter((spelling) => spelling.length >= 3);
  if (wanted.length === 0) return null;
  const isIt = (text: string): boolean => nameSpellings(text).some((spelling) => wanted.includes(spelling));
  const tally = new Map<string, number>();
  const count = (hostOrUrl: string): void => {
    const domain = registrableDomain(hostOrUrl);
    if (domain === null || isPlatformDomain(hostOrUrl) || isListingAddress(hostOrUrl) || isOwnDomain(domain, ownOf(evidence))) return;
    tally.set(domain, (tally.get(domain) ?? 0) + 1);
  };
  for (const answer of evidence.answers) {
    for (const [, text, url] of (answer.excerpt ?? "").matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
      if (text !== undefined && url !== undefined && isIt(text)) count(url);
    }
  }
  if (tally.size === 0) {
    for (const domain of evidenceDomains(evidence)) if (isIt(domain.split(".")[0] ?? "")) count(domain);
  }
  let best: string | null = null;
  for (const [domain, times] of tally) if (best === null || times > (tally.get(best) ?? 0)) best = domain;
  return best;
}
