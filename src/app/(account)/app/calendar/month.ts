// BUILD §4.6 — "one event per day, every day filled while supply lasts,
// weekends included", and the stage filter cards' counts.
//
// The month read: the site-local days of one month, each resolved into
// **exactly one** of a page or an empty account, plus the counts All and
// each of the five stages hold. Grid and counts come out of one call, so
// the filter can never disagree with the grid it filters (REQ-043 c6).
//
// `assembleMonth` is pure — facts in, model out. Reading the facts is
// `provider.ts`'s, and today that is a fixture (this issue builds the
// calendar on fixture data behind the typed provider; §7's opportunities
// (#40) and §9's publishing (#45) supply the real ones later). Keeping the
// assembly pure is what lets every REQ-043 criterion be decided by a test
// with no database at all.
//
// **This module writes nothing.** There is no code path here that creates a
// draft, and there must not be: §4.6's supply rule and DECISIONS 2026-08-28
// ("Supply is the cap: never invent an opportunity to fill a day; the
// calendar is never padded") are kept by a read that cannot pad.
import type { SiteCheck } from "@/lib/site-issues/types";
import type { ContentType } from "@/lib/opportunities/content-type";
import type { Evidence, PlanReason } from "@/lib/opportunities/types";
import type { TargetFacts } from "./target";
import type { DestinationKind, UnpublishOutcome, VerifyDisposition } from "@/lib/publish/types";
import type { NeedsYouCause } from "@/lib/publish/record/needs-you";
import type { DayEnding } from "@/lib/publish/daily/day-reason";
import { accountFor, isLawCause, isSupplyCause, type EmptyAccount, type EmptyFacts, type HeldBySetting } from "./empty";
import type { PageStanding } from "./day-number";
import type { WorkStop } from "@/lib/presentation/stopped";
import { stageOf, type DayState, type State, type Stage, type StageFilter } from "./stages";
import { addDays, dayKeyOf, gridDays, monthOf, planHorizonEnd, type DayKey, type MonthKey } from "./dates";

/** REQ-043 criterion 8's evidence, and §7's day-panel rows.
 *
 *  **One name and one shape since issue 930**: `TargetFacts` is the single
 *  projection the day panel and the draft screen both read, and
 *  This Week's model (`week-screen.ts`) is the single reader of it. What used to be this screen's
 *  own interface — `PageTarget` plus two members nobody else had — is that
 *  type, so there is nothing left here to drift.
 *
 *  Kept as an alias rather than deleted: `WhyThisPage` is the name §4.6
 *  gives these rows and the name the store, the fixture and four suites
 *  call them by. */
export type WhyThisPage = TargetFacts;

