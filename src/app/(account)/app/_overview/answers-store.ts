// SPEC §4 · §6 (2026-09-20, #908) — the AI answers tab's facts, for a real
// account.
//
// The other half of `answers-provider.ts`. It measures nothing, buys
// nothing and creates nothing: "all from data already stored" is §4's own
// rule for this tab, and every value below is a projection of rows the
// weekly pass already wrote.
//
// **What is read, and whose rows it is:**
//
//   the passes    §11's stored weekly scans — `readWeekScans` over
//                 Overview's own window, its last `ANSWER_RATE_WEEKS` Mondays counted
//   the answers   each pass's own `AiAnswersSection` (`src/lib/scan/
//                 report.ts`) — the twelve questions and, per question,
//                 §6.2's three engine columns
//   your page     §9's live `publications`, joined to the opportunity each
//                 draft was written for, so a question's own search finds
//                 the page ReachKit published for it
//
// **Two reads, and neither of them per row.** A read per week would be four
// round trips on a render path, and a read per question would be twelve.
//
// **The one rule this file decides is `markOf`**, and it decides it with
// the score's own function. `classifyReferences` (`@/lib/measure/
// drivers.ts`) is what `aiPresenceOf` splits its mention rate from its
// citation rate with; this screen draws that same split as two marks. A
// second implementation here would be a second answer to "what does it mean
// that an AI answer named you".
//
// **A pass that stored no AI-answers section is absent, not empty.** A week
// with no row and a week in which nobody was named are two different facts,
// and an empty week would lower the four-week rate as though twelve
// questions had been asked and every one of them ignored the site.
import { dbAdmin } from "@/lib/db";
import { ANSWER_RATE_WEEKS, OVERVIEW_TRAILING_WEEKS } from "@/lib/config/constants";
import { classifyReferences } from "@/lib/measure/drivers";
import type { AnswerCell } from "@/lib/scan/report";
import { previousWeekStart, readWeekScans, weekStartFor, type WeekReport } from "@/lib/scan/weekly";
import type { AnswerEngine } from "@/lib/opportunities/types";
import {
  ANSWER_ENGINES,
  type AnswerMark,
  type AnswerPage,
  type AnswerQuestion,
  type AnswersFacts,
  type AnswerWeekFacts,
} from "./answers-model";
import { spare } from "../_session/demo";

export interface AnswersSite {
  siteId: string;
  timeZone: string;
  /** The site's own domain — what "linked to you" and "named you" are
   *  decided against. */
  domain: string;
}

/**
 * One engine's cell, as one of the six marks.
 *
 * The two arms that are not readings pass straight through: a cell nobody
 * reached is `not_measured` and leaves every denominator, and an engine
 * that served no answer is `no_answer` and is not a place the site was
 * ignored (§6.2's own rule).
 *
 * An answered cell is split by `classifyReferences` — the score's function,
 * not a second one. *Linked* is a reference whose host is the site's own;
 * *named* is the cell's `named`, which the pass set with the same function
 * from the answer's text and cited addresses. `linked` wins
 * where an answer did both: a link is the stronger fact and the tile
 * beneath already counts the two apart.
 */
export function markOf(cell: AnswerCell, ownDomain: string): AnswerMark {
  if (cell.kind === "unmeasured") return "not_measured";
  if (cell.kind === "no_answer") return "no_answer";
  const { cited, mentioned } = classifyReferences(cell.citedDomains, ownDomain);
  if (cited) return "links_to_you";
  if (mentioned || cell.named === true) return "names_you";
  // An answer that cites no address and does not name the site names nobody; "someone else" would be false.
  return cell.citedDomains.length === 0 ? "names_no_one" : "names_others";
}

