// BUILD §4.6 — the one read the calendar makes.
//
// The typed seam WO-164 calls `readMonth`. The screen calls it and nothing
// else; what it reads behind the type is now §7's own rows for a real site
// (`store.ts`) — one request-cached read, no second caller, no second
// shape.
//
// **Which account.** Which site a request belongs to is the session's,
// through `_session/account.ts` (issue #169) — and a request with no
// session never reaches this file at all, because `requireAppAccount()`
// answers §4.3's refusal first. §4.6's "the calendar is never padded" is
// held by `store.ts`, which creates nothing.
//
// **A site with no stated zone is not drawn in one nobody chose**
// (REQ-073 c1). `timeZone` is nullable on the account and the calendar
// needs a zone for every date it draws, so such a site takes the same
// branch a missing site takes: it goes to setup, where the zone is stated.
//
// **`./store` is reached through `await import`, and that is not style.**
// It resolves `@/lib/opportunities`, which resolves `@/lib/db`, which parses
// the deployment's own bindings at module load — the same reason
// `src/jobs/account-maintenance.ts` reaches its provisioning modules this way.
//
// `React.cache` is what makes it one read per request even though the page
// and, later, its sibling reads each ask.
//
// The month is a **parameter** because a week can span two. A month with
// no supply left to fill it is not an error — every one of its dates
// resolves through `accountFor`.
import { cache } from "react";
import { now as clock } from "@/lib/config/now";
import type { CalendarSupplyNotice } from "./supply";
import { requireAppAccount, storedZoneOf } from "../_session/account";
import { assembleMonth, weekOf, type MonthModel, type WeekModel } from "./month";
import { addDays, commitEnd, dayKeyOf, monthOf, serviceWeek, type DayKey, type MonthKey } from "./dates";
import type { StalledCount } from "@/lib/publish/record/stalled";
import type { CalendarSite, StoredBody } from "./store";
import { readPublishedFor } from "../_overview/content-provider";
import type { PublishedRead } from "@/lib/measure/published";
import { spare } from "../_session/demo";

/** Answers which site a request's calendar belongs to. */
export type CalendarSiteReader = () => Promise<CalendarSite>;

/** The signed-in account's site. A request with no session does not reach here: it is refused
 *  at `requireAppAccount()`, which redirects to `/signin`. */
const fromSession: CalendarSiteReader = async () => {
  const account = await requireAppAccount();
  return { siteId: account.siteId, timeZone: await storedZoneOf(account), createdAt: account.createdAt };
};

let siteReader: CalendarSiteReader = fromSession;

/** The one door in, for suites. `null` restores the session-backed reader,
 *  which is what makes a suite that registers a real site unable to leak
 *  one into the next. */
export function setCalendarSiteReader(next: CalendarSiteReader | null): void {
  siteReader = next ?? fromSession;
}

/** The site this request's calendar belongs to. Request-cached, so the month read and the supply read
 *  resolve the same account without asking twice. */
export const currentCalendarSite = cache(
  async function currentCalendarSite(): Promise<CalendarSite> {
    return siteReader();
  }
);

/** Every page published, for Plan's list: the shared read, through this screen's site. */
export const readPlanPublished = cache(async function readPlanPublished(): Promise<PublishedRead> {
  return readPublishedFor((await currentCalendarSite()).siteId);
});

/**
 * The site-local today Plan is drawn for: the clock in the site's zone.
 * It is the `today` `readMonth` assembles.
 */
export async function planToday(): Promise<DayKey> {
  const site = await currentCalendarSite();
  return dayKeyOf(clock(), site.timeZone);
}

export const readMonth = cache(async function readMonth(month: MonthKey): Promise<MonthModel> {
  const site = await currentCalendarSite();
  const planEnd = commitEnd(await planToday(), (await readPlanHead()).commitStart);
  const { readCalendarFacts } = await import("./store");
  return assembleMonth(await readCalendarFacts({ site, month, now: clock(), planEnd }), month, planEnd);
});

/** Plan's week (SPEC §7, E5): the site's own week that holds `today`, read through `readMonth` for each month it touches. */
export const readWeek = cache(async function readWeek(today: DayKey): Promise<WeekModel> {
  const { weekStart, setupDay, commitStart } = await readPlanHead();
  // Through the next Monday and the commit's last date, so the days after Sunday are read too.
  const months = [...new Set([weekStart, today, addDays(weekStart, 7), commitEnd(today, commitStart)].map(monthOf))];
  return weekOf(await Promise.all(months.map((month) => readMonth(month))), { today, weekStart, setupDay });
});

