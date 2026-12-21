// SPEC §4 *Overview's four tiles* — the row of four that heads Overview's
// results and its four details: full on `/app`, compact (and a strip on a
// phone) above a detail. Each tile is one link to the rows it counts.
import type React from "react";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { GrowthLine, type GrowthWeek } from "@/ui/charts/GrowthLine";
import { formatCount, formatShortDay } from "../_shell/format";
import { IntentLink, PressedWait } from "../_shell/IntentLink";
import { CARD_LIFT } from "@/ui/lift";
import { Box, Waiting } from "../_shell/skeletons";
import { REGION } from "./frame";
import { weeksBefore, type Tile, type TileKey, type TilesModel } from "@/lib/measure/results";
import { TILE_NAME } from "@/lib/measure/results-words";
import { Figure, ICON, INK, ofLine, TileBody, type TileDates } from "./TileBody";

export const TILE_HREF: Readonly<Record<TileKey, string>> = {
  pages: "/app/pages",
  google: "/app/search",
  ai: "/app/ai-answers",
  visits: "/app/pages?from=visits",
};

const SHORT: Readonly<Record<TileKey, CopyKey>> = {
  pages: "overview.tile.short.pages",
  google: "overview.tile.short.google",
  ai: "overview.tile.short.ai",
  visits: "overview.tile.short.visits",
};
const WEEK_MS = 7 * 86_400_000;

/** The box every tile's line is drawn in, a third of the card, so the four share one baseline. */
const TREND = "h-24";

/** The tile's stored weeks, its first and last named beneath, or the day its second reading lands; no date where none is known. */
function Trend(p: { tile: Tile; week: string; dates: TileDates }): React.JSX.Element {
  const { tile } = p;
  const series = tile.series ?? [];
  const read = series.filter((v) => v !== null).length;
  if (read < 2) {
    // Pages draws all six points the day one goes live; any other line's second reading is a Monday's check.
    // On Google's needs two readings after its counts start, a day not always known.
    const counts = tile.shown?.kind === "waiting" ? tile.shown : null;
    const starts = tile.key === "pages" ? p.dates.goLive : counts !== null ? (counts.start === null ? null : new Date(Date.parse(`${counts.start}T12:00:00Z`) + WEEK_MS)) : new Date(p.dates.due.getTime() + (read === 0 || tile.later ? WEEK_MS : 0));
    // A WordPress site is never read and a failed read has no date: the space holds.
    const dated = starts !== null && tile.of.kind !== "wordpress" && tile.of.kind !== "unread";
    return <p className={`${INK} ${TREND} flex items-end`}>{dated ? copy("overview.tile.trend.soon", { date: formatShortDay(starts, p.dates.timeZone) }) : null}</p>;
  }
  // The weeks are days, not instants: noon UTC names the same day in every zone.
  const names = series.map((_, i) => formatShortDay(new Date(`${weeksBefore(p.week, series.length - 1 - i)}T12:00:00Z`), "UTC"));
  const weeks = series.map((value, i): GrowthWeek => (value === null ? { name: names[i]!, value: null, account: copy("overview.tile.trend.gap"), cuts: true } : { name: names[i]!, value }));
  const name = copy(tile.shown?.kind === "shown" ? "overview.tile.trend.shown" : TILE_NAME[tile.key]);
  return (
    <div className={`${TREND} flex min-w-0 flex-col`}>
      <div className="min-h-0 flex-1">
        <GrowthLine weeks={weeks as [GrowthWeek, ...GrowthWeek[]]} label={copy("overview.tile.trend.label", { name, weeks: formatCount(series.length) })} />
      </div>
      <div className="flex justify-between gap-2 text-xs text-base-content/70" aria-hidden>
        <span>{names[0]}</span>
        <span>{names.at(-1)}</span>
      </div>
    </div>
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
        {p.model.tiles.map((tile) => (
          <li key={tile.key} className="flex min-w-0">
            <IntentLink className={`${CARD} ${LIFT}`} href={TILE_HREF[tile.key]} data-testid={`overview-tile-${tile.key}`}>
              <TileBody tile={tile} dates={p.dates}>
                <Trend tile={tile} week={p.model.week} dates={p.dates} />
              </TileBody>
            </IntentLink>
          </li>
        ))}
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
                  <IntentLink
                    className={`${CARD} ${here ? "border-primary" : LIFT}`}
                    href={TILE_HREF[tile.key]}
                    aria-current={here ? "page" : undefined}
                    data-testid={`overview-tile-${tile.key}`}
                  >
                    <span className="card-body min-h-11 min-w-0 justify-center gap-0.5 p-2 text-center text-sm lg:hidden">
                      <span>{copy(SHORT[tile.key])}</span>
                      <PressedWait>
                        <Figure tile={tile} className="font-semibold tabular-nums" />
                      </PressedWait>
                    </span>
                    <span className="card-body hidden min-w-0 gap-1 p-3 lg:flex">
                      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                        <Icon className="size-4 shrink-0 text-primary" aria-hidden />
                        <span className="min-w-0">{copy(TILE_NAME[tile.key])}</span>
                      </span>
                      <PressedWait>
                        <Figure tile={tile} className="text-xl leading-snug font-semibold tabular-nums" />
                      </PressedWait>
                      <span className={INK}>{ofLine(tile)}</span>
                    </span>
                  </IntentLink>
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
    <IntentLink className="link link-hover inline-flex min-h-11 w-fit items-center text-sm" href="/app">
      {copy("chrome.back-to-overview")}
    </IntentLink>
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
