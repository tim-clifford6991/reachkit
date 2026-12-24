// The rivals a stored page question's answer named, read at 0¢ from the answer text `fetches` still holds under its scan, as the pass reads them,
// the site's own addresses as its stored home read gives them, and the same-name guard on a stored mention whose text is not read again.
import { ownOf, type Own } from "@/lib/host";
import { PAGE_RIVALS_WINDOW_D } from "@/lib/config/constants";
import { askedIn } from "@/lib/locale/place";
import { rivalsNamed } from "@/lib/market/prompts/answer";
import { answersAt, isOwnDomain } from "@/lib/market/rivals/domains";
import { possiblyAnother } from "@/lib/measure/drivers";
import { AI_ANSWER_SOURCES } from "@/lib/vendors/dataforseo/types";
import { localeOfReport, type AnswerCell, type EngineCell, type StoredReport } from "./report";
import type { ReportChange, RescoreReport, RescoreScan } from "./rescore";
import { DAY_MS } from "./weekly/week";

type PageReport = Pick<StoredReport, "locale" | "domain" | "answersAt"> & { pageQuestions?: StoredReport["pageQuestions"] };

/** The same-name guard on a mention whose text is not at hand, from the sites it cited. With a town it was judged on that text, so it stands. */
export const anothers = (hosts: readonly string[], ownDomain: Own, siteName: string | null, town: string | undefined): boolean =>
  (town ?? "").trim() === "" && possiblyAnother({ hosts, ownDomain, siteName });

/** The report with the other domain its stored home read answered at, or none; as stored where that read is gone or was a bot-protection or error page. */
export function withOwnAddress(scan: Pick<RescoreScan, "report" | "home">): RescoreReport {
  if (scan.home?.facts.page !== true) return scan.report;
  const at = answersAt(scan.report.domain, scan.home.facts.url) ?? null;
  return at === (scan.report.answersAt ?? null) ? scan.report : { ...scan.report, answersAt: at };
}

/** A stored cell that cites one of the site's own addresses links to it, whatever was known of them when it was stored. */
export const cellLinked = (cell: AnswerCell, own: Own): AnswerCell =>
  cell.kind === "answered" && !cell.namesCustomer && cell.citedDomains.some((domain) => isOwnDomain(domain, own)) ? { ...cell, namesCustomer: true } : cell;

export function cellGuarded(stored: AnswerCell, ownDomain: Own, siteName: string | null, town: string | undefined): AnswerCell {
  const cell = cellLinked(stored, ownDomain);
  if (cell.kind !== "answered" || cell.named !== true || cell.namesCustomer || (cell.ownUrls?.length ?? 0) > 0 || !anothers(cell.citedDomains, ownDomain, siteName, town)) return cell;
  const rest: AnswerCell = { ...cell };
  delete rest.named;
  return rest;
}

/** Each page question's stored cells whose mention the same-name guard no longer counts. */
export function pageCellChanges(r: PageReport, guarded: (cell: AnswerCell) => AnswerCell): ReportChange[] {
  return (r.pageQuestions?.rows ?? []).flatMap((row, i) =>
    [{ at: [] as (string | number)[], cell: row.cell }, ...(row.engines ?? []).map((engine, j) => ({ at: ["engines", j], cell: engine.cell }))].flatMap(({ at, cell }) => {
      const value = guarded(cell);
      return value === cell ? [] : [{ path: ["pageQuestions", "rows", i, ...at, "cell"], value }];
    })
  );
}

/** An answered battery column the pass did not read rivals for. */
const unread = (e: Partial<EngineCell> | undefined): boolean => e?.engine !== "ai_overview" && e?.cell?.kind === "answered" && e.rivals === undefined;

/** The page questions' battery queries, as the pass asked them, where the section has an unread column and was never read since. */
function queriesOf(r: PageReport): Set<string> | null {
  const section = r.pageQuestions;
  if (section == null || section.rivalsRead === true || !Array.isArray(section.rows)) return null;
  if (!section.rows.some((row) => Array.isArray(row?.engines) && row.engines.some(unread))) return null;
  const place = localeOfReport(r).place;
  return new Set(section.rows.map((row) => askedIn(row.question.wording.text, place)));
}

/** One change per unread answered column whose text is stored, and the section marked read once, filled or not, so no answer is read for it again. */
export function pageRivalChanges(r: PageReport, scan: Pick<RescoreScan, "answers" | "market" | "answersRead">): ReportChange[] {
  const rivals = scan.market?.rivals;
  if (rivals === undefined || scan.answersRead !== true || queriesOf(r) === null) return [];
  const changes: ReportChange[] = [{ path: ["pageQuestions", "rivalsRead"], value: true }];
  r.pageQuestions!.rows.forEach((row, i) => {
    const query = askedIn(row.question.wording.text, localeOfReport(r).place);
    row.engines.forEach((engine, j) => {
      if (!unread(engine) || engine.cell.kind !== "answered" || engine.engine === "ai_overview") return;
      const source = AI_ANSWER_SOURCES[engine.engine];
      const stored = scan.answers.find((answer) => answer.source === source && answer.key.split("|")[0] === query);
      const text = stored?.whole ?? stored?.text ?? null;
      if (text === null) return;
      changes.push({ path: ["pageQuestions", "rows", i, "engines", j, "rivals"], value: rivalsNamed({ text, citedDomains: engine.cell.citedDomains, ownDomain: ownOf(r), rivals }) });
    });
  });
  return changes;
}

/** Which of a past site scan's stored answers to read: its page questions', where it is of the last four weeks and was never read; else `null`, read nothing. */
export function pageAnswerKeys(scan: { createdAt: string; report: unknown }, at: Date): ((key: string) => boolean) | null {
  if (!(at.getTime() - new Date(scan.createdAt).getTime() < PAGE_RIVALS_WINDOW_D * DAY_MS)) return null;
  const queries = queriesOf(scan.report as PageReport);
  return queries === null ? null : (key) => queries.has(key.split("|")[0]!);
}
