// A stored report's own addresses as its stored home read gives them, and the same-name guard on a stored mention whose text is not read again.
import type { Own } from "@/lib/host";
import { answersAt, isOwnDomain } from "@/lib/market/rivals/domains";
import { possiblyAnother } from "@/lib/measure/drivers";
import type { AnswerCell, StoredReport } from "./report";
import type { ReportChange, RescoreReport, RescoreScan } from "./rescore";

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
