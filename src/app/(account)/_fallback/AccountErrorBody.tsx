// The account error screen (issue #372).
// src/app/(account)/_fallback/AccountErrorBody.tsx, loaded by `(account)/error.tsx` only once a screen has failed.
//
// "The error page is the same shape with one written line", inside the app.
// The control is the Overview, for `not-found.tsx`'s reason beside it: a
// signed-in customer whose screen failed is going back to one place, and it
// is not a scan field.
//
// **This boundary is above the app shell.** `error.js` wraps its own
// segment's children, so a throw anywhere under `(account)` — including
// inside `(account)/app/layout.tsx`, which is where the sidebar, the domain
// block and the publishing card are read — lands here with no shell around
// it. That is the honest rendering: the shell states the publishing state
// (REQ-040), and a shell that could not be read must not be drawn from
// nothing.
//
// **The control is a plain `<a>`, not `next/link`** (issue 1341). Every
// other in-app link is a client transition (SPEC §4,
// 2026-10-08). This one is the exception because Next's error boundary
// clears its error only when the pathname changes: a client transition
// from a failed `/app` to `/app` would leave this screen standing and the
// control would do nothing. A full load is what tries again.
//
// **An error boundary is a Client Component** (Next's requirement). It
// takes no props: the thrown `error` is not ours to print, and a retry
// control is one S8 does not draw and no approved string names.
"use client";

import type React from "react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { ArrowLeft } from "lucide-react";
import { ErrorScreen } from "@/app/_fallback/Fallback";

/** Owner-owed (12a): S8 draws no line for the error page. */
const LINE: CopyKey = "chrome.error.line";

const OVERVIEW = "/app";

const TEST_ID = "account-error";

export default function AccountError(): React.JSX.Element {
  return (
    <ErrorScreen
      line={<p>{copy(LINE)}</p>}
      action={
        // eslint-disable-next-line local/no-plain-app-link -- the error boundary clears only on a full load
        <a href={OVERVIEW} className="btn btn-ghost">
          <ArrowLeft size={20} strokeWidth={1.75} aria-hidden />
          {copy("chrome.back-to-overview")}
        </a>
      }
      testId={TEST_ID}
    />
  );
}
