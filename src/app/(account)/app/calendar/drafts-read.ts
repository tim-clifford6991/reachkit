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
// are the same page in the same set. The switch is `isPublishingOn`, the
// destination is `destinationWorking`, the publish moment is
// `publishMoment` over the site's own stored settings, and the
// rows are `scheduledPagesFor`. Nothing here re-derives a state, a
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
// **`publishAt` is the site clock's, for the pages that have one.** It is
// the first publish time at or after the page became publishable, computed
// from `sites`' own stored settings — never a second clock, and never for
// a page whose publish moment does not exist yet: a page in review under
// autopilot is told the veto deadline instead (the panel's own line), and
// under copilot it has no moment at all until it is approved.
import { destinationStanding, destinationWaitingToConnect, destinationWorking } from "@/lib/publish/destinations";
import { scheduledPagesFor, type ScheduledPage } from "@/lib/publish/record";
import { publishMoment } from "@/lib/publish/publishable/predicate";
import { readPublishingSettings } from "@/lib/publish/settings";
import { placedByDay } from "@/lib/opportunities/days";
import { startedBetween } from "@/lib/publish/daily";
import { dayEndingsBetween, type DayEnding } from "@/lib/publish/daily/day-reason";
import { heldPages, isPublishingOn } from "@/lib/publish/switch";
import type { DestinationKind, State } from "@/lib/publish/types";
import { daysOfMonth, type DayKey, type MonthKey } from "./dates";
import type { HeldBySetting } from "./empty";
import { spare } from "../_session/demo";

export type { ScheduledPage };

/** The states whose page is on its way out and so has a publish moment to
 *  name. Written as a set over §9's own union, so a tenth state is a
 *  decision here rather than a page that silently loses its date. */
const HAS_A_PUBLISH_MOMENT: readonly State[] = Object.freeze([
  "approved",
  "publishing",
  "failed",
] as const);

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
  /** The moment each page that has one is due to go out, by draft id. */
  publishAt: ReadonlyMap<string, Date>;
  /** REQ-092 c5's dates: the ones a held page did not go live on. */
  heldDays: readonly DayKey[];
  /** What the site publishes to, and whether it is working (issue 880).
   *  The control a page waiting on delivery earns turns on this — a
   *  reconnect belongs to a destination that carries a credential and is
   *  actually broken — and never on the page's stage. `null` where the
   *  site has no live destination. */
  destination: { kind: DestinationKind; healthy: boolean } | null;
  /** REQ-043 c4's saved change, where one is holding pages back. An
   *  outstanding invoice outranks every setting, then the switch is asked: it is the customer's own act, and a
   *  disconnected destination on a site whose publishing is off is not the
   *  fact they need. A destination that is not working because its host
   *  is still waiting for DNS is named as that (#754). */
  customerChangeHoldsPages: HeldBySetting | null;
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
  publishAt: new Map<string, Date>(),
  heldDays: Object.freeze([]),
  destination: null,
  customerChangeHoldsPages: null,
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
  let publishingOn: boolean;
  let destinationOk: boolean;
  let waitingToConnect: Awaited<ReturnType<typeof destinationWaitingToConnect>>;
  let settings: Awaited<ReturnType<typeof readPublishingSettings>>;
  let standing: Awaited<ReturnType<typeof destinationStanding>>;
  let access: Awaited<ReturnType<typeof import("@/lib/account/billing").accessCause>>;
  try {
    [pages, held, publishingOn, destinationOk, waitingToConnect, settings, standing, access] = await Promise.all([
      scheduledPagesFor({ siteId: a.siteId, from, to }),
      heldPages(a.siteId),
      isPublishingOn(a.siteId),
      destinationWorking(a.siteId),
      destinationWaitingToConnect(a.siteId),
      readPublishingSettings(a.siteId),
      // Issue 880: the stored row, not a re-check — this decides which
      // control a page earns and may spend no vendor call.
      destinationStanding(a.siteId),
      import("@/lib/account/billing").then((billing) => billing.accessCause(a.siteId)),
    ]);
  } catch (error) {
    spare(null)(error);
    console.warn(
      JSON.stringify({ event: "calendar_publishing_unreadable", siteId: a.siteId, month: a.month, detail: String(error) })
    );
    return UNREADABLE;
  }

  // Two rows on one date is `month.ts`'s own error to raise; this read hands the first through.
  const { byDay: pagesByDay, heldDays } = placedByDay(pages, new Set(held.draftIds), a.today);

  const publishAt = new Map<string, Date>();
  for (const [date, page] of pagesByDay) {
    if (!HAS_A_PUBLISH_MOMENT.includes(page.state)) continue;
    const became = page.approvedAt ?? page.vetoDeadline;
    if (became === null) continue;
    publishAt.set(page.draftId, publishMoment(became, date, settings));
  }

  // The stamp is extra: unreadable, the month still reads, with each page's own insert time.
  const [stamped, endings] = await Promise.all([startedBetween(a.siteId, from, to).catch(spare(new Map<string, Date>())), dayEndingsBetween(a.siteId, from, to).catch(spare(undefined))]);
  const startedAt = new Map<DayKey, Date>([...pagesByDay].flatMap(([day, page]) => (page.createdAt === null ? [] : [[day, page.createdAt] as const])));
  for (const [day, at] of stamped) startedAt.set(day as DayKey, at);

  return {
    readable: true,
    startedAt,
    ...(endings === undefined ? {} : { endings: endings as ReadonlyMap<DayKey, DayEnding> }),
    pagesByDay,
    publishAt,
    heldDays,
    destination: standing,
    customerChangeHoldsPages: access !== "active"
      ? access === "past_due" ? "unpaid" : access === "ended" ? "ended" : "billing_unreadable"
      : !publishingOn
      ? "publishing_off"
      : !destinationOk
        ? waitingToConnect === "dns"
          ? "destination_pending_dns"
          : waitingToConnect === "wordpress"
            ? "destination_pending_connect"
            : "destination_disconnected"
        : null,
  };
}
