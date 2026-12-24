// BUILD §4.6 — the pages §9 has actually put on this month's dates, and
// the set it is holding.
//
// `store.ts` used to name four facts it "leaves honestly empty" pending
// #45: the draft on a date, its state, the held set and the day panel's
// page. #45 has landed, so this module is the read that fills three of
// them, and `store.ts` joins what comes back with §7's own supply.
//
// **It asks §9's questions through §9's own answers.** The held set is
// `heldPages` (`src/lib/publish/switch`) — cause-agnostic by design, so a
// page the customer's switch is holding and one a ReachKit stop is holding
// are the same page in the same set. The rows are `scheduledPagesFor`. Nothing here re-derives a state, a
// liveness or a due-ness from a column.
//
// **A held page vacates a date it has already missed, and only then.**
// REQ-092 c5's date is "the date whose planned page did not go live on it
// because it was held" — so a page in the held set whose own date is
// already past is not drawn on it, and that date is handed to
// `accountFor`, which says `page_held` (DECISIONS 2026-09-06: fifth in the
// precedence, above `supply_exhausted` and below the three attributed
// causes). A held page whose date is today or still to come has missed
// nothing and is drawn on its date as what it is.
//
// **When a page goes live, or what holds it, is `goesLive`'s**, over the site's
// own stored settings: never a second clock.
import { now as clock } from "@/lib/config/now";
import { destinationStanding } from "@/lib/publish/destinations";
import { scheduledPagesFor, type ScheduledPage } from "@/lib/publish/record";
import { goesLive, type GoesLive } from "@/lib/publish/publishable/goes-live";
import type { SiteHold } from "@/lib/presentation/stopped";
import { readPublishingSettings } from "@/lib/publish/settings";
import { placedByDay } from "@/lib/opportunities/days";
import { startedBetween } from "@/lib/publish/daily";
import { dayEndingsBetween, type DayEnding } from "@/lib/publish/daily/day-reason";
import { heldPages } from "@/lib/publish/switch";
import type { DestinationKind } from "@/lib/publish/types";
import { daysOfMonth, type DayKey, type MonthKey } from "./dates";
import { readHold, readNeverClaim, readOverdue } from "../_shell/stop";
import { spare } from "../_session/demo";

export type { ScheduledPage };

export interface PublishingFacts {
  /**
   * Whether §9's answers were readable at all.
   *
   * `false` is **not** "no pages on any date". A read that could not answer
   * and a month with nothing scheduled look identical in every other
   * field, and treating the first as the second draws planned dates over
   * pages that are in review or already live — a calendar that states work
   * nobody planned and hides work that is under way. So the caller plans
   * nothing on a `false`, and every date resolves `unattributed`: a date
   * the product cannot explain, said in that cause's own words (SPEC §7,
   * 2026-10-07).
   */
  readable: boolean;
  /** The page §9 put on each date of the month, by that date. A date a
   *  held page has already missed carries none. */
  pagesByDay: ReadonlyMap<DayKey, ScheduledPage>;
  /** When each page goes live, or what holds it, by draft id. */
  goes: ReadonlyMap<string, GoesLive>;
  /** REQ-092 c5's dates: the ones a held page did not go live on. */
  heldDays: readonly DayKey[];
  /** What the site publishes to, and whether it is working (issue 880).
   *  `null` where the
   *  site has no live destination. */
  destination: { kind: DestinationKind; healthy: boolean } | null;
  /** What holds every page of the site, or `null`. */
  held: SiteHold | null;
  /** Whether an earlier page is overdue, so no later one has a time. */
  behind: boolean;
  /** When work on each date began: the day job's own stamp, else its page's insert at the write. */
  startedAt: ReadonlyMap<DayKey, Date>;
  /** How each date a due hour left with no page ended; absent where unread, so no day claims a reason. */
  endings?: ReadonlyMap<DayKey, DayEnding>;
}

/**
 * Everything §9 has to say about one site's month.
 *
 * `today` is the site-local date the caller already resolved — never read
 * from a clock in here, for the reason `month.ts` gives about the UTC+13
 * case.
 */
/** The one value a month whose §9 facts could not be read comes back as.
 *  Frozen, so no caller can turn it into a half-answer. */
const UNREADABLE: PublishingFacts = Object.freeze({
  readable: false,
  pagesByDay: new Map<DayKey, ScheduledPage>(),
  goes: new Map<string, GoesLive>(),
  heldDays: Object.freeze([]),
  destination: null,
  held: null,
  behind: false,
  startedAt: new Map<DayKey, Date>(),
});

export async function readPublishingFacts(a: {
  siteId: string;
  month: MonthKey;
  today: DayKey;
}): Promise<PublishingFacts> {
  const days = daysOfMonth(a.month);
  const from = days[0];
  const to = days[days.length - 1];
  if (from === undefined || to === undefined) return UNREADABLE;

  let pages: readonly ScheduledPage[];
  let held: { draftIds: string[] };
  let hold: SiteHold | null;
  let overdue: string | null;
  let settings: Awaited<ReturnType<typeof readPublishingSettings>>;
  let standing: Awaited<ReturnType<typeof destinationStanding>>;
  try {
    [pages, held, hold, overdue, settings, standing] = await Promise.all([
      readNeverClaim(a.siteId).then((neverClaim) => scheduledPagesFor({ siteId: a.siteId, from, to, neverClaim })),
      heldPages(a.siteId),
      readHold(a.siteId),
      readOverdue(a.siteId),
      readPublishingSettings(a.siteId),
      // Issue 880: the stored row, not a re-check, so it spends no vendor call.
      destinationStanding(a.siteId),
    ]);
  } catch (error) {
    spare(null)(error);
    console.warn(
      JSON.stringify({ event: "calendar_publishing_unreadable", siteId: a.siteId, month: a.month, detail: String(error) })
    );
    return UNREADABLE;
  }

  // Two rows on one date is `month.ts`'s own error to raise; this read hands the first through.
  // A page still in review keeps its past day: that is where its Stop and Edit are.
  const inReview = new Set(pages.filter((page) => page.state === "in_review").map((page) => page.draftId));
  const { byDay: pagesByDay, heldDays } = placedByDay(pages, new Set(held.draftIds.filter((id) => !inReview.has(id))), a.today);

  const now = clock();
  const goes = new Map([...pagesByDay.values()].map((page) => [page.draftId, goesLive(page, settings, hold, now, overdue)] as const));

  // The stamp is extra: unreadable, the month still reads, with each page's own insert time.
  const [stamped, endings] = await Promise.all([startedBetween(a.siteId, from, to).catch(spare(new Map<string, Date>())), dayEndingsBetween(a.siteId, from, to).catch(spare(undefined))]);
  const startedAt = new Map<DayKey, Date>([...pagesByDay].flatMap(([day, page]) => (page.createdAt === null ? [] : [[day, page.createdAt] as const])));
  for (const [day, at] of stamped) startedAt.set(day as DayKey, at);

  return {
    readable: true,
    startedAt,
    ...(endings === undefined ? {} : { endings: endings as ReadonlyMap<DayKey, DayEnding> }),
    pagesByDay,
    goes,
    heldDays,
    destination: standing,
    held: hold,
    behind: overdue !== null,
  };
}
