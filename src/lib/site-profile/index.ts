// SPEC.md §2 Rules ("The scan builds the site profile") · §5 Rules ("The site profile is confirmed
// here") · §12.
//
// The profile's one order of calls: crawl the site, give every page it
// read a purpose, read the site's name, and store the lot under the domain.
//
// **One run per scan** (§2's "Bounded: 100 pages, one run per scan"):
// `src/lib/scan/run.ts` calls this once, inside the stage that already
// read the site. The weekly pass is that same pipeline, so
// "refreshed on the weekly pass" needs no second scheduler and no second
// door — it is the same call, under the weekly cap.
//
// **A crawl that read nothing stores nothing** and answers `null`: an empty inventory written over a
// good one would delete a real reading.
//
// **The crawl does not infer.** What the business sells, claims and sounds like is the brief's
// (`src/lib/market/infer/brief.ts`), which a paid pass reads off these pages.
//
// This module never writes `sites.voice_text`. Seeding the customer's own
// field from the derived voice is `adoptVoiceText`'s, called where a site
// and its account are known.
import type { Locale } from "@/lib/locale/locales";
import type { CostContext } from "@/lib/costs";
import type { Tier } from "@/lib/measure";
import { SITE_PROFILE } from "@/lib/config/constants";
import { crawlSite, type CrawlOutcome } from "./crawl";
import { asItStands } from "./crawl-reader";
import { derivePurpose } from "./purpose";
import { brandName, imageAlts, publishedNames } from "./site-name";
import { writeFullLogo, writeMainSite, writeSiteLogo, writeSiteProfile } from "./store";
import { readMainSite } from "./main-site";
import type { OurPages } from "@/lib/known-content/ours";
import { captureLogo } from "./logo";
import { captureFullLogo } from "./full-logo";
import type { InventoryRow, SiteProfile } from "./types";

export { readSiteProfile, writeSiteReading, adoptVoiceText, saveVoiceText, saveWritingVoice, readSiteLogo } from "./store";
export { iconWorthy } from "./logo";
export { type CrawlOutcome } from "./crawl";
export { type SiteProfile } from "./types";

interface ProfileArgs {
  domain: string;
  homeUrl: string;
  /** The home address on the website's other name, where the pass found that alone answers. */
  openedAt?: string;
  homeHtml: string | null;
  sitemaps: readonly string[];
  tier: Tier;
  /** The site's country and language: what was read of the site is recorded in its own language.
   * Absent is the United States in English. */
  locale?: Locale;
}

/** The pages ReachKit wrote on this domain, or `null` where they could not
 *  be read. */
async function oursOn(domain: string): Promise<OurPages | null> {
  try {
    const { readOurPages } = await import("@/lib/known-content/ours");
    return await readOurPages({ domain });
  } catch (error) {
    console.log(JSON.stringify({ event: "site_ours_unread", domain, because: String(error) }));
    return null;
  }
}

/**
 * Builds one site's profile and stores it, handing back the crawl it read as well — SPEC §9's
 * technical-issue checks run over exactly that set, so the scan reads the site once and both
 * consumers share the one run.
 */
export async function buildSiteProfileWithCrawl(
  c: CostContext,
  a: ProfileArgs
): Promise<{ profile: SiteProfile | null; crawl: CrawlOutcome }> {
  // The hosts ReachKit serves pages at are ours, so the crawl records links to them and does not
  // spend the site's pages reading them.
  const ours = await oursOn(a.domain);
  const crawl = await crawlSite(a.tier === "deep" ? asItStands(c, a.homeUrl) : c, {
    domain: a.domain,
    homeUrl: a.homeUrl,
    ...(a.openedAt === undefined ? {} : { openedAt: a.openedAt }),
    homeHtml: a.homeHtml ?? "",
    sitemaps: a.sitemaps,
    maxPages: SITE_PROFILE.MAX_PAGES,
    ...(ours === null ? {} : { skipHosts: ours.hosts }),
    ...(a.locale === undefined ? {} : { locale: a.locale }),
  });

  // Nothing read is nothing stored. Not an empty profile: an inventory of
  // zero pages written over last week's hundred would be this module
  // deleting a measurement, and §2's "records what it has" is about a
  // small site, never about a failed crawl.
  if (crawl.pages.length === 0) return { profile: null, crawl };

  const inventory: readonly InventoryRow[] = crawl.pages.map((page) => ({
    url: page.url,
    title: page.title,
    h1: page.h1,
    purpose: derivePurpose({ url: page.url, title: page.title, h1: page.h1 }),
    ...(page.hours === undefined ? {} : { hours: [...page.hours] }),
  }));

  // The name, read rather than asked for: the home document — the caller's, or the one the crawl
  // read — and otherwise the home page's own title, which the crawl always has as row one.
  const published = [...publishedNames(a.homeHtml ?? ""), ...publishedNames(crawl.homeHtml ?? ""), crawl.pages[0]?.title];

  const profile: SiteProfile = {
    domain: a.domain,
    // The brand, never a title's tagline; where it is the domain's label, cased as the site's logo and titles case it.
    siteName: brandName(published, a.domain, [
      ...imageAlts(a.homeHtml ?? ""),
      ...imageAlts(crawl.homeHtml ?? ""),
    ]),
    products: [],
    claims: [],
    voice: null,
    inventory,
    pagesRead: inventory.length,
    refreshedAt: new Date(),
  };

  await writeSiteProfile(profile);

  // What ties the content host to the main site — its canonical home, its own Organization, the
  // profiles it links and whether its own pages link the content host — off what this pass already
  // read. A write that fails is not the profile's failure.
  const home = crawl.pages[0];
  if (home !== undefined) {
    try {
      const read = readMainSite({ domain: a.domain, homeUrl: home.url, homeHtml: crawl.homeHtml ?? a.homeHtml, pages: crawl.pages, ours });
      await writeMainSite(a.domain, read);
    } catch (error) {
      console.log(JSON.stringify({ event: "site_main_unstored", because: error instanceof Error ? error.message : String(error) }));
    }
  }

  // The site's own mark for the gallery and the landing's strip, and its full logo beside it, read
  // together off the same home document: 0¢ and inside one `SITE_LOGO.BUDGET_MS`. A logo that could
  // not be stored is not the profile's failure.
  const homeHtml = a.homeHtml ?? crawl.homeHtml;
  if (homeHtml !== null && homeHtml !== "") {
    const unstored = (error: unknown): void =>
      console.log(JSON.stringify({ event: "site_logo_unstored", because: error instanceof Error ? error.message : String(error) }));
    const [logo, full] = await Promise.all([
      captureLogo({ html: homeHtml, homeUrl: a.openedAt ?? a.homeUrl }),
      captureFullLogo({ html: homeHtml, homeUrl: a.openedAt ?? a.homeUrl, company: profile.siteName ?? a.domain, domain: a.domain }),
    ]);
    if (logo !== null) await writeSiteLogo(a.domain, logo).catch(unstored);
    if (full !== null) await writeFullLogo(a.domain, full.kept).catch(unstored);
  }
  return { profile, crawl };
}
