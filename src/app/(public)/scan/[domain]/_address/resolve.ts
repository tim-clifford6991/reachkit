// BUILD §4.1 — what one visit to /scan/{domain} resolves to, from the store
//
// The eight-row first-match order that turns a written domain into exactly
// one arm of `AddressState`. #13 declared the union and rendered it from
// fixtures; #100 landed the pipeline and `readCurrentReport`. This is the
// join: it composes `parseDomain`, `admitFreeScan` and `readCurrentReport`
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
//   4. a scan for *this* domain is running    → `scanning`
//   5. a scan here failed inside the cooldown → `cooldown`
//   6. admission refuses for any other reason → `refused`
//   7. otherwise                              → `starting`
//
// Row 2 outranks every row below it and that is the whole of REQ-002 c3: a
// report withdrawn on the site owner's written request is shown to nobody,
// including the visitor whose scan would otherwise have started one. Row 3
// outranks rows 4–6 because a stored report is a thing to read: a refusal
// or a cooldown then travels as a *notice beside the report* (the arms
// `AddressNotice` carries), never as a screen that hides what was already
// measured.
//
// **Nothing here starts a scan.** Row 7 hands the visitor the `starting`
// arm and `ScanProgress` posts `/api/scan` from the browser on first
// frame — REQ-001 c9's "never during server render", which is what keeps
// a crawler, a prefetch or a refresh from spending money.
import { unstable_cache } from "next/cache";
import { FREE_RESCAN_WINDOW_D, MAINTENANCE_TICK_MINUTES } from "@/lib/config/constants";
import { freePagePicks } from "@/lib/opportunities/free-page";
import { BOT_PROTECTION } from "@/lib/measure/challenge";
import { admitFreeScan, type Admission, type NetworkKey } from "@/lib/scan/admission";
import { isDomainRemoved } from "@/lib/scan/removal";
import { leadStore } from "@/lib/mail/leads/store";
import { RUNNING_ROW_BOUND_S } from "@/lib/scan/stuck";
import { parseDomain, type CanonicalDomain } from "@/lib/scan/domain";
import type { StoredReport } from "@/lib/scan/report";
import { readShownReport } from "@/lib/scan/shown-report";
import { hasSiteLogo } from "@/lib/site-profile/store";
import { readsDifferently } from "@/lib/scan/derivation";
import { correctionOffer, type CorrectionOffer } from "@/lib/market/coherence/offer";
import type { AddressControl, AddressNotice, AddressRefusal, AddressState, WrittenPage } from "./state";
import { categoryOf } from "@/lib/scan/sections";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SECONDS_PER_MINUTE = 60;

function wholeDaysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY);
}

/** The refusing half of `Admission`, mapped to the sentence the visitor is
 *  shown. `in_flight` for *another* domain is "a scan is already running
 *  from your network"; the hourly and daily counters are both "that is n
 *  scans from your network", and issue 885's two day bounds each have a
 *  sentence of their own; ReachKit's own stop is neither, and says so
 *  in its own line (ADR-011: our own stop outranks every other cause that
 *  is also true, and is never dressed as one). `removed` and `cooldown`
 *  never reach here — they are rows 2 and 5, with screens of their own. */
function refusalOf(admission: Exclude<Admission, { admit: true }>, now: Date): AddressRefusal | null {
  switch (admission.refuse) {
    case "hourly":
    case "daily":
      return { reason: "network-limit", retryAfterSeconds: admission.retryAfterSeconds };
    // Issue 885's two bounds, each with its own sentence: one names the
    // network's day, the other names this address's day and no network at
    // all. Both promise a wait, and both waits are real — a counted row
    // ages out of its window whatever anyone does.
    case "network_daily":
      return { reason: "network-day-limit", retryAfterSeconds: admission.retryAfterSeconds };
    case "domain_daily":
      return { reason: "domain-day-limit", retryAfterSeconds: admission.retryAfterSeconds };
    case "in_flight":
      return { reason: "scan-running", retryAfterSeconds: inFlightWaitSeconds(admission.runningSince, now) };
    case "switched_off":
      return { reason: "stopped" };
    // Admission fails closed on a read it cannot answer; row 2 already asked the removal table directly, so here it is an unread database, never a removal or a pause.
    case "removed":
    case "unreadable":
      return { reason: "unavailable" };
    case "cooldown":
      return null;
  }
}

/** How long until the network holding a scan in flight is certainly free
 *  (issue #510). Not the pass's own ceiling: a pass the platform froze
 *  leaves its row `running` until the sweep clears it, and the sweep keys
 *  on `RUNNING_ROW_BOUND_S` (platform ceiling + sweep margin) from the
 *  row's `created_at`. A wait shorter than that would send the visitor
 *  back to be refused again. So the wait is the time left until that
 *  bound. At or past it the row is waiting on the next maintenance sweep,
 *  which runs every `MAINTENANCE_TICK_MINUTES`, so the wait is that
 *  interval, never 0 (review on PR #520). A refusal whose running
 *  row could not be re-read carries no clock, and the whole bound is the
 *  only figure that is still an upper bound. Whole seconds, rounded up,
 *  like admission's own waits. */
