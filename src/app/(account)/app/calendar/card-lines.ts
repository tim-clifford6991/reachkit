// SPEC §7 (2026-09-20, #908, issue 930) — "a day with no page says why in
// at most two words; the day panel carries the full reason", and "every
// card has a full aria-label".
//
// Both are decisions about words, so both are made here rather than in the
// card's JSX: the card renders what it is handed and composes nothing.
//
// **The short form is not a truncated long form.** `empty.ts` already
// decides *which* cause a date has (`accountFor`, one fixed precedence,
// total); what is new is that each cause now has two written forms — the
// two-word hint a card has room for, and the account the panel states. Two
// words cannot be a sentence cut in half, so they are two keys, and the map
// below is total over the cause union: a cause added to `EmptyAccount`
// fails to compile here rather than drawing a blank word on a card.
//
// **A card's label is the card's facts, in the owner's punctuation.** A
// screen reader meets the date as a bare numeral, the stage as a word next
// to a coloured dot and the title as a clamped line; read out in document
// order that is three fragments. The label states the same three as one
// sentence, from a registry key with slots — never joined with literals
// here, because the full stops a reader pauses on are copy.
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { SITE_CHECK_TITLE } from "@/lib/presentation/site-issues";
import { pageTypeWord } from "@/lib/presentation/page-type";
import type { ContentType } from "@/lib/opportunities/content-type";
import type { PlanReason } from "@/lib/opportunities/types";
import { whyOf } from "@/lib/opportunities/why";
import { writtenLine } from "../_shell/written";
import { cardDate, dayNumber, weekdayShort, type DayKey } from "./dates";
import type { EmptyCause } from "./empty";
import { dayStateOf, type DayCell, type PageOnDay } from "./month";
import type { StageFilter } from "./stages";

/**
 * The ≤2-word form of every cause, total over the union.
 *
 * `unattributed` has its own key (SPEC §7, 2026-10-07, issue 1321): a day
 * says ReachKit stopped only where a stop is recorded for it.
 *
 * The three held-by-setting arms share one too. The long forms differ
 * because each names the setting and where to change it; at two words they
 * would all be "Held back", so they are one key rather than three copies of
 * one string.
 */
export const EMPTY_SHORT_COPY_KEY: Readonly<Record<EmptyCause, CopyKey>> = Object.freeze({
  instruction: "calendar.empty.short.instruction",
  reachkit_stopped: "calendar.empty.short.reachkit-stopped",
  page_cannot_go_live: "calendar.empty.short.page-cannot-go-live",
  page_set_aside: "calendar.empty.short.page-set-aside",
  customer_change_holds_pages: "calendar.empty.short.customer-change-holds-pages",
  change_holds_generation: "calendar.empty.short.change-holds-pages",
  page_held: "calendar.empty.short.page-held",
  supply_unmeasured: "calendar.empty.short.supply-unmeasured",
  supply_exhausted: "calendar.empty.short.supply-exhausted",
  unattributed: "calendar.empty.short.unexplained",
});

/**
 * The two words a card states for a date with no page, or `null` where it
 * states none.
 *
 * It states none in three cases, and each is a rule from somewhere else:
 * the cell was not given the line at all (`statesLine`, issue 857 — supply
 * is stated once at the top of the screen and a law cause on the first
 * empty date in the plan only); a stage filter is on, so "no page of this
 * stage here" is not "nothing was worth publishing here" (REQ-043 c3); or
 * the date is past the plan horizon and carries the quiet marker instead.
 */
export function shortCauseFor(cell: DayCell): string | null {
  if (cell.page !== null || cell.empty === null || !cell.statesLine) return null;
  return writtenLine(EMPTY_SHORT_COPY_KEY[cell.empty.cause]);
}

/** Issue 857's quiet marker, in the room a card has: the first date past
 *  the horizon that holds no page. The panel states the full line. */
export function horizonShortFor(cell: DayCell): string | null {
  return cell.horizonMarker ? writtenLine("calendar.horizon.short") : null;
}

/**
 * The whole label of a card with no page; a page's card labels itself with its stage and kind (`week-screen.ts`).
 * A date the screen has nothing to say about still gets its date read out — a button with no accessible name is a
 * button nobody can reach.
 */
