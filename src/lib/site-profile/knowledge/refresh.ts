// SPEC §5 — the pages the business's facts were read from, read again before a page is written from them.
import { KNOWLEDGE_BASE, SITE_PROFILE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { readsAsUnread } from "@/lib/locale/language";
import { siteLocale } from "@/lib/locale/site";
import { OWN_FETCH_SOURCE, siteDocumentOf, toStoredDocument } from "@/lib/measure/own-fetch";
import { readMeasuredText } from "@/lib/measure/text";
import { textRowOf } from "@/lib/measure/text-store";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { dedupeKey } from "../crawl-address";
import { pageOf, type CrawledPage } from "../crawl-page";
import { BoundedReader, DEFAULT_PORTS, ledger, type CrawlPorts } from "../crawl-reader";
import { markSiteRead, readSiteProfile, writeSiteProfile } from "../store";
import { deriveVoice, voicePages } from "../summary";
import type { SiteProfile } from "../types";
import { buildKnowledge, ownPages } from "./build";
import type { KnowledgePage } from "./extract";
import { isReadForFacts, listedPages } from "./priority";
import { readStoredKnowledge } from "./store";

type ChangedPage = CrawledPage & { whole: string };

/** The held pages whose words are no longer the ones held, each stored as it now reads. One that does not answer, moved, or
 *  came back an empty shell is not among them, so what was read of it stands. `answered` counts the pages read. Bounded as the crawl is. */
async function changedPages(c: CostContext, a: { domain: string; pages: readonly KnowledgePage[] }, ports: CrawlPorts): Promise<{ changed: Map<string, ChangedPage>; answered: number }> {
  const reader = new BoundedReader(ports, Date.now() + SITE_PROFILE.CRAWL_MS), site = registrableDomain(a.domain);
  const changed = new Map<string, ChangedPage>();
  let answered = 0;
  try {
    await reader.paceBy(a.pages[0]!.url);
    const queue = [...a.pages];
    while (queue.length > 0 && !reader.expired() && reader.bytesLeft() > 0) {
      const batch = queue.splice(0, reader.concurrency());
      const reads = await Promise.all(batch.map(async (held) => ((await reader.allows(held.url)) ? { held, ...(await reader.read(held.url)) } : null)));
      // One at a time: the ledger holds one reservation in flight.
      for (const read of reads) {
        if (read === null || read.outcome === "aborted" || !read.outcome.ok || dedupeKey(read.outcome.url) !== dedupeKey(read.held.url)) continue;
        // Stored under the address it is held by, so the new read replaces the old one.
        const outcome = { ...read.outcome, url: read.held.url }, document = siteDocumentOf(toStoredDocument(outcome));
        const text = document === null ? "" : textRowOf(OWN_FETCH_SOURCE, document).text;
        if (document === null || text.length < KNOWLEDGE_BASE.PAGE_MIN_CHARS) continue;
        answered += 1;
        if (text === read.held.text) continue;
        const page = pageOf(document.url, document.html, site, null, document.headers);
        if (page === null || page.unread !== undefined || (await ledger(c, page.url, outcome, 0)) === null) continue;
        changed.set(page.url, { ...page, whole: text });
      }
    }
  } finally {
    reader.close();
  }
  return { changed, answered };
}

/** The profile's rows for the changed pages, and its products, claims and voice off the site as it now reads. */
async function refreshProfile(c: CostContext, siteId: string, profile: SiteProfile, held: readonly KnowledgePage[], changed: ReadonlyMap<string, ChangedPage>): Promise<void> {
  const inventory = profile.inventory.map(({ hours, ...row }) => {
    const page = changed.get(row.url), open = page === undefined ? hours : page.hours;
    return { ...row, ...(page === undefined ? {} : { title: page.title, h1: page.h1 }), ...(open === undefined ? {} : { hours: [...open] }) };
  });
  const words = new Map([...held.map((page) => [page.url, page.text] as const), ...[...changed].map(([url, page]) => [url, page.whole] as const)]);
  const served = inventory.flatMap((row) => (words.has(row.url) ? [{ ...row, text: words.get(row.url)!.slice(0, SITE_PROFILE.PAGE_SAMPLE_CHARS) }] : []));
  const reading = await deriveVoice(c, { domain: profile.domain, pages: voicePages(served, []), tier: "weekly", locale: await siteLocale(siteId) });
  const read = reading.kind === "unmeasured" || readsAsUnread(reading.value.voice.text, reading.value.voice.tone) ? null : reading.value;
  await writeSiteProfile({ ...profile, inventory, ...(read === null ? {} : { products: read.products, claims: read.claims, voice: read.voice }) });
}

/** What a re-read starts from: the stored profile and facts, and the held pages it asks again. `null` where there is nothing to
 *  re-read: no facts yet, or a site only a browser can draw. */
export async function heldForReread(a: { siteId: string; domain: string }) {
  const [profile, stored] = await Promise.all([readSiteProfile(a.domain), readStoredKnowledge(a.domain)]);
  if (profile === null || stored.readAt === null) return null;
  // A page only a browser draws is held as drawn: its plain read says nothing new, and a drawn one is the weekly pass's to buy.
  const served = (await readMeasuredText({ siteId: a.siteId, newest: true, customerOnly: true })).filter((page) => page.rendered !== true && page.text.length >= KNOWLEDGE_BASE.PAGE_MIN_CHARS);
  const pages = listedPages(ownPages(served, a.domain), profile.inventory).filter((page) => isReadForFacts(page.url));
  return pages.length === 0 ? null : { profile, stored, served, pages, factsAt: new Date(stored.readAt) };
}

/** Brings the stored facts up to the site as it stands. A page whose words did not change is asked nothing. */
export async function refreshKnowledge(c: CostContext, a: { siteId: string; domain: string }, ports: CrawlPorts = DEFAULT_PORTS): Promise<void> {
  const held = await heldForReread(a);
  if (held === null) return;
  const { profile, stored, served, pages, factsAt } = held;
  const { changed, answered } = await changedPages(c, { domain: a.domain, pages }, ports);
  if (changed.size > 0) await refreshProfile(c, a.siteId, profile, pages, changed);
  // Read since the facts were, or left unread by a call that failed: a run cut off here is finished by the next one.
  const owed = served.some((page) => page.measuredAt > factsAt) || stored.pages.some((page) => page.hash === "");
  if (changed.size > 0 || owed) await buildKnowledge(c, { siteId: a.siteId, domain: a.domain, newest: true });
  // Last, so a screen that waits for the read finds its facts stored.
  if (answered > 0) await markSiteRead(a.domain);
  console.log(JSON.stringify({ event: "site_facts_refreshed", domain: a.domain, held: pages.length, answered, changed: changed.size, owed }));
}
