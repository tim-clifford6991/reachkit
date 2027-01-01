// SPEC §7 *Two pools of facts* — what the stored scan's AI answers say of the market, laid out in code at 0¢ so the writer
// never copies a number: how many named each option a list page compares, where the business holds its own there. The tracked prompts' answers were read for names; a pass that asked none has its
// searches' answers, which were read for their links alone, and the page says which it counted.
import { MEASURED_PAGE, type BATTERY_ENGINES } from "@/lib/config/constants";
import { ownOf } from "@/lib/host";
import type { Language } from "@/lib/locale/locales";
import { ownBrandTokens } from "@/lib/market/questions/select";
import { isOwnDomain } from "@/lib/market/rivals/domains";
import type { CopyKey } from "@/lib/presentation/copy";
import { copyIn } from "@/lib/presentation/copy/translated";
import { ENGINE_LABEL } from "@/lib/presentation/engine-label";
import type { StoredReport } from "@/lib/scan/report";
import { literalClaimMatch } from "../claims/literal";
import type { NamedRival } from "../rules/rivals";
import { namedIn } from "./source-tier";
import { dayIn } from "../rules/when-said";
import type { TableRow } from "./table";

interface Read { search: string; engine: (typeof BATTERY_ENGINES)[number]; own: boolean; others: readonly string[] }

type Counted = Omit<StoredReport, "freePage">;

function answersRead(report: Counted): { by: "named" | "linked"; at: Date | string; reads: Read[] } {
  // A comparison or branded prompt names its companies, some no longer tracked; a wider question is not about the options a page compares.
  const asked = new Map((report.prompts?.asked ?? []).filter(({ kind, wider }) => kind !== "comparison" && kind !== "branded" && !wider).map((prompt) => [prompt.id, prompt.text]));
  const named = (report.prompts?.answers ?? []).flatMap(({ promptId, engine, ...answer }): Read[] => {
    const search = asked.get(promptId);
    return search === undefined ? [] : [{ search, engine, own: answer.named || answer.linked, others: answer.rivals }];
  });
  if (named.length > 0) return { by: "named", at: report.verdict.measuredAt, reads: named };
  const linked = (report.aiAnswers?.rows ?? []).flatMap((row) =>
    row.engines.flatMap(({ engine, cell }): Read[] => (cell.kind === "answered" ? [{ search: row.question.search, engine, own: cell.namesCustomer, others: cell.citedDomains }] : []))
  );
  return { by: "linked", at: report.aiAnswers?.reusedFrom ?? report.aiAnswers?.measuredAt ?? report.verdict.measuredAt, reads: linked };
}

/** The block that closes the comparison's section, or `null` where the scan holds too few answers or the business
 *  is named less often than every option beside it. */
export function answerCounts(report: Counted, a: { rows: readonly TableRow[]; rivals: readonly NamedRival[]; neverClaim: readonly string[]; language: Language }): string | null {
  if (!report.complete) return null;
  const say = (key: CopyKey, vars?: Record<string, string | number>): string => copyIn(a.language, key, vars);
  const { by, at, reads: all } = answersRead(report);
  // A question that names an option is answered with that name whatever buyers are told.
  const own = [ownOf(report)].flat().map((domain) => ({ domain })), names = report.market.kind === "unmeasured" ? [] : ownBrandTokens(report.market.value.profile);
  const products = [...own, ...names.map((name) => ({ domain: "", name })), ...a.rivals, ...a.rows];
  const reads = all.filter((read) => namedIn(read.search, products).length === 0);
  const questions = new Set(reads.map((read) => read.search.toLowerCase())).size;
  if (questions < MEASURED_PAGE.questions || reads.length < MEASURED_PAGE.answers) return null;
  const engines = [...new Set(reads.map((read) => read.engine))];
  const counts = a.rows.map((row) => ({ ...row, count: reads.filter((read) => (row.own ? read.own : read.others.some((domain) => isOwnDomain(domain, row.domain)))).length }));
  // The scan does not keep which rivals it looked for by name, so none found is unknown and never a 0; its links are all kept.
  const known = counts.filter((row) => row.own || by === "linked" || row.count > 0);
  const ours = counts.find((row) => row.own)?.count ?? 0;
  if (ours === 0 || !known.some((row) => !row.own && ours >= row.count)) return null;
  const laid = [
    `### ${say(`body.answers.${by}.heading`)}`,
    `${say("body.answers.lead", { date: dayIn(a.language, new Date(at)), questions, engines: new Intl.ListFormat(a.language, { type: "conjunction" }).format(engines.map((engine) => say(ENGINE_LABEL[engine]))), answers: reads.length })} ${say(`body.answers.${by}`)}`,
    [`| ${say("body.table.option")} | ${say("body.answers.header")} |`, "| --- | --- |", ...known.map((row) => `| ${row.name.replace(/\|/g, "/")} | ${say("body.answers.count", { count: row.count, answers: reads.length })} |`)].join("\n"),
    [say("body.answers.note"), ...(known.length < counts.length ? [say("body.answers.absent")] : [])].join(" "),
  ].join("\n\n");
  return literalClaimMatch(laid, a.neverClaim) === null ? laid : null;
}
