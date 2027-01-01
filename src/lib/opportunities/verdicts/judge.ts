// BUILD §9 — judgeWeek: one site's week, judged once, from that week's
// measurement alone.
//
// §9: "Monday → full re-measure; each published page gets Working / Too
// early / Not working against its acceptance test. A regression is shown,
// never hidden."
//
// **A cause is asked afresh each week** (SPEC §6: every published page is
// judged each Monday), so a page put back after a take-down is judged
// again. A cause that still holds adds no second row.
//
// **It fetches nothing.** No page's address is visited here, this week or any week.
// `page_not_found` is read from the recorded check and is derived nowhere; a `could_not_confirm` is
// not folded into a failed `reachable` and not routed to `not_judgeable` — it leaves the page fully
// judged.
//
// **Why this does not call `accountForWeek`.** The account (`src/lib/scan/weekly/account.ts`)
// states a week's status in the terms a *surface* needs — complete, partly measured and what it
// missed, not measured, not owed — and this node needs the measurement itself, which the account
// does not carry. Both read the same row, and `no_week` is the same fact the account's
// `not_measured` and `not_owed` arms are read from: there is no readable weekly report stamped with
// that week. So this is one read of that row rather than a second account of it, and nothing here
// re-derives what §4.4, §4.5, §4.6 and the Monday mail read from the account.
//
// `no_week` is a property of the **week**, not of the page: it is returned once per page only so
// the returned type is uniform, and a surface or a mail states it once for the week and never once
// per page.
import { measured, measuredZero, unmeasured, type Measured } from "@/lib/measure/measured";
import { intentFor, type IntentPrompt, type PageIntent } from "../intent";
import { addressOf, consoleAbsent, consolePlace, placeOf, SAME_WEEK_MS } from "@/lib/measure/page-reading";
import { evaluateAcceptance } from "./evaluate";
import { weekMeasurementsFrom } from "./measurements";
import { movementFor } from "./movement";
import {
  verdictStore,
  type PublishedPage,
  type VerdictInsert,
  type VerdictRecord,
} from "./store";
import type {
  AiCitation,
  NotJudgeableCause,
  PageMeasured,
  WeekMeasurements,
  WeekStanding,
  WeekStart,
} from "./types";
import { verdict, VERDICT_OF } from "./verdict";

export interface PageStanding {
  readonly publicationId: string;
  readonly standing: WeekStanding;
}

/**
 * The week's judgement for one site. Idempotent per (site, week): the
 * unique key on `page_verdicts` is what makes it so, not a guard here, so
 * a second delivery of the weekly tick inserts nothing further and mints
 * no second verdict.
 */
export async function judgeWeek(a: {
  siteId: string;
  week: WeekStart;
}): Promise<{ standings: readonly PageStanding[] }> {
  const store = verdictStore();
  const pages = await store.publishedPages(a.siteId);
  if (pages.length === 0) return { standings: [] };

  const history = await store.historyBefore({ siteId: a.siteId, week: a.week });
  const byPage = groupByPage(history);

  // The week's own measurement, and no other week's. A verdict is a fact about the week it was
  // taken in; no other measurement is read.
  const week = await store.weekReport({ siteId: a.siteId, week: a.week });
  if (week === null) {
    // The unmeasured week: **no rows at all**, and every page reads `no_week`. There is nowhere to
    // write a week that was not measured, which is what stops one missed Monday being recorded as a
    // permanent state.
    return { standings: pages.map((page) => ({ publicationId: page.publicationId, standing: NO_WEEK })) };
  }
  // Every page's own target search is read this week, in the twelve or not: a search that left the
  // set is still measured, never untracked.
  const targets = pages.flatMap((page) => searchOf(page) ?? []);
  // The targets the keyword database measured demand for — the only ones whose silence in its
  // ranked rows is a measured zero.
  const withDemand = pages.flatMap((page) => ((page.volume ?? 0) > 0 ? (searchOf(page) ?? []) : []));
  const measurements = weekMeasurementsFrom({ report: week.report, week: a.week, targets, withDemand });

  // The previous place a movement compares with is the page's own, read again from that week's
  // stored report by the rule this week is read by. A row written while a page's place was the
  // domain's best is then compared as the page's, at no cost: the report is stored. One read per
  // distinct week, never one per page.
  const previousWeeks = new Set<WeekStart>();
  for (const page of pages) {
    const previous = previousMeasurement(byPage.get(page.publicationId) ?? []);
    if (previous !== null && page.acceptance.form === "top20") previousWeeks.add(previous.week);
  }
  const earlier = new Map<WeekStart, WeekMeasurements | null>();
  for (const previous of previousWeeks) {
    const stored = await store.weekReport({ siteId: a.siteId, week: previous });
    earlier.set(previous, stored === null ? null : weekMeasurementsFrom({ report: stored.report, week: previous, targets, withDemand }));
  }

  // SPEC §6: each page's intent, against the prompts tracked today. A set that could not be read
  // matches nothing and changes nothing stored.
  const prompts = await store.trackedPrompts(a.siteId).catch(() => []);

  const standings: PageStanding[] = [];
  const rows: VerdictInsert[] = [];

  for (const page of pages) {
    const priorRows = byPage.get(page.publicationId) ?? [];
    const intent = intentOf(page, prompts);
    if (intent !== null && !sameIntent(intent, page.intent ?? null) && page.draftId != null) {
      await store.recordIntent({ draftId: page.draftId, intent });
    }
    const decided = judgeOne({ page, intent, measurements, earlier, week: a.week, priorRows });
    standings.push({ publicationId: page.publicationId, standing: decided.standing });
    if (decided.row !== null) {
      rows.push({ ...decided.row, siteId: a.siteId, week: a.week, scanId: week.scanId });
    }
  }

  await store.insert(rows);
  return { standings };
}

