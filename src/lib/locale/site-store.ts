// src/lib/locale/site-store.ts — where a site's country and language are kept: the `sites` row, reached only when read or written.
import type { Locale } from "./locales";

/** Where the pair is kept. */
export interface SiteLocaleStore {
  /** `market` is the site's stored market, which holds where it serves
   *  (`sites.market.area`, D67); a store that holds none leaves it out. */
  read(siteId: string): Promise<{ country: unknown; language: unknown; market?: unknown } | null>;
  write(siteId: string, locale: Locale): Promise<void>;
}

export interface Row {
  country: unknown;
  language: unknown;
  market?: unknown;
}

interface MinimalClient {
  from(table: "sites"): {
    select(columns: string): {
      eq(column: string, value: string): { limit(n: number): PromiseLike<{ data: Row[] | null; error: { message: string } | null }> };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

async function client(): Promise<MinimalClient> {
  const { dbAdmin } = await import("@/lib/db");
  return dbAdmin() as unknown as MinimalClient;
}

const sitesRow: SiteLocaleStore = {
  async read(siteId) {
    const { data, error } = await (await client()).from("sites").select("country, language, market").eq("id", siteId).limit(1);
    if (error !== null) throw new Error(error.message);
    return data?.[0] ?? null;
  },
  async write(siteId, locale) {
    const { error } = await (await client()).from("sites").update({ country: locale.country, language: locale.language }).eq("id", siteId);
    if (error !== null) throw new Error(error.message);
  },
};

export function siteLocaleStore(): SiteLocaleStore {
  return sitesRow;
}
