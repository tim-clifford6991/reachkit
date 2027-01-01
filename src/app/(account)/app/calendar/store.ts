// SPEC §7 — the calendar's facts, read from rows the engine already wrote: this file measures nothing, buys nothing and
// creates nothing. The day list stops when the committed week does, so the calendar is never padded.
//
// Plan never ranks: `committedWeek` is the week the weekly pass committed, each row on the date it was committed for.
// The pane's rows come from the evidence stored at creation, so they still read correctly once Monday has moved every number.
import { unmeasured, type Measured } from "@/lib/measure/measured";
import { cache } from "react";
import {
  choiceOf,
  committedWeek,
  supplyDepth,
  supplyMeasured,
  type Choice,
} from "@/lib/opportunities";
import { fromStored, renderGenerated } from "@/lib/presentation/generated";
import { pageTitle, writtenTitle } from "@/lib/presentation/page-title";
import { siteLocale } from "@/lib/locale/site";
import type { Language } from "@/lib/locale/locales";
import { newsOf, whyLineOf } from "@/lib/opportunities/why";
import { pageTargetOf } from "../_shell/page-target";
import { dayKeyOf, daysOfMonth, planHorizonEnd, type DayKey, type MonthKey } from "./dates";
import { plannedByDay } from "@/lib/opportunities/days";
import { plannedStopPath } from "@/lib/opportunities/stop";
import { readOpportunity } from "@/lib/opportunities/row";
import { opportunityStore } from "@/lib/opportunities/store";
import { readPublishingFacts, type ScheduledPage } from "./drafts-read";
import { dbAdmin } from "@/lib/db";
import { urlKey } from "@/lib/generate/links/select";
import type { GoesLive } from "@/lib/publish/publishable/goes-live";
import type { BestRival, TargetFacts } from "./target";
import type { CalendarFacts, DayEnd, DraftOnDay } from "./month";
import type { Opportunity } from "@/lib/opportunities/types";
import { contentTypeOf, type ContentType } from "@/lib/opportunities/content-type";
import { inDemo, spare } from "../_session/demo";

/** The site one calendar belongs to. Which site that is, is `currentSession()`'s — `provider.ts`
 * names the gap. */
export interface CalendarSite {
  siteId: string;
  /** The customer's stated zone. Every date on this screen is site-local. */
  timeZone: string;
  /** When the account signed up, which Plan counts its weeks of service from. */
  createdAt?: Date;
}

// ── The "Why this page" rows, from the evidence stored at creation ───────

/** §7's `Best rival`: who holds the answer today, and where they stand. A Write target records
 * both; an Earn target records the rival a source named and no place for it, which is `unmeasured`
 * rather than a `#0`; an Improve target is the customer's own page, so nobody else holds it and
 * there is no rival at all. */
function bestRival(choice: Choice, at: Date): BestRival | null {
  const evidence = choice.evidence;
  if (evidence.family === "write" && evidence.rival !== null) {
    return { domain: evidence.rival.domain, position: evidence.rival.position };
  }
  if (evidence.family === "earn") {
    return { domain: evidence.rival.domain, position: unmeasured<number>("undeterminable", at) };
  }
  return null;
}

/** Whether a page is an update of one the site already has, rather than a new one (SPEC §7). The
 * opportunity's own family, read: an Improve or a Fix rewrites a page that exists; a Write or an
 * Earn adds one. Total over the four, so a fifth family is a decision here. */
function isUpdate(choice: Choice): boolean {
  const family = choice.evidence.family;
  return family === "improve" || family === "fix";
}

/** The type a page is written as: the week's stored one, else its row's own. */
function typeOf(choice: Choice, writeAs: Opportunity["writeAs"]): ContentType | null {
  return writeAs ?? contentTypeOf({ type: choice.type, targetQuery: choice.evidence.family === "fix" ? null : choice.evidence.query, evidence: choice.evidence, pageType: choice.pageType });
}

/** §4.6's `you`. An Improve target carries the customer's measured position; a Write target is one
 * the customer is absent from, and the evidence records the rival's position and not a position of
 * theirs — so `undeterminable`, which renders the dash and its own line, never a 0. */
function youStand(choice: Choice, at: Date): Measured<number> {
  const evidence = choice.evidence;
  if (evidence.family === "improve" && evidence.shortfall.kind === "position") {
    return evidence.shortfall.position;
  }
  return unmeasured<number>("undeterminable", at);
}

