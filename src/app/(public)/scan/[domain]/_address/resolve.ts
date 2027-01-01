// BUILD §4.1 — what one visit to /scan/{domain} resolves to, from the store
//
// The eight-row first-match order that turns a written domain into exactly one arm of
// `AddressState`. It composes `parseDomain`, the removal list and `readCurrentReport` and holds no
// SQL, no vendor call and no measurement of its own (`ARCHITECTURE.md` rule 1).
//
// **The order is the promise, and reordering it changes what a visitor is
// shown.** First match wins:
//
//   1. the segment does not parse            → `malformed`
//   2. the domain's report was removed        → `removed`
//   3. a current report exists                → `report` (+ one notice)
//   4. otherwise                              → `none`
//
// Row 2 outranks every row below it: a report withdrawn on the site owner's written request is
// shown to nobody.
//
// **Nothing here asks about the visitor**, so the page is the same for everyone.
import { BOT_PROTECTION } from "@/lib/measure/challenge";
import { isDomainRemoved, siteHolds } from "@/lib/scan/removal";
import { leadStore } from "@/lib/mail/leads/store";
import { parseDomain, type CanonicalDomain } from "@/lib/scan/domain";
import { readCurrentReport, type StoredReport } from "@/lib/scan/report";
import { hasSiteLogo } from "@/lib/site-profile/store";
import { townOutgrown } from "@/lib/scan/cards";
import type { AddressNotice, AddressState, WrittenPage } from "./state";
import { isThinFootprint } from "@/lib/scan/search-footprint";

/** At most one line beside the report, in the order the most specific true
 * thing comes first.
 *
 * An incomplete report either names every driver it could not measure or shows no notice at all —
 * there is no third state in which the sentence renders naming nothing. A report whose market was
 * never read is its own arm above that: what it would name is the consequence of the market, not
 * the cause. */
function noticeFor(a: { report: StoredReport }): AddressNotice | null {
  // The cause, where bot protection kept the reader off the site's own pages, above the market and
  // the factors it took with it.
  if (a.report.onPage.kind === "unmeasured" && a.report.onPage.because === BOT_PROTECTION) {
    return { kind: "bot_protected" };
  }
  if (a.report.correctionState === "failed_once" || a.report.correctionState === "exhausted") return { kind: "correction_failed" };
  if (a.report.stoppedReason === "site_unreadable") return { kind: "site_unreadable" };
  // The site read and its market did not, so there is no question, no answer card and no band to be
  // incomplete *about*. Falling through to `incomplete` would name whichever driver the empty
  // market took down with it — the consequence, never the cause.
  if (a.report.market.kind === "unmeasured") return { kind: isThinFootprint(a.report.market.because) ? "market_not_named" : "market_unread" };
  if (!a.report.complete) {
    // The head is destructured rather than asserted, so the notice's non-empty tuple is *proved*
    // here and the empty case cannot reach the sentence's slot. A ceiling that lands after all
    // three factors were measured leaves nothing to name: no notice, and the absent sections carry
    // their own lines.
    const [first, ...rest] = a.report.verdict.missing.map((m) => m.factor);
    if (first !== undefined) return { kind: "incomplete", unmeasured: [first, ...rest] };
  }
  return null;
}

/** The one resolution: the segment as written answers with exactly one arm, whoever asks. */
export async function resolveAddress(a: { rawSegment: string }): Promise<AddressState> {
  // 1. Malformed.
  const parsed = parseDomain(a.rawSegment);
  if (!parsed.ok) return { kind: "malformed", problem: parsed.problem, value: a.rawSegment };
  const domain: CanonicalDomain = parsed.domain;

  const [removal, shown] = await Promise.all([
    removalOf(domain),
    readCurrentReport(domain).then(
      (report) => ({ ok: true as const, report }),
      () => ({ ok: false as const })
    ),
  ]);

  // 2. Removed — outranks everything below, including a stored report.
  //
  // This arm's sentence asserts that a written removal request was received, so a read that failed is
  // not one: an outage must not tell every visitor their report was taken down at their own request.
  if (removal === "removed") return { kind: "removed", domain };

  // 3. A current report is a thing to read.
  //
  // A read that cannot be answered is not "no report": we do not know whether one exists. An unanswered
  // takedown read is unread too: a cached page must never be rebuilt from it.
  if (!shown.ok || removal === "unknown") return { kind: "refused", domain, refusal: { reason: "unavailable" } };
  const report = shown.report;
  if (report !== null) {
    // A logo read that fails draws the letter tile, never an error; a site read that fails offers no page.
    const [hasLogo, writtenPage, site] = await Promise.all([
      hasSiteLogo(domain).catch(() => false),
      writtenPageOf(report),
      siteHolds(domain).catch(() => true),
    ]);
    return {
      kind: "report",
      report,
      notice: noticeFor({ report }),
      site,
      readsDifferently: townOutgrown(report),
      hasLogo,
      ...(writtenPage === null ? {} : { writtenPage }),
    };
  }

  // A site's own scans are its customer's to read.
  if (await siteHolds(domain).catch(() => false)) return { kind: "refused", domain, refusal: { reason: "no-public-report" } };

  // 4. No report.
  return { kind: "none", domain };
}

/** R26: the scan's free page where one was written; a read that fails is the offer alone. */
async function writtenPageOf(report: StoredReport): Promise<WrittenPage | null> {
  if (!report.freePage) return null;
  const read = await leadStore().scanFirstPage(report.scanId).catch(() => null);
  return read?.ok ? read.page : null;
}

/** The takedown list's answer for this domain. A read that cannot be
 *  answered is `unknown`, never `removed`, so an outage never claims a
 *  takedown; it is unread, as a failed store read is, and the page keeps its last copy. */
async function removalOf(domain: CanonicalDomain): Promise<"removed" | "clear" | "unknown"> {
  try {
    return (await isDomainRemoved(domain)) ? "removed" : "clear";
  } catch {
    return "unknown";
  }
}
