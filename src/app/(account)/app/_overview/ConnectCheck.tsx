// SPEC §5 — Overview's check of the address: the shared press, and when the host was last asked.
"use client";

import type React from "react";
import { useState } from "react";
import { Clock, RefreshCw } from "lucide-react";
import { say } from "@/app/_toast/say";
import { fill } from "@/lib/presentation/copy/fill";
import { formatTime } from "@/lib/presentation/format";
import { CheckConnection, liveLine } from "../../_destination/CheckConnection";
import { useWritable } from "../_shell/writable";
import type { CheckWords } from "./words";

const PRESS = "btn btn-primary self-start";

export function ConnectCheck(p: {
  /** When the domain list was last asked, as the row stores it. */
  checkedAt: string | null;
  timeZone: string;
  words: CheckWords;
}): React.JSX.Element {
  const w = p.words;
  const [checkedAt, setCheckedAt] = useState(p.checkedAt);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {useWritable() ? (
        <CheckConnection
          redraw
          icon={RefreshCw}
          timeZone={p.timeZone}
          pressClass={PRESS}
          words={w}
          onAnswer={(answer) => {
            if (answer.outcome === "asked") setCheckedAt(new Date().toISOString());
            else if (answer.outcome === "too_soon" && answer.state !== null) setCheckedAt(answer.checkedAt);
            // Once live the redrawn Overview holds no connect card, so the answer outlives it.
            if ((answer.outcome === "asked" || answer.outcome === "too_soon") && answer.state === "live") say(liveLine(answer, w, "settings.destination.check.live"), "ok");
          }}
        />
      ) : null}
      <p role="status" className="flex min-w-0 items-start gap-2 text-sm" data-testid="connect-status">
        <Clock aria-hidden size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <strong className="min-w-0">
          {checkedAt === null ? w["overview.connect.unchecked"] : fill(w["overview.connect.checked"], { time: formatTime(new Date(checkedAt), p.timeZone) })}
        </strong>
      </p>
    </div>
  );
}