/** The date the evidence under this choice was measured on — the panel's one provenance line. The
 * stored value's own date, never today's. */
function measuredAtOf(choice: Choice, fallback: Date): Date {
  const evidence = choice.evidence;
  return evidence.family === "fix" ? fallback : evidence.volume.at;
}

function whyOf(choice: Choice, at: Date): TargetFacts {
  return {
    // A Fix has no target: an old row of that family draws its page and no search.
    ...(pageTargetOf(choice) ?? { search: "", volume: unmeasured<number>("undeterminable", at), engines: [] }),
    bestRival: bestRival(choice, at),
    youStand: youStand(choice, at),
  };
}

/** One date §9 has put a page on. The page's own state, its two dates and
 *  its address come from the row; everything about *why* this page is on
 *  this date is §7's, read through the same `choiceOf` a planned date
 *  uses — so a page keeps its account of itself from the moment supply
 *  chose it to the moment it goes live, and the panel does not change its
 *  story when the draft is written. */
function pageOn(a: {
  page: ScheduledPage;
  choice: Choice;
  goes: GoesLive | undefined;
  /** The site's language, which its titles are cased in. */
  language: Language;
  /** When work on the page's day began. */
  startedAt: Date | null;
  timeZone: string;
  writeAs: Opportunity["writeAs"];
  now: Date;
}): DraftOnDay {
  const at = measuredAtOf(a.choice, a.now);
  const search = a.choice.evidence.family === "fix" ? "" : a.choice.evidence.query;
  // Model-written, so it reaches the screen only with its label; a draft still being written keeps its search.
  const stored = a.page.state === "generating" || search === "" ? "" : writtenTitle({ title: a.page.title?.trim() ?? "", written: a.page.written, sites: { language: a.language } });
  const written = stored === "" ? null : renderGenerated(fromStored(stored), { written: true, edited: a.page.edited });
  return {
    draftId: a.page.draftId,
    title: written?.text ?? pageTitle(search, a.language),
    ...(written === null ? {} : { titleLabel: written.label }),
    state: a.page.state,
    scheduledFor: a.page.scheduledFor as DayKey,
    why: whyOf(a.choice, at),
    liveUrl: a.page.liveUrl,
    publishAt: a.goes?.at ?? null,
    first: a.page.first,
    freePage: a.page.freePage,
    held: a.goes?.held ?? null,
    // Why the page needs them, as §9's record derived it.
    needsYou: a.page.needsYou,
    update: isUpdate(a.choice),
    type: typeOf(a.choice, a.writeAs),
    whyLine: whyLineOf(a.choice.planReason),
    ...hotOf(a.choice),
    startedAt: a.startedAt,
    ...endOf(a.page.ended, a.timeZone, a.language),
  };
}

/** The page's end on the site's own day, naming the page in its place by its title, else its address. */
function endOf(end: ScheduledPage["ended"], timeZone: string, language: Language): { ended?: DayEnd } {
  if (end === null) return {};
  const on = dayKeyOf(end.at, timeZone);
  return { ended: "into" in end ? { kind: end.kind, on, into: { url: end.into.url, title: writtenTitle({ title: end.into.title?.trim() ?? "", written: end.into.written, sites: { language } }) || end.into.url } } : { kind: end.kind, on } };
}

/** One planned date. `draftId` is null and every §9 field is null: nothing
 *  has been written, scheduled or published for this date yet, and a date
 *  that says otherwise would offer controls with nothing to act on. */
function plannedOn(day: DayKey, row: Opportunity, language: Language, now: Date): DraftOnDay {
  const choice = choiceOf(row);
  const at = measuredAtOf(choice, now);
  const search = choice.evidence.family === "fix" ? "" : choice.evidence.query;
  // Model-written, so it reaches the card only through `renderGenerated`, with its label.
  const stored = row.title === null || search === "" ? "" : pageTitle(row.title.trim(), language);
  const proposed = stored === "" ? null : renderGenerated(fromStored(stored), { written: false });
  return {
    draftId: null,
    title: pageTitle(search, language),
    ...(proposed === null ? {} : { proposed: { title: proposed.text, label: proposed.label } }),
    state: "planned",
    scheduledFor: day,
    why: whyOf(choice, at),
    liveUrl: null,
    publishAt: null,
    // A planned date has no draft, so nothing is wanted of the founder for it.
    needsYou: null,
    update: isUpdate(choice),
    type: typeOf(choice, row.writeAs),
    whyLine: whyLineOf(choice.planReason),
    ...hotOf(choice),
  };
}

