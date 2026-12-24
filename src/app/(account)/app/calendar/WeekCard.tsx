// SPEC §7 *This week* — whether, and at what time, the week's pages go live, and the week's foot: how the week was
// chosen, in the screen model's words.
import type React from "react";
import { ChevronDown } from "lucide-react";
import type { ScreenFoot } from "./week-screen";
import { clockTime } from "./dates";
import type { WeekModel } from "./month";

/** The hour the week's planned pages go live, or `null` while anything holds the site's pages. A written page has its own moment. */
export function weekGoesLive(week: Pick<WeekModel, "held" | "stopped">, publishTime: string | null): string | null {
  return week.held === null && week.stopped === null && publishTime !== null ? clockTime(publishTime) : null;
}

export function WeekFoot(p: { words: ScreenFoot }): React.JSX.Element {
  // A quiet link that opens in place, as the board draws it: no box, a chevron that turns.
  return (
    <details className="collapse group min-w-0 rounded-none" data-testid="plan-chosen">
      <summary className="collapse-title link link-primary flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 p-0 text-sm font-semibold no-underline [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-180" />
        {p.words.title}
      </summary>
      <p className="collapse-content p-0 text-sm">{p.words.body}</p>
    </details>
  );
}
