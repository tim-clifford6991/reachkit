// BUILD §4.1 — what one visit to /scan/{domain} resolves to, from the store
//
// The eight-row first-match order that turns a written domain into exactly
// one arm of `AddressState`. #13 declared the union and rendered it from
// fixtures; #100 landed the pipeline and `readCurrentReport`. This is the
// join: it composes `parseDomain`, the removal list and `readCurrentReport`
// and holds no SQL, no vendor call and no measurement of its own
// (`ARCHITECTURE.md` rule 1 — an adapter over the engine's own interfaces,
// which is what DECISIONS 2026-09-05/#83 permits under `src/app/`).
//
// **The order is the promise, and reordering it changes what a visitor is
// shown.** First match wins:
//
//   1. the segment does not parse            → `malformed`
//   2. the domain's report was removed        → `removed`
//   3. a current report exists                → `report` (+ one notice, one control)
//   4. otherwise                              → `starting`
//
// Row 2 outranks every row below it and that is the whole of REQ-002 c3: a
// report withdrawn on the site owner's written request is shown to nobody,
// including the visitor whose scan would otherwise have started one.
//
// **Nothing here asks about the visitor**, so the page is the same for everyone: the press joins, refuses or claims (SPEC §2).
//
// **Nothing here starts a scan.** Row 4 hands the visitor the `starting`
// arm and `ScanProgress` posts `/api/scan` from the browser on first
// frame — REQ-001 c9's "never during server render", which keeps a
// prefetch from spending money; robots.txt shuts `/api/` to crawlers.
import { BOT_PROTECTION } from "@/lib/measure/challenge";
import { offersFreeScan } from "@/lib/scan/free-scan-offer";
import { runningFreeScanOf } from "@/lib/scan/stuck";
import { isDomainRemoved, siteHolds } from "@/lib/scan/removal";
import { leadStore } from "@/lib/mail/leads/store";
import { parseDomain, type CanonicalDomain } from "@/lib/scan/domain";
import { readCurrentReport, type StoredReport } from "@/lib/scan/report";
import { hasSiteLogo } from "@/lib/site-profile/store";
import { retryPartsOf } from "@/lib/scan/retry";
import { readsDifferently } from "@/lib/scan/derivation";
import { correctionOffer, type CorrectionOffer } from "@/lib/market/coherence/offer";
import type { AddressControl, AddressNotice, AddressState, WrittenPage } from "./state";
import { categoryOf } from "@/lib/scan/sections";
import { isThinFootprint } from "@/lib/scan/search-footprint";

/** REQ-001 c16: exactly one control that starts a new measurement, or
 *  none — never a second one beside it. The order is the precedence:
 *
 *   1. a correction that ran and produced no report offers its one retry
 *      (REQ-094 c7) — the most specific thing that just happened;
 *   2. otherwise `offersFreeScan`, the rule the claim also enforces: a
 *      report the ceilings cut short offers "measure what's missing" once
 *      (REQ-001 c14), and one old enough or awaiting its market offers
 *      "measure again" (REQ-001 c15);
 *   3. otherwise none. */
function controlFor(a: { report: StoredReport; correctionRetryOffered: boolean; now: Date }): AddressControl {
  if (a.correctionRetryOffered) return { kind: "correction_retry" };
  const offer = offersFreeScan(a.report, a.now);
  if (!offer.offers) return { kind: "none" };
  // A report awaiting its market is offered "Scan Again", unless it already offers the incomplete re-scan.
  return { kind: "rescan", because: !a.report.complete && !a.report.fromIncompleteRescan ? "incomplete" : "age" };
}

/** At most one line beside the report, in the order the most specific true
 *  thing comes first.
 *
 *  An incomplete report either names every driver it could not measure or
 *  shows no notice at all (#541) — there is no third state in which the
 *  sentence renders naming nothing. A report whose market was never read
 *  is its own arm above that (issue 898): what it would name is the
 *  consequence of the market, not the cause. */
function noticeFor(a: { report: StoredReport; correctionFailed: boolean }): AddressNotice | null {
  // Issue 1379: the cause, where bot protection kept the reader off the
  // site's own pages, above the market and the factors it took with it.
  if (a.report.onPage.kind === "unmeasured" && a.report.onPage.because === BOT_PROTECTION) {
    return { kind: "bot_protected" };
  }
  if (a.correctionFailed) return { kind: "correction_failed" };
  if (a.report.stoppedReason === "site_unreadable") return { kind: "site_unreadable" };
  // Issue 898: the site read and its market did not, so there is no
  // question, no answer card and no band to be incomplete *about*. A
  // report with nothing measured from its market used to fall through to
  // `incomplete` and name whichever driver the empty market took down with
  // it — the consequence, never the cause — which is how a `figma.com`
  // scan came to show an empty report and say only that AI answers were
  // not measured.
  if (a.report.market.kind === "unmeasured") return { kind: isThinFootprint(a.report.market.because) ? "market_not_named" : "market_unread" };
  if (!a.report.complete) {
    // The head is destructured rather than asserted, so the notice's
    // non-empty tuple is *proved* here and the empty case cannot reach the
    // sentence's slot. A ceiling that lands after all three factors were
    // measured leaves nothing to name: no notice, and the absent sections
    // carry their own lines (#541).
    const [first, ...rest] = a.report.verdict.missing.map((m) => m.factor);
    if (first !== undefined) return { kind: "incomplete", unmeasured: [first, ...rest] };
  }
  return null;
}

