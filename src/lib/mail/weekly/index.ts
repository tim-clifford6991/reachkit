// BUILD §12, §11 — the occasion of the Monday digest, once per `(site_id, week_start)`, stamped as `scans.digest_sent_at` on the week's row.
// Claimed directly before the send and given back on a refusal, which `./owed` stores and offers again. Only a measured week is mailed;
// a partial one names the sections it missed (REQ-064 c4).
// Composed from stored figures, never re-measured, so the mail reports the week it announces.
import { dbAdmin } from "@/lib/db";
import { env } from "@/lib/config/env";
import type { Example } from "@/lib/fact-changes/stop";
import { accessCause } from "@/lib/account/billing";
import { PAGES_LANDING_PATH } from "@/lib/account/identity/addresses";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { measured, type Measured } from "@/lib/measure/measured";
import { readPublishedPages } from "@/lib/measure/published-store";
import { pageTitle } from "@/lib/presentation/page-title";
import { readStoredLocale } from "@/lib/locale/site";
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
import { heldPages, isPublishingOn } from "@/lib/publish/switch";
import { pauseTokenFor } from "@/lib/publish/switch/pause-link";
import { readPublishingSettings } from "@/lib/publish/settings/settings";
import { accountForWeek, weekStartFor, type UnmeasuredPart } from "@/lib/scan/weekly";
import { localDay, mailedInWeek } from "@/lib/scan/weekly/week";
import { formatMailClock, formatMailDayMonth } from "../blocks/format";
import { unsubscribeTokenFor } from "../notifications/unsubscribe";
import type { MeasurementState } from "../shell/compose";
import { sendOnce } from "../once";
import { sendEmail } from "../send";
import {
  buildWeekly,
  nameOf,
  type WeeklyBlogLink,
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

/** The six parts a partial week can miss, by product name; a `Record`, so each needs a name the customer can identify (REQ-064 c4). */
const SECTION_NAME: Readonly<Record<UnmeasuredPart, CopyKey>> = Object.freeze({
  on_page: "mail.section.on_page",
  market: "mail.section.market",
  rankings: "mail.section.rankings",
  ai_answers: "mail.section.ai_answers",
  rivals: "mail.section.rivals",
  score: "mail.section.score",
});

interface MinimalResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}
interface MinimalQuery<T> extends PromiseLike<MinimalResult<T>> {
  select(columns: string): MinimalQuery<T>;
  eq(column: string, value: unknown): MinimalQuery<T>;
  is(column: string, value: unknown): MinimalQuery<T>;
  gte(column: string, value: unknown): MinimalQuery<T>;
  lte(column: string, value: unknown): MinimalQuery<T>;
  not(column: string, operator: string, value: unknown): MinimalQuery<T>;
  limit(n: number): MinimalQuery<T>;
  update(values: Record<string, unknown>): MinimalQuery<T>;
}
interface MinimalClient {
  from<T>(table: string): MinimalQuery<T>;
}

