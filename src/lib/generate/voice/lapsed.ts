// SPEC §7 *Two pools of facts*: a free offer stands on the word of the home page, the prices or the business itself.
// Named only elsewhere on the site, it may be over, and a page that offers it sends its reader to nothing.
import { languagePack } from "@/lib/locale/language";
import { LANGUAGES, type Language } from "@/lib/locale/locales";
import { escapeRegExp } from "@/lib/regexp";
import type { StoredKnowledge } from "@/lib/site-profile/knowledge/types";
import { derivePurpose } from "@/lib/site-profile/purpose";

const FREE = `(?<!\\p{L})(?:${(Object.keys(LANGUAGES) as Language[]).map((language) => languagePack(language).title.free).join("|")})\\p{L}*`;
/** What is free, up to where its name ends: "scan" of "Free scan: see where you stand". */
const FREE_OFFER_RE = new RegExp(`${FREE}\\s+(\\p{L}[\\p{L}\\p{N}'’ -]*)`, "iu");

/** "Your scan and first page are free" offers it as well: the two stand near each other in one sentence. */
const NEAR = `[^.!?"]{0,40}(?<!\\p{L})`;

/** One pattern for each free offer only the site's other pages name; `said` is what the business told us itself. */
export function lapsedOffers(stored: StoredKnowledge, said: unknown): RegExp[] {
  const standing = JSON.stringify([said, stored.pages.filter((page, at) => at === 0 || derivePurpose({ url: page.url, title: "", h1: "" }) === "pricing").map((page) => page.reading)]);
  const named = stored.pages.flatMap((page) => page.reading.offerings).flatMap((offering) => FREE_OFFER_RE.exec(offering.name)?.[1]?.trim().replace(/s$/i, "").toLowerCase() ?? []);
  return [...new Set(named)].map((offer) => new RegExp(`${FREE}${NEAR}${escapeRegExp(offer)}|(?<!\\p{L})${escapeRegExp(offer)}${NEAR}${FREE}`, "iu")).filter((offer) => !offer.test(standing));
}
