// SPEC §5 — Overview's "Check connection now": the same Server Function
// setup and Settings press, a status line that says when the host was last
// asked, and the press's answer in the one map setup and Settings draw. The
// hourly check stays; this press is optional.
"use client";

import type React from "react";
import { useState, useTransition } from "react";
import { Clock, RefreshCw } from "lucide-react";
import { say } from "@/app/_toast/say";
import { fill } from "@/lib/presentation/copy/fill";
import { checkConnection } from "../../_destination/check-actions";
import { NO_ANSWER, PressAnswer, pressLines, type PressLine } from "../../_destination/CheckConnection";
import { formatTime } from "../_shell/format";
import { useWritable } from "../_shell/writable";
import type { CheckWords } from "./words";

export function CheckNow(p: {
  /** When the domain list was last asked, as the row stores it. */
  checkedAt: string | null;
  timeZone: string;
  words: CheckWords;
}): React.JSX.Element {
  const w = p.words;
  const [running, startRunning] = useTransition();
  const [checkedAt, setCheckedAt] = useState(p.checkedAt);
  const [lines, setLines] = useState<readonly PressLine[] | null>(null);
  const [tooSoon, setTooSoon] = useState<string | null>(null);
  const writable = useWritable();

  async function press(): Promise<void> {
    let answer = NO_ANSWER;
    try {
      answer = await checkConnection({ redraw: true });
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
    const said = pressLines(answer, w, "settings.destination.check.live", lines ?? []);
    setLines(said);
    // Once live the redrawn Overview holds no connect card, so the answer outlives it.
    if (said[0]?.id === "live") say(said[0].text, "ok");
  }

  const checked = checkedAt === null ? w["overview.connect.unchecked"] : fill(w["overview.connect.checked"], { time: formatTime(new Date(checkedAt), p.timeZone) });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {writable ? (
        <button
          type="button"
          className="btn btn-primary self-start"
          disabled={running}
          onClick={() => startRunning(press)}
          data-testid="connect-check"
        >
          {running ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <RefreshCw aria-hidden size={16} strokeWidth={1.75} />}
          {w["overview.connect.check"]}
        </button>
      ) : null}
      <p role="status" className="flex min-w-0 items-start gap-2 text-sm" data-testid="connect-status">
        <Clock aria-hidden size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span className="min-w-0">
          <strong className="me-1" data-testid="connect-checked">
            {checked}
          </strong>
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