export function cardLabel(a: {
  cell: DayCell;
  /** The line the card is actually drawing, where it draws one — so the
   *  label says what is on the card and never a reason the card withheld. */
  line: string | null;
  /** The date as the card names it, where that is not the bare date (today's). */
  date?: string;
}): string {
  const date = a.date ?? cardDate(a.cell.day);
  if (a.line !== null) return copy("calendar.card.aria.empty", { date, reason: a.line });
  return copy("calendar.card.aria.date", { date });
}

/** What a page is: an update of a page the site already has, or a new one
 *  (SPEC §7, 2026-09-20 — "a mark for an update"). One word, from the
 *  registry, used as the mark's own label and as the panel's chip. */
export function kindWord(update: boolean): string {
  return copy(update ? "calendar.card.update" : "calendar.card.new-page");
}

/** A page's one why label, from the reason the week stored for it, or
 *  `null` where none is stored or no part says more than the fit. */
export function whyLineOf(reason: PlanReason | null | undefined): string | null {
  const found = whyOf(reason);
  return found === undefined ? null : writtenLine(found.key, found.values);
}

/** The same reason as Plan's day row says it: one sentence, never invented
 *  where nothing is stored. */
export function whySentenceOf(reason: PlanReason | null | undefined): string | null {
  const found = whyOf(reason);
  return found === undefined ? null : writtenLine(found.sentence, found.values);
}

/** The two words a card draws under the filter that is on, or `null`. Both
 *  are withheld while a stage narrows the grid, for `pageShownBy`'s
 *  reason. */
export function cardLineFor(cell: DayCell, filter: StageFilter): string | null {
  if (filter !== "all" || cell.page !== null) return null;
  const short = shortCauseFor(cell);
  // A day waiting on the customer's own fix names that fix, in place of its two words.
  if (short !== null && cell.empty?.cause === "instruction") return copy("calendar.day.held-for-fix", { fix: copy(SITE_CHECK_TITLE[cell.empty.check]) });
  return short ?? horizonShortFor(cell);
}

/** The type a page's chip says; `new` where none is stored. */
export const typeOf = (page: PageOnDay): ContentType | "new" => (page.update ? "update" : (page.type ?? "new"));
/** The chip itself, on This Week and Overview alike. */
export const chipOf = (page: PageOnDay): string => (typeOf(page) === "new" ? copy("calendar.chip.new") : pageTypeWord(typeOf(page) as ContentType)!);

/** The two lines that name the page an address leads to now. */
export const LED_TO = { merged: "calendar.day.merged.line", moved: "calendar.day.moved-address.line" } as const;

/** "Mon 23", a day as a state line names it. */
const named = (day: DayKey): string => `${weekdayShort(day)} ${dayNumber(day)}`;

/** A day's state line: where a page moved, merged or rolled back lives now; that a page became an update; who took a
 *  page off its day and when; what became of a past day; else the week's first skip. */
export function stateLineOf(cell: DayCell, firstSkip: boolean): string | null {
  const ended = cell.page?.ended ?? cell.ended;
  if (ended !== undefined && "into" in ended && ended.kind !== "version")
    return ended.kind === "restored" ? copy("calendar.day.restored.line", { day: named(ended.on) }) : copy(LED_TO[ended.kind], { title: ended.into.title });
  if (cell.page !== null) {
    const moved = cell.page.moved?.from as DayKey | undefined;
    return cell.page.becameUpdate === true ? copy("calendar.day.became-update") : moved === undefined ? null : copy("calendar.day.moved", { day: named(moved) });
  }
  const cause = cell.empty?.cause;
  if (cause === "page_cannot_go_live" && ended !== undefined) return copy(ended.kind === "stopped" ? "calendar.day.stopped.line" : "calendar.day.withdrawn.line", { day: named(ended.on) });
  if (cell.when === "past" && dayStateOf(cell) === "skipped") return copy(cause === "page_held" ? "calendar.day.held.line" : "calendar.day.past.none.line");
  if (cause === "page_cannot_go_live") return copy("calendar.empty.page-cannot-go-live");
  return firstSkip ? copy("calendar.day.skipped.line") : null;
}
