// A stored pass scored again once its late searches are read, by the pure functions a new pass runs (`verdictOf`, the drivers, `cardsOf`,
// `unreadByProtection`). It buys nothing, asks no model and reaches no network. Content reads pages a report does not keep, so it stands as stored.
import { ownOf, type Own } from "@/lib/host";
import { aiPresenceOf, aiPresenceRangeOf, aiSampleOf, foundationsOf, possiblyAnother, searchPresenceOf, searchPresenceRangeOf } from "@/lib/measure/drivers";
import { HOME_WORDLESS } from "@/lib/measure/blank-page";
import { BOT_PROTECTION } from "@/lib/measure/challenge";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import { foldSerps, outcomeOf, type InputOutcome, type ScanInput } from "@/lib/measure/partition";
import type { Drivers } from "@/lib/measure/score";
import { verdictOf, type Verdict } from "@/lib/measure/verdict";
import { isOwnDomain } from "@/lib/market/rivals/domains";
import { cardsOf, reachOfReport } from "./cards";
import { readAsProtection, unreadByProtection } from "./challenged";
import { homeOf, type StoredRead } from "./home-reads";
import { readStoredReport, type AnswerCell, type StoredReport } from "./report";
import { rivalCellsOf } from "./sections";
import { shownScore } from "./shown-score";
import type { ScanStatus } from "./store";

/** A `scans` row as stored, with its report's checksum. */
export interface StoredScanRow {
  id: string;
  status: ScanStatus;
  drivers: unknown;
  /** `md5(report::text)`, the guard the new score is written under. */
  md5: string;
  report: unknown;
}

/** One rewrite: a path into `scans.report` and the value it takes. */
export interface ReportChange {
  path: readonly (string | number)[];
  value: unknown;
}

export interface ScanWrite {
  id: string;
  md5: string;
  changes: readonly ReportChange[];
  score: number | null;
  status: ScanStatus;
  drivers: Drivers;
  at: string;
  by: string;
}

type Cards = Pick<StoredReport, "rivals" | "sources" | "presence" | "aiAnswers">;

export interface Rescored {
  /** The members a new score may move, as the scan would now store them. */
  after: Cards & Pick<StoredReport, "verdict" | "complete" | "onPage" | "siteIssues">;
  drivers: Drivers;
  score: number | null;
  status: ScanStatus;
}

/** `scans.drivers` as stored: each quantity's date an ISO string. */
function driversOf(value: unknown): Drivers | null {
  if (value === null || typeof value !== "object") return null;
  const out: Record<string, Measured<number>> = {};
  for (const [name, m] of Object.entries(value as Record<string, Measured<number> & { at: string }>)) {
    out[name] = { ...m, at: new Date(m.at) };
  }
  return out as unknown as Drivers;
}

/** Every `Measured` under one verdict carries the verdict's date
 *  (`verdictOf` asserts it); a stored value read again is re-dated. */
function dated<T>(m: Measured<T>, at: Date): Measured<T> {
  return { ...m, at };
}

/** A stored cell that cites one of the site's own addresses links to it. One that only names it, among sites that may be another business of the
 *  same name, does not count; with a town it was judged on its text, so it stands. */
function guarded(stored: AnswerCell, own: Own, siteName: string | null, town: string | undefined): AnswerCell {
  if (stored.kind !== "answered" || stored.namesCustomer) return stored;
  if (stored.citedDomains.some((domain) => isOwnDomain(domain, own))) return { ...stored, namesCustomer: true };
  if (stored.named !== true || (stored.ownUrls?.length ?? 0) > 0 || (town ?? "").trim() !== "" || !possiblyAnother({ hosts: stored.citedDomains, ownDomain: own, siteName })) return stored;
  const rest: AnswerCell = { ...stored };
  delete rest.named;
  return rest;
}

/** The cards over the stored SERPs, where the pass that stored them got as
 *  far as counting them; otherwise the stored members stand. */
