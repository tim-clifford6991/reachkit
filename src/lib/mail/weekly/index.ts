// BUILD §12, §11 — the occasion of the Monday digest, once per `(site_id, week_start)`, stamped as
// `scans.digest_sent_at` on the week's row. Claimed directly before the send and given back on a
// refusal, which `./owed` stores and offers again. Only a measured week is mailed; a partial one
// names the sections it missed. Composed from stored figures, never re-measured, so the mail
// reports the week it announces.
import { dbAdmin } from "@/lib/db";
import { env } from "@/lib/config/env";
import { hostOf } from "@/lib/host";
import type { Example } from "@/lib/fact-changes/stop";
import { accessCause } from "@/lib/account/billing";
import { PAGES_LANDING_PATH } from "@/lib/account/identity/addresses";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import type { SiteHold } from "@/lib/presentation/stopped";
import { measured, type Measured } from "@/lib/measure/measured";
import { pagesLive } from "@/lib/measure/publications";
import { GAVE_UP } from "@/lib/generate/cost";
import { readPublishedPages } from "@/lib/measure/published-store";
import { pageTitle, writtenTitle } from "@/lib/presentation/page-title";
import { readStoredLocale } from "@/lib/locale/site";
import { questionsAsked } from "@/lib/market/prompts/rate";
import { resultsOf, type TilePass } from "@/lib/measure/results";
import { readTileRows } from "@/lib/measure/results-store";
import { committedWeek, opportunityById, weekSupply } from "@/lib/opportunities";
import { placedByDay, plannedByDay, serviceWeek } from "@/lib/opportunities/days";
import { plannedStopPath } from "@/lib/opportunities/stop";
import { whyOf } from "@/lib/opportunities/why";
import { scheduledPagesFor } from "@/lib/publish/record";
import { becameUpdate, critical, needsYouOf, setAsideOf } from "@/lib/publish/record/needs-you";
import { fromMail } from "@/lib/publish/reads/count";
import { firstsIn, readVisits } from "@/lib/publish/reads/visits";
import { firstWaiting } from "@/lib/publish/publishable/first";
import { neverClaimOf, overdueDay, siteHold } from "@/lib/publish/publishable/goes-live";
import { addressSecuring, lineFor } from "@/lib/publish/destinations/view";
import { heldPages } from "@/lib/publish/switch";
import { pauseTokenFor } from "@/lib/publish/switch/pause-link";
import { readPublishingSettings } from "@/lib/publish/settings/settings";
import { accountForWeek, weekStartFor, type UnmeasuredPart } from "@/lib/scan/weekly";
import { addDays, DAY_MS, localDay, mailedInWeek } from "@/lib/scan/weekly/week";
import { formatMailClock, formatMailDayMonth, formatMailTime } from "../blocks/format";
import { unsubscribeTokenFor } from "../notifications/unsubscribe";
import type { MeasurementState } from "../shell/compose";
import { sendOnce } from "../once";
import { sendEmail } from "../send";
import {
  buildWeekly,
  nameOf,
  type WeeklyCalendar,
  type WeeklyDid,
  type WeeklyDidPage,
  type WeeklyFact,
  type WeeklyNeedsYou,
  type WeeklyNext,
  type WeeklyResults,
} from "../templates/weekly";

/** Why a digest did not go out. `not-composable` is its own arm: "the line is not written yet" is owed distinctly to whoever asks why Monday was quiet. */
export type WeeklyDigestOutcome =
  | { sent: true; id: string }
  | {
      sent: false;
      reason: "already-sent" | "not-measured" | "no-account" | "access-ended" | "switched-off" | "not-composable" | "mail-failed";
    };

/** The six parts a partial week can miss, by product name; a `Record`, so each needs a name the customer can identify. */
const SECTION_NAME: Readonly<Record<UnmeasuredPart, CopyKey>> = Object.freeze({
  on_page: "mail.section.on_page",
  market: "mail.section.market",
  rankings: "mail.section.rankings",
  ai_answers: "mail.section.ai_answers",
  rivals: "mail.section.rivals",
  score: "mail.section.score",
});

interface WeekRow {
  id: string;
  status: string;
  digest_sent_at: string | null;
}

