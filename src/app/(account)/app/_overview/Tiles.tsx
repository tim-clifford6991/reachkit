// SPEC §4 *Overview's four tiles* — the row of four that heads Overview's
// results and its four details: full on `/app`, compact (and a strip on a
// phone) above a detail. Each tile is one link to the rows it counts.
import type React from "react";
import Link from "next/link";
import { ArrowRight, CircleCheck, MousePointerClick, Search, Sparkles, type LucideIcon } from "lucide-react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { GrowthLine, type GrowthWeek } from "@/ui/charts/GrowthLine";
import { formatCount, formatDate, formatShortDay } from "../_shell/format";
import { ARROW_NUDGE, CARD_LIFT } from "@/ui/lift";
import { Box, Waiting } from "../_shell/skeletons";
import { REGION } from "./frame";
import { type Tile, type TileChange, type TileKey, type TilesModel } from "@/lib/measure/results";
import { changeWords, ofWords, TILE_NAME, TILE_UNREAD, underWords } from "@/lib/measure/results-words";

export const TILE_HREF: Readonly<Record<TileKey, string>> = {
  pages: "/app/pages",
  google: "/app/search",
  ai: "/app/ai-answers",
  visits: "/app/pages?from=visits",
};

const ICON: Readonly<Record<TileKey, LucideIcon>> = { pages: CircleCheck, google: Search, ai: Sparkles, visits: MousePointerClick };
const SHORT: Readonly<Record<TileKey, CopyKey>> = {
  pages: "overview.tile.short.pages",
  google: "overview.tile.short.google",
  ai: "overview.tile.short.ai",
  visits: "overview.tile.short.visits",
};
const INK = "text-sm text-base-content/70";

// Visits' only date is a UTC day held at noon, the same day in every zone.
const ofLine = (tile: Tile): string => {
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

function Figure(p: { tile: Tile; className: string }): React.JSX.Element {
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

const WEEK_MS = 7 * 86_400_000;

/** The same mark on every tile at every width, or the day its second reading lands; no date where none is known. */
function Trend(p: { tile: Tile; dates: TileDates }): React.JSX.Element | null {
  const series = p.tile.series ?? [];
  const read = series.filter((v) => v !== null).length;
  if (read < 2) {
    // Pages draws all six points the day one goes live; any other line's second reading is a Monday's check.
    const starts = p.tile.key === "pages" ? p.dates.goLive : new Date(p.dates.due.getTime() + (read === 0 || p.tile.later ? WEEK_MS : 0));
    // A WordPress site is never read and a failed read has no date: the space holds, so the four links share one baseline.
    if (starts === null || p.tile.of.kind === "wordpress" || p.tile.of.kind === "unread") return <span className="block h-9" />;
    return <span className={`${INK} flex min-h-9 items-end`}>{copy("overview.tile.trend.soon", { date: formatShortDay(starts, p.dates.timeZone) })}</span>;
  }
  const unread = copy("overview.tile.change.unread", { what: copy(TILE_UNREAD[p.tile.key]) });
  const weeks = series.map((value, i): GrowthWeek => (value === null ? { name: String(i), value: null, account: unread, cuts: true } : { name: String(i), value }));
  const values = series.map((v) => (v === null ? copy("overview.tile.trend.gap") : formatCount(v))).join(", ");
  return (
    <span className="block h-9">
      <span className="sr-only">{copy("overview.tile.trend.sr", { weeks: formatCount(series.length), values })}</span>
      <GrowthLine weeks={weeks as [GrowthWeek, ...GrowthWeek[]]} compact />
    </span>
  );
}

const CARD = "card card-border h-full w-full bg-base-100";
/** A card that opens another screen lifts; the current tile opens this one, so it does not move. */
const LIFT = `${CARD_LIFT} hover:border-primary`;
/** The detail strip: 2×2 on a narrow phone, so no fixed name is cut, then one row. */
const STRIP = "grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4 lg:gap-3";

/** The full row: `/app`, after the head and today's page. */
export function Tiles(p: { model: TilesModel; dates: TileDates }): React.JSX.Element {
  return (
    <nav className="min-w-0" aria-label={copy("overview.tiles.label")} data-testid="overview-tiles">
      <ul className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4" data-frame={REGION.tiles}>
        {p.model.tiles.map((tile) => {
          const Icon = ICON[tile.key];
          const change = tile.change === null ? null : changeLine(tile.key, tile.change, p.dates);
          const under = underWords(tile, { count: formatCount });
          const shown = shownLine(tile, p.dates) ?? (under === null ? null : copy(under.text, under.vars));
          return (
            <li key={tile.key} className="flex min-w-0">
              <Link className={`${CARD} ${LIFT}`} href={TILE_HREF[tile.key]} prefetch={true} data-testid={`overview-tile-${tile.key}`}>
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
                    <Trend tile={tile} dates={p.dates} />
                  </span>
                  <span className="flex items-center gap-1 pt-2 text-sm font-semibold text-primary">
                    {copy("overview.tile.see")}
                    <ArrowRight className={`size-4 ${ARROW_NUDGE}`} aria-hidden />
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Above a detail: *Back to Overview*, then the compact row at `lg` and a strip below it. */
export function DetailTiles(p: { model: TilesModel | null; tab: TileKey }): React.JSX.Element {

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <BackToOverview />
      {p.model === null ? null : (
        <nav className="min-w-0" aria-label={copy("overview.tiles.label")} data-testid="overview-tiles">
          <ul className={STRIP} data-frame={REGION.detailTiles}>
            {p.model.tiles.map((tile) => {
              const here = tile.key === p.tab;
              const Icon = ICON[tile.key];
              return (
                <li key={tile.key} className="flex min-w-0">
                  <Link
                    className={`${CARD} ${here ? "border-primary" : LIFT}`}
                    href={TILE_HREF[tile.key]}
                    prefetch={true}
                    aria-current={here ? "page" : undefined}
                    data-testid={`overview-tile-${tile.key}`}
                  >
                    <span className="card-body min-h-11 min-w-0 justify-center gap-0.5 p-2 text-center text-sm lg:hidden">
                      <span>{copy(SHORT[tile.key])}</span>
                      <Figure tile={tile} className="font-semibold tabular-nums" />
                    </span>
                    <span className="card-body hidden min-w-0 gap-1 p-3 lg:flex">
                      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold lg:min-h-10">
                        <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                        <span className="min-w-0">{copy(TILE_NAME[tile.key])}</span>
                      </span>
                      <Figure tile={tile} className="text-xl leading-snug font-semibold tabular-nums" />
                      <span className={INK}>{ofLine(tile)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}

function BackToOverview(): React.JSX.Element {
  return (
    <Link className="link link-hover inline-flex min-h-11 w-fit items-center text-sm" href="/app" prefetch={true}>
      {copy("chrome.back-to-overview")}
    </Link>
  );
}

/** A detail while it loads: the same link and strip, so nothing moves when the detail arrives. */
export function DetailTilesSkeleton(): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <BackToOverview />
      <Waiting testId="detail-tiles-skeleton" className={STRIP} frame={REGION.detailTiles}>
        {[0, 1, 2, 3].map((i) => (
          <Box key={i} className="h-14 w-full lg:h-24" />
        ))}
      </Waiting>
    </div>
  );
}