/**
 * SPEC §6: what this page is for. The search is the one its test names. A recorded intent stands
 * while its prompt is still tracked; a page that recorded none, or whose prompt has left the set,
 * is matched against the set as it is today — which is how a page published before intent was
 * recorded gets one. `null` for a page whose test is not a search.
 */
export function intentOf(page: PublishedPage, prompts: readonly IntentPrompt[]): PageIntent | null {
  if (page.acceptance.form !== "top20") return null;
  const stored = page.intent ?? null;
  if (stored !== null && (prompts.length === 0 || (stored.prompt !== null && prompts.some((p) => p.id === stored.prompt?.id)))) {
    return stored;
  }
  return intentFor(
    { query: page.acceptance.query, volume: stored === null ? (page.volume ?? null) : stored.search.volume },
    prompts
  );
}

function sameIntent(a: PageIntent, b: PageIntent | null): boolean {
  return (
    b !== null &&
    a.search.query === b.search.query &&
    a.search.volume === b.search.volume &&
    (a.prompt?.id ?? null) === (b.prompt?.id ?? null)
  );
}

/** Whether the week's answers to the page's prompt cited the page's own
 *  address. `null` where its intent names no prompt. */
function citationOf(page: PublishedPage, intent: PageIntent | null, week: WeekMeasurements): AiCitation | null {
  if (intent === null || intent.prompt === null) return null;
  const cited = week.promptCitations.get(intent.prompt.id);
  const at = week.measuredAt;
  const own = addressOf(page.liveUrl);
  return {
    promptId: intent.prompt.id,
    cited:
      cited === undefined
        ? unmeasured<boolean>("not_attempted", at)
        : cited.kind === "unmeasured"
          ? unmeasured<boolean>(cited.reason, at)
          : cited.value.some((url) => addressOf(url) === own)
            ? measured(true, at)
            : measuredZero(false, at),
  };
}

const NO_WEEK: WeekStanding = Object.freeze({ kind: "no_week" as const });
const NOT_MEASURED: WeekStanding = Object.freeze({ kind: "not_measured" as const });

/** The insert this page earns, minus the three members that are the same
 *  for every row of one run. */
type RowBody = Omit<VerdictInsert, "siteId" | "week" | "scanId">;

interface OnePage {
  readonly standing: WeekStanding;
  /** `null` where nothing is written: `not_measured` has no row shape, and
   *  a page already retired is not retired a second time. */
  readonly row: RowBody | null;
}

/**
 * One page's standing for one week.
 *
 * Order is load-bearing throughout: the three causes this node holds that
 * `evaluateAcceptance` cannot observe, then the evaluation, then the verdict, then the movement. A cause found
 * before evaluation is a page not evaluated.
 */
