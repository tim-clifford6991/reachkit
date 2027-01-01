// SPEC §7 — the words a card says for its day, read on the server. A day with no page says why in at most two words, which
// are their own keys: two words cannot be a sentence cut in half.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { pageTypeWord } from "@/lib/presentation/page-type";
import type { ContentType } from "@/lib/opportunities/content-type";
import { dayNumber, weekdayShort, type DayKey } from "./dates";
import { isSupplyCause, type DayCause } from "./empty";
import type { DayCell, PageOnDay } from "./month";

/** The ≤2-word form of every cause a card states; supply is stated once, at the top of the screen. */
const EMPTY_SHORT_COPY_KEY: Readonly<Record<DayCause, CopyKey>> = Object.freeze({
  page_cannot_go_live: "calendar.empty.short.page-cannot-go-live",
  customer_change_holds_pages: "calendar.empty.short.customer-change-holds-pages",
  page_held: "calendar.empty.short.page-held",
  unattributed: "calendar.empty.short.unexplained",
});

/** The two words a card states for a date with no page, or `null`: supply, a later day like the first, and a date past the
 *  horizon state none (`statesLine`). */
function shortCauseFor(cell: DayCell): string | null {
  if (cell.page !== null || cell.empty === null || !cell.statesLine) return null;
  const { cause } = cell.empty;
  return isSupplyCause(cause) ? null : copy(EMPTY_SHORT_COPY_KEY[cause]);
}

/** The quiet marker, in the room a card has: the first date past the horizon that holds no page.
 * The panel states the full line. */
function horizonShortFor(cell: DayCell): string | null {
  return cell.horizonMarker ? copy("calendar.horizon.short") : null;
}

/** The two words a card draws, or `null`. */
export function cardLineFor(cell: DayCell): string | null {
  if (cell.page !== null) return null;
  return shortCauseFor(cell) ?? horizonShortFor(cell);
}

/** The type a page's chip says; `new` where none is stored. */
export const typeOf = (page: PageOnDay): ContentType | "new" => (page.update ? "update" : (page.type ?? "new"));
/** The chip itself, on This Week and Overview alike. */
export const chipOf = (page: PageOnDay): string => (typeOf(page) === "new" ? copy("calendar.chip.new") : pageTypeWord(typeOf(page) as ContentType)!);

/** The two lines that name the page an address leads to now. */
export const LED_TO = { merged: "calendar.day.merged.line", moved: "calendar.day.moved-address.line" } as const;

/** "Mon 23", a day as a state line names it. */
export const named = (day: DayKey): string => `${weekdayShort(day)} ${dayNumber(day)}`;

/** A day's state line: where a page moved, merged or rolled back lives now; who took a
 *  page off its day and when; why a past day has no page. A coming day's reason is the week's supply line. */
export function stateLineOf(cell: DayCell): string | null {
  const ended = cell.page?.ended ?? cell.ended;
  if (ended !== undefined && "into" in ended && ended.kind !== "version")
    return ended.kind === "restored" ? copy("calendar.day.restored.line", { day: named(ended.on) }) : copy(LED_TO[ended.kind], { title: ended.into.title });
  if (cell.page !== null) {
    const moved = cell.page.moved?.from as DayKey | undefined;
    return moved === undefined ? null : copy("calendar.day.moved", { day: named(moved) });
  }
  const cause = cell.empty?.cause;
  if (cause === "page_cannot_go_live" && ended !== undefined) return copy(ended.kind === "stopped" ? "calendar.day.stopped.line" : "calendar.day.withdrawn.line", { day: named(ended.on) });
  if (cell.when === "past" && cause === "page_held") return copy("calendar.day.held.line");
  if (cell.ending !== undefined) return copy(`calendar.day.reason.${cell.ending}`);
  if (cause === "page_cannot_go_live") return copy("calendar.empty.page-cannot-go-live");
  // A past day is never "Skipped" with nothing beside it.
  return cause === undefined && cell.when === "past" && cell.inMonth ? copy("calendar.day.reason.unread") : null;
}
