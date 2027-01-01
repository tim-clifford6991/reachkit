// SPEC §7 — the calendar's one statement of supply: the engine's one notice in (`weekSupply`), one line out.
import { copy } from "@/lib/presentation/copy";
import { formatDate } from "@/lib/presentation/format";
import type { weekSupply } from "@/lib/opportunities";
import type { StalledCount } from "@/lib/publish/record/stalled";

/** §7's notice, with its zero told apart: `unmeasured` is an exhausted count over a market that was
 * never measured — there was nothing to use up, and "nothing worth publishing is left" is false. */
export type CalendarSupplyNotice = NonNullable<Awaited<ReturnType<typeof weekSupply>>>;

export function supplyLine(notice: CalendarSupplyNotice | null, timeZone: string): string | null {
  if (notice === null) return null;
  if (notice.kind === "unmeasured") return copy("calendar.supply.unmeasured");
  if (notice.kind === "measuring") return copy("calendar.supply.measuring");
  if (notice.kind === "exhausted") {
    if (notice.since === null) return copy("calendar.supply.exhausted.undated");
    return copy("calendar.supply.exhausted", {
      since: formatDate(notice.since, timeZone),
    });
  }
  return copy("calendar.supply.short", { days: String(notice.days) });
}

/** Why pages stall, as one line — the last seven days' pages and how many
 *  stopped before review. Nothing where no page stopped. */
export function stalledLine(count: StalledCount | null): string | null {
  if (count === null || count.stopped === 0) return null;
  return copy("calendar.supply.stalled", { written: String(count.written), stopped: String(count.stopped) });
}