/** Sends one site's digest for the week `scanId` measured, once. */
export async function sendWeeklyDigest(a: {
  siteId: string;
  scanId: string;
  weekStart: string;
  /** The site's own, which decides whether a stamp is this week's. */
  zone: string;
  now?: Date;
}): Promise<WeeklyDigestOutcome> {
  const now = a.now ?? new Date();

  // The week's row and its stamp, read first so a repeat reaches neither the digest nor the seam.
  const week = await readWeekRow(a);
  if (week === null || (week.status !== "done" && week.status !== "degraded")) return { sent: false, reason: "not-measured" };
  if (mailedInWeek(week.digest_sent_at, a)) return { sent: false, reason: "already-sent" };

  const account = await accountForWeek({ siteId: a.siteId, weekStart: a.weekStart, now });
  if (account.kind === "not_owed" || account.kind === "not_measured") return { sent: false, reason: "not-measured" };

  const recipient = await readRecipient(a.siteId);
  if (recipient === null) return { sent: false, reason: "no-account" };
  const access = await accessCause(a.siteId);
  // Thrown, so the job's step retries it: an unread account is no reason to store.
  if (access === "unreadable") throw new Error(`sendWeeklyDigest(${a.siteId}): could not read the site's access`);
  if (access !== "active") return { sent: false, reason: "access-ended" };

  const connect = await addressToConnect(a.siteId);
  const held = await siteHold(a.siteId);
  const menuLink = connect === undefined ? await menuLinkDue(a.siteId, recipient) : null;
  const needsYou = await oneNeedsYou(a.siteId, now);
  const settings = await readPublishingSettings(a.siteId).catch(() => null);
  const { zone } = a;
  const untimed = settings !== null && (await overdueDay(a.siteId, settings, await neverClaimOf(a.siteId), now)) !== null;
  const first = await firstWaiting(a.siteId, now).catch(() => null);
  // `created_at` is not null in the schema; a row read without one counts this as its first week.
  const since = recipient.createdAt === null ? a.weekStart : localDay(recipient.createdAt, zone);
  const greeting = { name: recipient.name, week: serviceWeek(since, a.weekStart), business: recipient.domain };
  const calendar: WeeklyCalendar | undefined =
    settings === null
      ? undefined
      : {
          today: localDay(now, zone),
          time: formatMailClock(settings.publishTime),
          planHref: appHref("/app/calendar"),
          ...(first === null || first.day === null ? {} : { first: { day: first.day, date: localDay(first.at, zone), time: formatMailTime(first.at, zone) } }),
        };
  const head = { greeting, held, paused: recipient.paused, untimed, menuLink, ...(connect === undefined ? {} : { connect }), ...(needsYou === undefined ? {} : { needsYou }) };
  const mail = buildWeekly({ ...head, ...(calendar === undefined ? {} : { calendar }), ...(await measuredWeek({ siteId: a.siteId, domain: recipient.domain, weekStart: a.weekStart, scanId: week.id, held, zone, now })) });

  // The footer's ways out: pause every page, the mail settings, and this mail's unsubscribe, which an inbox can press too.
  const unsubscribe = encodeURIComponent(unsubscribeTokenFor({ userId: recipient.userId, kind: "weekly" }));
  // The clock itself, since `now` is when the tick began and readers take the stamp as the send.
  const at = new Date().toISOString();
  const result = await sendOnce({
    kind: "weekly",
    subjectId: week.id,
    claim: async () => (await moveStamp(week.id, week.digest_sent_at, at)) > 0,
    release: async () => void (await moveStamp(week.id, at, week.digest_sent_at)),
    send: () => sendEmail({
      kind: "weekly",
      to: recipient.email,
      event: `${a.siteId}/${a.weekStart}`,
      userId: recipient.userId,
      subject: mail.subject,
      ...(mail.subjectVars === undefined ? {} : { subjectVars: mail.subjectVars }),
      ...(mail.preheader === undefined ? {} : { preheader: mail.preheader, preheaderVars: mail.preheaderVars }),
      blocks: mail.blocks,
      reason: mail.reason,
      measurement: measurementStateOf(account),
      footerLinks: [
        ...(recipient.paused ? [] : [{ label: "mail.weekly.footer.pause" as const, href: appHref(`/pause/${encodeURIComponent(pauseTokenFor(a.siteId))}`) }]),
        { label: "mail.weekly.footer.settings", href: appHref("/app/settings/pages#mail") },
      ],
      optOut: { href: appHref(`/unsubscribe/${unsubscribe}`), oneClickHref: appHref(`/api/unsubscribe/${unsubscribe}`), mechanism: "unsubscribe" },
    }),
  });

  if (result.sent) return { sent: true, id: result.id };
  if (result.reason === "taken") return { sent: false, reason: "already-sent" };
  if (result.reason === "preference-off") return { sent: false, reason: "switched-off" };
  return { sent: false, reason: result.reason === "not-composable" ? "not-composable" : "mail-failed" };
}