function cardsAfter(r: StoredReport, siteName: string | null, guard: (cell: AnswerCell) => AnswerCell): Cards {
  if (r.presence === null || r.questions.kind === "unmeasured") {
    return { rivals: r.rivals, sources: r.sources, presence: r.presence, aiAnswers: r.aiAnswers };
  }
  const cards = cardsOf({
    serps: r.serps,
    questions: r.questions.value,
    rivalSizes: r.rivalSizes,
    ownDomain: ownOf(r),
    reach: reachOfReport(r),
    siteName,
    town: r.locale?.place?.name,
    coverage: r.aiAnswers?.coverage ?? "async_included",
  });
  const cells = cards.card.rows.map((row) => row.cell);
  return {
    rivals: r.rivals.kind === "unmeasured" ? r.rivals : measured(cards.rivals, r.rivals.at),
    sources: cards.sources,
    presence: cards.presence,
    aiAnswers:
      r.aiAnswers === null
        ? null
        : {
            ...r.aiAnswers,
            measuredSearches: cards.card.measuredSearches,
            answeredSearches: cards.card.answeredSearches,
            customerCitations: cards.card.customerCitations,
            reusedFrom: cards.card.reusedFrom,
            rivals: cards.rivals.map((rival) => ({ domain: rival.domain, cells: rivalCellsOf(cells, rival.domain) })),
            // The AI Overview column is the SERP's; the other engines are kept as read.
            rows: r.aiAnswers.rows.map((row, i) => {
              const cell = cells[i] ?? row.cell;
              return { ...row, cell, engines: row.engines.map((engine) => ({ ...engine, cell: engine.engine === "ai_overview" ? cell : guard(engine.cell) })) };
            }),
          },
  };
}

/** Why the market was read off no words of the site's own, so no Presence is counted over its searches; `null` where it stands, or was left
 *  unmeasured for another reason. */
function marketUnread(r: StoredReport, home: ReturnType<typeof homeOf>, rendered: readonly StoredRead[]): string | null {
  if (r.onPage.kind === "unmeasured" && r.onPage.because === BOT_PROTECTION) return null;
  if (r.market.kind === "unmeasured") return r.market.because === BOT_PROTECTION || r.market.because === HOME_WORDLESS ? r.market.because : null;
  if (r.marketFrom === "search" || home === null || home.facts.wordless !== true) return null;
  const since = new Date(home.created_at).getTime();
  return rendered.some((row) => new Date(row.created_at).getTime() >= since && row.facts.drawn) ? null : HOME_WORDLESS;
}

/** A factor the current code cannot measure on this scan degrades it, as it
 *  degrades a new pass; nothing here makes a degraded or failed scan done. */
function statusAfter(status: ScanStatus, before: Verdict, after: Verdict): ScanStatus {
  if (status !== "done") return status;
  const was = new Set(before.missing.map((m) => m.factor));
  return after.missing.some((m) => !was.has(m.factor)) ? "degraded" : "done";
}