export async function readAnswerFacts(site: AnswersSite, at: Date): Promise<AnswersFacts> {
  // One list of Mondays, computed once: three readings of the same window
  // is three chances for the rate, the grid and the date to mean three
  // different sets of weeks. Overview's whole window is read, so this is the read its series already made this request.
  const trailing = windowWeeks(at, site.timeZone);
  const weekStarts = trailing.slice(-ANSWER_RATE_WEEKS);
  const [scans, pages] = await Promise.all([
    readWeekScans({ siteId: site.siteId, weekStarts: trailing }),
    // A page we could not read is a page the row does not link to; the
    // question is still drawn, and its marks are still true. So this one
    // degrades rather than propagating — unlike the passes, which are the
    // screen's whole subject.
    readOwnPages(site.siteId).catch(spare(new Map<string, AnswerPage>())),
  ]);

  const weeks: AnswerWeekFacts[] = [];
  for (const week of weekStarts) {
    const report = scans.get(week)?.report ?? null;
    const questions = questionsOf(report, site.domain, pages);
    if (questions === null) continue;
    // #919: the pass's page questions, beside its twelve. A pass that asked
    // none has no member rather than an empty one — the grid draws what was
    // tracked, and "none were asked" and "none exist" are the same picture
    // only because they are the same fact here.
    const pageQuestions = pageQuestionsOf(report, site.domain, pages);
    weeks.push({
      weekStart: mondayOf(week),
      questions,
      ...(pageQuestions.length === 0 ? {} : { pageQuestions }),
    });
  }

  return {
    weeks,
    // One date governs the whole blob (`src/lib/scan/report.ts`): the
    // verdict's own `measuredAt`, from the newest pass this window read.
    measuredAt: newest(scans, weekStarts),
  };
}

/** Overview's window of Mondays, oldest first, in the site's own zone — the same
 *  `week_start` strings the weekly pass stamps its rows with. */
function windowWeeks(at: Date, timeZone: string): string[] {
  const weeks: string[] = [weekStartFor({ at, zone: timeZone })];
  for (let back = 1; back < OVERVIEW_TRAILING_WEEKS; back += 1) {
    weeks.unshift(previousWeekStart(weeks[0] as string));
  }
  return weeks;
}

/** A `week_start` as the instant a surface states it at. Midday UTC, so a
 *  Monday rendered in a zone either side of it is still that Monday — the
 *  same rule `store.ts` keeps for the growth series. */
function mondayOf(weekStart: string): Date {
  return new Date(`${weekStart}T12:00:00.000Z`);
}

/** One pass's twelve questions, or `null` where that pass stored no
 *  AI-answers section at all — a week that is absent from the window rather
 *  than a week of twelve misses. */
function questionsOf(
  report: WeekReport | null,
  ownDomain: string,
  pages: ReadonlyMap<string, AnswerPage>
): readonly AnswerQuestion[] | null {
  const section = report?.aiAnswers;
  if (section === undefined || section === null) return null;
  return section.rows.map((row): AnswerQuestion => {
    // The row's own AI-Overview cell **is** `engines[0]` (`matrix.ts`: one
    // measurement, two readings). A row stored before the engines triple
    // carries its cell alone, and is read as exactly that: the AI Overview
    // measured, the other two never reached.
    const columns = row.engines.length > 0 ? row.engines : [{ engine: "ai_overview", cell: row.cell }];
    const byEngine = new Map<string, AnswerCell>(columns.map((column) => [column.engine, column.cell]));
    return {
      n: row.question.n,
      wording: row.question.wording,
      search: row.question.search,
      marks: ANSWER_ENGINES.map((engine: AnswerEngine) => {
        const cell = byEngine.get(engine);
        return cell === undefined ? "not_measured" : markOf(cell, ownDomain);
      }),
      page: pages.get(normalise(row.question.search)) ?? null,
    };
  });
}

/**
 * SPEC §6 (2026-09-20, #919) — one pass's page questions, as grid rows.
 *
 * The same reading as the twelve above, over the section stored beside
 * them: each row's three engine columns, each column as one of the five
 * marks. The page a row links to is the row's **own** page — a page
 * question exists because that page was published for that search — so the
 * same lookup finds it, and finds nothing where the page has since been
 * taken down.
 *
 * A pass that stored no section asked none: an empty list, which the model
 * carries as "this week tracked the twelve alone".
 */