type Connect = { host: string; href: string; broken?: true; text?: CopyKey };

function appHref(path: string): string {
  return new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
}

/** Monday to Sunday of the week that starts on `weekStart`. */
function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

const NOT_CONNECTED = "next-publish.address-waiting" satisfies CopyKey;

/** Whether the site's first page is written and goes live once its address is connected; a failed read claims none. */
async function firstPageWritten(siteId: string): Promise<boolean> {
  const { data } = await dbAdmin().from("drafts").select("id").eq("site_id", siteId).in("state", ["in_review", "approved"]).eq("hard_rules_passed", true).contains("meta", { first_page: true }).limit(1);
  return (data ?? []).length > 0;
}

/** The address waiting to be connected, with the step that connects it, or a live one visitors cannot open; `undefined` once working, while only we are still at it, with none, on a failed read, or with no address to name. */
async function addressToConnect(siteId: string): Promise<Connect | undefined> {
  try {
    const { hostedHostFor } = await import("@/lib/publish/destinations/hosted/hostname");
    const host = await hostedHostFor(siteId);
    if (host === null || (host.state === "live" && host.ok) || host.hostname === "" || addressSecuring(host.state, host.reason)) return undefined;
    if (host.state === "live") return { host: host.hostname, href: appHref(PAGES_LANDING_PATH), broken: true };
    const text = host.reason === "dns_elsewhere" ? lineFor(host.state, host.reason) : (await firstPageWritten(siteId)) ? undefined : NOT_CONNECTED;
    return { host: host.hostname, href: new URL("/setup/connect", env.NEXT_PUBLIC_APP_URL).toString(), ...(text === undefined ? {} : { text }) };
  } catch {
    return undefined;
  }
}

/** The live host to link from the main site's menu: asked in the first Monday mail after the connected one, unless the site
 *  was read to link it. A failed read asks nothing, as Site Fixes keeps the job. */
async function menuLinkDue(siteId: string, a: { domain: string; connectedAt: string | null }): Promise<string | null> {
  if (a.connectedAt === null) return null;
  try {
    const [{ hostedHostFor }, { readMainSite }] = await Promise.all([import("@/lib/publish/destinations/hosted/hostname"), import("@/lib/site-profile/store")]);
    const [host, main, mailed] = await Promise.all([
      hostedHostFor(siteId),
      readMainSite(a.domain),
      dbAdmin().from("scans").select("id").eq("site_id", siteId).gt("digest_sent_at", a.connectedAt).limit(1),
    ]);
    if (host?.state !== "live" || mailed.error !== null || (mailed.data ?? []).length > 0) return null;
    const linked = main?.links.some((link) => link.host === hostOf(host.hostname) && link.state === "linked") === true;
    return linked ? null : host.hostname;
  } catch {
    return null;
  }
}

