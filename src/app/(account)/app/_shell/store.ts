// BUILD §4.4 — the shell's facts, for a real signed-in account.
//
// The other half of `provider.ts`: what `readShell` assembles from. Every
// value here is a projection of rows another block already wrote — this
// file measures nothing, buys nothing and **creates nothing**.
//
// Each fact and whose rows it comes from:
//
//   lastWeek / firstDueOn §11's weekly measurement — `lastMeasuredWeek`
//                        and `nextDueOn`
//   pass                 the newest deep pass's `scans` row
//   waiting              §9's `in_review` and `needs_attention` drafts
//   next / hold          `goesLive` and `siteHold`, the one answer every
//                        screen and mail reads
//   coming               §9's pages on their way and §7's committed week, less
//                        the dates a draft or a decided day accounts for
//   stopped              §6.5 / §11's stop
//
// **A site with nothing yet reads empty, and that is the right answer.** A customer who signed in
// the day they paid has no measured week, no page waiting and no scheduled publish; §4.4's frame
// and the empty arms are designed for exactly that, and the alternative — a fixture standing in —
// is what this issue exists to remove.
//
// **The stop is two facts and no pass's outcome**: the kill switch, and the day's spend ceiling
// read from the ledger the cost seam refuses from. A pass stored `degraded` — a thin market is one
// — is not a stop, and `readStop` does not read `scans` at all.
import { cache } from "react";
import { dbAdmin } from "@/lib/db";
import { now as clock } from "@/lib/config/now";
import { critical, needsYouOf } from "@/lib/publish/record/needs-you";
import type { State } from "@/lib/publish/types";
import { serviceWeek } from "@/lib/opportunities/days";
import { outsideOf } from "@/lib/publish/ceilings";
import { goesLive, waitsItsTurn, withChecks, type GoesLive } from "@/lib/publish/publishable/goes-live";
import { readPublishingSettings } from "@/lib/publish/settings";
import { enteredReviewAt } from "@/lib/publish/settings/save";
import { readHold, readNeverClaim, readOverdue, readStop } from "./stop";
import { lastMeasuredWeek, nextDueOn } from "@/lib/scan/weekly";
import { lastPass } from "@/lib/scan/deep/pass-end";
import { localDay as localDate } from "@/lib/config/zone";
import { pageTitle, writtenTitle } from "@/lib/presentation/page-title";
import type { ComingDay, NextPage, ShellFacts, WaitingPage } from "./model";
import { spare } from "../_session/demo";

/** One site's account, as the shell needs it. Declared by the caller
 *  (`_session/account.ts`) and narrowed here to the members this file
 *  reads — there is nothing on it a credential could ride in on. */
export interface ShellSite {
  siteId: string;
  domain: string;
  timeZone: string;
  createdAt: Date;
}

/** §9's two states that wait on the customer, and no third: `in_review` is
 *  a page in the veto window and `needs_attention` is one that came to rest
 *  needing them. A page that is merely planned waits on nobody. */
const WAITING_STATES = ["in_review", "needs_attention"] as const;

/** A page on its way: planned, being written, or one that goes live on its own. */
const COMING_STATES = ["planned", "generating", "in_review", "approved", "publishing"] as const;

interface DraftStateRow {
  id: string;
  state: string;
  scheduled_for: string | null;
}

/** A page on its way, with what `goesLive` reads of it. */
interface ScheduledDraftRow extends DraftStateRow {
  title: string;
  /** The page's own language and its site's, which its title is cased in. */
  written?: unknown;
  sites?: { language: string | null } | null;
  veto_deadline: string | null;
  passed: boolean | null;
  first?: unknown;
}

interface WaitingDraftRow extends ScheduledDraftRow {
  /** Why a resting page rests, as Overview reads it; `meta` says whether the customer edited it. */
  transitions?: unknown;
  meta?: unknown;
}

/** When each of the site's pages goes live, or what holds it. */
type When = (row: ScheduledDraftRow) => GoesLive;

/**
 * How many pages are waiting on this customer right now, and which one the
 * side panel sends them to. A true count, derived; never a sentence.
 *
 * **One read for both** (SPEC §4). The count beside Overview and the *Waiting for you* card are the
 * same fact seen twice, so reading them apart would let the nav say one page waits while the card
 * named another. The card takes the soonest page in review, by the time it goes live, because that
 * is the one the customer has least time to act on.
 */
