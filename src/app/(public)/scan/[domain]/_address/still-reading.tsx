// SPEC §2 (owner, 2026-10-15, issue 1440) — "Still reading 3 searches…"
//
// The searches a free pass left unread are read by the `scan/finish-reads`
// job while this report is open. The line says so, and asks the small
// `reads` route every few seconds whether the job is done; only then is the
// route re-rendered, whose render carries no line and the new cells. It
// stops asking once the line's own window is over, so a job that never ran
// costs a few requests, not a tab that polls for ever.
//
// The sentence is rendered on the server and handed in: `copy()` on the
// client would ship the whole registry.
"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useRefreshWhenMoved } from "@/app/_poll/useRefreshWhenMoved";

/** How often the route is asked again. */
const REFRESH_MS = 5_000;

/** The asking runs only in the browser, so the server draws the line with no router. */
function Asking(p: { untilMs: number; scanId: string }): null {
  useRefreshWhenMoved({ url: `/api/scan/${encodeURIComponent(p.scanId)}/reads`, everyMs: REFRESH_MS, field: "finishing", waiting: true, untilMs: p.untilMs });
  return null;
}

export function StillReading(p: { line: string; untilMs: number; scanId: string }): React.JSX.Element {
  // The page is one cached copy, so only the browser's clock may show the line, and only inside its window; a finished
  // report, or one read with no JavaScript, never claims it is still reading.
  const atWindowEnd = useCallback(
    (changed: () => void) => {
      const timer = setTimeout(changed, Math.max(0, p.untilMs - Date.now()));
      return () => clearTimeout(timer);
    },
    [p.untilMs]
  );
  const hidden = !useSyncExternalStore(atWindowEnd, () => Date.now() < p.untilMs, () => false);
  return (
    <p role="status" className={`col-span-full text-sm text-base-content/70 ${hidden ? "hidden" : ""}`} data-testid="report-finishing-reads">
      {p.line}
      {hidden ? null : <Asking untilMs={p.untilMs} scanId={p.scanId} />}
    </p>
  );
}
