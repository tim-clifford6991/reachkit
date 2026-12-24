// BUILD §4.6, §7 — the calendar's one statement of supply.
//
// `supplyNotice` returns at most one notice and its precedence is total
// (`exhausted` > `short`) — "the customer reads one
// statement of supply, not two". This file is the other half of that
// promise on the screen's side: one notice in, one line out, and no arm
// that renders two.
//
// **It composes nothing.** Each arm is a registry key with its own slots, read through the shell's
// `writtenLine`, so an unwritten line renders as nothing rather than as a placeholder. The three
// keys are the owner's and are empty today.
//
// **A notice with no date gets its own sentence**. An empty `{since}` slot would read "… is left in
// your market, since."
//
// `SupplyNotice`'s `since` is `Date | null` by declaration, so this is a
// state a real site reaches. The two arms are two keys, both approved, and
// the claim is word-for-word the same in each — only the clause that names
// a date the product does not have is gone. A slot is never rendered
// blank.
import { writtenLine } from "../_shell/written";
import { formatDate } from "../_shell/format";
import type { weekSupply } from "@/lib/opportunities";
import type { StalledCount } from "@/lib/publish/record/stalled";

/** §7's notice, with its zero told apart: `unmeasured` is an exhausted count over a market that was
 * never measured — there was nothing to use up, and "nothing worth publishing is left" is false. */
export type CalendarSupplyNotice = NonNullable<Awaited<ReturnType<typeof weekSupply>>>;

export function supplyLine(notice: CalendarSupplyNotice | null, timeZone: string): string | null {
  if (notice === null) return null;
  if (notice.kind === "unmeasured") return writtenLine("calendar.supply.unmeasured");
  if (notice.kind === "measuring") return writtenLine("calendar.supply.measuring");
  if (notice.kind === "exhausted") {
    if (notice.since === null) return writtenLine("calendar.supply.exhausted.undated");
    return writtenLine("calendar.supply.exhausted", {
      since: formatDate(notice.since, timeZone),
    });
  }
  return writtenLine("calendar.supply.short", { days: String(notice.days) });
}

/** Why pages stall, as one line — the last seven days' pages and how many
 *  stopped before review. Nothing where no page stopped. */
export function stalledLine(count: StalledCount | null): string | null {
  if (count === null || count.stopped === 0) return null;
  return writtenLine("calendar.supply.stalled", { written: String(count.written), stopped: String(count.stopped) });
}
