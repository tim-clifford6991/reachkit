// SPEC §5 — a business whose homepage we keep has no website to read. What it saved on Your Business stands in the pass's hands
// as its home page: written from the record each time, never fetched, so our own page is never read back as a fact.
import type { CostContext } from "@/lib/costs";
import type { MeasurePorts } from "@/lib/measure";
import { recordOwnPage, type StoredDocument } from "@/lib/measure/own-fetch";
import { visibleText } from "@/lib/measure/parse";
import { localeTag } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import { readHomepage } from "@/lib/market/homepage-store";
import { escapeHtml } from "@/lib/publish/render/markdown";
import { homeIdentity } from "@/lib/publish/destinations/hosted/home";
import { rankedKeywords } from "@/lib/vendors/dataforseo";
import type { CrawledPage } from "./crawl-page";
import { writeSiteProfile, writeSiteReading } from "./store";

/** A line a page may quote: closed, as a sentence on a site would be. */
const closed = (line: string): string => (/[.!?]$/.test(line) ? line : `${line}.`);

export interface RecordPage {
  name: string;
  page: Pick<CrawledPage, "url" | "title" | "h1" | "text">;
  /** What the measurement reads in place of the network. */
  ports: MeasurePorts;
}

/** Keeps the record as this pass's home page and as the site's profile, and hands it over; `null` for a business with a website. */
export async function recordAsSite(c: CostContext, a: { siteId: string; domain: string }): Promise<RecordPage | null> {
  if ((await readHomepage(a.siteId)) === null) return null;
  const [{ name, line, own }, locale] = await Promise.all([homeIdentity(a), siteLocale(a.siteId)]);
  const url = `https://${a.domain}/`, readAt = new Date();
  const p = (text: string | null): string => (text === null ? "" : `<p>${escapeHtml(text)}</p>`);
  const schema = { "@context": "https://schema.org", "@type": own.address === null ? "Organization" : "LocalBusiness", name, url, ...(own.address === null ? {} : { address: own.address }) };
  const html = [
    `<html lang="${localeTag(locale)}"><head><title>${escapeHtml(name)}</title><link rel="canonical" href="${url}">`,
    line === null ? "" : `<meta name="description" content="${escapeHtml(line)}">`,
    `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script></head><body><main><h1>${escapeHtml(name)}</h1>`,
    p(line === null ? null : closed(line)),
    ...[own.place, own.area, own.address, own.phone, ...own.hours].map(p),
    own.offers.length === 0 ? "" : `<ul>${own.offers.map((offer) => `<li>${escapeHtml([offer.name, offer.price].filter(Boolean).join(": "))}</li>`).join("")}</ul>`,
    ...own.asks.map((ask) => `<h2>${escapeHtml(ask.question)}</h2>${p(closed(ask.answer))}`),
    "</main></body></html>",
  ].join("");
  const document: StoredDocument = { url, status: 200, html, bytes: Buffer.byteLength(html), readAt: readAt.toISOString() };
  // No older copy is served: what the business changed since stands in every read after this one.
  await recordOwnPage(c, { cacheKey: url, freshnessDays: 0, run: async () => document });
  await writeSiteProfile({ domain: a.domain, siteName: name, products: own.offers.map((offer) => offer.name), claims: [], voice: null, inventory: [], pagesRead: 0, refreshedAt: readAt });
  await writeSiteReading(a.domain, { products: own.offers.map((offer) => offer.name) });
  return {
    name,
    page: { url, title: name, h1: line ?? name, text: visibleText(html) },
    ports: {
      fetchDocument: async (at) => ({ ok: true, status: 200, url: at, html, bytes: document.bytes, readAt, headers: {} }),
      readRobots: async (origin) => ({ ok: true, origin, readAt, disallowsAll: false, disallowedAgents: {}, sitemaps: [], absent: true }),
      rankedKeywords,
    },
  };
}
