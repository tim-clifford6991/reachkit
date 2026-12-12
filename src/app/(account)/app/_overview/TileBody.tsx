// SPEC §4 *Overview's four tiles* — one tile's inside, its words and figure. Apart from `Tiles.tsx` so a page can draw
// a tile without shipping the chart library: the trend line is the caller's child.
import type React from "react";
import { ArrowRight, CircleCheck, MousePointerClick, Search, Sparkles, type LucideIcon } from "lucide-react";
import { copy } from "@/lib/presentation/copy";
import { formatCount, formatDate, formatShortDay } from "../_shell/format";
import { ARROW_NUDGE } from "@/ui/lift";
import { type Tile, type TileChange, type TileKey } from "@/lib/measure/results";
import { changeWords, ofWords, TILE_NAME, underWords } from "@/lib/measure/results-words";

export const ICON: Readonly<Record<TileKey, LucideIcon>> = { pages: CircleCheck, google: Search, ai: Sparkles, visits: MousePointerClick };
export const INK = "text-sm text-base-content/70";

// Visits' only date is a UTC day held at noon, the same day in every zone.
export const ofLine = (tile: Tile): string => {
  const of = ofWords(tile, { count: formatCount, date: (at) => formatShortDay(at, "UTC") });
  return copy(of.text, of.vars);
};

export interface TileDates {
  /** The next Monday's check. */
  due: Date;
  /** The next page's go-live. */
  goLive: Date | null;
  timeZone: string;
}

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

/** On Google's line beneath the of-line; `null` on every other tile. */
function shownLine(tile: Tile, d: TileDates): string | null {
  const s = tile.shown;
  if (s === undefined) return null;
  if (s.kind === "no-console") return copy("overview.tile.google.no-console");
  if (s.kind === "shown") return s.n === 0 ? copy("overview.tile.google.shown.none") : s.n === 1 ? copy("overview.tile.google.shown.one") : copy("overview.tile.google.shown", { n: formatCount(s.n) });
  const date = s.start === null ? null : formatShortDay(new Date(`${s.start}T12:00:00Z`), d.timeZone);
  const c = formatCount(s.visited);
  if (s.visited === 0) return date === null ? copy("overview.tile.google.not-in") : copy("overview.tile.google.counts-start", { date });
  return date === null ? copy("overview.tile.google.visited.not-in", { c }) : copy("overview.tile.google.visited", { c, date });
}

function changeLine(key: TileKey, change: TileChange, d: TileDates): string | null {
  const said = changeWords(key, change, d, { count: formatCount, date: (at) => formatDate(at, d.timeZone), day: (at) => formatShortDay(at, d.timeZone) });
  return said === null ? null : copy(said.text, said.vars);
}

/** One full tile's inside, its trend line passed in; the landing's example picture draws it too, in a card that is no link. */
export function TileBody(p: { tile: Tile; dates: TileDates; children?: React.ReactNode }): React.JSX.Element {
  const { tile } = p;
  const Icon = ICON[tile.key];
  const change = tile.change === null ? null : changeLine(tile.key, tile.change, p.dates);
  const under = underWords(tile, { count: formatCount });
  const shown = shownLine(tile, p.dates) ?? (under === null ? null : copy(under.text, under.vars));
  return (
    <span className="card-body min-w-0 gap-1.5 p-3 sm:p-5">
      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold lg:min-h-10">
        <Icon className="size-4 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0">{copy(TILE_NAME[tile.key])}</span>
      </span>
      <Figure tile={tile} className="text-3xl leading-snug font-semibold tabular-nums" />
      <span className={`${INK} break-words`}>{ofLine(tile)}</span>
      {shown === null ? null : <span className={`${INK} break-words`}>{shown}</span>}
      <span className="mt-auto flex min-w-0 flex-col gap-1.5">
        {change === null ? null : (
          <span className={`text-sm ${tile.change?.kind === "up" ? "text-success" : "text-base-content/70"}`}>{change}</span>
        )}
        {p.children}
      </span>
      <span className="flex items-center gap-1 pt-2 text-sm font-semibold text-primary">
        {copy("overview.tile.see")}
        <ArrowRight className={`size-4 ${ARROW_NUDGE}`} aria-hidden />
      </span>
    </span>
  );
}