/** The narrow cast the other occasions document: some columns read here are missing from the generated `Database` type. */
function untyped(): MinimalClient {
  return dbAdmin() as unknown as MinimalClient;
}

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
  /** The owner's re-run asked for it, so a test site no one pays for has it too. */
  asked?: boolean;
  now?: Date;
}): Promise<WeeklyDigestOutcome> {
  const now = a.now ?? new Date();

  // The week's row and its stamp, read first so a re-run reaches neither the digest nor the seam.
  const week = await readWeekRow(a);
  if (week === null || (week.status !== "done" && week.status !== "degraded")) return { sent: false, reason: "not-measured" };
  if (mailedInWeek(week.digest_sent_at, a)) return { sent: false, reason: "already-sent" };

  const account = await accountForWeek({ siteId: a.siteId, weekStart: a.weekStart, now });
  if (account.kind === "not_owed" || account.kind === "not_measured") return { sent: false, reason: "not-measured" };

  const recipient = await readRecipient(a.siteId);
  if (recipient === null) return { sent: false, reason: "no-account" };
  const access = a.asked === true ? "active" : await accessCause(a.siteId);
  // Thrown, so the job's step retries it: an unread account is no reason to store.
  if (access === "unreadable") throw new Error(`sendWeeklyDigest(${a.siteId}): could not read the site's access`);
  if (access !== "active") return { sent: false, reason: "access-ended" };

  const connect = await addressToConnect(a.siteId, recipient);
  const needsYou = await oneNeedsYou(a.siteId, now);
  const blogLink = await blogLinkToName(a.siteId, recipient.domain);
  const settings = await readPublishingSettings(a.siteId).catch(() => null);
  const { zone } = a;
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
        };
  const head = { greeting, ...(connect === undefined ? {} : { connect }), ...(needsYou === undefined ? {} : { needsYou }), ...(blogLink === undefined ? {} : { blogLink }) };
  const mail = buildWeekly({ ...head, ...(calendar === undefined ? {} : { calendar }), ...(await measuredWeek({ siteId: a.siteId, domain: recipient.domain, weekStart: a.weekStart, scanId: week.id, zone, now })) });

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
      preheader: mail.preheader,
      blocks: mail.blocks,
      reason: mail.reason,
      measurement: measurementStateOf(account),
      footerLinks: [
        { label: "mail.weekly.footer.pause", href: appHref(`/pause/${encodeURIComponent(pauseTokenFor(a.siteId))}`) },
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

type Connect = { host: string; href: string; text?: CopyKey; action?: CopyKey };

function appHref(path: string): string {
  return new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
}

/** The date `days` after `day`, both `YYYY-MM-DD`. */
function plusDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Monday to Sunday of the week that starts on `weekStart`. */
function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => plusDays(weekStart, i));
}

const CONNECT_WORDPRESS = "mail.weekly.connect.wordpress" satisfies CopyKey;
const BROKEN_LINE = "publish.destination.line.broken" satisfies CopyKey;
const BROKEN_ACTION = "mail.account.destinationBroken.action" satisfies CopyKey;

/** The address waiting to be connected, with the step that connects it, or a live one visitors cannot open, with the
 *  breakage's one sentence; `undefined` once working, with none, on a failed read, or with no address to name. */
async function addressToConnect(siteId: string, recipient: { userId: string; email: string; domain: string }): Promise<Connect | undefined> {
  try {
    const { hostedHostFor } = await import("@/lib/publish/destinations/hosted/hostname");
    const host = await hostedHostFor(siteId);
    if (host !== null) {
      if ((host.state === "live" && host.ok) || host.hostname === "") return undefined;
      if (host.state === "live") return { host: host.hostname, href: appHref(PAGES_LANDING_PATH), text: BROKEN_LINE, action: BROKEN_ACTION };
      return { host: host.hostname, href: new URL("/setup/connect", env.NEXT_PUBLIC_APP_URL).toString() };
    }
    const { destinationWaitingOnWordPress } = await import("@/lib/publish/destinations");
    if (recipient.domain === "" || !(await destinationWaitingOnWordPress(siteId))) return undefined;
    // Signed so the press lands on Settings › Pages; with no link issued the notice still goes, unsigned.
    const { signInLinkTo } = await import("@/lib/account/identity/links");
    const signed = await signInLinkTo({ userId: recipient.userId, to: recipient.email, landsOn: PAGES_LANDING_PATH }).catch(() => null);
    return { host: recipient.domain, href: signed ?? appHref(PAGES_LANDING_PATH), text: CONNECT_WORDPRESS };
  } catch {
    return undefined;
  }
}

/** The hosted blog the main site does not link, named in the first mail sent after a reading found it and never again:
 *  a digest already sent since then has named it. A failed read names nothing. */