/** One draft, on the site-local date it is scheduled for. */
export interface DraftOnDay {
  /** `null` for a page that is planned and not yet written: §7's supply
   *  puts an opportunity on a date, and §8's generation turns it into a
   *  draft on the morning it is due — so a planned date has a page and no
   *  draft id, which is a shape rather than a placeholder. Every control
   *  that names a draft (`Read the full page`, and the publishing
   *  commands, which write against a draft's own row) is offered only
   *  where there is one; `actions.ts` is where that is held, once. */
  draftId: string | null;
  title: string;
  /** `renderGenerated`'s label where `title` is the draft's own written title; absent where it is the search. */
  titleLabel?: string;
  /** A planned page's stored proposed title, with its label, as `renderGenerated` gave them. */
  proposed?: { title: string; label: string };
  /** The type the page is written as, the stored `plan_write_as` before the row's own. */
  type?: ContentType | null;
  state: State;
  scheduledFor: DayKey;
  why: WhyThisPage;
  /** REQ-043 c10: the one date the panel's provenance line states. Not
   *  repeated beside each value. */
  measuredAt: Date;
  /** Where the page went, for a page ReachKit has delivered. `null`
   *  otherwise — never an empty string, which would read as an address. */
  liveUrl: string | null;
  /** BUILD §9's veto window, for a page in review. */
  vetoDeadline: Date | null;
  /** When a scheduled page goes out. */
  publishAt: Date | null;
  /**
   * Has this page's draft ever been in review?
   *
   * The fact §9's `never_entered_review` guard reads, carried here because
   * the restart control the panel offers at `needs_attention` is open on
   * exactly the pages that guard would let through — and the state alone
   * does not say. A page that failed generation twice (§8 rule 4) never
   * reached review and may be written again; one the customer has already
   * read and that came back is not, and §9 does not open the edge on it.
   *
   * A **fact**, not the decision: `actions.ts` is the one place that turns
   * it into a control, exactly as it is the one place that turns the
   * `→ skipped` edge into Move and Skip (issue #143).
   */
  enteredReview: boolean;
  /** What became of this page, as the record already decided it (issue
   *  #217). The panel states it in one line and derives nothing: the
   *  verification is `dispositionOf`'s and the outcome is the column's, both
   *  read once in `scheduledPagesFor`.
   *
   *  A planned date carries the `never` disposition and no outcome, which
   *  is true of it: nothing has been delivered, so no check will run. */
  verification: VerifyDisposition;
  unpublishOutcome: UnpublishOutcome | null;
  /** Why this page needs the customer, from its own record (issue 880), or
   *  `null` where it does not. The panel states it and `actions.ts` reads
   *  it to decide which control the page earns — never its stage, which
   *  says only that something is wanted of them. */
  needsYou: NeedsYouCause | null;
  /**
   * Where the site stands for this page's search, as §9's weekly judgement
   * recorded it (issue 930). `null` for a page that is not live, and for a
   * live page this week's pass measured no place for — which is not a zero
   * and not an outage: the page went out and the next weekly pass is when
   * it is first placed.
   *
   * **Read, never derived.** `Movement` is written by `judgeWeek` and read
   * back by `readWeek`; nothing on this screen re-measures a place or
   * re-computes a change, so a decline cannot be rounded away on the render
   * path (REQ-063 c3).
   */
  standing: PageStanding | null;
  /**
   * Whether this page is an update of a page the site already has, rather
   * than a new one (SPEC §7, 2026-09-20 — "a mark for an update").
   *
   * The opportunity's own family, read: Improve and Fix rewrite a page that
   * exists, Write and Earn add one. A fact about the row, so the card draws
   * a mark and decides nothing.
   */
  update: boolean;
  /** The live address an Improve row rewrites, as the row stored it; absent on a new page. */
  replaces?: string;
  /** The one line saying why the week holds this page, from the reason its
   *  commit stored; `null` where none is stored. */
  whyLine: string | null;
  /** A page placed for a dated event: its short reason; a page one moved: its first day and that page's search; the pages it moved out of the week. */
  hotLine?: string | null;
  moved?: { from: string; search: string };
  movedOut?: readonly { search: string; day: string }[];
  /** The reason the week stored for the page and the evidence it was chosen on, which its pane draws. */
  plan?: { reason: PlanReason | null; evidence: Evidence };
  /** When work on the day began: the day job's stamp, else the draft's insert. */
  startedAt?: Date | null;
  /** How the page left its day, where it did. */
  ended?: DayEnd;
  /** A planned page's `/veto` path, signed on the server for the signed-in site: the stop the Monday mail links. */
  stopHref?: string;
}

/** `publish/record`'s end, on the site-local day it happened; `into` is the page live in its place. */
export type DayEnd = { on: DayKey } & ({ kind: "stopped" | "withdrawn" } | { kind: "merged" | "moved" | "restored" | "version"; into: { title: string; url: string } });

export interface PageOnDay extends DraftOnDay {
  /** Never optional and never derived twice — `STAGE_OF` is the one table
   *  (REQ-043 c2: "no page renders without a stage"). */
  stage: Stage;
}

/** Where a date stands against the plan (issue 857). `past` shows what
 *  happened on it and nothing else; `plan` is today through the day before
 *  the next weekly pass; `after` is decided by a pass that has not run, so
 *  it carries no page that is only planned and no per-day line. */
export type DayWhen = "past" | "plan" | "after";

