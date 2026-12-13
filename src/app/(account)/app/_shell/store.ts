// BUILD §4.4 — the shell's facts, for a real signed-in account.
//
// The other half of `provider.ts`: what `readShell` assembles from when the
// account is a customer's rather than the reserved fixture account. Every
// value here is a projection of rows another block already wrote — this
// file measures nothing, buys nothing and **creates nothing**.
//
// Each fact and whose rows it comes from:
//
//   weeks / firstDueOn   §11's weekly measurement — `weeksAlreadyStamped`
//                        over this site's own Mondays, and `nextDueOn`
//   pass                 the newest deep pass's `scans` row
//   waiting              §9's `in_review` and `needs_attention` drafts
//   next / causes        §9's scheduled publish, the site's own switch,
//                        and the kill switch
//   coming               §9's pages on their way and §7's committed week, less
//                        the dates a draft or a decided day accounts for
//   stopped              §6.5 / §11's stop, through `stopCause`
//
// **A site with nothing yet reads empty, and that is the right answer.** A
// customer who signed in the day they paid has no measured week, no page
// waiting and no scheduled publish; §4.4's frame and ADR-061's arms are
// designed for exactly that, and the alternative — a fixture standing in —
// is what this issue exists to remove.
//
// **The stop is two facts and no pass's outcome** (issue 841): the kill
// switch, and the day's spend ceiling read from the ledger the cost seam
// refuses from. A pass stored `degraded` — a thin market is one — is not a
// stop, and `readStop` does not read `scans` at all.
import { cache } from "react";
import { dbAdmin } from "@/lib/db";
import { now as clock } from "@/lib/config/now";
import { critical, needsYouOf } from "@/lib/publish/record/needs-you";
import type { State } from "@/lib/publish/types";
import { readStop } from "./stop";
import { nextDueOn } from "@/lib/scan/weekly";
import { lastPass } from "@/lib/scan/deep/pass-end";
import { measuredWeeksOf } from "./week-rows";
import { localDate } from "./format";
import { pageTitle } from "@/lib/presentation/page-title";
import type { ComingDay, NextPage, ShellFacts, WaitingPage } from "./model";
import { spare } from "../_session/demo";

/** One site's account, as the shell needs it. Declared by the caller
 *  (`_session/account.ts`) and narrowed here to the members this file
 *  reads — there is nothing on it a credential could ride in on. */
export interface ShellSite {
  siteId: string;
  domain: string;
  timeZone: string;
  mode: "autopilot";
  createdAt: Date;
}

interface MinimalResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface MinimalQuery<T> extends PromiseLike<MinimalResult<T>> {
  select(columns: string, options?: Record<string, unknown>): MinimalQuery<T>;
  eq(column: string, value: unknown): MinimalQuery<T>;
  in(column: string, values: readonly unknown[]): MinimalQuery<T>;
  gte(column: string, value: unknown): MinimalQuery<T>;
  not(column: string, operator: string, value: unknown): MinimalQuery<T>;
  order(column: string, opts: { ascending: boolean }): MinimalQuery<T>;
  limit(n: number): MinimalQuery<T>;
}

interface MinimalClient {
  from<T>(table: string): MinimalQuery<T>;
}

function client(): MinimalClient {
  return dbAdmin() as unknown as MinimalClient;
}

/** §9's two states that wait on the customer, and no third: `in_review` is
 *  a page in the veto window and `needs_attention` is one that came to rest
 *  needing them. A page that is merely planned waits on nobody. */
const WAITING_STATES = ["in_review", "needs_attention"] as const;

/** The states of a page that will go live on its own (owner 2026-10-09,
 *  issue 1362). `in_review` is one: no customer approves a page, and the
 *  window ending is what publishes it. A page already `published` is not
 *  next, a `skipped` one never was, and `needs_attention` goes nowhere
 *  until it is fixed. */
const SCHEDULED_STATES: readonly string[] = ["in_review", "approved", "publishing"];

/** A page on its way: planned, being written, or one that goes live on its own. */
const COMING_STATES = ["planned", "generating", ...SCHEDULED_STATES] as const;

