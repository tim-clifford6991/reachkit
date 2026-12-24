// BUILD §4.1 — what one visit to /scan/{domain} resolves to
//
// The closed union the address renders exactly one arm of, plus the two
// smaller unions a `report` arm carries. Types only: this file decides
// nothing and reads nothing. Who *resolves* a visit to an arm is issue
// #25's (`readCurrentReport`, the pipeline) and #28's (removal); what a
// resolved arm looks like on screen is `view.tsx`'s.
//
// Totality is the whole point. `view.tsx` switches over `kind` with a
// `never` default, so a seventh arm added here fails the build until it
// has a rendering — which is what makes "never a blank page, a 404 or an
// unhandled error" a property rather than a review note.
import type { DomainProblem, CanonicalDomain } from "@/lib/scan/domain";
import type { StoredReport } from "@/lib/scan/report";
import type { ScoreFactorName } from "@/lib/measure/score";
import type { RetryPart } from "@/lib/scan/retry";
import type { CorrectionOffer } from "@/lib/market/coherence/offer";

/** The scan's stored free page, as the writer settled it: model text. */
export interface WrittenPage {
  readonly title: string;
  readonly markdown: string;
}

/** The refusals a visitor can be shown in writing. Named by the
 *  sentence each renders, not by the admission internals behind them:
 *  `src/lib/scan/admission.ts`'s `Admission` union is the engine's own
 *  vocabulary, and its `cooldown` and `removed` arms are separate
 *  `AddressState` arms here rather than refusals, because they carry a
 *  different screen. */
export type AddressRefusal =
  | { reason: "network-limit"; retryAfterSeconds: number }
  /** ReachKit's own day of free scans is used, whoever asked. */
  | { reason: "day-limit"; retryAfterSeconds: number }
  /** Issue 885 — the same network, a day rather than an hour. Its own
   *  reason and not `network-limit`'s: that sentence names the hour and
   *  the five, and a sentence that names the wrong window is the one part
   *  of a refusal that is not true. */
  | { reason: "network-day-limit"; retryAfterSeconds: number }
  /** Issue 885 — this address has been measured as often as one address is
   *  measured in a day, whoever asked. Not about the visitor's network at
   *  all, so it cannot borrow a sentence that is. */
  | { reason: "domain-day-limit"; retryAfterSeconds: number }
  | { reason: "scan-running"; retryAfterSeconds: number }
  /** ReachKit's own stop — the kill switch, not anything the visitor did.
   *  It carries no wait: nobody can say when we will start again, and a
   *  figure invented to fill the sentence would be the one part of a
   *  refusal that was not true. ADR-011: our own stop outranks every other
   *  cause that is also true, and is never dressed as one of them. */
  | { reason: "stopped" }
  /** The report or admission could not be read: no removal, no pause, and no wait anyone can name. */
  | { reason: "unavailable" }
  /** A site holds the domain and no free scan of it was made: none starts, and its customer's scans are not shown. */
  | { reason: "no-public-report" };

/** At most one line ever renders (REQ-001 c14/c16, REQ-003 c12). `null`
 *  is an arm of the switch, not a missing value. */
