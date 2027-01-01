// src/lib/scan/pass/sequence.ts — the six stages in order, each caught at its own stage.
import { promptSiteName } from "@/lib/market/prompts/names";
import { writeSiteLocale } from "@/lib/locale/site";
import type { RecordPage } from "@/lib/site-profile/own-record";
import { measureDomain, withMeasuredPages, type DomainMeasurement } from "@/lib/measure";
import { logStage, type StageName } from "../stages";
import { attempt, failed, type StageArgs } from "./sections";
import { readSiteLocale } from "./place";
import { readMarket } from "./market";
import { sizeSerpRivals, sizeTrackedRivals } from "./rivals";
import { askTheTwelve } from "./serps";
import { askTheMarketPrompts, askThePageQuestions, askTheTrackedPrompts } from "./prompts";
import { score } from "./compose";

/** The six stages in `STAGES` order, both pass ceilings re-checked between. Stages two and four report reads
 *  that arrive with stage one's single `measureDomain` call; the order is kept, only when a stage is reported differs.
 *  The site's crawl may run beside the market; the pass waits for it so the report holds its site issues. */
export async function runStages(a: StageArgs): Promise<void> {
  const crawl: SiteCrawl = { reading: Promise.resolve() };
  try {
    await stagesOf(a, crawl);
  } finally {
    await crawl.reading;
  }
}

/** The score's Content over the site's measured pages (ReachKit's live pages newest first, then the crawl's), up to the tier's allowance.
 *  An unreadable list of our pages leaves the crawl's to stand alone. */
async function measuredContent(a: StageArgs, m: DomainMeasurement, crawled: readonly string[]): Promise<DomainMeasurement["drivers"]["answerability"]> {
  let ours: readonly string[] = [];
  try {
    const { readLivePages } = await import("@/lib/known-content/ours");
    ours = await readLivePages(a.siteId);
  } catch (error) {
    console.log(JSON.stringify({ event: "live_pages_unread", because: error instanceof Error ? error.message : String(error) }));
  }
  const read = await withMeasuredPages(a.cost, {
    measurement: m,
    domain: a.domain,
    tier: a.tier,
    at: a.startedAt,
    pages: [...ours, ...crawled],
    ...(a.sinceDays === undefined ? {} : { ownWindowDays: a.sinceDays }),
  });
  return read.drivers.answerability;
}

/** The crawl of the customer's own site, while it runs. */
interface SiteCrawl {
  reading: Promise<void>;
}