function judgeOne(a: {
  page: PublishedPage;
  intent: PageIntent | null;
  measurements: WeekMeasurements;
  /** The measurements of the weeks the page's previous places were taken
   *  in, `null` where that week's report cannot be read. */
  earlier: ReadonlyMap<WeekStart, WeekMeasurements | null>;
  week: WeekStart;
  priorRows: readonly VerdictRecord[];
}): OnePage {
  const { page } = a;
  const lastJudgedWeek = lastVerdictWeek(a.priorRows);

  // 1. The three causes this node supplies and `evaluateAcceptance`
  //    cannot: they are stored state and a stored record, not readings of
  //    a measurement. `page_not_found` is read from what the one check at
  //    24 hours recorded and from nothing else — this file issues no
  //    request of any kind. Asked afresh each week, so a page put back is
  //    judged again; a cause already on the page's last row adds no second.
  const held = heldCause(page, a.measurements);
  if (held !== null && a.priorRows[0]?.cause === held) return { standing: notJudgeable(held, lastJudgedWeek), row: null };
  if (held !== null) {
    return {
      standing: notJudgeable(held, lastJudgedWeek),
      row: { publicationId: page.publicationId, verdict: "not_judgeable", cause: held, measuredAt: null, measured: null, movement: null },
    };
  }

  // 2. A fix page's gate or site check is decided from the week; every page is otherwise labelled
  //    from its own reading. The week's answers to its tracked prompt citing it are an AI link too.
  const acceptance = page.acceptance;
  const fix =
    acceptance.form === "gate_cleared" || acceptance.form === "issues_cleared"
      ? evaluateAcceptance({ acceptance, week: a.measurements })
      : null;
  const citation = citationOf(page, a.intent, a.measurements);
  const cited = citation !== null && citation.cited.kind === "measured";
  const reading = page.reading ?? null;
  const label =
    cited || (fix?.decided === true && fix.passes)
      ? "working"
      : fix?.decided === false || reading === null
        ? null
        : verdict(reading, a.measurements.measuredAt);
  const place = consolePlaceOf(page, a.measurements) ?? rowPlaceOf(page, a.measurements);
  // A page this week cannot label, or would call not moving on a place it did not read, writes no
  // row, so a miss is never permanent.
  if (label === null || (label === "not_moving" && place?.kind === "unmeasured")) return { standing: NOT_MEASURED, row: null };
  const judged = VERDICT_OF[label];
  const measuredAt = fix?.decided === true ? fix.measuredAt : a.measurements.measuredAt;

  const movement =
    place === null
      ? null
      : movementFor({ previous: previousPlace(page, a.priorRows, a.earlier), current: place, week: a.week });
  // Both readings, in the one record.
  const measured: PageMeasured | null = place === null || citation === null ? place : { ...place, ai: citation };

  return {
    standing: {
      kind: "verdict",
      verdict: judged,
      measuredAt,
      movement,
    },
    row: {
      publicationId: page.publicationId,
      verdict: judged,
      cause: null,
      measuredAt,
      measured,
      movement,
    },
  };
}

function notJudgeable(cause: NotJudgeableCause, lastJudgedWeek: WeekStart | null): WeekStanding {
  return { kind: "not_judgeable", cause, lastJudgedWeek };
}

/**
 * The three causes that are stored state rather than a reading of this
 * week's measurement, in the order they are asked.
 *
 * `unpublished` first: a page the customer took down is not a page whose domain we argue about.
 * `page_not_found` is the record of the one check at 24 hours, read and never re-taken;
 * `could_not_confirm` is deliberately **not** here — it leaves the page fully judged.
 */
function heldCause(page: PublishedPage, week: WeekMeasurements): NotJudgeableCause | null {
  if (page.unpublishedAt !== null) return "unpublished";
  if (page.verification?.outcome === "page_not_found") return "page_not_found";
  if (page.domain !== week.domain) return "domain_changed";
  return null;
}

/** The figure this page's test was decided from, where its form yields one. Only `top20` does: a
 * named-on question and a cleared gate are booleans, and the decline is about "the measurement for
 * its target search". */
function measurementOf(page: PublishedPage, week: WeekMeasurements): Measured<number> | null {
  if (page.acceptance.form !== "top20") return null;
  const reading = week.positions.get(page.acceptance.query);
  return reading === undefined ? null : placeOf(reading, addressesOf(page));
}