export interface DayCell {
  day: DayKey;
  when: DayWhen;
  /** Whether the grid cell states its account's line. A supply cause never
   *  does (the calendar states supply once, at its top), and a law cause or
   *  an unexplained day is stated on the first such day in the plan only —
   *  never repeated per cell (issue 857). The day panel still gives a
   *  selected day's account. */
  statesLine: boolean;
  /** The one quiet marker at the horizon: the first date of this month
   *  after it that holds no page (issue 857). */
  horizonMarker: boolean;
  /** `false` for a cell that exists only to hold a column position in the
   *  first or last week. Such a cell carries neither a page nor an account,
   *  because it is not a date this calendar has anything to say about. */
  inMonth: boolean;
  today: boolean;
  /** At most one of `page` / `empty` is non-null. Both are `null` on an
   *  out-of-month cell, on a past date nothing happened on, and on a date
   *  after the horizon that holds no written page (issue 857). */
  page: PageOnDay | null;
  empty: EmptyAccount | null;
  /** How the day's page left it, where nothing is live in its place. */
  ended?: DayEnd;
  /** A past day with no page: how its due hour ended, as the day states it. */
  ending?: DayEnding;
}

export interface MonthModel {
  month: MonthKey;
  timeZone: string;
  /** REQ-092 c3: the fact that ReachKit stopped its own work, or `null`.
   *  Carried on the model rather than read by a view, because both of the
   *  screen's law statements — the day panel's publish line and a stopped
   *  day's account — turn on it and must turn on the same one. */
  stopped: WorkStop | null;
  /** What the site publishes to, and whether it is working (issue 880).
   *  Carried on the model because the controls a page earns turn on it. */
  destination: { kind: DestinationKind; healthy: boolean } | null;
  /** The customer's saved change holding every page back, or `null`: no go-live time is promised under it. */
  held: HeldBySetting | null;
  /** The site-local today — the day the panel opens on (REQ-043 c7). */
  today: DayKey;
  /** The last date the plan reaches: the day before the next weekly pass
   *  (issue 857). */
  horizonEnd: DayKey;
  cells: readonly DayCell[];
  /** REQ-043 c6, from the same result as the grid. */
  counts: Readonly<Record<StageFilter, number>>;
  spares: readonly string[];
}

/** Everything the calendar reads, before it is a model. One shape, so the
 *  fixture and a future query answer the same question. */
export interface CalendarFacts {
  timeZone: string;
  /** §11's stop for this account, read once (`_shell/stop.ts`). */
  stop: WorkStop | null;
  /** The instant "today" is resolved from, in the site's zone. A parameter,
   *  never `Date.now()` read inside the assembly: a model that reads a
   *  clock cannot be tested for the UTC+13 case REQ-043's `rests-on` row
   *  names. */
  now: Date;
  drafts: readonly DraftOnDay[];
  /** The committed week's spares: the search each targets, in place order. */
  spares: readonly string[];
  /** REQ-047 c5's outstanding instructions, by the date each stands
   *  against: the site check whose fix only the customer can make. */
  instructions: Readonly<Record<DayKey, SiteCheck>>;
  /** The dates on which ReachKit stopped its own work (REQ-092 c1). */
  stoppedDays: readonly DayKey[];
  /**
   * REQ-092 c5: the dates whose planned page did not go live on them
   * because it was held, and which no stronger cause accounts for.
   *
   * A date, not a draft: the page is still there — it kept its state and
   * its place in `resumeOrder` (`src/lib/publish/switch`) — and it goes out
   * on a later date, so it is not on this one to be read off. What the
   * calendar has left of it is the date it vacated, and that date must not
   * inherit "there was nothing worth publishing" (REQ-043 c3).
   */
  heldDays: readonly DayKey[];
  /** How each date a due hour left with no page ended (SPEC §7); absent where unread, so no past day claims one. */
  endings?: ReadonlyMap<DayKey, DayEnding>;
  customerChangeHoldsPages: HeldBySetting | null;
  /** REQ-071 c11: the market answer being replaced and the date pages
   *  resume, or `null`. `generationHold()`'s own `held: true` arm — the
   *  engine has already chosen one reason where two answers changed, so
   *  this screen never picks between them (issue #204). */
  changeHoldsGeneration: { because: "domain" | "category"; resumesOn: Date } | null;
  /** What the site publishes to, and whether it is working (issue 880). */
  destination: { kind: DestinationKind; healthy: boolean } | null;
  /** `0` where no ready row is left, **read** — else `null`, which states
   *  no supply. ADR-061 point 1 turns on this distinction. */
  unusedSupply: number | null;
  /** `supplyMeasured()`, read where supply is zero — or `null` (#765). */
  supplyMeasured: boolean | null;
}