/** A measured week, whole or in part: what we did last week, Overview's tiles at send time, and this week's pages. */
async function measuredWeek(a: {
  siteId: string;
  domain: string;
  weekStart: string;
  scanId: string;
  held: SiteHold | null;
  zone: string;
  now: Date;
}): Promise<{ did: WeeklyDid; results?: WeeklyResults; next: Measured<readonly WeeklyNext[]>; supply?: Awaited<ReturnType<typeof weekSupply>> }> {
  const { siteId, weekStart, zone, now } = a;
  // Overview's own reads over the same rows, read at the send; a failed read draws no results, never zeros.
  const week = weekStartFor({ at: now, zone });
  const [rows, published, pages, setAside, market, next, firsts, facts, rival] = await Promise.all([
    readTileRows({ siteId, domain: a.domain, week }).catch(() => null),
    readPublishedPages(siteId, now).catch(() => null),
    pagesLiveLastWeek(siteId, weekStart, zone).catch(() => null),
    setAsideLastWeek(siteId, weekStart).catch(() => undefined),
    marketChangesSince(siteId, weekStart, zone),
    theWeek(siteId, weekStart, now),
    firstsIn({ siteId, from: addDays(weekStart, -7), to: weekStart }).catch(() => null),
    factsOf(siteId, a.scanId, a.held).catch((): WeeklyFact[] => []),
    rivalOf(siteId, a.scanId),
  ]);
  const pass = rows?.passes.find((each) => each.weekStart === weekStart);
  const asked = pass === undefined ? null : askedOf(pass);
  const did: WeeklyDid = {
    at: now,
    pages,
    ...(setAside === undefined ? {} : { setAside }),
    market,
    ...(asked === null || asked.searches === 0 || asked.questions === 0 ? {} : { checked: asked }),
    ...(facts.length === 0 ? {} : { facts }),
    ...rival,
  };
  const firstDay = next.kind === "unmeasured" ? undefined : next.value[0]?.day;
  // Only an empty week reads its supply, by the same read This week's supply line makes; unread, it states no line.
  const empty = next.kind === "measured" && next.value.length === 0;
  const supply = empty ? await weekSupply(siteId).catch(() => null) : undefined;
  if (empty && supply == null) console.warn(JSON.stringify({ event: "weekly_empty_week_unexplained", siteId, supply: null }));
  if (rows === null || published === null) return { did, next, supply };
  // Visits as the tile reads them: an unread read is its unread line, never 0.
  const visits = await readVisits({ siteId, now }).catch(() => null);
  const results = resultsOf({ published: { pages: published, now }, passes: rows.passes, rows: rows.pages, visits, gsc: rows.gsc, week, domain: a.domain });
  if (results === null) return { did, next, supply };
  // Told once: readings are written by the weekly pass, so the site's first page-1 date falls inside this week's pass only once.
  const reached = published.flatMap((page) => (page.reading?.reached.firstPage === undefined ? [] : [Date.parse(page.reading.reached.firstPage)]));
  const first = reached.length === 0 ? null : Math.min(...reached);
  const firstPage = pass !== undefined && first !== null && first > Date.parse(pass.at) && first <= now.getTime();
  // A first click is told only where this mail's Visits row draws a clicks line, so the subject never outruns the figures.
  const tile = results.model.tiles.find((each) => each.key === "visits");
  const firstClick = firsts?.click === true && (tile?.n ?? 0) > 0 && (tile?.clicks ?? 0) > 0;
  return {
    did,
    next,
    supply,
    results: { tiles: results.model.tiles, at: now, due: addDays(weekStart, 7), goLive: firstDay ?? null, firstPage, firstVisit: firsts?.visit === true, firstClick },
  };
}

/** This week's pass: the Google searches it read and the AI questions it asked; `null` with no questions stored. */
function askedOf(pass: TilePass): { searches: number; questions: number } | null {
  const asked = questionsAsked({ prompts: pass.prompts ?? null, pageQuestions: pass.report.pageQuestions });
  const searches = pass.report.questions;
  return asked === null ? null : { searches: searches.kind === "unmeasured" ? 0 : searches.value.length, questions: asked };
}

/** The pages that went live in the site-local week before `weekStart` and are still up, newest last, each by its search;
 *  `null` where they could not be read, or where one that went live is down again, so none is no answer. */
async function pagesLiveLastWeek(siteId: string, weekStart: string, zone: string): Promise<readonly WeeklyDidPage[] | null> {
  const lastWeek = addDays(weekStart, -7);
  const { data, error } = await dbAdmin()
    .from("publications")
    .select("id, live_url, destination, published_at, unpublished_at, drafts(title, meta, scheduled_for, transitions, correction:meta->correction, written:meta->pack->locale->language, sites(language), opportunities(target_query, family))")
    .eq("site_id", siteId)
    .not("published_at", "is", null)
    .gte("published_at", `${addDays(lastWeek, -1)}T00:00:00Z`);
  if (error !== null) return null;
  const wentLive = (row: { published_at: string }) => weekStartFor({ at: new Date(row.published_at), zone }) === lastWeek;
  const pages = pagesLive(data).filter(({ page, standing }) => standing.live_url !== null && wentLive(page));
  if (pages.length === 0 && data.some((row) => row.unpublished_at !== null && wentLive(row))) return null;
  return pages
    .reverse()
    .map(({ page, standing: row }) => {
      const opportunity = page.drafts?.opportunities ?? null;
      return {
        search: writtenTitle({ ...row.drafts, title: row.drafts?.title?.trim() || nameOf(opportunity?.target_query, row.live_url!) }),
        liveUrl: row.destination === "hosted" ? fromMail(row.live_url!) : row.live_url!,
        update: opportunity?.family === "improve" || opportunity?.family === "fix" || becameUpdate(page.drafts?.meta),
      };
    });
}

