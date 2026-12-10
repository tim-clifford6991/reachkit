// BUILD §9, §12 — what a surface reads. It recomputes
// no verdict.
//
// A verdict is a fact about the week it was taken in, so this file reads
// the rows written for the week it was asked about and no other. **It
// never falls back to the most recent verdict** where the requested week
// has none: showing last week's verdict as this week's is exactly what
// REQ-063 c5 forbids ("In neither case is an earlier week's verdict shown
// as this week's"), and it is the change that reads, in review, as a
// helpful default.
//
// Which of the two row-less standings a page gets is decided the same way
// `judgeWeek` decides it, and from the same one read: a week with no
// measurement at all is `no_week` for every page; a week that was measured
// but could not decide this page is `not_measured`. Neither has a row —
// the absence is the representation — so the distinction is made from the
// week, not from a flag.
import { groupByPage, type PageStanding } from "./judge";
import { verdictStore, type VerdictRecord } from "./store";
import type { WeekStanding, WeekStart } from "./types";

const NO_WEEK: WeekStanding = Object.freeze({ kind: "no_week" as const });
const NOT_MEASURED: WeekStanding = Object.freeze({ kind: "not_measured" as const });

/**
 * Every published page's standing for one week.
 *
 * Three reads, run together, and no writes: the site's published pages,
 * the rows for this week, and the history behind `lastJudgedWeek`.
 */
export async function readWeek(a: {
  siteId: string;
  week: WeekStart;
}): Promise<readonly PageStanding[]> {
  const store = verdictStore();
  const verdicts = Promise.all([store.verdictsForWeek(a), store.historyBefore(a)]);
  verdicts.catch(() => undefined); // no unhandled rejection on either early exit
  const pages = await store.publishedPages(a.siteId);
  if (pages.length === 0) return [];
  const [thisWeek, before] = await verdicts;
  const rowFor = new Map(thisWeek.map((row) => [row.publicationId, row]));
  const history = groupByPage(before);
  // One read to tell the two row-less standings apart. A page with a row
  // does not need it, but a week either was measured or was not, and the
  // question is asked once for the site rather than once per page.
  const measured = thisWeek.length > 0 || (await store.weekReport({ siteId: a.siteId, week: a.week })) !== null;

  return pages.map((page) => {
    const row = rowFor.get(page.publicationId);
    if (row === undefined) {
      return { publicationId: page.publicationId, standing: measured ? NOT_MEASURED : NO_WEEK };
    }
    return {
      publicationId: page.publicationId,
      standing: standingOf(row, history.get(page.publicationId) ?? []),
    };
  });
}

/** One stored row, as the standing it records. Nothing is recomputed: the
 *  verdict, the movement and the date are read back exactly as they were
 *  written, so a decline cannot be rounded away on the render path. */
function standingOf(row: VerdictRecord, priorRows: readonly VerdictRecord[]): WeekStanding {
  if (row.verdict === "not_judgeable" && row.cause !== null) {
    return {
      kind: "not_judgeable",
      cause: row.cause,
      lastJudgedWeek: priorRows.find((prior) => prior.verdict !== "not_judgeable")?.week ?? null,
    };
  }
  if (row.verdict === "not_judgeable" || row.measuredAt === null) {
    // Both are unrepresentable on disk — `page_verdicts` constrains `cause`
    // to be non-null exactly on a `not_judgeable` row, and a judged row
    // carries the date its measurement was taken. A row that reached here
    // is a schema this code no longer matches, and saying so is the only
    // honest answer: a substituted verdict or an epoch date would render
    // as a fact about a customer's page.
    throw new Error(
      `page_verdicts: row for publication ${row.publicationId}, week ${row.week}, ` +
        "carries neither a cause nor a complete verdict."
    );
  }
  return {
    kind: "verdict",
    verdict: row.verdict,
    measuredAt: row.measuredAt,
    movement: row.movement,
    // The note is the 24-hour check's record, never stored beside a verdict, so re-verifying never rewrites a row.
    verifyNote: null,
  };
}
