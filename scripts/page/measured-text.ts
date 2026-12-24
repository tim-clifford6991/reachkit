// scripts/page/measured-text.ts — the reads the run replaces: the site's pages, and its country and language.
//
// `scripts/page.mjs` aliases this module over `@/lib/measure/text`
// for the run only, so the grounding read gets the
// snapshot's pages instead of a Postgres read. What they then do with the
// pages is the product's own code. The signatures are the real module's.
import type { MeasuredText } from "../../src/lib/measure/text";

type Served = { siteId: string; domain: string; pages: MeasuredText[]; country?: string; language?: string };
let current: Served | null = null;

/** The domain being written for. One at a time: the run is sequential. */
export function servePages(a: Served | null): void {
  current = a === null ? null : { ...a, pages: ordered(a.pages) };
}

/** `@/lib/locale/site-store`, for the run. */
export const siteLocaleStore = () => ({ read: async () => current });

function ordered(pages: readonly MeasuredText[]): MeasuredText[] {
  return [...pages].sort((a, b) => {
    const byDate = a.measuredAt.getTime() - b.measuredAt.getTime();
    if (byDate !== 0) return byDate;
    return a.url < b.url ? -1 : a.url > b.url ? 1 : 0;
  });
}

export async function readMeasuredText(a: { siteId: string; scanId?: string }): Promise<MeasuredText[]> {
  return current !== null && a.siteId === current.siteId ? current.pages : [];
}

export async function readDomainText(domain: string): Promise<MeasuredText[]> {
  return current !== null && domain === current.domain ? current.pages : [];
}