function pageQuestionsOf(
  report: WeekReport | null,
  ownDomain: string,
  pages: ReadonlyMap<string, AnswerPage>
): readonly AnswerQuestion[] {
  const section = report?.pageQuestions;
  if (section === undefined || section === null) return [];
  return section.rows.map((row): AnswerQuestion => {
    const byEngine = new Map<string, AnswerCell>(row.engines.map((column) => [column.engine, column.cell]));
    return {
      n: row.question.n,
      wording: row.question.wording,
      search: row.question.search,
      marks: ANSWER_ENGINES.map((engine: AnswerEngine) => {
        const cell = byEngine.get(engine);
        return cell === undefined ? "not_measured" : markOf(cell, ownDomain);
      }),
      page: pages.get(normalise(row.question.search)) ?? null,
    };
  });
}

/** The newest pass in the window that stored a verdict, as its own
 *  measurement date. `null` where the window read none. */
function newest(
  scans: ReadonlyMap<string, { report: WeekReport | null }>,
  weeks: readonly string[]
): Date | null {
  for (let i = weeks.length - 1; i >= 0; i -= 1) {
    const report = scans.get(weeks[i] as string)?.report;
    if (report != null) return report.verdict.measuredAt;
  }
  return null;
}

interface MinimalResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface MinimalQuery<T> extends PromiseLike<MinimalResult<T>> {
  select(columns: string): MinimalQuery<T>;
  eq(column: string, value: unknown): MinimalQuery<T>;
  not(column: string, operator: string, value: unknown): MinimalQuery<T>;
}

interface MinimalClient {
  from<T>(table: string): MinimalQuery<T>;
}

/** §9's live pages, joined through the draft to the opportunity each was
 *  written for — the same predicate the Overview's count and the Search
 *  tab's two position tiles read: delivered, and not taken down. */
interface LivePageRow {
  live_url: string | null;
  /** Issue 896: only the destination ReachKit serves may have its address
   *  re-composed for the host the site is on now. */
  destination: string | null;
  unpublished_at: string | null;
  drafts: { title: string | null; opportunities: { target_query: string | null } | null } | null;
}

/** The customer's own page per question's search. Keyed by the search the
 *  opportunity targets, because that is the key a question carries
 *  (`StoredQuestion.search`); a search with two live pages keeps the first,
 *  so a row links to one page and never to a list. */
async function readOwnPages(siteId: string): Promise<ReadonlyMap<string, AnswerPage>> {
  const client = dbAdmin() as unknown as MinimalClient;
  const { data, error } = await client
    .from<LivePageRow>("publications")
    .select("live_url, destination, unpublished_at, drafts(title, opportunities(target_query))")
    .eq("site_id", siteId)
    .not("published_at", "is", null);
  if (error !== null || data === null) throw new Error(`answers: live pages — ${error?.message ?? "no rows"}`);

  const pages = new Map<string, AnswerPage>();
  if (data.length === 0) return pages;
  // Issue 896: this row links to the customer's own page, so it names the
  // address that page answers at **now**. A hosted page follows its site's
  // host (SPEC §7, 2026-09-18) and the stored address is where it was put,
  // which after a host move is a link that 404s. The host is read once for
  // the site; a WordPress page keeps its own address.
  const { hostedAddressesNow } = await import("@/lib/publish/destinations/hosted/store");
  const addressNow = await hostedAddressesNow(siteId);
  for (const row of data) {
    if (row.unpublished_at !== null || row.live_url === null) continue;
    const draft = row.drafts;
    const search = draft?.opportunities?.target_query ?? null;
    const title = draft?.title ?? null;
    if (search === null || title === null) continue;
    const key = normalise(search);
    if (!pages.has(key)) {
      pages.set(key, { title, url: addressNow({ destination: row.destination, liveUrl: row.live_url }) });
    }
  }
  return pages;
}

/** The one spelling a search is matched by across the two rows that carry
 *  it — the question's own, and the opportunity's target. Case and edge
 *  whitespace only: nothing else about a search is normalised anywhere in
 *  the product, and a second rule here would silently join two searches. */
function normalise(search: string): string {
  return search.trim().toLowerCase();
}
