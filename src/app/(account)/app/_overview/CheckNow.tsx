// SPEC §5 — Overview's "Check connection now": the same Server Function
// setup and Settings press, and one status line that says when the host was
// last asked and what was found, a press inside the floor included. The
// hourly check stays; this press is optional.
"use client";

import type React from "react";
import { useState } from "react";
import Link from "next/link";
import { Clock, RefreshCw } from "lucide-react";
import { fill } from "@/lib/presentation/copy/fill";
import { checkConnection, type ConnectionCheck } from "../../_destination/check-actions";
import { formatTime } from "../_shell/format";
import { SETTINGS_TAB_HREF } from "../settings/tabs";
import { useWritable } from "../_shell/writable";
import type { CheckWords } from "./words";

/** What a press adds under the status line, already written. */
function noteOf(answer: ConnectionCheck, timeZone: string, w: CheckWords): string | null {
  const elsewhere =
    (answer.outcome === "asked" || answer.outcome === "too_soon") && answer.state !== "live" && answer.dns?.state === "points_elsewhere"
      ? fill(w["settings.destination.check.dns.points-elsewhere"], { target: answer.dns.target })
      : null;
  switch (answer.outcome) {
    case "asked":
      return elsewhere;
    case "could_not_ask":
      return w[answer.because === "not_configured" ? "settings.destination.check.not-configured.unconfirmed" : "settings.destination.check.could-not-ask"];
    case "too_soon":
      return [
        elsewhere,
        fill(w["settings.destination.check.too-soon"], {
          time: formatTime(new Date(answer.checkedAt), timeZone),
          seconds: answer.askAgainInS,
        }),
      ].filter((line) => line !== null).join(" ");
    case "refused":
      return null;
  }
}

export function CheckNow(p: {
  /** When the domain list was last asked, as the row stores it. */
  checkedAt: string | null;
  timeZone: string;
  words: CheckWords;
}): React.JSX.Element {
  const [running, setRunning] = useState(false);
  const [checkedAt, setCheckedAt] = useState(p.checkedAt);
  const [live, setLive] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const writable = useWritable();

  async function press(): Promise<void> {
    setRunning(true);
    try {
      const answer = await checkConnection({ draft: null });
      if (answer.outcome === "asked") {
        setCheckedAt(new Date().toISOString());
        setLive(answer.state === "live");
      } else if (answer.outcome === "too_soon" && answer.state !== null) {
        setCheckedAt(answer.checkedAt);
        setLive(answer.state === "live");
      }
      setNote(noteOf(answer, p.timeZone, p.words));
    } catch {
      setNote(p.words["settings.destination.check.could-not-ask"]);
    } finally {
      setRunning(false);
    }
  }

  const checked = live
    ? p.words["settings.destination.check.live"]
    : checkedAt === null
      ? p.words["overview.connect.unchecked"]
      : fill(p.words["overview.connect.checked"], { time: formatTime(new Date(checkedAt), p.timeZone) });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {writable ? <button
          type="button"
          className="btn btn-primary"
          disabled={running}
          onClick={() => {
            void press();
          }}
          data-testid="connect-check"
        >
          <RefreshCw aria-hidden size={16} strokeWidth={1.75} />
          {p.words["overview.connect.check"]}
        </button> : null}
        <Link className="link link-primary link-hover inline-flex min-h-11 items-center text-sm font-semibold no-underline" href={SETTINGS_TAB_HREF.pages} data-testid="connect-guide">
          {p.words["overview.connect.guide"]}
        </Link>
      </div>
      <p role="status" className="flex min-w-0 items-start gap-2 text-sm" data-testid="connect-status">
        <Clock aria-hidden size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span className="min-w-0">
          <strong className="me-1" data-testid="connect-checked">
            {checked}
          </strong>
          <span className="text-base-content/70">{p.words["overview.connect.hourly"]}</span>
        </span>
      </p>
      {note === null ? null : (
        <p className="alert alert-soft text-sm" data-testid="connect-note">
          {note}
        </p>
      )}
    </div>
  );
}
