// src/lib/locale/site.ts — the country and language stored on a site
// (`sites.country`, `sites.language`; SPEC §6, owner D66, issue 1311).
//
// One reader and one writer. What is stored is the founder's answer at
// setup where they gave one, else what a pass read of the site. A stored
// pair is held to the list on the way out: a row that names a pair the
// list does not hold reads as none.
//
// The database is reached only when a row is read or written, never when
// this module is imported, so a caller that imports it needs no binding.
import { COUNTRIES, DEFAULT_LOCALE, localeOf, type Locale } from "./locales";
import { areaOf } from "./place";
import { siteLocaleStore, type Row } from "./site-store";

/** The site's stored locale, or `null` where none is stored yet. */
export async function readStoredLocale(siteId: string): Promise<Locale | null> {
  let row: Row | null;
  try {
    row = await siteLocaleStore().read(siteId);
  } catch (error) {
    throw new Error(`readStoredLocale: ${error instanceof Error ? error.message : String(error)}`);
  }
  const locale = row === null ? null : localeOf(row.country, row.language);
  if (locale === null) return null;
  // D67 (issue 1318): a business that serves one place is measured there.
  const market = row?.market;
  const area = typeof market === "object" && market !== null ? areaOf((market as { area?: unknown }).area) : null;
  if (area === null || area.place === null) return locale;
  // A town looked up in another country was chosen for the old pair, and is not where this one is measured.
  const location = area.place.location;
  if (location !== undefined && !location.endsWith(`,${COUNTRIES[locale.country].location}`)) return locale;
  return { ...locale, place: area.place };
}

/** The locale a site's pages are researched and written in. A failed read throws, so the step is retried rather than a
 *  German page written in English. */
export async function writingLocale(siteId: string): Promise<Locale> {
  return (await readStoredLocale(siteId)) ?? DEFAULT_LOCALE;
}

/**
 * The locale a site is shown and measured in: the stored one, else the
 * United States in English — what every site was measured in before D66. A
 * read that fails answers the same, and says so in the log.
 */
export async function siteLocale(siteId: string): Promise<Locale> {
  try {
    return await writingLocale(siteId);
  } catch (error) {
    console.log(
      JSON.stringify({ event: "site_locale_unreadable", siteId, because: error instanceof Error ? error.message : String(error) })
    );
    return DEFAULT_LOCALE;
  }
}

/** `readOf` is given by a pass, whose reading never replaces a country saved meanwhile. */
export async function writeSiteLocale(siteId: string, locale: Locale, readOf?: string): Promise<void> {
  try {
    await siteLocaleStore().write(siteId, locale, readOf);
  } catch (error) {
    throw new Error(`writeSiteLocale: ${error instanceof Error ? error.message : String(error)}`);
  }
}
