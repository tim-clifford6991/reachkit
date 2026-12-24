// SPEC §2 — who buyers find instead, read from the stored report at 0¢: the competitor Google's AI answers link most, and the searches
// no page of the site answers. The report and the selling notes both read these, so a note's figure is the report's.
import { HOLDER_MIN_SEARCHES } from "@/lib/config/constants";
import { rankedFreePages } from "@/lib/opportunities/free-page";
import type { GeneratedText } from "@/lib/presentation/generated";
import type { AiAnswersSection, AnswerCell, StoredReport } from "./report";
import { marketStands } from "./sections";

/** The answers that link a competitor, from its own cells. */
export const linked = (cells: readonly AnswerCell[]): number => cells.filter((c) => c.kind === "answered" && c.citedDomains.length > 0).length;

/** The answers that link the site, the count a competitor's is set beside; `customerCitations` also counts answers that only name it. */
export const ownLinks = (ai: AiAnswersSection): number => ai.rows.filter(({ cell }) => cell.kind === "answered" && cell.namesCustomer).length;

/** The competitor Google's AI answers link most, where that is at least `HOLDER_MIN_SEARCHES` and more than the site; a source is never one. */
export function linkedMost(ai: AiAnswersSection): { domain: string; count: number } | null {
  let best: { domain: string; count: number } | null = null;
  for (const rival of ai.rivals) {
    const count = linked(rival.cells);
    if (count >= HOLDER_MIN_SEARCHES && count > ai.customerCitations && (best === null || count > best.count)) best = { domain: rival.domain, count };
  }
  return best;
}

export interface MissingPage {
  search: string;
  volume: number | null;
  /** The competitor first in the search today, where one is. */
  holder: string | null;
  /** The stored question phrased from this search, where the report holds one. */
  question: GeneratedText | null;
}

/** The stored question phrased from `search`, where the report holds one. */
function storedQuestionOf(report: StoredReport, search: string | null): GeneratedText | null {
  return report.aiAnswers?.rows.find((row) => row.question.search === search)?.question.wording ?? null;
}

/** Every page the report found missing, read from what it stored at 0¢: the
 *  pages "page 1 of N" counts. `null` where the report did not measure its
 *  questions or its market, so nothing can say what is missing. */
export function missingPagesOf(report: StoredReport): readonly MissingPage[] | null {
  if (report.questions.kind === "unmeasured" || !marketStands(report)) return null;
  return rankedFreePages(report).map((page) => ({
    search: page.targetQuery ?? "",
    volume: page.volume === null || page.volume.kind === "unmeasured" ? null : page.volume.value,
    holder: page.evidence.family === "write" ? (page.evidence.rival?.domain ?? null) : null,
    question: storedQuestionOf(report, page.targetQuery),
  }));
}

/** The free page's search moved to the top, as the report lists them; the rest keep their order. */
export function freeFirst(pages: readonly MissingPage[], freeSearch: string | null): { pages: readonly MissingPage[]; free: boolean } {
  const at = freeSearch === null ? -1 : pages.findIndex((page) => page.search === freeSearch);
  return { pages: at <= 0 ? pages : [pages[at]!, ...pages.slice(0, at), ...pages.slice(at + 1)], free: at !== -1 };
}
