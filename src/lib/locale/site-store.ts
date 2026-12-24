// src/lib/locale/site-store.ts — where a site's country and language are kept: the `sites` row, reached only when read or written.
import type { Locale } from "./locales";

/** Where the pair is kept. */
export interface SiteLocaleStore {
  /** `market` is the site's stored market, which holds where it serves
   *  (`sites.market.area`, D67); a store that holds none leaves it out. */
  read(siteId: string): Promise<{ country: unknown; language: unknown; market?: unknown } | null>;
  /** `readOf` is the address a pass read the pair off: it is written only while the site stands there with no country stored. */
  write(siteId: string, locale: Locale, readOf?: string): Promise<void>;
}

export interface Row {
  country: unknown;
  language: unknown;
  market?: unknown;
}

async function client() {
  const { dbAdmin } = await import("@/lib/db");
  return dbAdmin();
}

const sitesRow: SiteLocaleStore = {
  async read(siteId) {
    const { data, error } = await (await client()).from("sites").select("country, language, market").eq("id", siteId).limit(1);
    if (error !== null) throw new Error(error.message);
    return data?.[0] ?? null;
  },
  async write(siteId, locale, readOf) {
    const update = (await client()).from("sites").update({ country: locale.country, language: locale.language }).eq("id", siteId);
    const { error } = await (readOf === undefined ? update : update.eq("domain", readOf).is("country", null));
    if (error !== null) throw new Error(error.message);
  },
};

export function siteLocaleStore(): SiteLocaleStore {
  return sitesRow;
}