function inFlightWaitSeconds(runningSince: Date | undefined, now: Date): number {
  if (runningSince === undefined) return RUNNING_ROW_BOUND_S;
  const clearsAtMs = runningSince.getTime() + RUNNING_ROW_BOUND_S * 1000;
  const leftS = Math.ceil((clearsAtMs - now.getTime()) / 1000);
  return leftS > 0 ? leftS : MAINTENANCE_TICK_MINUTES * SECONDS_PER_MINUTE;
}

/** REQ-001 c16: exactly one control that starts a new measurement, or
 *  none — never a second one beside it. The order is the precedence:
 *
 *   1. a correction that ran and produced no report offers its one retry
 *      (REQ-094 c7) — the most specific thing that just happened;
 *   2. a report the ceilings cut short offers "measure what's missing"
 *      (REQ-001 c14), and that offer is made once and does not chain, so a
 *      report that is itself the product of such a re-scan offers nothing;
 *   3. a report old enough that a re-scan is the visitor's route offers
 *      "measure again" (REQ-001 c15);
 *   4. otherwise none.
 *
 *  A refusal in force suppresses every control: offering a button that
 *  cannot spend is worse than offering none. */
function controlFor(a: {
  report: StoredReport;
  correctionRetryOffered: boolean;
  refused: boolean;
  now: Date;
}): AddressControl {
  if (a.refused) return { kind: "none" };
  if (a.correctionRetryOffered) return { kind: "correction_retry" };
  if (!a.report.complete) {
    return a.report.fromIncompleteRescan ? { kind: "none" } : { kind: "rescan", because: "incomplete" };
  }
  if (wholeDaysBetween(a.report.verdict.measuredAt, a.now) >= FREE_RESCAN_WINDOW_D) {
    return { kind: "rescan", because: "age" };
  }
  return { kind: "none" };
}

/** At most one line beside the report, in the order the most specific true
 *  thing comes first. A refusal in force is what just happened to *this*
 *  visitor and outranks the report's own history, with one exception
 *  (issue 1392): a report whose site's pages were kept from the reader by
 *  bot protection says that first. The refusal is read on every visit, so
 *  it is shown to a visitor who asked for no scan, and it explains none of
 *  what the report in front of them is missing; the protection line does.
 *  The control a refusal suppresses stays suppressed either way.
 *
 *  An incomplete report either names every driver it could not measure or
 *  shows no notice at all (#541) — there is no third state in which the
 *  sentence renders naming nothing. A report whose market was never read
 *  is its own arm above that (issue 898): what it would name is the
 *  consequence of the market, not the cause. */