async function waiting(siteId: string, when: When): Promise<{ count: number; review: WaitingPage | null }> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id, state, scheduled_for, title, veto_deadline, hard_rules_passed, claim_check, transitions, meta, written:meta->pack->locale->language, first:meta->first_page, sites(language)")
    .eq("site_id", siteId)
    .in("state", WAITING_STATES);
  // Unread throws: an empty answer would say nothing needs the customer. The frame alone reads on without it.
  if (error !== null) throw new Error(`shell: waiting pages — ${error.message}`);

  // The count is the pages that wait on the customer (SPEC §4); the card is the page in review,
  // never a stuck page or one version of a fact or link change, which has its own notice. A live page written again is read as any page.
  const needsYou = (row: WaitingDraftRow): boolean =>
    row.state !== "in_review" && critical(needsYouOf({ state: row.state as State, transitions: row.transitions, meta: row.meta }), clock());
  const inReview = (row: WaitingDraftRow): boolean =>
    row.state === "in_review" && [undefined, "research"].includes(outsideOf({ correction: (row.meta as { correction?: unknown } | null | undefined)?.correction }));
  const rows = (await withChecks(data, await readNeverClaim(siteId))) as WaitingDraftRow[];
  const pages = rows.filter(inReview).map((row): WaitingPage => {
    const { at, held } = when(row);
    // A first page does not go live one window after its writing, so its own arrival is kept.
    const arrived = row.first === true ? enteredReviewAt(row.transitions, null) : undefined;
    return { draftId: row.id, title: writtenTitle(row), goesLiveAt: at, held, ...(arrived === undefined ? {} : { arrived }) };
  });
  // A page with no time yet sorts last: a time the customer can act before
  // is more urgent than one nobody has set.
  const soonest = [...pages].sort(
    (a, b) => (a.goesLiveAt?.getTime() ?? Infinity) - (b.goesLiveAt?.getTime() ?? Infinity)
  )[0];
  return { count: rows.filter(needsYou).length, review: soonest ?? null };
}

/**
 * Where *Visit your blog* goes, or `null` — and `null` is why the shortcut is not drawn at all
 * (SPEC §4: "a control that cannot act is not drawn").
 *
 * A host is an address only once the domain list has seen it go live: a
 * `pending_dns` host answers nothing, and a link to it is a link to a
 * browser error.
 */
async function blogAddress(siteId: string): Promise<string | null> {
  const { liveDestinations } = await import("@/lib/publish/destinations/store");
  const [destinations, live] = await Promise.all([
    liveDestinations(siteId),
    // An index with no page on it is not a destination.
    dbAdmin().from("drafts").select("id").eq("site_id", siteId).eq("state", "published").limit(1),
  ]);
  if ((live.data ?? []).length === 0) return null;
  const row = destinations.find((d) => d.kind === "hosted" && d.hostname !== null && d.hostname_state === "live");
  return row === undefined || row.hostname === null ? null : `https://${row.hostname}`;
}

/** The pages on their way; a version that corrects, links or edits a live page is no page of a day. */
async function pagesOnTheirWay(siteId: string): Promise<ScheduledDraftRow[]> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id, state, scheduled_for, veto_deadline, hard_rules_passed, claim_check, title, transitions, correction:meta->correction, written:meta->pack->locale->language, first:meta->first_page, sites(language)")
    .eq("site_id", siteId)
    .in("state", COMING_STATES);
  if (error !== null) throw new Error(`shell: pages on their way — ${error.message}`);
  return (await withChecks(data.filter((row) => outsideOf(row) === undefined), await readNeverClaim(siteId))) as ScheduledDraftRow[];
}