/** An example's three words, its sentences cut short for the mail around the first changed word. */
const exampleVars = ({ title, before, after, word }: Example, clip: (text: string, at: number) => string) => ({ title, before: clip(before, word), after: clip(after, word) });

/** The competitor claims removed since the last mail. */
async function rivalOf(siteId: string, scanId: string): Promise<Pick<WeeklyDid, "rival">> {
  const { clip, rivalNotice } = await import("@/lib/fact-changes/stop"), told = await rivalNotice(siteId, scanId);
  const example = told?.changed.find((page) => page.before !== "");
  return told === null ? {} : { rival: { n: told.n, ...(example === undefined ? {} : { example: exampleVars(example, clip) }) } };
}

/** This week's changed facts, each at its first go-live in the site's own day and clock. Fails soft: no line, not no mail. */
async function factsOf(siteId: string, scanId: string, held: SiteHold | null): Promise<WeeklyFact[]> {
  const { clip, weekNotices } = await import("@/lib/fact-changes/stop");
  const [notices, locale] = await Promise.all([weekNotices(siteId, scanId), readStoredLocale(siteId).catch(() => null)]);
  const clock = (at: Date, zone: string) => formatMailClock(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at));
  return notices.map((fact): WeeklyFact => {
    const example = fact.changed.find((page) => page.before !== "");
    return {
      said: fact.said,
      ...(example === undefined ? {} : { example: exampleVars(example, clip) }),
      n: fact.n,
      ...(fact.at === null || held !== null ? {} : { when: { day: formatMailDayMonth(localDay(fact.at, fact.zone)), time: clock(fact.at, fact.zone) } }),
      paused: held === "publishing_paused",
      done: fact.done,
      ...(fact.stopPath === null ? {} : { stopHref: appHref(fact.stopPath) }),
      left: fact.left.slice(0, 3).map((page) => ({ search: writtenTitle({ ...page, title: page.title?.trim() || nameOf(null, page.url), sites: locale }), href: appHref(`/app/draft/${encodeURIComponent(page.live)}`) })),
      k: fact.left.length,
    };
  });
}

/** Pages our checks set aside in the seven days before `weekStart`, so each is told on exactly one Monday, and
 *  whether each got a new page on the date it gave up. */
async function setAsideLastWeek(siteId: string, weekStart: string): Promise<WeeklyDid["setAside"]> {
  const to = Date.parse(`${weekStart}T00:00:00Z`);
  const { data, error } = await dbAdmin().from("drafts").select(`transitions, gave_up:meta->>${GAVE_UP}` as const).eq("site_id", siteId).eq("state", "skipped");
  if (error !== null) return undefined;
  const aside = (data ?? []).filter((row) => {
    const at = Date.parse(String((Array.isArray(row.transitions) ? (row.transitions as { at?: unknown }[]) : []).at(-1)?.at));
    return setAsideOf({ state: "skipped", transitions: row.transitions }) && at >= to - 7 * DAY_MS && at < to;
  });
  if (aside.length === 0) return undefined;
  return { n: aside.length, arm: await filledBy(siteId, aside.flatMap((row) => row.gave_up ?? []), aside.length) };
}

