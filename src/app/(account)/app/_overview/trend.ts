// The weeks of a figure's line, named by their Mondays, as every chart of `resultsOf`'s series draws them.
import { copy } from "@/lib/presentation/copy";
import { weeksBefore, type TileWeek } from "@/lib/measure/results";
import type { GrowthWeek } from "@/ui/charts/GrowthLine";
import { formatShortDay } from "@/lib/presentation/format";

/** The weeks are days, not instants: noon UTC names the same day in every zone. */
export function trendWeeks(series: readonly TileWeek[], week: string): readonly [GrowthWeek, ...GrowthWeek[]] {
  return series.map(({ value, read }, i): GrowthWeek => ({
    name: formatShortDay(new Date(`${weeksBefore(week, series.length - 1 - i)}T12:00:00Z`), "UTC"),
    value,
    ...(read ? {} : { unread: copy("overview.tile.trend.gap") }),
  })) as [GrowthWeek, ...GrowthWeek[]];
}
