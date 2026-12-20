// SPEC §5 — Overview's "Check connection now": the same Server Function
// setup and Settings press, a status line that says when the host was last
// asked, and the press's answer in the one map setup and Settings draw. The
// hourly check stays; this press is optional.
"use client";

import type React from "react";
import { useState } from "react";
import { Clock, RefreshCw } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { checkConnection, type ConnectionCheck } from "../../_destination/check-actions";
import { PressAnswer, pressLines, type PressLine } from "../../_destination/CheckConnection";
import { formatTime } from "../_shell/format";
import { useWritable } from "../_shell/writable";
import type { CheckWords } from "./words";

/** A press that threw is the vendor not answering, told the same way. */
const NO_ANSWER: ConnectionCheck = { outcome: "could_not_ask", because: "no_answer", dns: null };

export function CheckNow(p: {
  /** When the domain list was last asked, as the row stores it. */
  checkedAt: string | null;
  /** A host once live: the head already says we check every hour, so the wait line is not repeated. */
  broken: boolean;
  timeZone: string;
  words: CheckWords;
}): React.JSX.Element {
  const w = p.words;
  const [running, setRunning] = useState(false);
  const [checkedAt, setCheckedAt] = useState(p.checkedAt);
  const [lines, setLines] = useState<readonly PressLine[] | null>(null);
  const [tooSoon, setTooSoon] = useState<string | null>(null);
  const writable = useWritable();

  async function press(): Promise<void> {
    setRunning(true);
    let answer = NO_ANSWER;
    try {
      answer = await checkConnection({ draft: null });
    } catch {
      // Told as "could not ask" below.
    }
    if (answer.outcome === "asked") setCheckedAt(new Date().toISOString());
    else if (answer.outcome === "too_soon" && answer.state !== null) setCheckedAt(answer.checkedAt);
    setTooSoon(
      answer.outcome === "too_soon"
        ? fill(w["settings.destination.check.too-soon"], { time: formatTime(new Date(answer.checkedAt), p.timeZone), seconds: answer.askAgainInS })
        : null
    );
    setLines(pressLines(answer, w, "settings.destination.check.live"));
    setRunning(false);
  }

  const checked = checkedAt === null ? w["overview.connect.unchecked"] : fill(w["overview.connect.checked"], { time: formatTime(new Date(checkedAt), p.timeZone) });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {writable ? (
        <button
          type="button"
          className="btn btn-primary self-start"
          disabled={running}
          onClick={() => {
            void press();
          }}
          data-testid="connect-check"
        >
          <RefreshCw aria-hidden size={16} strokeWidth={1.75} />
          {w["overview.connect.check"]}
        </button>
      ) : null}
      <p role="status" className="flex min-w-0 items-start gap-2 text-sm" data-testid="connect-status">
        <Clock aria-hidden size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span className="min-w-0">
          <strong className="me-1" data-testid="connect-checked">
            {checked}
          </strong>
          {lines !== null || p.broken ? null : <span className="text-base-content/70">{w["settings.destination.check.wait"]}</span>}
        </span>
      </p>
      {lines === null ? null : <PressAnswer lines={lines} words={w} />}
      {tooSoon === null ? null : (
        <p className="alert alert-soft text-sm" data-testid="connect-note">
          {tooSoon}
        </p>
      )}
    </div>
  );
}
