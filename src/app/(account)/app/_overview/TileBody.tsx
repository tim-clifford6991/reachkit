// SPEC §4 *Overview's four tiles* — one tile's inside, its words and figure; the trend line is the caller's child.
import type React from "react";
import { ArrowRight, CircleCheck, MousePointerClick, Search, Sparkles, type LucideIcon } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { formatCount, formatShortDay } from "@/lib/presentation/format";
import { ARROW_NUDGE } from "@/ui/lift";
import type { Tile, TileKey } from "@/lib/measure/results";
import { besideWords, changeWords, lineWords, reasonWords, TILE_NAME, type Said, type TileDays, type TileFormat } from "@/lib/measure/results-words";

export const ICON: Readonly<Record<TileKey, LucideIcon>> = { pages: CircleCheck, google: Search, ai: Sparkles, visits: MousePointerClick };
export const INK = "text-sm text-base-content/70";

export interface TileDates extends TileDays {
  timeZone: string;
}

const formatIn = (timeZone: string): TileFormat => ({ count: formatCount, day: (at) => formatShortDay(at, timeZone) });
const say = (said: Said | null): string | null => (said === null ? null : copy(said.text, said.vars));

/** A detail's compact tile: what the figure is read against, or why there is none. Visits' only date is a UTC day held at noon, the same day in every zone. */
export const ofLine = (tile: Tile): string | null => say(besideWords(tile, formatIn("UTC")) ?? reasonWords(tile, null, formatIn("UTC")));

export function Figure(p: { tile: Tile; className: string }): React.JSX.Element {
  return p.tile.n === null ? (
    <span className={p.className}>
      <span aria-hidden>{copy("unmeasured.dash")}</span>
      <span className="sr-only">{copy("overview.tile.due.sr")}</span>
    </span>
  ) : (
    <span className={p.className}>{formatCount(p.tile.n)}</span>
  );
}

/** One full tile's inside, its trend line passed in. */
export function TileBody(p: { tile: Tile; dates: TileDates; children?: React.ReactNode }): React.JSX.Element {
  const { tile } = p;
  const Icon = ICON[tile.key];
  const f = formatIn(p.dates.timeZone);
  const beside = say(besideWords(tile, f));
  const change = say(changeWords(tile, f));
  return (
    <div className="card-body min-w-0 gap-1.5 p-3 sm:p-5">
      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
        <Icon className="size-4 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0">{copy(TILE_NAME[tile.key])}</span>
        <ArrowRight className={`ms-auto size-4 shrink-0 text-primary ${ARROW_NUDGE}`} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <Figure tile={tile} className="text-3xl leading-snug font-semibold tabular-nums" />
        {beside === null ? null : <span className={INK}>{beside}</span>}
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {lineWords(tile, p.dates, f).map((said) => (
          <span key={said.text} className={`${INK} break-words`}>{say(said)}</span>
        ))}
        {change === null ? null : tile.change?.kind === "up" ? (
          <span className="badge badge-soft badge-sm badge-success h-auto max-w-full">{change}</span>
        ) : (
          <span className={INK}>{change}</span>
        )}
      </span>
      <div className="mt-auto min-w-0 pt-2">{p.children}</div>
    </div>
  );
}