interface DraftStateRow {
  id: string;
  state: string;
  scheduled_for: string | null;
}

/** A page that will go live, with the three places its moment is stored. */
interface ScheduledDraftRow extends DraftStateRow {
  title: string;
  /** The site's language, which its titles are cased in. */
  sites?: { language: string | null } | null;
  veto_deadline: string | null;
  told?: { publishesAt?: string | null } | null;
}

/** The waiting rows, with the two facts the *Waiting for you* card states
 *  beside the count: what the page is called and when it goes live if the
 *  customer does nothing. `veto_deadline` is that moment where §9 set one;
 *  `scheduled_for` is the day it otherwise carries. */
interface WaitingDraftRow extends DraftStateRow {
  title: string;
  /** The site's language, which its titles are cased in. */
  sites?: { language: string | null } | null;
  veto_deadline: string | null;
  /** What the customer was last told (`drafts.told`): its `publishesAt` is
   *  the moment the mail named, so the card names the same one (issue 1337). */
  told?: { publishesAt?: string | null } | null;
  /** Why a resting page rests (issue 880), as Overview reads it; `meta` says whether the customer edited it. */
  transitions?: unknown;
  meta?: unknown;
}

/** One hosted destination, as the *Visit your blog* shortcut needs it: the
 *  host, whether the domain list has seen it go live, and whether the row
 *  is still there at all. */
interface BlogDestinationRow {
  hostname: string | null;
  hostname_state: string | null;
  deleted_at: string | null;
}

/**
 * How many pages are waiting on this customer right now, and which one the
 * side panel sends them to. A true count, derived; never a sentence.
 *
 * **One read for both** (SPEC §4, 2026-09-20). The count beside Overview and
 * the *Waiting for you* card are the same fact seen twice, so reading them
 * apart would let the nav say one page waits while the card named another —
 * or none. The card takes the soonest of them, by the time it goes live,
 * because that is the one the customer has least time to act on.
 */
async function waiting(siteId: string): Promise<{ count: number; review: WaitingPage | null }> {
  const { data, error } = await client()
    .from<WaitingDraftRow>("drafts")
    .select("id, state, scheduled_for, title, veto_deadline, told, transitions, meta, sites(language)")
    .eq("site_id", siteId)
    .in("state", WAITING_STATES);
  if (error !== null || data === null) return { count: 0, review: null };

  // The card holds the page in review or one whose cause is critical (owner O7);
  // the count only the latter, the pages that wait on the customer (SPEC §4 2026-10-17, #1477).
  const needsYou = (row: WaitingDraftRow): boolean =>
    row.state !== "in_review" && critical(needsYouOf({ state: row.state as State, transitions: row.transitions, meta: row.meta }), clock());
  const rows = data.filter((row) => row.state === "in_review" || needsYou(row));
  const pages = rows.map(waitingPage);
  // A page with no time yet sorts last: a time the customer can act before
  // is more urgent than one nobody has set.
  const soonest = [...pages].sort(
    (a, b) => (a.goesLiveAt?.getTime() ?? Infinity) - (b.goesLiveAt?.getTime() ?? Infinity)
  )[0];
  return { count: data.filter(needsYou).length, review: soonest ?? null };
}

function waitingPage(row: WaitingDraftRow): WaitingPage {
  const at = row.told?.publishesAt ?? row.veto_deadline ?? row.scheduled_for;
  const goesLiveAt = at === null ? null : new Date(at);
  return {
    draftId: row.id,
    title: pageTitle(row.title, row.sites?.language),
    goesLiveAt: goesLiveAt !== null && Number.isNaN(goesLiveAt.getTime()) ? null : goesLiveAt,
  };
}

/**
 * Where *Visit your blog* goes, or `null` — and `null` is why the shortcut
 * is not drawn at all (SPEC §4, 2026-09-20: "a control that cannot act is
 * not drawn").
 *
 * A host is an address only once the domain list has seen it go live: a
 * `pending_dns` host answers nothing, and a link to it is a link to a
 * browser error. A WordPress destination is somebody else's site whose
 * address we do not keep here, so it is not one of ours to offer either.
 */
