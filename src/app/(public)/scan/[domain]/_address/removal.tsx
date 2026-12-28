// src/app/(public)/scan/[domain]/_address/removal.tsx — BUILD §4.1
//
// Removal on written request, rendered. One view and one response shape, over two owner-written
// copy keys (`src/lib/presentation/copy/keys/report.ts`); the line on every report is the public
// footer's (`_chrome/Footer.tsx`):
//
//   `removal.address`         the one address, written once, nowhere else
//   `removal.line.removed`    the whole of a removed address
//
// **One address, from one key.** `removalAddress()` below is the single call site of
// `removal.address` in this module, and the footer resolves the same key. The address on a live
// report and the address on the removed line can therefore never differ: it is the same string,
// resolved once. `tests/app/scan-address/removal.test.tsx` asserts the invariant that makes that
// true: the key has one declaration in the registry, every consumer resolves it through
// `copy()`/`COPY`, this module resolves it at one call site, and the address itself appears as a
// literal nowhere in `src/` outside the copy registry. (It does not count *files* mentioning the
// key — prose may cite it, and a citation resolves nothing.)
//
// **The way back, and the rule that changed**. SPEC §1 **Every control acts**: the removed and
// refused arms offer a way back to the landing.
//
// So `RemovedView` is the quiet card now, with one control: a link to the
// landing, under the word the board gives it. What the older rule was
// protecting is untouched and still asserted — **no report content**: no
// score, no band, no figure, no module, nothing about the domain except
// the approved sentence naming it. A stranger who lands here still learns
// nothing about the site. What they gain is somewhere to go, which is
// what a dead end on a first visit was costing.
//
// `removedDocument` below carries the same one way out, as an `<a>`.
//
// **Reads nothing about the visitor.** The address must be "readable by a visitor with no account,
// session, or payment", so neither view takes a session, reads a cookie or a header, or branches on
// tier — there is nothing here to branch on.
//
// **The status and the headers** (`REMOVED_RESPONSE_INIT`). A blocked domain's report address
// serves `410 Gone`; the number is pinned as `REPORT_REMOVED_STATUS`. This module exposes the whole
// `ResponseInit` rather than the number alone so the route that eventually serves this arm carries
// no policy of its own: `noindex` (report pages are noindex forever, and a removed one most of all)
// and `no-store` travel with the status, and the same three facts cannot drift apart across two
// files. A `page.tsx` cannot return 410 (Next 16 offers `notFound`/`forbidden`/`unauthorized` and
// no `gone`), so this arm is a response rather than a route of its own.
import type React from "react";
import Link from "next/link";
import { CircleSlash } from "lucide-react";
import { SCAN_LOOK } from "@/app/(public)/_landing/sections";
import { QuietPage } from "@/app/_quiet/QuietCard";
import { REPORT_REMOVED_STATUS } from "@/lib/config/constants";
import { turned } from "@/lib/free-page/turn";
import { copy } from "@/lib/presentation/copy";
import { plainDocument } from "@/lib/publish/render/plain-document";
import type { CanonicalDomain } from "@/lib/scan/domain";

/** The one call site of `removal.address` in the product. Never composed
 *  from parts, never templated from a domain, never read from `env`. */
function removalAddress(): string {
  return copy("removal.address");
}

/** The body a removed domain's report address serves: the written line saying the report was
 * removed at the site owner's request and naming the address that would bring it back, in the
 * quiet-page shape with one way onward (see this file's header for the rule that changed). A
 * screen root, so `QuietPage` declares the band arms. */
export function RemovedView(p: { domain: CanonicalDomain }): React.JSX.Element {
  return (
    <QuietPage
      icon={CircleSlash}
      testId="report-removed"
      heading={copy("quiet.removed.head")}
      lines={[turned("removal.line.removed", { domain: p.domain, address: removalAddress() })]}
      actions={
        <Link href="/" className={`${SCAN_LOOK} btn-sm`} data-testid="report-removed-scan-another">
          {turned("control.scan-another")}
        </Link>
      }
    />
  );
}

/**
 * The whole body a removed address serves, as one HTML document.
 *
 * **Why a string and not `RemovedView`.** The status is the point of this arm (`410 Gone`) and only
 * a route handler can set one; Next refuses `react-dom/server` inside the app router, so a route
 * handler cannot render a component. The document is therefore built here with `plainDocument` — in
 * the same module, beside the view, reading the same two copy keys through the same
 * `removalAddress()` call site, so the two forms cannot say different things.
 *
 * It carries no stylesheet: a styled render would be a `page.tsx`, and a `page.tsx` answers 200.
 * One written line at the right status beats a well-set one at the wrong one. `RemovedView` above
 * renders the styled arm wherever the page owns the response: from the takedown's cache clear until
 * the next deploy.
 *
 * **It says the same three things the card does**: the heading, the approved line, and one way
 * onward. It is still unstyled, because Next 16 offers no way to serve a styled document at 410 —
 * `next/navigation` has `notFound`, `forbidden` and `unauthorized` and no `gone`, and there is no
 * page-level status API to reach for. That gap is this PR's one open item and is written up in its
 * body.
 *
 * No report content: no score, no band, no figure.
 */
export function removedDocument(domain: CanonicalDomain): string {
  return plainDocument({
    head: copy("quiet.removed.head"),
    line: turned("removal.line.removed", { domain, address: removalAddress() }),
    onward: turned("control.scan-another"),
  });
}

/** The status, the robots directive and the cache policy a removed address is served with, as one
 * value (see this file's header). Report pages are `noindex` forever and in no sitemap. */
export const REMOVED_RESPONSE_INIT: ResponseInit = Object.freeze({
  status: REPORT_REMOVED_STATUS,
  headers: Object.freeze({
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  }),
});
