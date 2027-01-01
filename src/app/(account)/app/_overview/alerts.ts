// SPEC §4, §9 — what waits on the customer: the page Overview's head asks about, and the technical issues the
// customer fixes, which Site Fixes lists. Both are stored readings; nothing is re-checked.
import type { CopyKey } from "@/lib/presentation/copy";
import { critical, waitsOnDestination, type NeedsYouCause } from "@/lib/publish/record/needs-you";
import { SITE_CHECK_FIX } from "@/lib/presentation/site-issues";
import { DOER_OF, type SiteCheck, type SiteIssue, type SiteIssuesSection } from "@/lib/site-issues/types";

/** A technical issue the customer fixes, as the stored reading counted it. */
export interface WaitingIssue {
  check: SiteCheck;
  count: number;
  /** The set the count was taken over — the report's own denominator. */
  over: number;
  severity: "worth_fixing" | "critical";
  /** When it was measured. */
  since: Date;
  /** The one sentence that says what to do. */
  fix: CopyKey;
  /** The addresses it is about, as stored — empty for a fault of the whole
   *  site (no sitemap, a reader blocked in `robots.txt`). */
  pages: readonly string[];
  /** Slow pages only: each page's measured time, in `pages` order. */
  ms?: readonly number[];
  /** The account's own view of this check, never the public report, which is a sales page with a
   * checkout on it. */
  href: string;
}

/** A page in `needs_attention`. */
export interface WaitingDraft {
  title: string;
  /** When it started waiting. */
  since: Date;
  /** Where the page is read. */
  href: string;
  /** Why it needs the customer; `null` where its record states no cause. */
  cause: NeedsYouCause | null;
}

/** The page Overview's head asks about, and the one control beside it. */
export interface NeedsYou {
  title: string;
  actionKey: CopyKey;
  href: string;
}

/** The page waiting longest. One whose cause the system resolves itself is never asked about. */
export function needsYouFirst(waiting: readonly WaitingDraft[], at: Date): NeedsYou | null {
  const page = waiting.filter(({ cause }) => cause === null || critical(cause, at)).sort((a, b) => a.since.getTime() - b.since.getTime())[0];
  if (page === undefined) return null;
  // A page waiting on delivery is fixed in Settings › Pages; every other cause is acted on where the page is.
  return waitsOnDestination(page.cause)
    ? { title: page.title, actionKey: "overview.alert.needs-you.action", href: "/app/settings/pages#publishing" }
    : { title: page.title, actionKey: "overview.alert.needs-you.read", href: page.href };
}

/** The account's view of the checks waiting on the customer. */
export const ISSUES_HREF = "/app/issues";

/** What the customer can act on, or `null` where the stored reading gives them nothing to act on: a
 * check with no fix sentence, a count of pages or links with no address kept, or slow pages read
 * once. */
function actionable(
  issue: Extract<SiteIssue, { ran: true }>
): { fix: CopyKey; pages: readonly string[]; ms?: readonly number[] } | null {
  const fix = SITE_CHECK_FIX[issue.check];
  if (fix === undefined) return null;
  // Broken links name the crawled pages that hold them where the report kept those.
  const pages = issue.check === "broken_links" && issue.from !== undefined && issue.from.length > 0 ? issue.from : (issue.pages ?? []);
  const named = issue.unit === "pages" || issue.unit === "links";
  if (named && pages.length === 0) return null;
  if (issue.check !== "slow_pages") return { fix, pages };
  if (issue.ms === undefined || issue.ms.length !== pages.length) return null;
  return { fix, pages, ms: issue.ms };
}

/** The stored section's issues that wait on the customer: ran, counted at
 *  least one, theirs to fix by `DOER_OF` (an older report stores an older doer), and stated with a fix and what it applies to.
 *  A projection — nothing is re-checked. */
export function waitingIssues(section: SiteIssuesSection | null, at: { measuredAt: Date }): readonly WaitingIssue[] {
  const out: WaitingIssue[] = [];
  for (const issue of section?.issues ?? []) {
    if (!issue.ran || issue.count === 0 || DOER_OF[issue.check] !== "free_fix") continue;
    if (issue.severity === "nothing_to_fix") continue;
    const act = actionable(issue);
    if (act === null) continue;
    out.push({
      check: issue.check,
      count: issue.count,
      over: issue.over,
      severity: issue.severity,
      since: at.measuredAt,
      ...act,
      href: `${ISSUES_HREF}?fix=${issue.check}`,
    });
  }
  return out;
}

/** What *Site Fixes* reads: the waiting issues, how many pages
 *  the crawl read and when. `null` figures where no reading is stored, so an
 *  unmeasured site is never stated as a count. */
export interface IssuesReading {
  issues: readonly WaitingIssue[];
  pagesChecked: number | null;
  measuredAt: Date | null;
  /** The customer's checks that could not run. */
  notRun: readonly SiteCheck[];
  /** The pages read, by address, where a split of them into fine and not is true: every page check of the
   *  customer's ran and named what it counted. `null` otherwise, and on a report that kept no addresses. */
  splittable: readonly string[] | null;
  /** A check of the customer's counted pages with a problem but kept no list of them. */
  unnamed: boolean;
}

export function issuesReading(section: SiteIssuesSection | null, measuredAt: Date | null): IssuesReading {
  // A scan with no section, or with no check that ran, measured nothing.
  if (measuredAt === null || section === null || !section.issues.some((issue) => issue.ran)) {
    return { issues: [], pagesChecked: null, measuredAt: null, notRun: [], splittable: null, unnamed: false };
  }
  const issues = waitingIssues(section, { measuredAt });
  const theirs = section.issues.filter((issue) => DOER_OF[issue.check] === "free_fix");
  const notRun = theirs.filter((issue) => !issue.ran).map((issue) => issue.check);
  // A page check not run, or a count kept without its addresses, leaves "nothing to fix" unmeasured.
  const unnamed = theirs.some(
    (issue) => issue.ran && issue.count > 0 && issue.severity !== "nothing_to_fix" && issue.unit !== "site" && !issues.some((w) => w.check === issue.check)
  );
  const unsure = unnamed || notRun.some((check) => check !== "sitemap");
  return { issues, pagesChecked: section.pagesChecked, measuredAt, notRun, splittable: unsure ? null : section.checkedPages, unnamed };
}
