// SPEC §6 *Read my site again*: the button, busy until the read ends, and one line on when it works again or that the read failed.
"use client";

import type React from "react";
import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { useRefreshWhenMoved } from "@/app/_poll/useRefreshWhenMoved";
import { say } from "@/app/_toast/say";
import { READ_AGAIN } from "@/lib/config/constants";
import type { ReadStands } from "@/lib/site-profile/read-again";
import { useWritable } from "../../_shell/writable";
import { readAgainAction } from "../change-actions";
import { SOFT } from "../frame";
import type { ReadAgainState } from "../market-state";
import type { ReadAgainWords } from "../words";

export function ReadAgain(p: { state: ReadStands["state"]; line: string | null; words: ReadAgainWords }): React.JSX.Element | null {
  const w = p.words;
  const [refused, setRefused] = useState<string | null>(null);
  const [pressing, start] = useTransition();
  if (!useWritable()) return null;

  function press(): void {
    start(async () => {
      const answer = await readAgainAction().catch((): ReadAgainState => ({ answer: "refused", line: w["settings.answer.could-not-ask"] }));
      setRefused(answer.answer === "refused" ? answer.line : null);
      if (answer.answer === "started") say(answer.said, "ok");
    });
  }
  const failed = p.state === "unread" || (p.state === "ready" && refused !== null);
  const line = p.state === "ready" ? refused : p.line;

  return (
    <>
      <button type="button" className={SOFT} disabled={pressing || p.state !== "ready"} onClick={press} data-testid="business-read-again">
        {pressing || p.state === "reading" ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <RefreshCw size={16} strokeWidth={1.75} aria-hidden />}
        {w["settings.business.read-again"]}
      </button>
      {line === null ? null : (
        <p role={failed ? "alert" : undefined} className={`w-full wrap-anywhere ${failed ? "text-sm text-error" : "text-xs text-base-content/70"}`} data-testid="business-read-again-line">
          {line}
        </p>
      )}
      {p.state === "reading" ? <Watch /> : null}
    </>
  );
}

/** Refreshes the card once the read has ended, whichever way. */
function Watch(): null {
  useRefreshWhenMoved({ url: "/api/read-again", everyMs: READ_AGAIN.askMs, field: "reading", waiting: true });
  return null;
}