async function blogAddress(siteId: string): Promise<string | null> {
  const [{ data, error }, live] = await Promise.all([
    client().from<BlogDestinationRow>("destinations").select("hostname, hostname_state, deleted_at").eq("site_id", siteId).eq("kind", "hosted").limit(2),
    // An index with no page on it is not a destination.
    client().from<{ id: string }>("drafts").select("id").eq("site_id", siteId).eq("state", "published").limit(1),
  ]);
  if (error !== null || data === null || (live.data ?? []).length === 0) return null;
  const row = data.find(
    (d) => d.deleted_at === null && d.hostname !== null && d.hostname_state === "live"
  );
  return row === undefined || row.hostname === null ? null : `https://${row.hostname}`;
}

/** The pages on their way, or `null` where the read fails. */
async function pagesOnTheirWay(siteId: string): Promise<ScheduledDraftRow[] | null> {
  const { data, error } = await client()
    .from<ScheduledDraftRow>("drafts")
    .select("id, state, scheduled_for, veto_deadline, told, title, sites(language)")
    .eq("site_id", siteId)
    .in("state", COMING_STATES);
  return error === null ? data : null;
}

/**
 * When the next page goes live on its own, or `null`.
 *
 * The moment is the one the customer was told (`told.publishesAt`), else the
 * end of the page's window, else — for a page already past its window — the
 * day it is scheduled for. A page in review with no window running has no
 * moment: nothing publishes it on a clock, so it is not a scheduled publish.
 *
 * **A site whose publishing is switched off has no next publish**, and
 * that guard lives here rather than in the model. `publishingOf` gives a
 * `next` precedence over every cause except ReachKit's own stop (REQ-092
 * c7 names that one and no other), so a row still carrying a time would be
 * announced as "the next page goes live" while §9's switch holds it.
 * Answering `null` puts the shell on the `publishing_paused` cause, which
 * is the true statement.
 */
