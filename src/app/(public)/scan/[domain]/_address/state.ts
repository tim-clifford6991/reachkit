// BUILD §4.1 — what one visit to /scan/{domain} resolves to
//
// The closed union the address renders exactly one arm of, plus the two smaller unions a `report`
// arm carries. Types only: this file decides nothing and reads nothing. Who *resolves* a visit to
// an arm is `resolve.ts`'s; what a resolved arm looks like on screen is `view.tsx`'s.
//
// Totality is the whole point. `view.tsx` switches over `kind` with a
// `never` default, so a seventh arm added here fails the build until it
// has a rendering — which is what makes "never a blank page, a 404 or an
// unhandled error" a property rather than a review note.
import type { DomainProblem, CanonicalDomain } from "@/lib/scan/domain";
import type { StoredReport } from "@/lib/scan/report";
import type { ScoreFactorName } from "@/lib/measure/score";

/** The scan's stored free page, as the writer settled it: model text. */
export interface WrittenPage {
  readonly title: string;
  readonly markdown: string;
}

/** Why a domain's report is not shown. */
export type AddressRefusal =
  /** The store could not be read: no removal, and no wait anyone can name. */
  | { reason: "unavailable" }
  /** A site holds the domain and it has no free report: its customer's scans are not shown. */
  | { reason: "no-public-report" };

/** At most one line ever renders. `null` is an arm of the switch, not a missing value. */
export type AddressNotice =
  /** The list is non-empty **by type**. `notice.incomplete` names what was not measured in a slot —
   * "This report is incomplete — {what} wasn't measured." — and an empty list filled that slot
   * with the empty string, so the top line of the only artefact the free funnel produces read
   * "This report is incomplete — wasn't measured." `complete` is a function of `stoppedReason`
   * (`scan/store.ts`) and `missing` a function of the three factors (`measure/verdict.ts`), so the
   * two part company whenever a ceiling lands *after* all three were measured: that report is
   * incomplete with no driver to name, and it takes the `null` notice instead — its absent
   * sections already say so in their own written lines. A tuple head makes the empty list
   * unrepresentable rather than merely unbuilt. */
  | { kind: "incomplete"; unmeasured: readonly [ScoreFactorName, ...ScoreFactorName[]] }
  /** The pass could not read the site's own home document and stopped there (`stoppedReason:
   * "site_unreadable"`). Outranks `incomplete`: every factor is missing, and the one true cause is
   * the line, not a list of the factors it took with it. */
  | { kind: "site_unreadable" }
  /** The site's bot protection answered the home page's read with a page of its own (SPEC §2), so
   * the site's own pages are unmeasured. The pass went on to the vendor reads. Outranks
   * `market_unread` and `incomplete`: both are consequences of it. */
  | { kind: "bot_protected" }
  /** The site read, and its **market** did not: the profile call did not answer, or the suggestions
   * did not. Nothing after that step exists — no questions, no AI answers, no band — so the report
   * is not incomplete in the sense `incomplete` means, where some of it was measured and some was
   * not. It outranks `incomplete` for the same reason `site_unreadable` does: the factors that
   * line would name are the consequence, and this is the cause. */
  | { kind: "market_unread" }
  /** The site read, and neither its pages nor its Google listing say what it sells: no market is guessed. */
  | { kind: "market_not_named" }
  | { kind: "measurement_failed"; failedAt: Date }
  | { kind: "correction_failed" };

export type AddressState =
  /** One written line names what is wrong, and the landing field is offered. The five lines are the
   * landing page's own. */
  | { kind: "malformed"; problem: DomainProblem; value: string }
  /** One line, the removal address, and no route back — no form. The status
   * is `410 Gone` (`REPORT_REMOVED_STATUS`), which a Next `page.tsx` cannot set — see `view.tsx`'s
   * own note on this arm. */
  | { kind: "removed"; domain: CanonicalDomain }
  /** The domain has no report: the free first page is offered. */
  | { kind: "none"; domain: CanonicalDomain }
  /** The report cannot be shown, in one written line. */
  | { kind: "refused"; domain: CanonicalDomain; refusal: AddressRefusal }
  | {
      kind: "report";
      report: StoredReport;
      notice: AddressNotice | null;
      /** SPEC §2: the report was measured in a town it would no longer be measured in. Absent is false. */
      readsDifferently?: boolean;
      /** R26: the scan's free page once a lead caused it to be written. Absent before. */
      writtenPage?: WrittenPage;
      /** Whether the scan kept the site's logo; absent draws the letter tile. */
      hasLogo?: boolean;
      /** A customer's site holds the domain, so no free page is offered for it. Absent is false. */
      site?: boolean;
    };
