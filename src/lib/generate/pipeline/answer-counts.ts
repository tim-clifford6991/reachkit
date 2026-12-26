// SPEC §7 *Two pools of facts* — what the stored scan's AI answers say of the market, laid out in code at 0¢ so the writer
// never copies a number: how many named each option a list page compares, where the business holds its own there, else the
// outside sites they link to most. The tracked prompts' answers were read for names; a pass that asked none has its
// searches' answers, which were read for their links alone, and the page says which it counted.
import { MEASURED_PAGE, type BATTERY_ENGINES } from "@/lib/config/constants";
import { ownOf } from "@/lib/host";
import type { Language } from "@/lib/locale/locales";
import { ownBrandTokens } from "@/lib/market/questions/select";
import { isGoogleHost, isOwnDomain, isSourceHost, isSourceRow, registrableDomain } from "@/lib/market/rivals/domains";
import type { CopyKey } from "@/lib/presentation/copy";
import { copyIn } from "@/lib/presentation/copy/translated";
import { ENGINE_LABEL } from "@/lib/presentation/engine-label";
import { sourceReadingOf } from "@/lib/opportunities/derive/write";
import type { StoredReport } from "@/lib/scan/report";
import { literalClaimMatch } from "../claims/literal";
import type { NamedRival } from "../rules/rivals";
import { namedIn } from "./source-tier";
import { dayIn, type TableRow } from "./table";

interface Read { search: string; engine: (typeof BATTERY_ENGINES)[number]; own: boolean; others: readonly string[]; cited: readonly string[] }

type Counted = Omit<StoredReport, "freePage">;

function answersRead(report: Counted): { by: "named" | "linked"; at: Date | string; reads: Read[] } {
  // A comparison or branded prompt names its companies, some no longer tracked.
  const asked = new Map((report.prompts?.asked ?? []).filter(({ kind }) => kind !== "comparison" && kind !== "branded").map((prompt) => [prompt.id, prompt.text]));
  const named = (report.prompts?.answers ?? []).flatMap(({ promptId, engine, ...answer }): Read[] => {
    const search = asked.get(promptId);
    return search === undefined ? [] : [{ search, engine, own: answer.named || answer.linked, others: answer.rivals, cited: answer.cited ?? [] }];
  });
  if (named.length > 0) return { by: "named", at: report.verdict.measuredAt, reads: named };
  const linked = (report.aiAnswers?.rows ?? []).flatMap((row) =>
    row.engines.flatMap(({ engine, cell }): Read[] => (cell.kind === "answered" ? [{ search: row.question.search, engine, own: cell.namesCustomer, others: cell.citedDomains, cited: cell.citedDomains }] : []))
  );
  return { by: "linked", at: report.aiAnswers?.reusedFrom ?? report.aiAnswers?.measuredAt ?? report.verdict.measuredAt, reads: linked };
}

/** The block that closes the comparison's section, or `null` where the scan holds too few answers or nothing to count. The
 *  market's sites stand on a `list` alone: they are no help in choosing between two products. */
export function answerCounts(report: Counted, a: { rows: readonly TableRow[]; rivals: readonly NamedRival[]; neverClaim: readonly string[]; language: Language; list: boolean }): string | null {
  if (!report.complete) return null;
  const say = (key: CopyKey, vars?: Record<string, string | number>): string => copyIn(a.language, key, vars);
  const { by, at, reads: all } = answersRead(report);
  // A question that names an option is answered with that name whatever buyers are told.
  const own = [ownOf(report)].flat().map((domain) => ({ domain })), names = report.market.kind === "unmeasured" ? [] : ownBrandTokens(report.market.value.profile);
  const products = [...own, ...names.map((name) => ({ domain: "", name })), ...a.rivals, ...a.rows];
  const reads = all.filter((read) => namedIn(read.search, products).length === 0);
  const questions = new Set(reads.map((read) => read.search.toLowerCase())).size;
  if (questions < MEASURED_PAGE.questions || reads.length < MEASURED_PAGE.answers) return null;
  const label = (engine: Read["engine"]): string => say(ENGINE_LABEL[engine]);
  const engines = [...new Set(reads.map((read) => read.engine))];
  const of = (count: number): string => say("body.answers.count", { count, answers: reads.length });
  const block = (heading: CopyKey, counts: CopyKey, column: CopyKey, rows: readonly (readonly [string, string])[], absent: boolean): string | null => {
    const laid = [
      `### ${say(heading)}`,
      `${say("body.answers.lead", { date: dayIn(a.language, new Date(at)), questions, engines: new Intl.ListFormat(a.language, { type: "conjunction" }).format(engines.map(label)), answers: reads.length })} ${say(counts)}`,
      [`| ${say(column)} | ${say("body.answers.header")} |`, "| --- | --- |", ...rows.map(([name, count]) => `| ${name.replace(/\|/g, "/")} | ${count} |`)].join("\n"),
      [say("body.answers.note"), ...(absent ? [say("body.answers.absent")] : [])].join(" "),
    ].join("\n\n");
    return literalClaimMatch(laid, a.neverClaim) === null ? laid : null;
  };

  const counts = a.rows.map((row) => ({ ...row, count: reads.filter((read) => (row.own ? read.own : read.others.some((domain) => isOwnDomain(domain, row.domain)))).length }));
  // The scan does not keep which rivals it looked for by name, so none found is unknown and never a 0; its links are all kept.
  const known = counts.filter((row) => row.own || by === "linked" || row.count > 0);
  const ours = counts.find((row) => row.own)?.count ?? 0;
  if (ours > 0 && known.some((row) => !row.own && ours >= row.count)) {
    return block(by === "named" ? "body.answers.named.heading" : "body.answers.linked.heading", by === "named" ? "body.answers.named" : "body.answers.linked", "body.table.option", known.map((row) => [row.name, of(row.count)]), known.length < counts.length);
  }

  if (!a.list) return null;
  // A page never sends its reader to a competitor. Of a local trade the scan knows only a few, so there a site stands only
  // where it is a known platform or public body, or the scan's own results show it listing or reporting on others.
  const theirs = [...a.rivals, ...a.rows, ...(report.rivals.kind === "unmeasured" ? [] : report.rivals.value)].map((rival) => rival.domain);
  const reading = sourceReadingOf(report, theirs);
  const sources = new Set(report.serps.flatMap((serp) => (serp.kind === "unmeasured" ? [] : serp.value.organic)).filter((row) => isSourceRow(row, reading)).map((row) => registrableDomain(row.domain)));
  const outside = (host: string): string[] => {
    const site = registrableDomain(host);
    return site === null || isGoogleHost(site) || isOwnDomain(site, ownOf(report)) || theirs.some((domain) => isOwnDomain(site, domain)) || (reading.local && !isSourceHost(site) && !sources.has(site)) ? [] : [site];
  };
  const linked = new Map<string, Read["engine"][]>();
  for (const read of reads) for (const site of new Set(read.cited.flatMap(outside))) linked.set(site, [...(linked.get(site) ?? []), read.engine]);
  const top = [...linked].filter(([, by]) => by.length >= MEASURED_PAGE.siteShare * reads.length).sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b)).slice(0, MEASURED_PAGE.sites);
  if (top.length < 2) return null;
  return block("body.answers.sites.heading", "body.answers.sites", "body.answers.site", top.map(([site, by]) => [site, engines.length > 1 && new Set(by).size === 1 ? `${of(by.length)} (${say("body.answers.onlyIn", { engine: label(by[0]!) })})` : of(by.length)]), false);
}
