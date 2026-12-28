// SPEC §1 Our own report only — the live examples and the founder's
// line, read from stored rows at render.
//
// ReachKit is its own customer: its pages are published like any site's,
// and each carries the byline setup recorded. So the newest live page of
// ReachKit's own site is the real published page `/how-it-works` links to,
// and its byline is who `/about` says builds the product. That is the row
// the article itself prints (`drafts.attribution`), read the way the
// article reads it (`personOf`), so the two cannot name different people.
//
// **Nothing stored, nothing said.** A deployment with no such site, no live
// page, or a database that does not answer draws neither line.
import { PREVIEW_HOST_SUFFIX } from "@/lib/config/constants";
import { ownNewestPage, type OwnNewestPage } from "@/lib/brand/founder";
import { hasPublicReport } from "@/lib/scan/removal";

/** ReachKit's own domain. */
const OWN_DOMAIN = PREVIEW_HOST_SUFFIX;

/** The only reports the site may feature: our own, and later customers who
 *  consented. A third-party brand without consent is a legal risk. Each is
 *  linked only while its address shows a report, so the link never opens a refusal. */
const EXAMPLE_REPORT_DOMAINS: readonly string[] = [OWN_DOMAIN];

/** The first approved domain with a public report, or `null`. */
async function exampleReport(): Promise<string | null> {
  for (const domain of EXAMPLE_REPORT_DOMAINS) if (await hasPublicReport(domain)) return domain;
  return null;
}

export interface LiveExamples extends OwnNewestPage {
  /** The domain of a report anyone can open, or `null`. */
  report: string | null;
}

const NONE: OwnNewestPage = Object.freeze({ page: null, founder: null });

export async function readLiveExamples(): Promise<LiveExamples> {
  const [report, own] = await Promise.all([
    exampleReport().catch(() => null),
    ownNewestPage().catch(() => NONE),
  ]);
  return { report, page: own.page, founder: own.founder };
}
