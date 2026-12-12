// SPEC §7 (2026-09-20, #908, issue 930) — the parts a day draws, shared by
// Plan's week rows (`WeekGrid`) and Overview's week (`ThisWeek`): the page a
// stage filter leaves, the New or Update chip and the state badge; the lines a
// day says are `card-lines.ts`'s, read on the server.
import type React from "react";
import { Calendar, CircleCheck, CircleStop, Clock, PencilLine, Plus, RefreshCw, type LucideIcon } from "lucide-react";
import { dayStateOf, type DayCell, type PageOnDay } from "./month";
import { DAY_STATE_COPY_KEY, DAY_STATE_TONE, TONE_BADGE, type DayState, type StageFilter } from "./stages";
import type { DayWords } from "./words";

/**
 * The page a card draws under the stage filter that is on.
 *
 * REQ-043 c3: with a stage selected, a date holding no page of it draws its
 * date and nothing else — never the date's empty-day reason, because "no
 * page of this stage here" and "nothing was worth publishing here" are
 * different statements.
 */
export function pageShownBy(cell: DayCell, filter: StageFilter): PageOnDay | null {
  if (cell.page === null) return null;
  return filter === "all" || cell.page.stage === filter ? cell.page : null;
}

/** What a page is, as the board's chip: New, or Update; `label` where the chip names the type too. */
export function KindChip(p: { update: boolean; label?: string; words: DayWords }): React.JSX.Element {
  const Icon = p.update ? RefreshCw : Plus;
  return (
    <span className="badge badge-sm badge-soft badge-primary shrink-0 gap-1 font-semibold" data-testid="day-kind">
      <Icon aria-hidden className="size-3" />
      {p.label ?? p.words[p.update ? "calendar.card.update" : "calendar.chip.new"]}
    </span>
  );
}

/** The icon a state badge opens with (DESIGN E29), only where the boards draw one. */
const DAY_STATE_ICON: Readonly<Partial<Record<DayState, LucideIcon>>> = {
  planned: Calendar,
  writing: PencilLine,
  written: Clock,
  live: CircleCheck,
  stopped: CircleStop,
};

/** A day's state as a badge, or nothing for a day with nothing to say. */
export function DayStateBadge(p: { cell: DayCell; filter: StageFilter; words: DayWords }): React.JSX.Element | null {
  // A stage filter narrows to pages; a hidden page states no state either.
  if (p.cell.page !== null && pageShownBy(p.cell, p.filter) === null) return null;
  if (p.cell.page === null && p.filter !== "all") return null;
  const state = dayStateOf(p.cell);
  return state === null ? null : <StateBadge state={state} words={p.words} />;
}

/** A state's badge alone; the landing's example week draws it too. */
export function StateBadge(p: { state: DayState; words: DayWords }): React.JSX.Element {
  const { state } = p;
  const tone = DAY_STATE_TONE[state];
  const Icon = DAY_STATE_ICON[state];
  return (
    <span
      className={`badge badge-sm shrink-0 gap-1 whitespace-nowrap font-semibold ${tone === "neutral" ? "badge-ghost" : `badge-soft ${TONE_BADGE[tone]}`}`}
      data-testid="day-state"
      data-state={state}
    >
      {Icon === undefined ? null : <Icon aria-hidden className="size-3" />}
      {p.words[DAY_STATE_COPY_KEY[state]]}
    </span>
  );
}