/** Replaced only where each of the `n` pages gave up its own date and a new page was written for it; rows unread claim none. */
async function filledBy(siteId: string, gaveUp: readonly string[], n: number): Promise<NonNullable<WeeklyDid["setAside"]>["arm"]> {
  const days = [...new Set(gaveUp)];
  if (days.length < n) return "unreplaced";
  const [outcomes, drafts] = await Promise.all([
    dbAdmin().from("draft_days").select("publish_date, outcome").eq("site_id", siteId).in("publish_date", days),
    dbAdmin().from("drafts").select("meta").eq("site_id", siteId).in("scheduled_for", days),
  ]);
  if (outcomes.error !== null || drafts.error !== null) return "unreplaced";
  const drafted = new Set((outcomes.data ?? []).filter((day) => day.outcome === "drafted").map((day) => day.publish_date));
  // A past update wrote no next page.
  return days.some((day) => !drafted.has(day)) || (drafts.data ?? []).some((draft) => becameUpdate(draft.meta)) ? "unreplaced" : "replaced";
}

/** The week's pages by Plan's rule: each date's scheduled draft, else its committed row. */
async function weekEntries(
  siteId: string,
  weekStart: string
): Promise<{
  entries: { day: string; opportunityId: string; draftId: string | null }[];
  committed: Awaited<ReturnType<typeof committedWeek>>;
}> {
  const days = weekDates(weekStart);
  const [pages, held, committed] = await Promise.all([
    scheduledPagesFor({ siteId, from: days[0]!, to: days[6]! }),
    heldPages(siteId),
    committedWeek(siteId),
  ]);
  const placed = placedByDay(pages, new Set(held.draftIds), weekStart).byDay;
  const planned = plannedByDay(committed.days, placed, days);
  const entries = days.flatMap((day): { day: string; opportunityId: string; draftId: string | null }[] => {
    const page = placed.get(day);
    if (page !== undefined) return [{ day, opportunityId: page.opportunityId, draftId: page.draftId }];
    const id = planned.get(day);
    return id === undefined ? [] : [{ day, opportunityId: id, draftId: null }];
  });
  return { entries, committed };
}

/** The week's pages with day, why and links. An empty week is one stated line, never padded. */
async function theWeek(siteId: string, weekStart: string, at: Date): Promise<Measured<readonly WeeklyNext[]>> {
  const [{ entries, committed }, locale] = await Promise.all([weekEntries(siteId, weekStart), readStoredLocale(siteId).catch(() => null)]);
  const open = new Map(committed.days.map(({ opportunity }) => [opportunity.id, opportunity]));
  const days: WeeklyNext[] = [];
  for (const entry of entries) {
    const opportunity = open.get(entry.opportunityId) ?? (await opportunityById(entry.opportunityId).catch(() => null));
    // No target search, nothing to name: another name would be a second identity.
    if (opportunity === null || opportunity === undefined || opportunity.targetQuery === null) continue;
    const why = whyOf(opportunity.planReason);
    const draftHref = entry.draftId === null ? null : appHref(`/app/draft/${encodeURIComponent(entry.draftId)}`);
    days.push({
      // The page's planned title, as This Week names it; its search only where no title was stored.
      targetQuery: pageTitle(opportunity.title?.trim() || opportunity.targetQuery, locale?.language),
      day: entry.day,
      ...(why === undefined ? {} : { why: copy(why.sentence, why.values) }),
      // A written page is stopped where it is read; a planned one by its own signed link.
      stopHref: draftHref ?? appHref(plannedStopPath({ siteId, opportunityId: opportunity.id, day: entry.day })),
      editHref: draftHref ?? appHref(`/app/calendar?day=${entry.day}`),
    });
  }
  return measured(days, at);
}

/** The account as the shell states it: complete carries no line, partial names its missing sections. */
function measurementStateOf(account: {
  kind: "complete" | "partial";
  unmeasured?: readonly UnmeasuredPart[];
}): MeasurementState {
  if (account.kind === "complete") return { state: "complete" };
  return {
    state: "partial",
    unmeasured: (account.unmeasured ?? []).map((part) => SECTION_NAME[part]),
  };
}

async function readWeekRow(a: { siteId: string; scanId: string; weekStart: string }): Promise<WeekRow | null> {
  const { data, error } = await dbAdmin()
    .from("scans")
    .select("id, status, digest_sent_at")
    .eq("id", a.scanId)
    .eq("week_start", a.weekStart)
    .limit(1);
  if (error !== null) {
    throw new Error(`sendWeeklyDigest(${a.siteId}, ${a.weekStart}): ${error.message}`);
  }
  return data?.[0] ?? null;
}

