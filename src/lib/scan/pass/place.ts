// src/lib/scan/pass/place.ts — where a pass is: the report's locale and the site's.
import { DEFAULT_LOCALE, type Locale } from "@/lib/locale/locales";
import { listingLocaleOf } from "@/lib/locale/listing";
import type { DomainMeasurement } from "@/lib/measure";
import type { ReportLocale } from "../report";

/** What the report records of where it was measured: nothing for the United States in English with no fallback. */
export function reportLocale(m: DomainMeasurement): ReportLocale | null {
  const usual = m.locale.country === DEFAULT_LOCALE.country && m.locale.language === DEFAULT_LOCALE.language;
  const place = m.locale.place;
  const alsoServes = m.alsoServes ?? [];
  const guessed = m.localeBasis === "default";
  if (usual && !guessed && m.localeFellBack === null && place === undefined && alsoServes.length === 0) return null;
  const listing = guessed ? listingLocaleOf(m.ownRankedRows) : null;
  return {
    country: m.locale.country,
    language: m.locale.language,
    // The town the pass was measured in, which the measurement line names.
    ...(place === undefined ? {} : { place }),
    ...(m.localeFellBack === null ? {} : { fellBack: m.localeFellBack }),
    ...(alsoServes.length === 0 ? {} : { alsoServes }),
    ...(guessed ? { basis: "default" as const } : {}),
    ...(listing === null || listing.country === m.locale.country ? {} : { listingReads: listing.country }),
  };
}

/** What a pass stores as the site's market where the founder set none: what it read of the site, else the country its listing reads as, never a guess. */
export function readSiteLocale(m: DomainMeasurement): Locale | null {
  return m.localeBasis === "default" ? listingLocaleOf(m.ownRankedRows) : m.locale;
}