/** One stored scan scored again; `null` where this build cannot read its report. `siteName` is the name an AI answer is read for. */
export function rescoreRow(scan: Pick<StoredScanRow, "status" | "drivers" | "report">, reads: readonly StoredRead[], siteName: string | null = null): Rescored | null {
  let r: StoredReport;
  try {
    r = readStoredReport(scan.report);
  } catch {
    return null;
  }
  const at = r.verdict.measuredAt, own = ownOf(r), town = r.locale?.place?.name;
  const stored = driversOf(scan.drivers);
  const robots = dated(r.robots, at);
  const home = r.onPage.kind === "unmeasured" ? null : homeOf(new Date(r.onPage.at).getTime(), reads);
  const rendered = reads.filter((read) => read.source === "on_page/instant_pages");
  // A home read that was a protection's page is no reading of the site: the report says what a new scan of it would say.
  const protection = readAsProtection({ home, rendered });
  const unread = protection ? null : marketUnread(r, home, rendered);
  const none = unread === null ? undefined : unmeasured<number>("undeterminable", at, unread);

  const guard = (cell: AnswerCell): AnswerCell => guarded(cell, own, siteName, town);
  const cards = cardsAfter(r, siteName, guard);
  const searchPresence = cards.presence === null || cards.presence.measuredSearches === 0 ? null : searchPresenceOf({ card: cards.presence, serps: r.serps, at });
  // The page questions' stored AI-Overview cells count beside the twelve's; older reports have none.
  const sample = { serps: r.serps, pageCells: r.pageQuestions?.rows.map((row) => guard(row.cell)) ?? [], ownDomain: own, siteName, town };
  const drivers: Drivers = {
    // Where the home page was not read there are no facts, and the stored value (with why it was not read) stands.
    foundations: r.onPage.kind === "unmeasured" ? dated(stored?.foundations ?? r.verdict.factors.foundations, at) : foundationsOf({ onPage: r.onPage, robots, at }),
    answerability: dated(stored?.answerability ?? r.verdict.factors.answerability, at),
    searchPresence: none ?? searchPresence ?? dated(stored?.searchPresence ?? unmeasured("undeterminable", at), at),
    aiPresence: none ?? aiPresenceOf({ ...sample, at }),
  };
  // Presence where neither the rows nor the stored drivers say what search presence was: the stored factor stands.
  const presence = none ?? (searchPresence === null && stored === null ? dated(r.verdict.factors.presence, at) : undefined);

  // The inputs no stored member restates are read off the stored verdict:
  // one it listed as unread is unread, any other was read.
  const unreadElsewhere = new Map(r.verdict.unmeasuredElsewhere.map((u) => [u.input, u.reason] as const));
  const asStored = (input: ScanInput): InputOutcome => {
    const because = unreadElsewhere.get(input);
    return because === undefined ? { read: true, empty: false } : { read: false, because };
  };
  const inputs: Readonly<Record<ScanInput, InputOutcome>> = {
    home_document: outcomeOf(r.onPage),
    pricing_document: asStored("pricing_document"),
    access_rules: outcomeOf(robots),
    business_profile: asStored("business_profile"),
    market_suggestions: none === undefined ? asStored("market_suggestions") : outcomeOf(none),
    own_ranked_rows: outcomeOf(r.ownRanked),
    question_serps: outcomeOf(none ?? foldSerps(r.serps, at)),
  };
  const aiSample = aiSampleOf(sample);
  const verdict = verdictOf({
    domain: r.verdict.domain,
    measuredAt: at,
    drivers,
    inputs,
    robots,
    aiRange: aiPresenceRangeOf(aiSample),
    searchRange: searchPresenceRangeOf(cards.presence),
    searchesRead: aiSample.read,
    ...(presence === undefined ? {} : { presence }),
  });

  let after: Rescored["after"] = { verdict, complete: r.complete, onPage: r.onPage, siteIssues: r.siteIssues, ...cards };
  if (protection) {
    after = { ...after, ...unreadByProtection({ ...after, robots: r.robots, blockedAgents: r.blockedAgents }) };
    drivers.foundations = after.verdict.factors.foundations;
    drivers.answerability = after.verdict.factors.answerability;
  }
  return { after, drivers, score: shownScore(after), status: statusAfter(scan.status, r.verdict, after.verdict) };
}

/** A value as it is stored: dates as ISO strings, keys in one order (a
 *  `jsonb` column keeps its own), and no `at`, which only re-dates a value
 *  and is no change to it. */
function canonical(value: unknown): string {
  return JSON.stringify(value, function (key, member: unknown) {
    if (key === "at" || key === "measuredAt") return undefined;
    if (member === null || typeof member !== "object" || Array.isArray(member)) return member;
    return Object.fromEntries(Object.entries(member as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

export function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