/** Thrown rather than rendered: two pages on one date is a data defect and
 *  REQ-043 criterion 1 says there is no such day ("no date carries more
 *  than one page"). Picking one silently would put the calendar in a state
 *  the requirement says cannot exist and hide the reason it did. */
export class TwoPagesOnOneDateError extends Error {
  constructor(public readonly day: DayKey) {
    super(`Two drafts are scheduled for ${day}; REQ-043 c1 allows one page per date.`);
    this.name = "TwoPagesOnOneDateError";
  }
}

/** A past date's account is what happened on it (issue 857): an
 *  instruction, a stop, a page stopped or held. What the site is doing now —
 *  its settings, a market change, its supply — is not history, and a past
 *  date nothing is recorded against says nothing. */
function pastAccount(facts: EmptyFacts): EmptyAccount | null {
  const account = accountFor({
    ...facts,
    customerChangeHoldsPages: null,
    changeHoldsGeneration: null,
    unusedSupply: null,
    supplyMeasured: null,
  });
  return account.cause === "unattributed" ? null : account;
}

/** A past day's recorded ending; with none recorded and no page, a paused site was never ticked and any other owed day was missed. */
function endingOf(day: DayKey, facts: CalendarFacts, pageless: boolean): DayEnding | undefined {
  const held = facts.customerChangeHoldsPages, kept = facts.endings?.get(day);
  if (facts.endings === undefined || kept !== undefined || !pageless) return kept;
  return held === "publishing_off" ? "paused" : held === null ? "fault" : undefined;
}

function emptyFactsFor(day: DayKey, facts: CalendarFacts, draft: DraftOnDay | undefined): EmptyFacts {
  const cannotGoLive: State | null = draft?.state ?? null;
  const instruction = facts.instructions[day];
  return {
    instruction: instruction === undefined ? null : { check: instruction },
    reachkitStopped: facts.stoppedDays.includes(day),
    // Only the two states `STAGE_OF` sends to `null` reach here, and the
    // narrowing is by that table rather than by a second list of state
    // names this file would have to keep in step.
    pageCannotGoLive: cannotGoLive === "skipped" || cannotGoLive === "unpublished" ? cannotGoLive : null,
    customerChangeHoldsPages: facts.customerChangeHoldsPages,
    // Site-wide and not per-date: a market answer under replacement holds
    // every date until the pass adopts it.
    changeHoldsGeneration: facts.changeHoldsGeneration,
    pageHeld: facts.heldDays.includes(day),
    unusedSupply: facts.unusedSupply,
    supplyMeasured: facts.supplyMeasured,
  };
}

