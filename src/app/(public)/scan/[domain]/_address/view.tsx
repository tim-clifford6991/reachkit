// BUILD §4.1 — the total switch over what a visit resolved to
//
// Exactly one arm renders. The `switch` is total over `AddressState.kind`
// with a `never` default, so an eighth arm added to `state.ts` fails the
// build until it has a rendering here — which is what makes "never a blank
// page, a 404 or an unhandled error" a property of the type rather than a
// promise in prose.
//
// Every line on every arm is a `CopyKey`. The `malformed` arm reuses the
// landing page's own five `landing.problem.*` lines rather than minting
// five more: same union, same wording obligation, one home per claim.
import type React from "react";
import Link from "next/link";
import { Clock, FileText } from "lucide-react";
import { flowOpen } from "@/lib/free-page/turn";
import { copy } from "@/lib/presentation/copy";
import { QuietPage } from "@/app/_quiet/QuietCard";
import LandingPage from "@/app/(public)/page";
import { Ask } from "../../../_offer/asks";
import { ReportView } from "./report-view";
import { RemovedView } from "./removal";
import { ScanningView } from "./scanning";
import { scanningWords } from "./words";
import { PriceTeaser } from "../_modules/pricing";
import type { AddressState } from "./state";
import { cooldownLine, refusalHeading, refusalLine } from "./refusal";
import { Num } from "./measured";

/* The short arms draw on `QuietPage`; the scanning arms draw on `ScanningView`, which draws the
   report's own sections beside the stages and declares its own band arms. Neither shape is wanted
   again — a new arm takes `QuietPage`. */

/** What a refused visitor is offered instead: the real reports, never the invented fixture one. */
const REAL_REPORTS = "/scans";

export function AddressView(p: {
  state: AddressState;
  /** Whether the report's checkout came back refused; read by the report's offer only. */
  offer?: React.ComponentProps<typeof ReportView>["offer"];
  /** A refused or cooldown card for a domain with a stored report leads back to that report, never to the library. */
  hasReport?: boolean;
}): React.JSX.Element {
  const state = p.state;
  const readInstead = (domain: string) => (
    <>
      <Link href={p.hasReport === true ? `/scan/${domain}` : REAL_REPORTS} className="btn btn-soft btn-primary btn-sm">
        {copy(p.hasReport === true ? "first-page.report" : "control.real-reports")}
      </Link>
      <Link href="/" className="btn btn-ghost btn-sm">
        {copy("control.back-to-start")}
      </Link>
    </>
  );
  switch (state.kind) {
    // One written line names what is wrong, and the landing field is offered — never a blank page,
    // an unhandled error, or a scan.
    case "malformed":
      // The landing page's own component, not a second form: it already renders the one field, the
      // one submit and the one written line per `DomainProblem`, and it carries both the JavaScript
      // and the no-JavaScript transport. Rendering it here is what "offered the landing field"
      // means, with no second copy of it to keep in step. Rendered bare, for the same reason the
      // `removed` arm below is: the landing page has been a screen root with its own `Surface`, and
      // wrapping it would make two on one document.
      return <LandingPage searchParams={{ problem: state.problem, value: state.value }} />;

    // One line, the same address, and no route back — no control, no form, no link anywhere in this
    // arm. Rendered bare: `RemovedView` is already a screen root with its own `Surface`, and
    // wrapping it would make two.
    //
    // **The status is not this file's to set, and is not yet set.** A removed address serves `410
    // Gone`, pinned as `REPORT_REMOVED_STATUS` and carried with its headers by that module's
    // `REMOVED_RESPONSE_INIT`. A Next `page.tsx` cannot return 410 — the framework offers
    // `notFound`/`forbidden`/ `unauthorized` and no `gone` — so this arm currently serves the right
    // body with the wrong status. A 404 here would be a different, wrong promise.
    case "removed":
      return <RemovedView domain={state.domain} />;

    // A scan is already underway with no further action from the visitor. The client posts
    // /api/scan on first frame; nothing is posted during server render.
    //
    // **The report's sections stand beside the stages from the first
    // frame** (SPEC §2 Report fills in as it runs — "no full-page wait"). Both arms are
    // `ScanningView`, which declares its own band arms and is therefore
    // rendered bare, for the same reason the `removed` and `malformed`
    // arms are: two `Surface`s on one document is one too many.
    case "starting":
      // Once the free page is open no address starts a scan; it offers that page instead.
      if (flowOpen())
        return (
          <QuietPage
            icon={FileText}
            testId="report-none"
            eyebrow={<Num>{state.domain}</Num>}
            heading={copy("turn.report.none")}
            lines={[copy("flow.site.lead")]}
            actions={
              <div className="flex w-full flex-col items-start gap-3">
                <Ask domain={state.domain} />
                <Link href={REAL_REPORTS} className="btn btn-ghost btn-sm">
                  {copy("control.real-reports")}
                </Link>
              </div>
            }
          />
        );
      return <ScanningView domain={state.domain} teaser={<PriceTeaser />} words={scanningWords()} />;
    case "scanning":
      return <ScanningView domain={state.domain} scanId={state.scanId} teaser={<PriceTeaser />} words={scanningWords()} />;

    // The refusal in writing, and no scan starts.
    //
    // SPEC §1 Every control acts: "the removed
    // and refused arms offer a way back to the landing". So this is the
    // quiet card, with the wait in the heading (it is the answer to the
    // only question the reader has) and the approved refusal sentence
    // beneath it, unchanged.
    //
    // Neither control starts a scan: one reads a report that already exists, the other goes back to
    // the field. Both are links.
    case "refused":
      return (
        <QuietPage
          icon={Clock}
          tone="warn"
          testId="scan-refused"
          eyebrow={<Num>{state.domain}</Num>}
          heading={refusalHeading(state.refusal)}
          lines={[refusalLine(state.refusal)]}
          actions={
            state.refusal.reason === "unavailable" ? (
              // A plain reload of this address through admission, which starts nothing a browser reload would not; never prefetched.
              <>
                <Link href={`/scan/${state.domain}`} prefetch={false} className="btn btn-soft btn-primary btn-sm">
                  {copy("chrome.error.app.retry")}
                </Link>
                <Link href={REAL_REPORTS} className="btn btn-ghost btn-sm">
                  {copy("control.real-reports")}
                </Link>
              </>
            ) : (
              readInstead(state.domain)
            )
          }
        />
      );

    // Every retry is refused until the wait ends, so the card says how long and offers a report to read, never a button.
    case "cooldown":
      return (
        <QuietPage
          icon={Clock}
          tone="warn"
          testId="scan-cooldown"
          eyebrow={<Num>{state.domain}</Num>}
          heading={copy("quiet.cooldown.head")}
          lines={[cooldownLine(state.retryAfterSeconds)]}
          actions={readInstead(state.domain)}
        />
      );

    case "report":
      return <ReportView state={state} offer={p.offer} />;

    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}
