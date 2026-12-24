// src/lib/market/infer/evidence.ts — what the market is concluded from
// (#1185): the site's own words, how AI answers in its market read, and the
// searches it and its market's top tens are found for.
//
// Pure and bounded: the caller hands over what a pass already holds, and
// this trims it to one prompt's worth. Nothing here buys anything.

import { EVIDENCE_BOUNDS } from "@/lib/config/constants";
import { hostOf } from "@/lib/host";
import type { PlaceSignals } from "@/lib/locale/place";
import { isAccountPage } from "@/lib/site-profile/knowledge/priority";
import { derivePurpose } from "@/lib/site-profile/purpose";

/** One page of the site, as the crawl read it. */
export interface EvidencePage {
  url: string;
  title: string;
  text: string;
}

/** One measured question and the domains its AI answers cited. */
export interface EvidenceAnswer {
  question: string;
  citedDomains: readonly string[];
  namesSite: boolean;
  /** The start of the answer's own text, where the pass kept it — a buyer
   *  prompt's (#1195): an answer names products it does not link. */
  excerpt?: string;
}

/** One search the site ranks for. */
export interface EvidenceSearch {
  keyword: string;
  position: number;
}

/** One domain of the measured top tens, with how often it appeared and the
 *  title of one of its results. */
export interface EvidenceTopTen {
  domain: string;
  appearances: number;
  title: string;
}

export interface MarketEvidence {
  /** What the home page's structured data states of the business's address
   *  (SPEC §6, owner D67, issue 1318). Absent where it states nothing. */
  stated?: PlaceSignals;
  /** True where a measured search showed the site itself in Google's local
   *  pack (issue 1370): Google reads it as a business of that place. */
  ownLocalPack?: boolean;
  domain: string;
  /** The other domain the site's home page answers at (`ownOf`). */
  answersAt?: string;
  siteName: string | null;
  /** The home page's title and first heading — what the site leads with. */
  headline: string | null;
  /** The category the answers, top tens and searches below were measured
   *  under — the guess they were bought for, which may be the wrong one.
   *  `null` where nothing says. */
  measuredUnder: string | null;
  pages: readonly EvidencePage[];
  products: readonly string[];
  claims: readonly string[];
  answers: readonly EvidenceAnswer[];
  ownSearches: readonly EvidenceSearch[];
  topTens: readonly EvidenceTopTen[];
}

const CAREERS_PAGE = /\/(careers|jobs|karriere|stellenangebote)(\/|$|\?)/i;

/** The order a page earns its place in the prompt: the home page, then the
 *  pages that say what is sold, then the rest. `null` for one that says
 *  nothing about it: a legal page, a sign-in, a vacancy. */
function pageRank(url: string): number | null {
  const purpose = derivePurpose({ url, title: "", h1: "" });
  if (purpose === "legal" || isAccountPage(url) || CAREERS_PAGE.test(url)) return null;
  if (/^https?:\/\/[^/]+\/?(?:[?#]|$)/i.test(url)) return 0;
  if (purpose === "pricing") return 1;
  if (purpose === "features" || purpose === "product" || purpose === "about") return 2;
  return purpose === "blog" || purpose === "contact" ? 4 : 3;
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return space > max * 0.6 ? cut.slice(0, space) : cut;
}

/** The evidence as one prompt carries it. */
export function boundEvidence(e: MarketEvidence): MarketEvidence {
  const seen = new Set<string>();
  const candidates = e.pages
    .flatMap((page) => {
      const rank = pageRank(page.url);
      return rank === null ? [] : [{ page, rank }];
    })
    .filter(({ page: p }) => {
      // One page per address without its query: a listing's sort orders
      // are the same page.
      const key = p.url.split("?")[0]?.replace(/\/$/, "") ?? p.url;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ page }) => page);

  const pages: EvidencePage[] = [];
  let budget = EVIDENCE_BOUNDS.allPageChars;
  for (const page of candidates) {
    if (pages.length >= EVIDENCE_BOUNDS.pages || budget <= 0) break;
    const text = clip(page.text, Math.min(EVIDENCE_BOUNDS.pageChars, budget));
    budget -= text.length;
    pages.push({ url: page.url, title: clip(page.title, EVIDENCE_BOUNDS.itemChars), text });
  }

  const items = (list: readonly string[]): string[] =>
    list.slice(0, EVIDENCE_BOUNDS.listItems).map((item) => clip(item, EVIDENCE_BOUNDS.itemChars));

  return {
    ...(e.stated === undefined || Object.keys(e.stated).length === 0 ? {} : { stated: e.stated }),
    ...(e.ownLocalPack === true ? { ownLocalPack: true } : {}),
    domain: e.domain,
    ...(e.answersAt === undefined ? {} : { answersAt: e.answersAt }),
    siteName: e.siteName,
    headline: e.headline === null ? null : clip(e.headline, EVIDENCE_BOUNDS.itemChars * 2),
    measuredUnder: e.measuredUnder,
    pages,
    products: items(e.products),
    claims: items(e.claims),
    answers: e.answers.slice(0, EVIDENCE_BOUNDS.answers).map((a) => ({
      question: clip(a.question, EVIDENCE_BOUNDS.itemChars),
      citedDomains: a.citedDomains.slice(0, EVIDENCE_BOUNDS.domainsPerAnswer),
      namesSite: a.namesSite,
      ...(a.excerpt === undefined ? {} : { excerpt: clip(a.excerpt, EVIDENCE_BOUNDS.excerptChars) }),
    })),
    ownSearches: [...e.ownSearches]
      .sort((a, b) => a.position - b.position)
      .slice(0, EVIDENCE_BOUNDS.ownSearches),
    topTens: [...e.topTens]
      .sort((a, b) => b.appearances - a.appearances)
      .slice(0, EVIDENCE_BOUNDS.topTens)
      .map((t) => ({ ...t, title: clip(t.title, EVIDENCE_BOUNDS.itemChars) })),
  };
}

/** Every domain the evidence itself names — a rival on one of these was
 *  seen in the market, not only recalled. */
export function evidenceDomains(e: MarketEvidence): Set<string> {
  const out = new Set<string>();
  for (const a of e.answers) for (const d of a.citedDomains) out.add(hostOf(d));
  for (const t of e.topTens) out.add(hostOf(t.domain));
  return out;
}