export type AddressNotice =
  /** #541: the list is non-empty **by type**. `notice.incomplete` names
   *  what was not measured in a slot — "This report is incomplete —
   *  {what} wasn't measured." — and an empty list filled that slot with
   *  the empty string, so the top line of the only artefact the free
   *  funnel produces read "This report is incomplete — wasn't measured."
   *  `complete` is a function of `stoppedReason` (`scan/store.ts`) and
   *  `missing` a function of the three factors (`measure/verdict.ts`), so
   *  the two part company whenever a ceiling lands *after* all three were
   *  measured: that report is incomplete with no driver to name, and it
   *  takes the `null` notice instead — its absent sections already say so
   *  in their own written lines (REQ-004 c10/c11). A tuple head makes the
   *  empty list unrepresentable rather than merely unbuilt. */
  | { kind: "incomplete"; unmeasured: readonly [ScoreFactorName, ...ScoreFactorName[]] }
  /** The pass could not read the site's own home document and stopped
   *  there (`stoppedReason: "site_unreadable"`, #479). Outranks
   *  `incomplete`: every factor is missing, and the one true cause is the
   *  line, not a list of the factors it took with it. */
  | { kind: "site_unreadable" }
  /** The site's bot protection answered the home page's read with a page of
   *  its own (SPEC §2, issue 1379), so the site's own pages are unmeasured.
   *  The pass went on to the vendor reads. Outranks `market_unread` and
   *  `incomplete`: both are consequences of it. */
  | { kind: "bot_protected" }
  /** The site read, and its **market** did not (issue 898): the profile
   *  call did not answer, or the suggestions did not. Nothing after that
   *  step exists — no questions, no AI answers, no band — so the report is
   *  not incomplete in the sense `incomplete` means, where some of it was
   *  measured and some was not. It outranks `incomplete` for the same
   *  reason `site_unreadable` does: the factors that line would name are
   *  the consequence, and this is the cause. */
  | { kind: "market_unread" }
  /** The site read, and neither its pages nor its Google listing say what it sells: no market is guessed. */
  | { kind: "market_not_named" }
  | { kind: "measurement_failed"; failedAt: Date }
  | { kind: "correction_failed" };

/** Exactly one control that starts a new measurement, or none — never a
 *  second one alongside it (REQ-001 c16). The copy-link control is not a
 *  member: it starts no measurement and coexists with every arm. */
export type AddressControl =
  | { kind: "none" }
  | { kind: "rescan"; because: "incomplete" | "age" }
  | { kind: "retry" }
  | { kind: "correction_retry" };

/** The correction's offer; `scanId` is the running rerun an `in_progress` one is followed by, absent where none runs. */
export type ShownCorrection = CorrectionOffer & { scanId?: string };

export type AddressState =
  /** REQ-001 c4: one written line names what is wrong, and the landing
   *  field is offered. The five lines are the landing page's own. */
  | { kind: "malformed"; problem: DomainProblem; value: string }
  /** REQ-002 c3 / REQ-001 c18: one line, the removal address, and no
   *  route back — no re-scan, no retry, no form. The status is `410 Gone`
   *  (owner ruling 2026-09-05, #28; `REPORT_REMOVED_STATUS`), which a
   *  Next `page.tsx` cannot set — see `view.tsx`'s own note on this arm. */
  | { kind: "removed"; domain: CanonicalDomain }
  /** REQ-001 c9: no scan is running yet and the visitor need do nothing —
   *  the client posts `/api/scan` on first frame, never during server
   *  render. */
  | { kind: "starting"; domain: CanonicalDomain }
  /** REQ-003 c1/c3: named stages that advance, and the report swaps in on
   *  the stream's ending event without a reload. */
  | { kind: "scanning"; domain: CanonicalDomain; scanId: string }
  /** REQ-003 c12, with no stored report to show: the refusal in writing,
   *  and no scan starts. */
  | { kind: "refused"; domain: CanonicalDomain; refusal: AddressRefusal }
  /** A scan failed without producing a report less than 24 hours ago: one line with the wait, nothing automatic. */
  | { kind: "cooldown"; domain: CanonicalDomain; retryAfterSeconds: number }
  | {
      kind: "report";
      report: StoredReport;
      notice: AddressNotice | null;
      control: AddressControl;
      /** Whether the header's "Not your market?" correction is on offer
       *  for this report, decided once against the visit's clock (#786). */
      correction: ShownCorrection;
      /** SPEC §2 (issue 1481): the deployed code reads this scan
       *  differently and it has not been re-scored yet. Absent is false. */
      readsDifferently?: boolean;
      /** R26: the scan's free page once a lead caused it to be written. Absent before. */
      writtenPage?: WrittenPage;
      /** Whether the scan kept the site's logo; absent draws the letter tile. */
      hasLogo?: boolean;
      /** The absent parts a retry can still measure (`retryOffer`). Absent is none. */
      retryParts?: readonly RetryPart[];
      /** A customer's site holds the domain: no free scan, part retry or correction is offered. Absent is false. */
      site?: boolean;
    };