async function blogLinkToName(siteId: string, domain: string): Promise<WeeklyBlogLink | undefined> {
  try {
    const { BLOG_LINK, readBlogLink } = await import("@/lib/site-profile/blog-link");
    const blog = await readBlogLink({ siteId, domain });
    if (blog?.since == null) return undefined;
    const { data, error } = await untyped().from<{ id: string }>("scans").select("id").eq("site_id", siteId).gte("digest_sent_at", blog.since.toISOString()).limit(1);
    if (error !== null || data === null || data.length > 0) return undefined;
    return { host: blog.host, href: appHref(`/app/issues?fix=${BLOG_LINK}`), at: blog.since };
  } catch {
    return undefined;
  }
}

/** A measured week, whole or in part: what we did last week, Overview's tiles at send time, and this week's pages. */
async function measuredWeek(a: {
  siteId: string;
  domain: string;
  weekStart: string;
  scanId: string;
  zone: string;
  now: Date;
}): Promise<{ did: WeeklyDid; results?: WeeklyResults; next: Measured<readonly WeeklyNext[]>; supply?: Awaited<ReturnType<typeof weekSupply>> }> {
  const { siteId, weekStart, zone, now } = a;
  // Overview's own reads over the same rows, read at the send; a failed read draws no results, never zeros.
  const week = weekStartFor({ at: now, zone });
  const [rows, published, pages, setAside, market, next, firsts, facts, rival] = await Promise.all([
    readTileRows({ siteId, domain: a.domain, week }).catch(() => null),
    readPublishedPages(siteId, now).catch(() => null),
    pagesLiveLastWeek(siteId, weekStart, zone).catch(() => []),
    setAsideLastWeek(siteId, weekStart).catch(() => undefined),
    marketChangesSince(siteId, weekStart),
    theWeek(siteId, weekStart, now),
    firstsIn({ siteId, from: plusDays(weekStart, -7), to: weekStart }).catch(() => null),
    factsOf(siteId, a.scanId).catch((): WeeklyFact[] => []),
    rivalOf(siteId, a.scanId),
  ]);
  const pass = rows?.passes.find((each) => each.weekStart === weekStart);
  const asked = pass === undefined ? null : askedOf(pass);
  const did: WeeklyDid = {
    at: now,
    pages,
    ...(setAside === undefined ? {} : { setAside }),
    market,
    ...(asked === null || asked.searches === 0 ? {} : { checked: asked }),
    ...(facts.length === 0 ? {} : { facts }),
    ...rival,
  };
  const firstDay = next.kind === "unmeasured" ? undefined : next.value[0]?.day;
  // Only an empty week reads its supply, by the same read This week's supply line makes; unread, it states no line.
  const empty = next.kind === "measured" && next.value.length === 0;
  const supply = empty ? await weekSupply(siteId).catch(() => null) : undefined;
  if (empty && (supply == null || supply.kind === "arrival_shortfall")) console.warn(JSON.stringify({ event: "weekly_empty_week_unexplained", siteId, supply: supply?.kind ?? null }));
  if (rows === null || published === null) return { did, next, supply };
  // Visits as the tile reads them: no hosted page is WordPress, and an unread hosted read is its unread line, never 0.
  const firstLive = published.length === 0 ? null : new Date(Math.min(...published.map((page) => page.publishedAt.getTime())));
  const visits = rows.hosted ? await readVisits({ siteId, now, firstLive }).catch(() => null) : "wordpress";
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
    results: { tiles: results.model.tiles, at: now, due: plusDays(weekStart, 7), goLive: firstDay ?? null, firstPage, firstVisit: firsts?.visit === true, firstClick },
  };
}

/** This week's pass: the Google searches it read and the AI questions it asked; `null` with no questions stored. */
function askedOf(pass: TilePass): { searches: number; questions: number } | null {
  const asked = pass.prompts?.asked;
  if (!Array.isArray(asked)) return null;
  const questions = pass.report.questions;
  return { searches: questions.kind === "unmeasured" ? 0 : questions.value.length, questions: asked.length };
}