/** The soonest page that goes live on its own, or `null`: a held page is no next publish. */
function nextScheduled(rows: readonly ScheduledDraftRow[], when: When): NextPage | null {
  const pages = rows
    .flatMap((row) => {
      const { at } = when(row);
      return at === null ? [] : [{ at, title: writtenTitle(row) }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return pages[0] ?? null;
}

/** A page on its way as a coming day: dated from today on, or past its date but still due to go live. A planned row
 *  is its topic; nothing is written for it yet. One its own text holds back is not coming. */
function comingPage(row: ScheduledDraftRow, today: string, timeZone: string, when: When): ComingDay[] {
  const { at, held } = when(row);
  const on = row.scheduled_for ?? (at === null ? null : localDate(at, timeZone));
  if (held === "checks" || on === null || (on < today && at === null)) return [];
  return row.state === "planned"
    ? [{ kind: "topic", on, topic: writtenTitle(row) }]
    : [{ kind: "page", on, title: writtenTitle(row), at, writing: row.state === "generating" }];
}

/** Whether the site's own logo is stored: the one column the free scan's
 *  profile keeps it by. A read that fails draws the letter mark. */
export async function logoStored(domain: string): Promise<boolean> {
  const { data, error } = await dbAdmin()
    .from("site_profiles")
    .select("logo_type")
    .eq("domain", domain)
    .limit(1);
  if (error !== null) spare(null)(new Error(`logoStored: ${error.message}`));
  return error === null && data?.[0]?.logo_type != null;
}

/** The committed topics from `today` on whose date holds no page and whose due hour did not end without one (a day
 *  decided `no_page` or `failed` is not coming); a failed read is none. */
async function plannedTopics(siteId: string, today: string): Promise<ComingDay[]> {
  try {
    const { committedWeek } = await import("@/lib/opportunities");
    const [week, drafts, days, site] = await Promise.all([
      committedWeek(siteId),
      dbAdmin().from("drafts").select("scheduled_for").eq("site_id", siteId).gte("scheduled_for", today),
      dbAdmin()
        .from("draft_days")
        .select("publish_date, outcome")
        .eq("site_id", siteId)
        .gte("publish_date", today),
      dbAdmin().from("sites").select("language").eq("id", siteId).limit(1),
    ]);
    if (drafts.error !== null || days.error !== null) return spare([])(new Error("plannedTopics: unread"));
    const taken = new Set<string | null>([
      ...(drafts.data ?? []).map((row) => row.scheduled_for),
      ...(days.data ?? []).filter((day) => day.outcome !== null).map((day) => day.publish_date),
    ]);
    return week.days.flatMap((day): ComingDay[] => {
      // The page's planned title, as This Week names it; its search only where no title was stored.
      const topic = day.opportunity.title?.trim() || day.opportunity.targetQuery;
      return day.date < today || taken.has(day.date) || !topic ? [] : [{ kind: "topic", on: day.date, topic: pageTitle(topic, site.data?.[0]?.language) }];
    });
  } catch (error) {
    return spare([])(error);
  }
}

/** The weekly clock's next date. */
export const readDueOn = cache((site: ShellSite): Promise<Date> => nextDueOn({ siteId: site.siteId, now: clock() }));

/** The site's latest measured Monday; `undefined` where it could not be read, since the frame draws on without it. */
export const readLastWeek = cache((site: ShellSite) => lastMeasuredWeek(site.siteId).catch(spare(undefined)));

/** The site's week of service today, as This Week and the Monday mail count it. */
export const weekOfService = (site: ShellSite): number => serviceWeek(localDate(site.createdAt, site.timeZone), localDate(clock(), site.timeZone));

export const readPass = cache((site: ShellSite) => lastPass(site.siteId));

export const readBlog = cache((site: ShellSite) => blogAddress(site.siteId));

/** What holds the site's pages, and when each one goes live. */
const readSite = cache(async function readSite(site: ShellSite) {
  const [stopped, hold, settings, overdue] = await Promise.all([readStop(), readHold(site.siteId), readPublishingSettings(site.siteId), readOverdue(site.siteId)]);
  const now = clock();
  const when: When = (row) =>
    goesLive({ state: row.state, vetoDeadline: row.veto_deadline === null ? null : new Date(row.veto_deadline), scheduledFor: row.scheduled_for, passed: row.passed, first: row.first === true }, settings, hold, now, overdue);
  return { when, stopped, hold, overdue };
});

const readWaiting = cache(async (site: ShellSite) => waiting(site.siteId, (await readSite(site)).when));

const readComing = cache((site: ShellSite) => pagesOnTheirWay(site.siteId));

/** Whether a page goes live on its own next, and what holds them. */
export const readPublish = cache(async function readPublish(site: ShellSite) {
  const [{ when, hold }, pages] = await Promise.all([readSite(site), readComing(site)]);
  return { hold, next: nextScheduled(pages, when) };
});

/** The page the *Waiting for you* card names. */
export const readReview = cache(async (site: ShellSite): Promise<WaitingPage | null> => (await readWaiting(site)).review);

/**
 * Everything §4.4's frame states about one real account.
 *
 * Every read runs together: nothing here depends on anything else here, and
 * a page that draws one fact calls that fact's reader, which this shares.
 *
 * The frame stands above every screen's error boundary, so an unread page list is `null` here and never a throw.
 */
export async function readShellFacts(site: ShellSite): Promise<ShellFacts> {
  // The frame's one clock read, through the seam. The shell draws on every `/app` screen, so a wall
  // clock here would move every signed-in baseline whatever the screen under it did.
  const today = localDate(clock(), site.timeZone);
  const [lastWeek, firstDueOn, pass, waits, blog, { when, stopped, hold, overdue }, pages, topics, hasLogo] = await Promise.all([
    readLastWeek(site),
    readDueOn(site),
    readPass(site),
    readWaiting(site).catch(spare(null)),
    readBlog(site),
    readSite(site),
    readComing(site).catch(spare(null)),
    plannedTopics(site.siteId, today),
    logoStored(site.domain),
  ]);

  return {
    domain: site.domain,
    hasLogo,
    timeZone: site.timeZone,
    lastWeek,
    week: weekOfService(site),
    firstDueOn,
    pass,
    waiting: waits?.count ?? null,
    review: waits?.review ?? null,
    blog,
    next: pages === null ? null : nextScheduled(pages, when),
    coming: pages === null ? null : [...pages.flatMap((row) => comingPage(row, today, site.timeZone, when)), ...topics].filter((day) => !waitsItsTurn(day.on, overdue)),
    stopped,
    hold,
  };
}