/** What a hot page, and a page one moved, carry to the card and the pane, as their reasons stored it; and the stored reason and evidence. */
function hotOf({ planReason: reason, evidence }: Choice): Pick<DraftOnDay, "hotLine" | "moved" | "movedOut" | "plan"> {
  return { plan: { reason: reason ?? null, evidence }, ...(reason?.hot === undefined ? {} : { hotLine: newsOf(reason)?.label ?? null }), ...(reason?.moved === undefined ? {} : { moved: reason.moved }), ...(reason?.movedOut === undefined ? {} : { movedOut: reason.movedOut }) };
}

// ── The month ───────────────────────────────────────────────────────────

/**
 * The dates this month that supply may fill, in order.
 *
 * At most one page a day, and only where one is ready (`calendar.head`) — so every site-local date
 * from today forward, weekends included, is a date supply *may* fill. Dates already past are not
 * filled: supply that was never used on them was never scheduled for them, and a calendar that
 * back-filled yesterday would be claiming work nobody did.
 *
 * And no later than the plan horizon, six days after today.
 */
export function fillableDates(a: { month: MonthKey; today: DayKey; last?: DayKey }): readonly DayKey[] {
  const last = a.last !== undefined && a.last > planHorizonEnd(a.today) ? a.last : planHorizonEnd(a.today);
  return daysOfMonth(a.month).filter((day) => day >= a.today && day <= last);
}

/** What puts a page on a date, read once per request: the committed week and the language its titles are cased in. */
const pageFacts = cache((siteId: string) => Promise.all([committedWeek(siteId), siteLocale(siteId)]));

/** The week never waits on the ranking: no ready row left is the one zero it can prove cheaply, and anything else states
 *  no supply. Read once per request. */
const provenZero = cache((siteId: string) => opportunityStore().countUnused(siteId).then((n) => (n === 0 ? 0 : null), spare(null)));

/** Supply depth for the supply statement, read once per request: it ranks every open row, so the week does not ask. */
export const siteDepth = cache((siteId: string) => supplyDepth(siteId, !inDemo()));

/**
 * Everything the calendar reads, for one real site and one month.
 *
 * `unusedSupply` is the zero the exhausted arm turns on: `0` only where no ready row is left, and
 * `null` otherwise — never a 0 the read did not prove, which would tell a customer their market is
 * empty on a day the database merely broke.
 */
/** A written page as its row keeps it, with the packs of the earlier versions an update replaced. */
export interface StoredBody {
  bodyMd: string;
  meta: unknown;
  groundedFact: unknown;
  writtenAt: string;
  earlier: { meta: unknown; at: string }[];
}

/** The stored body of each of these drafts of the site that has one. An update's earlier versions are the drafts
 *  published at the address its row targets. */
export async function bodiesOf(siteId: string, draftIds: readonly string[]): Promise<ReadonlyMap<string, StoredBody>> {
  const { data, error } = await dbAdmin()
    .from("drafts")
    .select("id, body_md, meta, grounded_fact, created_at, opportunities(target_ref)")
    .eq("site_id", siteId)
    .in("id", [...draftIds]);
  if (error !== null || data === null) throw new Error(`bodiesOf(${siteId}): could not read the week's bodies`);
  const rows = data.filter((row) => row.body_md !== null && row.body_md.trim() !== "");
  const targets = new Set(rows.flatMap((row) => urlKey(row.opportunities?.target_ref ?? "") ?? []));
  // The earlier versions are extra: unreadable, a kept link is a plain link. `meta` holds a whole source pack, so it is
  // read for the pages at these addresses alone.
  const published =
    targets.size === 0
      ? []
      : ((
          await dbAdmin()
            .from("publications")
            .select("draft_id, live_url, published_at")
            .eq("site_id", siteId)
            .not("published_at", "is", null)
            .order("published_at", { ascending: false })
        ).data ?? []);
  const versions = published.filter((v) => targets.has(urlKey(v.live_url ?? "") ?? ""));
  const metas = versions.length === 0 ? [] : ((await dbAdmin().from("drafts").select("id, meta").eq("site_id", siteId).in("id", versions.map((v) => v.draft_id))).data ?? []);
  const metaOf = new Map(metas.map((draft) => [draft.id, draft.meta]));
  return new Map(
    rows.map((row) => {
      const target = urlKey(row.opportunities?.target_ref ?? "");
      const earlier = versions.flatMap((v) =>
        target === null || !metaOf.has(v.draft_id) || v.draft_id === row.id || v.published_at === null || urlKey(v.live_url ?? "") !== target ? [] : [{ meta: metaOf.get(v.draft_id), at: v.published_at }]
      );
      return [row.id, { bodyMd: row.body_md!, meta: row.meta, groundedFact: row.grounded_fact, writtenAt: row.created_at, earlier }] as const;
    })
  );
}