/** The days of Plan's week that hold a page not yet live: Plan's own month and week assembly, without the reads only its cards draw. */
export const readWeekToGo = cache(async function readWeekToGo(today: DayKey): Promise<readonly DayKey[]> {
  const site = await currentCalendarSite();
  const toGo = (week: WeekModel) => week.cells.flatMap((cell) => (cell.page !== null && cell.page.stage !== "live" ? [cell.day] : []));
  const now = clock();
  const { weekStart, setupDay } = await weekHead(site, now);
  const { readCalendarFacts } = await import("./store");
  // The drawn days run from Monday to Sunday at most, so the commit's reach and next Monday do not change them.
  const months = [...new Set([weekStart, addDays(weekStart, 6)].map(monthOf))];
  const models = await Promise.all(months.map(async (month) => assembleMonth(await readCalendarFacts({ site, month, now, stagesOnly: true }), month)));
  return toGo(weekOf(models, { today, weekStart, setupDay }));
});

/**
 * §7's one statement of supply, for the footnote that carries it.
 *
 * At most one, and the precedence between the three arms is the engine's
 * (`supplyNotice`): "the customer reads one statement of supply, not two".
 *
 * An exhausted notice is told apart by `supplyMeasured` (issue 765, issue 784): a
 * market never measured reads `unmeasured`, and one whose distinction could
 * not be read states neither rather than "used up".
 */
export const readSupplyNotice = cache(async function readSupplyNotice(): Promise<CalendarSupplyNotice | null> {
  const site = await currentCalendarSite();
  const [{ weekSupply }, { siteDepth }] = await Promise.all([import("@/lib/opportunities"), import("./store")]);
  return weekSupply(site.siteId, await siteDepth(site.siteId), spare(null));
});

/**
 * Issue 1184: the last seven site-local dates' pages and how many of them
 * stopped before review. `null` for a site with no
 * page in the window, and where the read could not answer — a count that
 * could not be read is not a week in which nothing stopped.
 */
export const readStalledWeek = cache(async function readStalledWeek(): Promise<StalledCount | null> {
  const site = await currentCalendarSite();
  const today = dayKeyOf(clock(), site.timeZone);
  const { stalledBySite } = await import("@/lib/publish/record/stalled-read");
  const counts = await stalledBySite({ siteId: site.siteId, from: addDays(today, -6), to: today }).catch(spare(null));
  return counts?.get(site.siteId) ?? null;
});

/** What This Week's head says about the week as a whole, every date site-local. */
export interface PlanHeadFacts {
  /** The week of service, counting the sign-up week as 1. */
  week: number | null;
  /** `HH:mm` in the site's zone; `null` where it could not be read. */
  publishTime: string | null;
  /** The Monday of the site's own week that holds today (`weekStartFor`). */
  weekStart: DayKey;
  /** The Monday of the last weekly check that ran; `null` before the first. */
  lastCheck: DayKey | null;
  /** The day the account was set up, whose pass chose the first week. */
  setupDay: DayKey | null;
  /** The commit's first date; `null` before any commit. */
  commitStart: DayKey | null;
}

export const readPlanHead = cache(async function readPlanHead(): Promise<PlanHeadFacts> {
  const site = await currentCalendarSite();
  const now = clock();
  const [commitStart, settings, lastCheck, head] = await Promise.all([
    import("@/lib/opportunities").then(({ weekChosenOn }) => weekChosenOn(site.siteId)).catch(spare(null)),
    import("@/lib/publish/settings/settings").then(({ readPublishingSettings }) => readPublishingSettings(site.siteId)).catch(spare(null)),
    import("@/lib/opportunities/store").then(({ opportunityStore }) => opportunityStore().weeklyCommit(site.siteId)).catch(spare(null)),
    weekHead(site, now),
  ]);
  return {
    week: head.setupDay === null ? null : serviceWeek(head.setupDay, dayKeyOf(now, site.timeZone)),
    publishTime: settings?.publishTime ?? null,
    weekStart: head.weekStart,
    lastCheck,
    setupDay: head.setupDay,
    commitStart,
  };
});

/** The site's own week that holds `now`, and the day it was set up: from the clock and the account, no row read. */
async function weekHead(site: CalendarSite, now: Date): Promise<{ weekStart: DayKey; setupDay: DayKey | null }> {
  const { weekStartFor } = await import("@/lib/scan/weekly");
  return { weekStart: weekStartFor({ at: now, zone: site.timeZone }), setupDay: site.createdAt === undefined ? null : dayKeyOf(site.createdAt, site.timeZone) };
}

/** The body as written of each of the week's written pages, by draft. */
export const readWeekBodies = cache(async function readWeekBodies(draftIds: readonly string[]): Promise<ReadonlyMap<string, StoredBody>> {
  const site = await currentCalendarSite();
  if (draftIds.length === 0) return new Map();
  const { bodiesOf } = await import("./store");
  return bodiesOf(site.siteId, draftIds);
});