/** `planEnd` is the last date the plan reaches, where the commit runs past the six days after today. */
export function assembleMonth(facts: CalendarFacts, month: MonthKey, planEnd?: DayKey): MonthModel {
  const today = dayKeyOf(facts.now, facts.timeZone);

  const byDay = new Map<DayKey, DraftOnDay>();
  for (const draft of facts.drafts) {
    if (monthOf(draft.scheduledFor) !== month) continue;
    if (byDay.has(draft.scheduledFor)) throw new TwoPagesOnOneDateError(draft.scheduledFor);
    byDay.set(draft.scheduledFor, draft);
  }

  const horizonEnd = planEnd !== undefined && planEnd > planHorizonEnd(today) ? planEnd : planHorizonEnd(today);

  const cells: DayCell[] = gridDays(month).map((day) => {
    const inMonth = monthOf(day) === month;
    const when: DayWhen = day < today ? "past" : day <= horizonEnd ? "plan" : "after";
    const base = { day, inMonth, when, today: day === today, statesLine: false, horizonMarker: false };
    if (!inMonth) return { ...base, page: null, empty: null };

    const found = byDay.get(day);
    // A page that is only planned past the horizon is not drawn: the pass
    // that decides that date has not run. A written draft is a fact and is.
    // A past date that was only ever planned was never written: it is no page, and its account says so.
    const draft =
      found !== undefined && ((when === "after" && found.draftId === null) || (when === "past" && found.state === "planned" && found.startedAt == null))
        ? undefined
        : found;
    // A page moved, merged or rolled back is live: its address leads to the page in its place.
    const stage = draft === undefined ? null : draft.ended !== undefined && "into" in draft.ended ? "live" : stageOf(draft, facts.now);
    if (draft !== undefined && stage !== null) {
      return { ...base, page: { ...draft, stage }, empty: null };
    }
    const dayFacts = emptyFactsFor(day, facts, draft);
    const empty = when === "past" ? pastAccount(dayFacts) : when === "plan" ? accountFor(dayFacts) : null;
    const ending = when === "past" ? endingOf(day, facts, draft === undefined) : undefined;
    return { ...base, page: null, empty, ...(draft?.ended === undefined ? {} : { ended: draft.ended }), ...(ending === undefined ? {} : { ending }) };
  });

  // Each site-wide statement once (issue 857): supply at the calendar's top
  // and in no cell; a law cause, or a day nobody can explain, on the first
  // such day in the plan.
  let lawStated = false;
  for (const cell of cells) {
    if (cell.empty === null) continue;
    if (isSupplyCause(cell.empty.cause)) continue;
    if (cell.when === "plan" && (isLawCause(cell.empty.cause) || cell.empty.cause === "unattributed")) {
      if (lawStated) continue;
      lawStated = true;
    }
    cell.statesLine = true;
  }
  const marker = cells.find((cell) => cell.inMonth && cell.when === "after" && cell.page === null);
  if (marker !== undefined) marker.horizonMarker = true;

  return {
    month,
    timeZone: facts.timeZone,
    stopped: facts.stop,
    destination: facts.destination,
    held: facts.customerChangeHoldsPages,
    today,
    horizonEnd,
    cells,
    counts: countsOf(cells),
    spares: facts.spares,
  };
}

/** Counted off the very cells the grid renders, so REQ-043 c6's "every
 *  stage shows how many items it holds" is a projection of the grid and not
 *  a second query that can disagree with it. */
function countsOf(cells: readonly DayCell[]): Record<StageFilter, number> {
  const counts: Record<StageFilter, number> = {
    all: 0,
    live: 0,
    your_review: 0,
    scheduled: 0,
    planned: 0,
    needs_you: 0,
  };
  for (const cell of cells) {
    if (cell.page === null) continue;
    counts.all += 1;
    counts[cell.page.stage] += 1;
  }
  return counts;
}

/** Plan (SPEC §7, E5): the site's week that holds today, the counts the stage filter shows beside them, and the week's
 *  spares. */
export interface WeekModel extends Pick<MonthModel, "timeZone" | "stopped" | "destination" | "held" | "today" | "spares"> {
  cells: readonly DayCell[];
  /** After the week's Sunday: each day holding a page, and the next Monday, whose weekly check plans the days ahead. */
  after: readonly DayCell[];
  /** The days drawn: the site's week from setup on, ending at its last day with something to say. */
  days: readonly DayKey[];
  /** The first day of the site's own week (`weekStartFor`), which a first week drawn from setup does not start on. */
  weekStart: DayKey;
  counts: Readonly<Record<StageFilter, number>>;
}

/** A day to come that holds no page and no stored account, which the screen does not draw at the week's end. */
const bare = (cell: DayCell, today: DayKey): boolean =>
  cell.day > today && cell.page === null && (cell.empty === null || cell.empty.cause === "unattributed");

/**
 * This week's days, taken from the months that hold them: the site's own week that holds today (SPEC §7, owner
 * 2026-11-21), from the day the account was set up where that falls inside it.
 *
 * A week can lie across two months, and a month's model speaks only for its own dates, so the caller hands in the
 * model of every month the week touches. A day here is the very cell its month drew. A law cause is stated once per
 * plan, and each month states its own first, so across a month's end the second is dropped here.
 */