/** The pages that went live in the site-local week before `weekStart` and are still up, newest last, each by its search. */
async function pagesLiveLastWeek(siteId: string, weekStart: string, zone: string): Promise<readonly WeeklyDidPage[]> {
  type Row = {
    live_url: string | null;
    destination: string;
    published_at: string;
    unpublished_at: string | null;
    drafts: { title: string | null; meta: unknown; sites?: { language: string | null } | null; opportunities: { target_query: string | null; family: string | null } | null } | null;
  };
  const lastWeek = plusDays(weekStart, -7);
  const { data, error } = await untyped()
    .from<Row>("publications")
    .select("live_url, destination, published_at, unpublished_at, drafts(title, meta, sites(language), opportunities(target_query, family))")
    .eq("site_id", siteId)
    .gte("published_at", `${plusDays(lastWeek, -1)}T00:00:00Z`);
  if (error !== null) return [];
  return (data ?? [])
    // A fact's change was told the Monday it was found, so it is no page of last week's.
    .filter((row) => row.live_url !== null && row.unpublished_at === null && (row.drafts?.meta as { correction?: unknown } | null)?.correction == null && weekStartFor({ at: new Date(row.published_at), zone }) === lastWeek)
    .sort((x, y) => x.published_at.localeCompare(y.published_at))
    .map((row) => {
      const opportunity = row.drafts?.opportunities ?? null;
      return {
        search: pageTitle(row.drafts?.title?.trim() || nameOf(opportunity?.target_query, row.live_url!), row.drafts?.sites?.language),
        liveUrl: row.destination === "hosted" ? fromMail(row.live_url!) : row.live_url!,
        update: opportunity?.family === "improve" || opportunity?.family === "fix" || becameUpdate(row.drafts?.meta),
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
async function factsOf(siteId: string, scanId: string): Promise<WeeklyFact[]> {
  const { clip, weekNotices } = await import("@/lib/fact-changes/stop");
  const [notices, on, locale] = await Promise.all([weekNotices(siteId, scanId), isPublishingOn(siteId).catch(() => true), readStoredLocale(siteId).catch(() => null)]);
  const clock = (at: Date, zone: string) => formatMailClock(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at));
  return notices.map((fact): WeeklyFact => {
    const example = fact.changed.find((page) => page.before !== "");
    return {
      said: fact.said,
      ...(example === undefined ? {} : { example: exampleVars(example, clip) }),
      n: fact.n,
      ...(fact.at === null ? {} : { when: { day: formatMailDayMonth(localDay(fact.at, fact.zone)), time: clock(fact.at, fact.zone) } }),
      paused: !on,
      done: fact.done,
      ...(fact.stopPath === null ? {} : { stopHref: appHref(fact.stopPath) }),
      left: fact.left.slice(0, 3).map((page) => ({ search: pageTitle(page.title?.trim() || nameOf(null, page.url), locale?.language), href: appHref(`/app/draft/${encodeURIComponent(page.live)}`) })),
      k: fact.left.length,
    };
  });
}

/** Pages the daily re-check set aside in the seven days before `weekStart`, so each is told on exactly one Monday, and
 *  what filled those days by their stored rows: a day without a page, or rows unread, claims no replacement. */
async function setAsideLastWeek(siteId: string, weekStart: string): Promise<WeeklyDid["setAside"]> {
  const to = Date.parse(`${weekStart}T00:00:00Z`);
  const { data, error } = await untyped().from<{ transitions: unknown }>("drafts").select("transitions").eq("site_id", siteId).eq("state", "skipped");
  if (error !== null) return undefined;
  const n = (data ?? []).filter((row) => {
    const at = Date.parse(String((Array.isArray(row.transitions) ? (row.transitions as { at?: unknown }[]) : []).at(-1)?.at));
    return setAsideOf({ state: "skipped", transitions: row.transitions }) && at >= to - 7 * 86_400_000 && at < to;
  }).length;
  if (n === 0) return undefined;
  return { n, arm: await filledBy(siteId, weekDates(new Date(to - 7 * 86_400_000).toISOString().slice(0, 10))) };
}

/** No set-aside page is paired with the date it gave up, so the claim is the week's: replaced only where new pages filled every day. */
async function filledBy(siteId: string, days: readonly string[]): Promise<NonNullable<WeeklyDid["setAside"]>["arm"]> {
  const [first, last] = [days[0]!, days.at(-1)!];
  const [outcomes, drafts] = await Promise.all([
    untyped().from<{ publish_date: string; outcome: string | null }>("draft_days").select("publish_date, outcome").eq("site_id", siteId).gte("publish_date", first).lte("publish_date", last),
    untyped().from<{ meta: unknown }>("drafts").select("meta").eq("site_id", siteId).gte("scheduled_for", first).lte("scheduled_for", last),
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
  const { data, error } = await untyped()
    .from<WeekRow>("scans")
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
): Promise<{ email: string; userId: string; name: string | null; domain: string; createdAt: Date | null } | null> {
  const { data: sites, error: siteError } = await untyped()
    .from<{ id: string; user_id: string; domain: string; created_at: string | null }>("sites")
    .select("id, user_id, domain, created_at")
    .eq("id", siteId)
    .limit(1);
  if (siteError !== null) throw new Error(`sendWeeklyDigest(${siteId}): ${siteError.message}`);
  const site = sites?.[0];
  if (site === undefined) return null;

  const { data: users, error: userError } = await untyped()
    .from<{ email: string; name: string | null }>("users")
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
    createdAt: Number.isNaN(created) ? null : new Date(created),
  };
}

/** Sets the week's digest stamp to `to` while it holds `from`; how many rows changed. */
async function moveStamp(scanId: string, from: string | null, to: string | null): Promise<number> {
  const query = untyped().from<WeekRow>("scans").update({ digest_sent_at: to }).eq("id", scanId);
  const { data, error } = await (from === null ? query.is("digest_sent_at", null) : query.eq("digest_sent_at", from)).select("id");
  if (error !== null) throw new Error(`sendWeeklyDigest: the digest stamp: ${error.message}`);
  return (data ?? []).length;
}

/** SPEC §8's one needs-you item: one `needs_attention` page whose cause is critical (owner O7), since listing all would be a
 *  second calendar; `undefined` says nothing. Why is the page's own to say (`needs-you.ts`), on the screen that can fix it. */
async function oneNeedsYou(siteId: string, now: Date): Promise<WeeklyNeedsYou | undefined> {
  try {
    const { data, error } = await untyped()
      .from<{ id: string; title: string | null; transitions: unknown; meta: unknown; sites?: { language: string | null } | null }>("drafts")
      .select("id, title, transitions, meta, sites(language)")
      .eq("site_id", siteId)
      .eq("state", "needs_attention");
    if (error !== null) return undefined;
    const row = data?.find((each) => critical(needsYouOf({ state: "needs_attention", transitions: each.transitions, meta: each.meta }), now));
    if (row === undefined) return undefined;
    const title = pageTitle((row.title ?? "").trim(), row.sites?.language);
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

/** D28: the latest conclusion's change made this week (category, rivals added or dropped, reasons). Fails soft: no line, not no mail. */
async function marketChangesSince(
  siteId: string,
  weekStart: string
): Promise<{ line: "mail.weekly.market.changed" | "mail.weekly.rival.added" | "mail.weekly.rival.dropped"; vars: Record<string, string> }[]> {
  try {
    const { readSiteMarket } = await import("@/lib/market/infer/stored");
    const change = (await readSiteMarket(siteId))?.stored.lastChange ?? null;
    if (change === null || change.at.slice(0, 10) < weekStart) return [];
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