async function stagesOf(a: StageArgs, crawl: SiteCrawl): Promise<void> {
  const { scanId, bounds, cost, domain, sections } = a;

  /** Entry, logged and reported to the optional durable hook, in that order. */
  const enter = async (stage: StageName): Promise<void> => {
    logStage(scanId, stage, false);
    await a.onStage?.(stage);
  };
  const exit = (stage: StageName): void => logStage(scanId, stage, true);

  if (bounds.stopNow() !== null) return;
  await enter("reading_your_site");
  // A business with no website is read from its own record; one that cannot be read ends the stage, and nothing is fetched in its place.
  let record: RecordPage | null = null;
  const measurement = await attempt("reading_your_site", async () => {
    record = await (await import("@/lib/site-profile/own-record")).recordAsSite(cost, { siteId: a.siteId, domain });
    return measureDomain(
      cost,
      {
        domain,
        at: a.startedAt,
        tier: a.tier,
        ...(a.locale === undefined ? {} : { locale: a.locale }),
        ...(a.sinceDays === undefined ? {} : { ownWindowDays: a.sinceDays }),
        listingDecides: true,
      },
      (record as RecordPage | null)?.ports
    );
  });
  if (!failed(measurement)) sections.measurement = measurement;
  exit("reading_your_site");
  const siteLocale = failed(measurement) || measurement.homeRefusal !== null ? null : readSiteLocale(measurement);
  if (siteLocale !== null && a.locale === undefined) {
    // The reading is the site's from here on; a failed write costs nothing this pass, and the next pass reads the site again.
    await writeSiteLocale(a.siteId, siteLocale, domain).catch((error: unknown) =>
      console.log(
        JSON.stringify({ event: "site_locale_unwritten", because: error instanceof Error ? error.message : String(error) })
      )
    );
  }

  // A site whose home document could not be read is measured by nothing after it: the pass ends `site_unreadable` with the refusal.
  if (failed(measurement) || measurement.homeRefusal !== null) {
    bounds.siteUnreadable(failed(measurement) ? null : measurement.homeRefusal);
    return;
  }

  // The site profile: up to 100 pages from the sitemap and links, one run per scan inside the existing caps.
  // Its failure is not this stage's verdict: the profile adds nothing to the report, so it must not report `stage_undeterminable`; its own event says what happened.
  const readTheSite = async (): Promise<void> => {
    try {
      const { buildSiteProfileWithCrawl } = await import("@/lib/site-profile");
      const { readingOf } = await import("@/lib/site-issues");
      const { profile, crawl } = await buildSiteProfileWithCrawl(cost, {
        domain,
        // The home address `measureDomain` read, row one of the inventory and already in the `fetches` cache, so the crawl re-reads nothing.
        homeUrl: `https://${domain}/`,
        ...(measurement.openedAt === undefined ? {} : { openedAt: measurement.openedAt }),
        // Where bot protection answered the plain read and the vendor's browser returned the site, that document is the home page.
        homeHtml: measurement.renderedHome ?? null,
        sitemaps: measurement.robots.kind === "unmeasured" ? [] : measurement.robots.value.sitemaps,
        tier: a.tier,
        locale: measurement.locale,
      });
      const content = await measuredContent(a, measurement, crawl.pages.map((page) => page.url));
      // SPEC §9: the technical-issue checks run over exactly this crawl, nothing fetched beyond its set.
      if (!sections.sealed) {
        if (sections.measurement !== null) {
          sections.measurement = { ...sections.measurement, drivers: { ...sections.measurement.drivers, answerability: content } };
        }
        if (profile !== null) sections.siteName = promptSiteName(profile.siteName, domain);
        sections.siteCrawl = readingOf(crawl);
        sections.pagesRead = crawl.pages.map(({ url, title, h1, text, unread }) => ({ url, title, h1, text, ...(unread === undefined ? {} : { unread }) }));
      }
    } catch (error) {
      console.log(
        JSON.stringify({
          event: "site_profile_undeterminable",
          because: error instanceof Error ? error.message : String(error),
        })
      );
    }
  };
  const kept = record as RecordPage | null;
  if (kept !== null) {
    sections.siteName = promptSiteName(kept.name, domain);
    sections.pagesRead = [kept.page];
  } else if (bounds.stopNow() === null) crawl.reading = readTheSite();
  // The market is concluded from the crawled pages, so it waits for them.
  await crawl.reading;

  // Reports the access rules stage one already read: it buys nothing and
  // waits for nothing, so it has nothing to spend its budget on.
  if (bounds.stopNow() !== null) return;
  await enter("reading_access_rules");
  exit("reading_access_rules");

  if (bounds.stopNow() !== null) return;
  await enter("reading_your_market");
  await readMarket(a);
  exit("reading_your_market");

  if (bounds.stopNow() !== null) return;
  await enter("checking_your_presence");
  await sizeTrackedRivals(a);
  exit("checking_your_presence");

  if (bounds.stopNow() !== null) return;
  await enter("asking_the_twelve");
  // Beside the twelve, not after them: a standard-queue ask costs its wait however many are queued, so asking together costs no time.
  await Promise.all([askTheTwelve(a), askThePageQuestions(a), askTheMarketPrompts(a), askTheTrackedPrompts(a)]);
  exit("asking_the_twelve");

  // Scoring buys nothing and is synchronous (§6.6's "zero extra cost"), so it is not raced. Its one purchase, `sizeSerpRivals`, is here because the twelve's
  // top tens first exist now. A ceiling met during the asks still scores what they bought; only the purchase is skipped.
  if (bounds.stopNow() !== null) {
    await crawl.reading;
    score(a);
    return;
  }
  await enter("scoring");
  await Promise.all([sizeSerpRivals(a), crawl.reading]);
  score(a);
  exit("scoring");
}