/** A correction that ran and produced no report leaves its subject current
 *  and its state on `failed_once`; `exhausted` means both attempts are
 *  gone. Read from the report the visitor is about to be shown, never from
 *  a second query about a different one. */
function correctionStateOf(report: StoredReport): { failed: boolean; retryOffered: boolean } {
  const state = report.correctionState;
  if (state === "failed_once") return { failed: true, retryOffered: true };
  if (state === "exhausted") return { failed: true, retryOffered: false };
  return { failed: false, retryOffered: false };
}

/** The one resolution: the segment as written answers with exactly one arm, whoever asks. */
export async function resolveAddress(a: { rawSegment: string; now?: Date }): Promise<AddressState> {
  const now = a.now ?? new Date();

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
  // Asked of the removal table directly, and **not** read off admission's
  // `removed` refusal. Admission fails closed on that read, so a database
  // it cannot reach refuses the scan — which is right for spending money
  // and wrong here: this arm renders REQ-002 c3's sentence, which asserts
  // that a written removal request was received. An outage must not tell
  // every visitor their report was taken down at their own request.
  if (removal === "removed") return { kind: "removed", domain };

  // 3. A current report is a thing to read.
  //
  // A read that cannot be answered is not "no report": we do not know
  // whether one exists, and the two arms below that would follow from
  // guessing are both wrong — `starting` would spend money on a domain
  // that may already have a report, and rendering nothing would answer a
  // report address with an unhandled error, which REQ-001 c5 forbids
  // absolutely. What is true is that we cannot serve this report now.
  // An unanswered takedown read is unread too: a cached page must never be rebuilt from it.
  if (!shown.ok || removal === "unknown") return { kind: "refused", domain, refusal: { reason: "unavailable" } };
  const report = shown.report;
  if (report !== null) {
    const correction = correctionStateOf(report);
    // A logo read that fails draws the letter tile, never an error; a site read that fails offers nothing that would measure.
    const [differently, hasLogo, written, site, retryParts] = await Promise.all([
      readsDifferently(report.scanId),
      hasSiteLogo(domain).catch(() => false),
      writtenPageOf(report),
      siteHolds(domain).catch(() => true),
      retryPartsOf(report).catch(() => []),
    ]);
    // A site's market is changed in Settings and measured by its own passes, so nothing here measures it again.
    const offer: CorrectionOffer = site ? { offered: false, because: "used" } : correctionOfferOn(report, now);
    // The same for every visitor, so the cached page may hold it; an unread or finished rerun draws no line.
    const rerun = !offer.offered && offer.because === "in_progress" ? await runningFreeScanOf(domain).catch(() => null) : null;
    const correctionRetryOffered = correction.retryOffered && offer.offered;
    return {
      kind: "report",
      report,
      notice: noticeFor({ report, correctionFailed: correction.failed }),
      control: site ? { kind: "none" } : controlFor({ report, correctionRetryOffered, now }),
      correction: rerun === null ? offer : { ...offer, scanId: rerun.id },
      site,
      retryParts: site ? [] : retryParts,
      readsDifferently: differently,
      hasLogo,
      ...written,
    };
  }

  // A site's own scans are its customer's to read, and the claim would refuse, so nothing posts. A failed read falls to the press, which fails closed.
  if (await siteHolds(domain).catch(() => false)) return { kind: "refused", domain, refusal: { reason: "no-public-report" } };

  // 4. No report: the frame posts, and the press joins a running scan, refuses in writing or claims (REQ-001 c9).
  return { kind: "starting", domain };
}

/** R26: the scan's free page once it is written, read on every render; a refused one is no longer offered. Any
 *  other state, or a read that fails, is the facts list alone. */
async function writtenPageOf(report: StoredReport): Promise<{ report?: StoredReport; writtenPage?: WrittenPage }> {
  if (!report.freePage) return {};
  try {
    const read = await leadStore().scanFirstPage(report.scanId);
    if (!read.ok || read.page?.state !== "written") return read.ok && read.page?.state === "refused" ? { report: { ...report, freePage: null } } : {};
    return { writtenPage: { title: read.page.title, markdown: read.page.markdown } };
  } catch {
    return {};
  }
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

/** The correction offer, asked of the report the visitor is looking at —
 *  the header's control and the retry control read the same answer. `readCorrectionFacts` is not called: every field the offer
 *  reads is already on the blob, and a second read could answer about a
 *  different report than the one being rendered. */
function correctionOfferOn(report: StoredReport, now: Date): CorrectionOffer {
  return correctionOffer({
    report: {
      scanId: report.scanId,
      measuredAt: report.verdict.measuredAt,
      category: categoryOf(report.market),
      correctionState: report.correctionState,
      // Row 2 already returned for a removed domain, so by here it is not.
      domainRemoved: false,
    },
    now,
  });
}