/** This week's place where no Google result was bought and the page's reading took Search Console's, so the row records the place its label was read from. */
function consolePlaceOf(page: PublishedPage, week: WeekMeasurements): Measured<number> | null {
  const place = consolePlace(page.reading);
  if (page.acceptance.form !== "top20" || place === null || place.query !== page.acceptance.query) return null;
  const read = week.positions.get(place.query);
  if (read !== undefined && read.kind !== "unmeasured" && read.value.serp !== null) return null;
  return measured(place.value, week.measuredAt);
}

/** The week's place from its rows, or a measured absence where none holds the page and Search Console, read this week, does not either:
 *  a page that dropped out is judged on that, never left on its last verdict. */
function rowPlaceOf(page: PublishedPage, week: WeekMeasurements): Measured<number> | null {
  const place = measurementOf(page, week);
  const read = page.reading != null && Math.abs(week.measuredAt.getTime() - Date.parse(page.reading.at)) < SAME_WEEK_MS;
  return place?.kind === "unmeasured" && read && consoleAbsent(page.reading) ? measuredZero(0, week.measuredAt) : place;
}

/** The search a page is placed on: its `top20` test's, or the target a
 *  `named_on` page's opportunity recorded. */
function searchOf(page: PublishedPage): string | null {
  if (page.acceptance.form === "top20") return page.acceptance.query;
  return page.acceptance.form === "named_on" ? (page.targetQuery ?? null) : null;
}

/** Every address a page's rows are counted at: where it answers now, and where it answered before. */
function addressesOf(page: PublishedPage): readonly string[] {
  return [page.liveUrl, ...(page.earlierUrls ?? [])];
}

/** The previous recorded place, as this page's own: read again from that week's stored report where
 * it can be, else the figure the row recorded. */
function previousPlace(
  page: PublishedPage,
  priorRows: readonly VerdictRecord[],
  earlier: ReadonlyMap<WeekStart, WeekMeasurements | null>
): { week: WeekStart; value: Measured<number> } | null {
  const previous = previousMeasurement(priorRows);
  if (previous === null) return null;
  const then = earlier.get(previous.week);
  const place = then === undefined || then === null ? null : measurementOf(page, then);
  // Ranked rows silent on a page say nothing against the place its row recorded: Search Console may have held it.
  const rows = page.acceptance.form === "top20" ? then?.positions.get(page.acceptance.query) : undefined;
  const silent = place?.kind === "zero" && rows?.kind !== "unmeasured" && rows?.value.serp === null;
  return place === null || place.kind === "unmeasured" || silent ? previous : { week: previous.week, value: place };
}

/** The most recent recorded measurement for this page — the figure the
 *  last verdict was actually taken at, which is what makes a gap in the
 *  series visible as `spansWeeks` rather than silently closed. */
function previousMeasurement(
  priorRows: readonly VerdictRecord[]
): { week: WeekStart; value: Measured<number> } | null {
  for (const row of priorRows) {
    if (row.measured === null) continue;
    // The place alone: a movement compares two places and carries no citation.
    const m = row.measured;
    const place: Measured<number> =
      m.kind === "unmeasured" ? unmeasured<number>(m.reason, m.at, m.because) : { kind: m.kind, value: m.value, at: m.at };
    return { week: row.week, value: place };
  }
  return null;
}

/** The date of the last verdict a page received, or that it was never judged. `null` is that second
 * half, and it is a value rather than an absent field so a consumer must handle it. */
function lastVerdictWeek(priorRows: readonly VerdictRecord[]): WeekStart | null {
  for (const row of priorRows) {
    if (row.verdict !== "not_judgeable") return row.week;
  }
  return null;
}

/** Newest week first inside each page, which is the order every reader
 *  above walks. */
function groupByPage(
  rows: readonly VerdictRecord[]
): ReadonlyMap<string, readonly VerdictRecord[]> {
  const byPage = new Map<string, VerdictRecord[]>();
  for (const row of rows) {
    const held = byPage.get(row.publicationId);
    if (held === undefined) byPage.set(row.publicationId, [row]);
    else held.push(row);
  }
  for (const rowsOfPage of byPage.values()) {
    rowsOfPage.sort((left, right) => (left.week < right.week ? 1 : left.week > right.week ? -1 : 0));
  }
  return byPage;
}