function nextScheduled(rows: readonly ScheduledDraftRow[], publishingOn: boolean): NextPage | null {
  if (!publishingOn) return null;
  const pages = rows
    .flatMap((row) => {
      const at = SCHEDULED_STATES.includes(row.state) ? goesLiveAtOf(row) : null;
      return at === null ? [] : [{ at, title: pageTitle(row.title, row.sites?.language) }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return pages[0] ?? null;
}

/** A page on its way as a coming day: dated from today on, or past its date but still due to go live. A planned row
 *  is its topic; nothing is written for it yet. */
function comingPage(row: ScheduledDraftRow, today: string, timeZone: string): ComingDay[] {
  const at = SCHEDULED_STATES.includes(row.state) ? goesLiveAtOf(row) : null;
  const on = row.scheduled_for ?? (at === null ? null : localDate(at, timeZone));
  if (on === null || (on < today && at === null)) return [];
  return row.state === "planned"
    ? [{ kind: "topic", on, topic: pageTitle(row.title, row.sites?.language) }]
    : [{ kind: "page", on, title: pageTitle(row.title, row.sites?.language), at, writing: row.state === "generating" }];
}

function goesLiveAtOf(row: ScheduledDraftRow): Date | null {
  const at =
    row.told?.publishesAt ?? row.veto_deadline ?? (row.state === "in_review" ? null : row.scheduled_for);
  if (at === null || at === undefined) return null;
  const moment = new Date(at);
  return Number.isNaN(moment.getTime()) ? null : moment;
}

/** Whether the site still has its destination to connect, hosted or WordPress. A read that fails is not waiting. */
async function destinationWaiting(siteId: string): Promise<boolean> {
  const { destinationWaitingToConnect } = await import("@/lib/publish/destinations");
  return (await destinationWaitingToConnect(siteId).catch(spare(null))) !== null;
}

/** Whether the site's own logo is stored: the one column the free scan's
 *  profile keeps it by. A read that fails draws the letter mark. */
async function logoStored(domain: string): Promise<boolean> {
  const { data, error } = await client()
    .from<{ logo_type: string | null }>("site_profiles")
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
      client().from<{ scheduled_for: string | null }>("drafts").select("scheduled_for").eq("site_id", siteId).gte("scheduled_for", today),
      client()
        .from<{ publish_date: string; outcome: string | null }>("draft_days")
        .select("publish_date, outcome")
        .eq("site_id", siteId)
        .gte("publish_date", today),
      client().from<{ language: string | null }>("sites").select("language").eq("id", siteId).limit(1),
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

/** This site's own Mondays and which of them were measured. */
export const readMeasuredWeeks = cache((site: ShellSite) => measuredWeeksOf({ site, now: clock() }));

export const readPass = cache((site: ShellSite) => lastPass(site.siteId));

export const readBlog = cache((site: ShellSite) => blogAddress(site.siteId));

const readWaiting = cache((site: ShellSite) => waiting(site.siteId));

/**
 * Whether a page goes live on its own next, and every cause that can hold it.
 *
 * Five reads at once: the switch, the destination and billing decide whether
 * the soonest page on its way is a next publish at all (see `nextScheduled`).
 */
export const readPublish = cache(async function readPublish(site: ShellSite) {
  const { isPublishingOn } = await import("@/lib/publish/switch");
  const [publishingOn, addressWaiting, access, pages, stopped] = await Promise.all([
    isPublishingOn(site.siteId),
    destinationWaiting(site.siteId),
    import("@/lib/account/billing").then((billing) => billing.accessCause(site.siteId)),
    pagesOnTheirWay(site.siteId),
    readStop(),
  ]);
  const held = addressWaiting || access !== "active";
  return {
    held,
    pages: pages ?? [],
    next: nextScheduled(pages ?? [], publishingOn && !held),
    stopped,
    // Each cause read as its own fact. `resolveNoPublish` picks between them
    // by ADR-011's precedence — never by whichever this file tested first.
    noPublishCauses: {
      // A billing store that cannot be read holds pages as ReachKit's own stop: it asks the customer for nothing.
      reachkit_stopped: stopped !== null || access === "unreadable",
      unpaid: access === "past_due",
      ended: access === "ended",
      address_waiting: addressWaiting,
      publishing_paused: !publishingOn,
    },
  };
});

/** The page the *Waiting for you* card names. The day's hold keeps every page back until the destination connects
 *  and the site is paid for, so no go-live time is true until then. */
export const readReview = cache(async function readReview(site: ShellSite): Promise<WaitingPage | null> {
  const [{ review }, { held }] = await Promise.all([readWaiting(site), readPublish(site)]);
  return review === null || !held ? review : { ...review, goesLiveAt: null };
});

/**
 * Everything §4.4's frame states about one real account.
 *
 * Every read runs together: nothing here depends on anything else here, and
 * a page that draws one fact calls that fact's reader, which this shares.
 */
export async function readShellFacts(site: ShellSite): Promise<ShellFacts> {
  // The frame's one clock read, through the seam (issue #305). The shell
  // draws on every `/app` screen, so a wall clock here would move every
  // signed-in baseline whatever the screen under it did.
  const today = localDate(clock(), site.timeZone);
  const [weeks, firstDueOn, pass, waits, review, blog, publish, topics, hasLogo] = await Promise.all([
    readMeasuredWeeks(site),
    readDueOn(site),
    readPass(site),
    readWaiting(site),
    readReview(site),
    readBlog(site),
    readPublish(site),
    plannedTopics(site.siteId, today),
    logoStored(site.domain),
  ]);

  return {
    domain: site.domain,
    hasLogo,
    timeZone: site.timeZone,
    mode: site.mode,
    weeks,
    firstDueOn,
    pass,
    waiting: waits.count,
    review,
    blog,
    next: publish.next,
    coming: [...publish.pages.flatMap((row) => comingPage(row, today, site.timeZone)), ...topics],
    stopped: publish.stopped,
    noPublishCauses: publish.noPublishCauses,
  };
}