export async function readCalendarFacts(a: {
  site: CalendarSite;
  month: MonthKey;
  now: Date;
  /** The last date the commit reaches, past the six days after today. */
  planEnd?: DayKey;
}): Promise<CalendarFacts> {
  const today = dayKeyOf(a.now, a.site.timeZone);
  // §9's facts are this month's; the rest are the site's.
  const [[week, locale], depth, publishing] = await Promise.all([
    pageFacts(a.site.siteId),
    provenZero(a.site.siteId),
    readPublishingFacts({ siteId: a.site.siteId, month: a.month, today }),
  ]);

  const pages = [...publishing.pagesByDay.values()];
  const opportunityRows = pages.length === 0 ? [] : await opportunityStore().byIds(pages.map((page) => page.opportunityId));

  // A zero depth is either a market used up or one never measured, and the empty day says which.
  // Read only where the depth is a proven zero — no other day can reach either supply arm — and a
  // read that throws states neither.
  const measured = depth === 0 ? await supplyMeasured(a.site.siteId).catch(spare(null)) : null;

  // Each committed row on the date it was committed for; a date no commit covers stays empty and
  // says why.
  const dates = fillableDates({ month: a.month, today, ...(a.planEnd === undefined ? {} : { last: a.planEnd }) });

  const drafts: DraftOnDay[] = [];

  // 1 — the pages §9 has actually put on dates. They come first and they
  //     win: a date that carries a draft is not a date supply may plan on,
  //     and drawing both would be the two-pages-on-one-date defect
  //     `month.ts` raises.
  const rowsById = new Map(opportunityRows.map((row) => [row.id, row]));
  for (const page of pages) {
    const row = rowsById.get(page.opportunityId);
    const choice = row === undefined ? null : choiceOf(readOpportunity(row));
    if (choice == null) continue;
    drafts.push(
      pageOn({
        page,
        choice,
        goes: publishing.goes.get(page.draftId),
        language: locale.language,
        timeZone: a.site.timeZone,
        startedAt: publishing.startedAt.get(page.scheduledFor as DayKey) ?? null,
        writeAs: week.days.find((day) => day.opportunity.id === page.opportunityId)?.opportunity.writeAs,
        now: a.now,
      })
    );
  }

  // 2 — the dates left, each with the row committed for it. A date §9 has already spoken for keeps its page.
  //
  //     Nothing is planned at all where §9's facts could not be read: a month drawn as planned
  //     dates over pages that may be in review or already live is worse than a month that says
  //     something of ours failed, which is what every date then resolves to (`drafts-read.ts`'s own
  //     note).
  const rows = new Map(week.days.map((day) => [day.opportunity.id, day.opportunity]));
  for (const [day, opportunityId] of plannedByDay(week.days, publishing.pagesByDay, publishing.readable ? dates : [])) {
    const row = rows.get(opportunityId);
    if (row !== undefined) drafts.push({ ...plannedOn(day, row, locale.language, a.now), startedAt: publishing.startedAt.get(day) ?? null, stopHref: plannedStopPath({ siteId: a.site.siteId, opportunityId, day }) });
  }

  return {
    timeZone: a.site.timeZone,
    now: a.now,
    drafts,
    // The search each spare targets, as a planned date's title is.
    spares: week.spares.flatMap((spare) => (spare.targetQuery === null ? [] : [spare.targetQuery])),
    heldDays: publishing.heldDays,
    ...(publishing.endings === undefined ? {} : { endings: publishing.endings }),
    customerChangeHoldsPages: publishing.held,
    // A month whose §9 facts are unreadable states no supply either: the exhausted arm is a proven
    // claim and a depth read beside pages nobody could see is not one.
    unread: !publishing.readable,
    behind: publishing.behind,
    unusedSupply: publishing.readable ? depth : null,
    supplyMeasured: publishing.readable ? measured : null,
  };
}