async function readRecipient(
  siteId: string
): Promise<{ email: string; userId: string; name: string | null; domain: string; paused: boolean; createdAt: Date | null; connectedAt: string | null } | null> {
  const { data: sites, error: siteError } = await dbAdmin()
    .from("sites")
    .select("id, user_id, domain, created_at, publishing_enabled, connected_mail_sent_at")
    .eq("id", siteId)
    .limit(1);
  if (siteError !== null) throw new Error(`sendWeeklyDigest(${siteId}): ${siteError.message}`);
  const site = sites?.[0];
  if (site === undefined || site.domain === null) return null;

  const { data: users, error: userError } = await dbAdmin()
    .from("users")
    .select("email, name")
    .eq("id", site.user_id)
    .limit(1);
  if (userError !== null) throw new Error(`sendWeeklyDigest(${siteId}): ${userError.message}`);
  const user = users?.[0];
  if (user === undefined) return null;
  const created = site.created_at == null ? Number.NaN : Date.parse(site.created_at);
  return {
    email: user.email,
    userId: site.user_id,
    name: user.name ?? null,
    domain: site.domain,
    paused: site.publishing_enabled === false,
    connectedAt: site.connected_mail_sent_at ?? null,
    createdAt: Number.isNaN(created) ? null : new Date(created),
  };
}

/** Sets the week's digest stamp to `to` while it holds `from`; how many rows changed. */
async function moveStamp(scanId: string, from: string | null, to: string | null): Promise<number> {
  const query = dbAdmin().from("scans").update({ digest_sent_at: to }).eq("id", scanId);
  const { data, error } = await (from === null ? query.is("digest_sent_at", null) : query.eq("digest_sent_at", from)).select("id");
  if (error !== null) throw new Error(`sendWeeklyDigest: the digest stamp: ${error.message}`);
  return (data ?? []).length;
}

/** SPEC §8's one needs-you item: one `needs_attention` page whose cause is critical, since listing
 * all would be a second calendar; `undefined` says nothing. Why is the page's own to say
 * (`needs-you.ts`), on the screen that can fix it. */
async function oneNeedsYou(siteId: string, now: Date): Promise<WeeklyNeedsYou | undefined> {
  try {
    const { data, error } = await dbAdmin()
      .from("drafts")
      .select("id, title, transitions, meta, written:meta->pack->locale->language, sites(language)")
      .eq("site_id", siteId)
      .eq("state", "needs_attention");
    if (error !== null) return undefined;
    const row = data?.find((each) => critical(needsYouOf({ state: "needs_attention", transitions: each.transitions, meta: each.meta }), now));
    if (row === undefined) return undefined;
    const title = writtenTitle({ ...row, title: (row.title ?? "").trim() });
    return {
      line: "mail.weekly.needsYou",
      // The title is model text, so it reaches the reader in a slot, never as our sentence; with none, the slot carries the app address.
      vars: { page: title === "" ? row.id : title },
      href: new URL(`/app/draft/${encodeURIComponent(row.id)}`, env.NEXT_PUBLIC_APP_URL).toString(),
    };
  } catch {
    return undefined;
  }
}

/** The latest conclusion's change made this week (category, rivals added or dropped, reasons). Fails soft: no line, not no mail. */
async function marketChangesSince(
  siteId: string,
  weekStart: string,
  zone: string
): Promise<{ line: "mail.weekly.market.changed" | "mail.weekly.rival.added" | "mail.weekly.rival.dropped"; vars: Record<string, string> }[]> {
  try {
    const { readSiteMarket } = await import("@/lib/market/infer/stored");
    const change = (await readSiteMarket(siteId))?.stored.lastChange ?? null;
    if (change === null || localDay(new Date(change.at), zone) < weekStart) return [];
    return [
      ...(change.category === null
        ? []
        : [{ line: "mail.weekly.market.changed" as const, vars: { category: change.category.to, reason: change.category.reason } }]),
      ...change.added.map((rival) => ({ line: "mail.weekly.rival.added" as const, vars: { rival: rival.name, reason: rival.reason } })),
      ...change.dropped.map((rival) => ({ line: "mail.weekly.rival.dropped" as const, vars: { rival } })),
    ];
  } catch {
    return [];
  }
}
