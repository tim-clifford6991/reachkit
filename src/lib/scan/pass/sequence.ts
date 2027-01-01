// src/lib/scan/pass/sequence.ts — the six stages in order, each caught at its own stage.
import { promptSiteName } from "@/lib/market/prompts/names";
import { writeSiteLocale } from "@/lib/locale/site";
import type { RecordPage } from "@/lib/site-profile/own-record";
import { measureDomain, withMeasuredPages, type DomainMeasurement } from "@/lib/measure";
import { enterStage, exitStage, type StageName } from "../stages";
import { attempt, failed, type StageArgs, summaryAt } from "./sections";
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
  if (a.siteId !== undefined) {
    try {
      const { readLivePages } = await import("@/lib/known-content/ours");
      ours = await readLivePages(a.siteId);
    } catch (error) {
      console.log(JSON.stringify({ event: "live_pages_unread", because: error instanceof Error ? error.message : String(error) }));
    }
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

/** Nothing ends a stage early: a paid pass's ceilings are read between calls. */
const never = (): boolean => false;

async function stagesOf(a: StageArgs, crawl: SiteCrawl): Promise<void> {
  const { scanId, bounds, cost, domain, sections } = a;

  /** Entry, recorded on the scan's own log and reported to the optional
   *  durable hook, in that order and never one without the other. */
  const enter = async (stage: StageName): Promise<void> => {
    await enterStage(scanId, stage);
    await a.onStage?.(stage);
  };
  const exit = (stage: StageName): Promise<void> => exitStage(scanId, stage, summaryAt(stage, a));

  if (bounds.stopNow() !== null) return;
  await enter("reading_your_site");
  // A business with no website is read from its own record; one that cannot be read ends the stage, and nothing is fetched in its place.
  let record: RecordPage | null = null;
  const measurement = await attempt("reading_your_site", async () => {
    if (a.siteId !== undefined) record = await (await import("@/lib/site-profile/own-record")).recordAsSite(cost, { siteId: a.siteId, domain });
    return measureDomain(
      cost,
      {
        domain,
        at: a.startedAt,
        tier: a.tier,
        ...(a.locale === undefined ? {} : { locale: a.locale }),
        ...(a.sinceDays === undefined ? {} : { ownWindowDays: a.sinceDays }),
        ...(a.siteId === undefined ? {} : { listingDecides: true }),
      },
      (record as RecordPage | null)?.ports
    );
  });
  if (!failed(measurement)) sections.measurement = measurement;
  await exit("reading_your_site");
  const siteLocale = failed(measurement) || measurement.homeRefusal !== null ? null : readSiteLocale(measurement);
  if (siteLocale !== null && a.siteId !== undefined && a.locale === undefined) {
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
        ...(a.siteId === undefined ? {} : { siteId: a.siteId }),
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
  await exit("reading_access_rules");

  if (bounds.stopNow() !== null) return;
  await enter("reading_your_market");
  await readMarket(a, never);
  await exit("reading_your_market");

  if (bounds.stopNow() !== null) return;
  await enter("checking_your_presence");
  await sizeTrackedRivals(a);
  await exit("checking_your_presence");

  if (bounds.stopNow() !== null) return;
  await enter("asking_the_twelve");
  // Beside the twelve, not after them: a standard-queue ask costs its wait however many are queued, so asking together costs no time.
  await Promise.all([askTheTwelve(a), askThePageQuestions(a, never), askTheMarketPrompts(a), askTheTrackedPrompts(a)]);
  await exit("asking_the_twelve");

  // Scoring buys nothing and is synchronous (§6.6's "zero extra cost"), so it is not raced. Its one purchase, `sizeSerpRivals`, is here because the twelve's
  // top tens first exist now; it runs only where `sizesRivals` says so. A ceiling met during the asks still scores what they bought; only the purchase is skipped.
  if (bounds.stopNow() !== null) {
    await crawl.reading;
    score(a);
    return;
  }
  await enter("scoring");
  await Promise.all([sizeSerpRivals(a), crawl.reading]);
  score(a);
  await exit("scoring");
}