function noticeFor(a: {
  report: StoredReport;
  refusal: AddressRefusal | null;
  correctionFailed: boolean;
}): AddressNotice | null {
  // Issue 1379: the cause, where bot protection kept the reader off the
  // site's own pages, above the market and the factors it took with it.
  if (a.report.onPage.kind === "unmeasured" && a.report.onPage.because === BOT_PROTECTION) {
    return { kind: "bot_protected" };
  }
  // "We can't show this report" would be false beside the report that was shown.
  if (a.refusal !== null && a.refusal.reason !== "unavailable") return { kind: "refused", refusal: a.refusal };
  if (a.correctionFailed) return { kind: "correction_failed" };
  if (a.report.stoppedReason === "site_unreadable") return { kind: "site_unreadable" };
  // Issue 898: the site read and its market did not, so there is no
  // question, no answer card and no band to be incomplete *about*. A
  // report with nothing measured from its market used to fall through to
  // `incomplete` and name whichever driver the empty market took down with
  // it — the consequence, never the cause — which is how a `figma.com`
  // scan came to show an empty report and say only that AI answers were
  // not measured.
  if (a.report.market.kind === "unmeasured") return { kind: "market_unread" };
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

/**
 * The one resolution. Takes the segment as written and the visitor's
 * network key, and answers with exactly one arm.
 *
 * `admitFreeScan` is asked **before** the stored report is read only in
 * the sense that both are needed: the read decides row 3 and the admission
 * decides rows 2 and 4–6, and neither consumes an allowance — admission
 * checks, `claimFreeScanSlot` consumes, and nothing here calls that.
 */
export async function resolveAddress(a: {
  rawSegment: string;
  network: NetworkKey;
  now?: Date;
}): Promise<AddressState> {
  const now = a.now ?? new Date();

  // 1. Malformed.
  const parsed = parseDomain(a.rawSegment);
  if (!parsed.ok) return { kind: "malformed", problem: parsed.problem, value: a.rawSegment };
  const domain: CanonicalDomain = parsed.domain;

  // 2. Removed — outranks everything below, including a stored report.
  //
  // Asked of the removal table directly, and **not** read off admission's
  // `removed` refusal. Admission fails closed on that read, so a database
  // it cannot reach refuses the scan — which is right for spending money
  // and wrong here: this arm renders REQ-002 c3's sentence, which asserts
  // that a written removal request was received. An outage must not tell
  // every visitor their report was taken down at their own request. A read
  // that cannot be answered is therefore *not* a removal — the same
  // fail-open the 410 rewrite uses, so the two cannot disagree about which
  // domains are removed.
  if (await removedForCertain(domain)) return { kind: "removed", domain };

  const admission = await admitFreeScan({ domain, network: a.network });
  const refusal = "admit" in admission ? null : refusalOf(admission, now);

  // 3. A current report is a thing to read; a refusal or a cooldown beside
  //    it is a notice, never a screen that hides it.
  //
  // A read that cannot be answered is not "no report": we do not know
  // whether one exists, and the two arms below that would follow from
  // guessing are both wrong — `starting` would spend money on a domain
  // that may already have a report, and rendering nothing would answer a
  // report address with an unhandled error, which REQ-001 c5 forbids
  // absolutely. What is true is that we cannot serve this report now.
  let report: StoredReport | null;
  try {
    report = await readShownReport(domain);
  } catch {
    return { kind: "refused", domain, refusal: { reason: "unavailable" } };
  }
  if (report !== null) {
    const correction = correctionStateOf(report);
    const offer = correctionOfferOn(report, now);
    // A logo read that fails draws the letter tile, never an error.
    const [differently, hasLogo, written] = await Promise.all([
      readsDifferently(report.scanId),
      hasSiteLogo(domain).catch(() => false),
      writtenPageOf(report),
    ]);
    return {
      kind: "report",
      report,
      notice: noticeFor({ report, refusal, correctionFailed: correction.failed }),
      control: controlFor({
        report,
        correctionRetryOffered: correction.retryOffered && offer.offered,
        refused: refusal !== null,
        now,
      }),
      correction: offer,
      readsDifferently: differently,
      hasLogo,
      ...written,
    };
  }

  // 4. A scan for *this* domain is already running: join it rather than
  //    starting a second (REQ-003 c7).
  if (!("admit" in admission) && admission.refuse === "in_flight" && admission.sameDomain) {
    const scanId = admission.runningScanId;
    if (scanId !== undefined) return { kind: "scanning", domain, scanId };
    return { kind: "starting", domain };
  }

  // 5. A scan here failed inside the cooldown window: one line, one manual
  //    retry, nothing automatic (REQ-001 c16).
  if (!("admit" in admission) && admission.refuse === "cooldown") {
    return { kind: "cooldown", domain };
  }

  // 6. Any other refusal, with no stored report to put it beside.
  if (refusal !== null) return { kind: "refused", domain, refusal };

  // 7. Nothing here yet, and nothing in the way.
  return { kind: "starting", domain };
}

/** R26: the card is the page the mail offers and the writer writes, holding it once written; a refused one is no longer
 *  offered. A read that fails keeps the stored card. */
async function writtenPageOf(report: StoredReport): Promise<{ report?: StoredReport; writtenPage?: WrittenPage }> {
  try {
    const read = await leadStore().scanFirstPage(report.scanId);
    if (!read.ok || read.page?.state === "refused") return read.ok ? { report: { ...report, freePage: null } } : {};
    const page = read.page?.state === "written" ? read.page : null;
    const freePage = (await offeredCard(report)) ?? (page === null ? null : report.freePage);
    return { report: { ...report, freePage }, ...(page === null || freePage === null ? {} : { writtenPage: { title: page.title, markdown: page.markdown } }) };
  } catch {
    return {};
  }
}

/** The walk reads the domain's text, so a view reads its card from the cache: keyed by the scan and its pick order, which a
 *  re-score changes, and at most an hour behind a re-crawl of the text. */
function offeredCard(report: StoredReport): Promise<StoredReport["freePage"]> {
  const key = ["offered-page", report.scanId, ...freePagePicks(report).map((pick) => pick.candidate.targetRef)];
  return unstable_cache(async () => (await (await import("@/lib/mail/leads/writer")).offeredPage(report))?.card ?? null, key, { revalidate: 3600 })();
}

/** Whether this domain's report was withdrawn on a written request, as a
 *  fact and not as an inference. A read that cannot be answered is
 *  `false`: the report renders, which is the wrong answer for a removed
 *  domain and the only one that does not take every live report down with
 *  the database. The rewrite applies the same rule to the same read before
 *  this runs; this is the second half of it, for a render that reaches the
 *  page another way. */
async function removedForCertain(domain: CanonicalDomain): Promise<boolean> {
  try {
    return await isDomainRemoved(domain);
  } catch {
    return false;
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
