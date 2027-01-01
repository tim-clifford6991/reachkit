// SPEC §4 — "If ReachKit stopped its own work, the screen says so and gives a resume date or none —
// no vendor/cap detail." Neither stop has a date, so none is promised.
//
// A plain daisyUI `alert` with no tone colour: a stop is a fact about ReachKit, not an alarm about
// the customer's market.
import type React from "react";
import { CirclePause } from "lucide-react";
import { copy } from "@/lib/presentation/copy";

export function StoppedNotice(p: { stopped: boolean }): React.JSX.Element | null {
  if (!p.stopped) return null;
  return (
    <div role="status" className="alert items-start" data-testid="shell-stopped">
      <CirclePause size={20} strokeWidth={1.75} aria-hidden />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold" data-testid="shell-stopped-line">
          {copy("stopped.work.line")}
        </span>
        <span data-testid="shell-stopped-needs">{copy("stopped.work.needs-nothing")}</span>
        <span data-testid="shell-stopped-resumes">{copy("stopped.work.no-time-promised")}</span>
      </div>
    </div>
  );
}