export function weekOf(months: readonly MonthModel[], a: { today: DayKey; weekStart: DayKey; setupDay: DayKey | null }): WeekModel {
  const { today, weekStart } = a;
  const from = [weekStart, a.setupDay ?? weekStart].sort().at(-1)!;
  const start = from > today ? today : from;
  let lawStated = false;
  const cells: DayCell[] = [];
  for (let day = start; day <= addDays(weekStart, 6); day = addDays(day, 1)) {
    const cell = months.map((model) => cellFor(model, day)).find((found) => found !== undefined);
    if (cell === undefined) continue;
    const law = cell.statesLine && cell.when === "plan" && cell.empty !== null && isLawCause(cell.empty.cause);
    cells.push(law && lawStated ? { ...cell, statesLine: false } : cell);
    lawStated ||= law;
  }
  // No run of empty cards waits at the week's end for a pass that has not run.
  while (cells.length > 0 && bare(cells.at(-1)!, today)) cells.pop();
  // After Sunday the next Monday says "planned later" when it holds no page, and no other empty day is drawn.
  const monday = addDays(weekStart, 7);
  const after = months
    .flatMap((model) => model.cells.filter((cell) => cell.inMonth && cell.day >= monday && (cell.page !== null || cell.day === monday)))
    .map((cell) => (cell.page === null ? { ...cell, empty: null, statesLine: false, horizonMarker: true } : cell))
    .sort((x, y) => x.day.localeCompare(y.day));
  // The month today falls in carries the site's facts; the first week of a month starts in the month before it.
  const home = months.find((model) => cellFor(model, today) !== undefined) ?? months[0]!;
  const { timeZone, stopped, destination, held, spares } = home;
  return { cells, after, days: cells.map((cell) => cell.day), weekStart, counts: countsOf(cells), timeZone, stopped, destination, held, today, spares };
}

/** "Pages this week", as This Week and Overview both state it: the drawn days that hold a page. */
export function pagesThisWeek(week: Pick<WeekModel, "cells">): number {
  return week.cells.filter((cell) => cell.page !== null).length;
}

/** Of those, the ones still to go live: from today on, and not live yet. Overview's "Up to {n} more this week". */
export function pagesToComeThisWeek(week: Pick<WeekModel, "cells" | "today">): number {
  return week.cells.filter((cell) => cell.page !== null && cell.day >= week.today && cell.page.stage !== "live").length;
}

/** The cell a day panel is opened on. `undefined` only for a day outside
 *  the month that was assembled — never for a date the grid drew. */
export function cellFor(model: MonthModel, day: DayKey): DayCell | undefined {
  return model.cells.find((cell) => cell.day === day && cell.inMonth);
}

/** A day's state, or `null` where its own line says more (a page held, a
 *  day waiting on the customer's fix, a day no commit covers yet). Only a page the customer stopped or took down is
 *  `stopped`; a day ReachKit left empty is `skipped`, and so is every other past day. */
export function dayStateOf(cell: DayCell): DayState | null {
  if (cell.page !== null) {
    // A day whose write has started reads as being written, with or without its draft row yet.
    if (cell.page.state === "generating" || (cell.page.draftId === null && cell.page.startedAt != null)) return "writing";
    if (cell.page.stage === "needs_you") return "needs_you";
    return cell.page.stage === "live" ? "live" : cell.page.stage === "planned" ? "planned" : "written";
  }
  const cause = cell.empty?.cause;
  const past = cell.when === "past" && cell.inMonth;
  if (cause === "page_cannot_go_live") return cell.ended?.kind === "stopped" ? "stopped" : "skipped";
  if (cause === "supply_exhausted" || cause === "supply_unmeasured" || past) return "skipped";
  return null;
}

/** A skipped day supply left empty, never one whose page was taken down. */
export const nothingToWrite = (cell: DayCell): boolean => dayStateOf(cell) === "skipped" && cell.empty?.cause !== "page_cannot_go_live";
