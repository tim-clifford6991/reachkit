// SPEC §7 — what the hard rules read of a page, and the one pass over it: the checks and the
// repairs code can make. Built here once so a page as written and a stored page re-checked
// (`../recheck.ts`) are read by the same inputs.
import { CLAIM_WORDS, DATED_AFTER_DAYS, TITLE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import type { Opportunity } from "@/lib/opportunities";
import { contentTypeOf } from "@/lib/opportunities/content-type";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { pageTypeOf } from "@/lib/opportunities/page-type";
import { answerOf, pageSentences, stillAsked, type FitVerdict, type Instead } from "../claims/fit";
import { lengthRangeFor, typeLength } from "../length";
import { sourcesNeed } from "../templates";
import { runHardRules, type BatteryOutcome } from "../rules";
import { namedRivals } from "../rules/rivals";
import { pricesAfterSaving } from "../rules/figures";
import { answerBoxOf } from "../rules/blocks";
import { headingsOf, renderOf, sentencesOf } from "../rules/text";
import type { HardRule, SiteRuleInputs } from "../rules/types";
import type { SiteFacts } from "../store";
import type { StoredReport } from "@/lib/scan/report";
import { siteZone } from "@/lib/scan/weekly/week";
import { localeTag } from "@/lib/locale/locales";
import { PAGE_LOCALE } from "@/lib/publish/render/byline";
import { voiceLength } from "../voice/register";
import { fitDescription, type LaidSection } from "./compose";
import { inPlace } from "../fact";
import type { SourcedFact } from "./grounding";
import { ageDays } from "./claims";
import { sourcingUrls } from "./original";
import { packStatements, type ContextPack, type PackClaim } from "./pack";
import { fittedTemplate } from "../standard";
import { repairable, repairRecorded, repairRecordOf, sentencesFor, withInstead, type Correction, type RepairInputs, type RepairRecord } from "./repair";
import { stops } from "../record";
import { reportFactsAllowed } from "./report-scope";
import { withSources } from "./sources";
import { datesOf } from "./dated";
import { comparisonTable, withTableSums } from "./table";
import { targetOf, titleRuleFor } from "./title";
import type { FaqEntry } from "./write";

/** The site as the rules read it. The one name the product holds for the business is the brand the profile measured
 *  off their own home page: what the site calls itself. */
export function siteRulesOf(site: Pick<SiteFacts, "domain" | "doNotClaim" | "rivals" | "timeZone">, report: StoredReport, young = false): SiteRuleInputs {
  const businessName = report.market.kind === "unmeasured" ? null : (report.market.value.profile.brandTokens[0] ?? null);
  return { businessName, domain: site.domain, doNotClaim: site.doNotClaim, rivals: site.rivals, timeZone: site.timeZone, ...(young ? { young } : {}) };
}

/** What one page's checks read that its words do not change: its pack, its type and the customer's own sets. */
export function batteryBasis(a: {
  pack: ContextPack;
  opportunity: Opportunity;
  site: SiteRuleInputs;
  /** The customer's own passages, each with the page it was read on. */
  facts: readonly SourcedFact[];
  /** The passage the page stands on (§8 hard rule 1), absent where it stands on research alone. */
  grounding?: SourcedFact;
  demoPhrases?: readonly string[];
  /** The customer's own edit: their word on their business needs no fit check, and any allowed passage of their site
   *  sources a figure, since they were never held to the ones the pack picked. */
  ownWords?: true;
  /** A stored page whose claims were never judged. */
  unjudged?: true;
}) {
  const { site } = a;
  let { pack } = a;
  // A comparison written as another type for want of two rivals compares nobody, so it is told to
  // answer, not to compare.
  const becameQa = pack.type !== "listicle" && contentTypeOf(a.opportunity) === "listicle";
  const typed = pageTypeOf(a.opportunity);
  const pageType = becameQa && typed === "market_comparison" ? "answer" : typed;
  // Owner Q9/D: a product page keeps its type's former length and sections.
  const kept = pageType === "product";
  const whole = fittedTemplate(pack, kept);
  // The listicle's table, laid out from the pack before a word is written. The writer is handed the
  // same one (`./write.ts`).
  const table = pack.type === "listicle" && whole.blocks.table !== undefined ? comparisonTable(pack, whole.blocks.table.rivals) : null;
  // The writer is handed the table, so a sentence that repeats one of its sums is as sourced as the table's own.
  pack = withTableSums(pack, table);
  // A page's length follows the options or gaps it covers.
  const covered = table !== null ? table.options.length + (table.baseline === null ? 0 : 1) : (pack.gaps?.length ?? 0);
  // A kept page's own range ignores what it covers, but the room its pack fills counts its options (it has no gap sections).
  // The first page's own length already follows what its pages say.
  const rangeOf = (fitted: boolean) => pack.first !== undefined ? typeLength(whole) : lengthRangeFor(whole, { questions: pack.questions.length, covered: kept && (!fitted || table === null) ? 0 : covered, voice: voiceLength(pack.voice), kept, fitted });
  const held = rangeOf(false);
  const fitted = rangeOf(true);
  /** What `cites_market` holds the page to, as the writer is told it. */
  const citesMin = sourcesNeed(pack.type, pack.own);
  // The words its outside claims support; a page that cites none stands on the business's own pages.
  const supported = citesMin === 0 ? Infinity : Math.max(CLAIM_WORDS.least, CLAIM_WORDS.each * pack.claims.length);
  // No room: the sections the pack fills, or its claims, leave a ceiling under the type's floor, or none above it, and the page is then never told that floor.
  const roomless = fitted.ceiling < held.floor || held.ceiling <= held.floor;
  const noRoomFor = roomless || supported < held.floor ? held.floor : null;
  const short = noRoomFor !== null;
  // The words the pack has room for against the floor the page is held to; a page written short is held to none.
  const room = short ? null : { have: fitted.ceiling, need: held.floor };
  // A page written short aims at what its claims support; one short of claims alone keeps its type's ceiling, so no page already written is newly over it.
  const scale = Math.min(1, supported / Math.max(1, fitted.ceiling));
  const length = short ? { ...(roomless ? fitted : held), floor: 0, target: Math.round(fitted.target * scale), each: Math.round((fitted.each ?? 0) * scale) } : held;
  const target = targetOf(pack), searches = target.searches;
  const names = [site.businessName ?? "", site.domain.split(".")[0] ?? "", ...site.rivals];
  const passages = [...pack.facts.map((fact) => fact.passage), ...packStatements(pack), ...(pack.profile?.knowledge?.hours ?? []).map((item) => item.text), ...(pack.fitFact === undefined ? [] : [pack.fitFact.passage])];
  const cited = pack.claims.map((claim) => ({ ...claim, readAt: new Date(claim.readAt) }));
  const listAs = { language: pack.locale?.language ?? "en", tag: pack.locale === undefined ? PAGE_LOCALE : localeTag(pack.locale), timeZone: siteZone(site.timeZone) };
  const withList = (markdown: string): string => withSources(markdown, cited, listAs);
  // A stored page laid again keeps the sources its body still links that its pack does not hold.
  const withStoredList = (markdown: string): string => withSources(markdown, cited, listAs, true);
  const ownFacts = a.ownWords === true ? a.facts.map((sourced) => sourced.fact) : [];
  const brief = {
    // A price and a saving one passage states together also settle the price after it.
    facts: [...pack.facts.map(inPlace), ...passages.slice(pack.facts.length), ...ownFacts.map((fact) => fact.passage), ...(pack.type === "offering" ? passages.flatMap((passage) => pricesAfterSaving(passage, listAs.language)) : [])],
    // A planned title's number was read from the titles that rank, so it is handed to the page.
    queries: [...searches, target.question, ...(target.title === undefined ? [] : [target.title])],
    marketFacts: pack.claims.map((claim) => ({ url: claim.url, passage: claim.passage, ...scopeOf(claim) })),
    language: listAs.language,
    ...(pack.answerCounts === undefined ? {} : { answerCounts: pack.answerCounts }),
    // What a figure beside a link may be read from: the customer's pages as read, and the market facts with their page's title.
    sources: [...a.facts.map((sourced) => ({ url: sourced.fact.url, text: sourced.sourceText })), ...pack.claims.map((claim) => ({ url: claim.url, text: [claim.title, claim.passage, ...(claim.sums ?? [])].join("\n") }))],
    // The report's own sentences, withheld from every page that is not research.
    ...(reportFactsAllowed(pack.type)
      ? {}
      : {
          reportPassages: a.facts.filter((sourced) => sourced.report === true).map((sourced) => sourced.fact.passage),
        }),
  };
  const factPages = [...pack.facts, ...ownFacts].map((fact) => fact.url);
  return { ...a, pack, factPages, template: whole, length, noRoomFor, short, room, pageType, table, searches, names, passages, withList, withStoredList, brief, citesMin, dated: pack.claims.flatMap((claim) => (claim.timeliness === "dated" && claim.ageAt !== undefined && (ageDays(claim.ageAt, new Date(pack.builtAt)) ?? 0) > DATED_AFTER_DAYS ? [{ url: claim.url, ageAt: claim.ageAt }] : [])) };
}

export type BatteryBasis = ReturnType<typeof batteryBasis>;

/** The page as stage 4 reads it beside its body. */
export interface CheckedPage {
  title: string;
  /** The H1. */
  heading: string;
  description: string;
  sections: readonly LaidSection[];
  faq: readonly FaqEntry[];
}

/** What `required_blocks` reads of the page beside its body. */
export function blockInputs(b: BatteryBasis, page: CheckedPage) {
  const { pack, site } = b;
  return {
    template: b.template,
    sections: page.sections,
    length: b.length,
    faq: page.faq,
    questions: pack.questions,
    domain: site.domain,
    // The rivals the verdict may name as the better pick. Never the baseline, which no verdict may
    // choose.
    ...(b.table === null ? {} : { rivals: b.table.options.slice(1) }),
    ...(b.table?.baseline == null ? {} : { baseline: b.table.baseline }),
    // A step that names the business is its own.
    businessName: site.businessName,
  };
}

/** The heading of the section whose table code lays out, where the page has one. */
export const tabledHeading = (template: BatteryBasis["template"], sections: readonly LaidSection[]): string | undefined =>
  sections.find((section) => template.sections.find((slot) => slot.key === section.key)?.block === "table")?.heading;

/** Everything `runHardRules` is handed for one text of the page: the writer's words, and `laid`, the page code lays
 *  out of them. `settled` is the page after its fix call, whose title no longer stops it for want of a specific. */
export function batteryInputs(b: BatteryBasis, page: CheckedPage, markdown: string, settled = false, fit?: FitVerdict, laid?: string) {
  const { pack, site } = b;
  return {
    ...(fit === undefined ? {} : { fit }),
    markdown,
    ...(laid === undefined ? {} : { laid }),
    title: page.title,
    description: page.description,
    faq: page.faq,
    pageType: b.pageType,
    // SPEC §0 *Stop: unsupported*: the one model judgement, on every page whose business is known.
    ...(b.ownWords !== true && b.unjudged !== true && pack.profile !== null && (pack.first !== undefined || pack.profile.knowledge !== undefined)
      ? { knowledge: pack.profile, market: pack.business.market, ...(pack.first !== undefined ? { question: pack.target.question } : { holds: pack.type === "listicle" }) }
      : {}),
    site,
    grounded: b.grounding?.fact ?? null,
    sourceText: b.grounding?.sourceText ?? "",
    brief: b.brief,
    factPages: b.factPages,
    blocks: blockInputs(b, page),
    titleRule: { ...titleRuleFor(pack, { description: page.description, sections: page.sections }), settled },
    // A Q&A's questions are each their own.
    distinctHeadings: pack.type === "qa",
    // A how-to or a Q&A links the outside pages it is built from. A list or comparison's number
    // counts only pages that are not a compared product's own.
    ...(b.citesMin > 0 ? { cites: { claimUrls: sourcingUrls(pack.type === "listicle" ? pack.claims.filter((claim) => claim.product === undefined && claim.tier !== "vendor" && claim.tier !== "wire") : pack.claims), min: b.citesMin } } : {}),
    heading: page.heading,
    ...(b.demoPhrases === undefined ? {} : { demoPhrases: b.demoPhrases }),
    // How the page reads. A passage stated word for word is not the writer's, and the page's own
    // subject may be said as often as it needs.
    prose: {
      language: pack.locale?.language ?? "en",
      passages: [...pack.facts.map((fact) => fact.passage), ...pack.claims.map((claim) => claim.passage)],
      dated: b.dated,
      subjects: [...b.searches, ...b.names.filter((name) => name !== ""), ...pack.claims.map((claim) => claim.title), ...pack.links.map((link) => link.label)],
    },
  };
}

/** One page through stage 4. The rules read the writer's words (`written`), and the page-level ones
 * the page `lay` makes of them, so a line code laid is never read as the writer's. The repairs
 * code can make edit the writer's words, which are laid out again, and are kept only where the
 * page then passes or fails fewer checks, or fewer that stop it, and no new one. A fit check that
 * could not run fails every business sentence, which its drop then removes. Each rule the first
 * check failed is added to `broken`. `mayRewrite`: the free first page has its fix call left, so a claim that goes too far is put
 * right there. Its short answer is never mended here, whichever check refused a sentence of it: that is the fix call's, and after it the page stops. After it, what still goes too far is left out, and a description that does is the short answer or none. What is
 * left is judged once more, for words read otherwise where others are gone, and stands only if nothing in it is refused. A stored page has no parts: it is read as it stands, and a
 * repair lays its sources list again. Where the repairs are not kept together, the page starts from the others where those
 * hold alone, and each line that goes too far is put right by itself, and stands where the page then fails no stop it did not fail before. */
export async function checkPage(
  c: CostContext,
  b: BatteryBasis,
  given: CheckedPage,
  written: string,
  at: { siteId: string; draftId: string; broken?: Set<HardRule>; fit?: FitVerdict; mayRewrite?: boolean; lay?: (writer: string) => string },
  settled = false
) {
  const lay = at.lay ?? b.withStoredList;
  let page = given;
  const read = (text: string, laid: string, fit?: FitVerdict) => runHardRules(c, batteryInputs(b, page, text, settled, fit, laid));
  let writer = written;
  let markdown = at.lay?.(written) ?? written;
  let outcome: BatteryOutcome = await read(writer, markdown, at.fit);
  for (const failure of outcome.failed) at.broken?.add(failure.rule);
  const repairs: RepairRecord[] = [];
  const inputs = batteryInputs(b, page, writer, settled);
  const reading = (text: string, of: CheckedPage = page) => ({ title: of.title, markdown: text, businessName: b.site.businessName, domain: b.site.domain, titleOwed: (inputs.titleRule.business?.length ?? 0) > 0, faq: of.faq, ...(b.pack.first === undefined ? { meta: of.description } : { description: of.description }) });
  const stopping = (o: BatteryOutcome): Set<HardRule> => new Set(o.failed.filter((failure) => stops(failure)).map((failure) => failure.rule));
  const first = b.pack.first !== undefined;
  const refused = first && outcome.fit.state === "failed" ? outcome.fit : null;
  // The free first page is not mended by a judgement that never came, before the fix that is to rewrite it, or where its answer is what was refused.
  const instead = outcome.fit.state === "unrun" ? undefined : outcome.fit.instead;
  const tried = refused !== null && (refused.notRun === true || at.mayRewrite === true || refused.unanswered === true) ? [] : repairable(outcome.failed, instead !== undefined);
  if (tried.length > 0) {
    const named = stillAsked(outcome.fit, reading(writer));
    const mending: RepairInputs = {
        brief: b.brief,
        sources: b.brief.sources,
        rivals: b.site.rivals,
        domain: b.site.domain,
        products: [{ domain: b.site.domain, name: b.site.businessName }, ...namedRivals(b.site.rivals, b.pack.business.market), ...b.pack.products, ...b.pack.claims.flatMap((claim) => registrableDomain(claim.url) ?? []).map((domain) => ({ domain }))],
        prose: inputs.prose,
        doNotClaim: b.site.doNotClaim,
        tabled: tabledHeading(b.template, page.sections),
        // The sentences the fit check named.
        ...(named.state === "failed" ? { fit: named.sentences } : {}),
        ...(b.pack.first === undefined ? {} : { judgedAgain: true as const }),
        ...(instead === undefined ? {} : { instead }),
      };
    const mended = repairRecorded(writer, tried, mending);
    const corrected: Correction[] = [...(mended.corrected ?? [])];
    const beside = (body: { markdown: string; corrected?: readonly Correction[] }, using: RepairInputs, into: Correction[]) => besideBody(given, body, (text) => {
      const put = withInstead(text, using);
      into.push(...put.corrected);
      return put.markdown.trim();
    });
    if (instead !== undefined) page = beside(mended, mending, corrected);
    /** The page as given with these lines put right and these rules repaired, and what the rules say of it. */
    const rightWith = async (some: Instead, rules: readonly HardRule[]) => {
      const using = { ...mending, instead: some }, body = repairRecorded(written, rules, using), made = [...(body.corrected ?? [])], put = beside(body, using, made);
      const now = await runHardRules(c, batteryInputs(b, put, body.markdown, settled, stillAsked(outcome.fit, reading(body.markdown, put)), lay(body.markdown)));
      return { writer: body.markdown, page: put, corrected: made, dropped: body.dropped, outcome: now };
    };
    const answer = answerOf(writer), said = answerOf(mended.markdown);
    const untouched = !first || (said.join(" ") === answer.join(" ") && !outcome.failed.some((failure) => tried.includes(failure.rule) && sentencesFor(mended.markdown, failure, b.brief, "", []).some((sentence) => said.includes(sentence))));
    const repaired = untouched ? mended.markdown : writer;
    if (first && untouched && named.state === "failed" && sentencesOf(page.description).some((sentence) => named.sentences.includes(sentence.text))) {
      const answer = renderOf(answerBoxOf(repaired) ?? "").trim();
      page = { ...page, description: [...answer].length <= TITLE.description.max ? answer : "" };
    }
    // The verdict stands for the sentences the repaired page still asks about; no fit call is bought again, but for the free first page.
    const fit = first ? undefined : stillAsked(outcome.fit, reading(repaired));
    const again = (repaired === writer && page === given) || (first && headingsOf(repaired).length === 0) ? null : await read(repaired, lay(repaired), fit);
    for (const rule of tried) repairs.push(repairRecordOf(rule, untouched ? mended.dropped[rule] : undefined, repaired, again?.failed ?? null, b.site.rivals));
    const headingsKept = outcome.fit.state === "failed" ? outcome.fit.sentences.filter((sentence) => headingsOf(writer).includes(sentence)) : [];
    const narrower = (before: Set<HardRule>, now: Set<HardRule>): boolean => now.size < before.size && [...now].every((rule) => before.has(rule));
    const all = (o: BatteryOutcome): Set<HardRule> => new Set(o.failed.map((failure) => failure.rule));
    const better = (now: BatteryOutcome): boolean => narrower(all(outcome), all(now)) || narrower(stopping(outcome), stopping(now));
    // A line that went too far is put right on a good page though the page is then short of a block, which only warns.
    const fewer = again !== null && (better(again) || (instead !== undefined && outcome.passed && again.passed));
    const others = tried.filter((rule) => rule !== "fit_claim"), alone = instead === undefined || others.length === 0 ? null : await rightWith({}, others);
    let made = corrected, stands = alone !== null && better(alone.outcome) && (alone.outcome.passed || !outcome.passed) ? alone : null;
    /** No stop that the page has not without a line put right. */
    const addsNone = (now: BatteryOutcome): boolean => [...stopping(now)].every((rule) => stopping(stands?.outcome ?? outcome).has(rule));
    if (again !== null && fewer && (again.passed || !outcome.passed) && (instead === undefined || addsNone(again))) {
      writer = repaired;
      markdown = lay(repaired);
      outcome = again;
    } else {
      page = given;
      made = [];
      if (instead !== undefined) {
        let kept: Instead = {};
        const rules: HardRule[] = ["fit_claim", ...(stands === null ? [] : others)];
        for (const [from, to] of Object.entries(instead)) {
          const one = { ...kept, [from]: to }, put = await rightWith(one, rules);
          if (addsNone(put.outcome)) [kept, stands] = [one, put];
        }
        if (stands !== null) ({ writer, page, outcome, corrected: made } = stands);
        markdown = lay(writer);
        repairs.splice(0, repairs.length, ...tried.map((rule) => repairRecordOf(rule, stands?.dropped[rule], writer, outcome.failed, b.site.rivals)));
      }
      // A last look that never came is no verdict on the page, and is asked again.
      if (first && again !== null && "notRun" in again.fit) outcome = again;
    }
    if (instead !== undefined) repairs.splice(repairs.findIndex((repair) => repair.rule === "fit_claim"), 1, standing(instead, made, pageSentences(reading(writer))));
    console.log(JSON.stringify({ event: "draft_repaired", siteId: at.siteId, draftId: at.draftId, repairs, ...(headingsKept.length === 0 ? {} : { headingsKept }) }));
  }
  return { writer, markdown, description: page.description, sections: page.sections, faq: page.faq, outcome, repairs };
}

/** What became of each sentence the claims check named, read off the page that is kept: put right, left out, or still there. */
function standing(instead: Instead, made: readonly Correction[], now: readonly string[]): RepairRecord {
  const on = new Set(now), left = Object.keys(instead).filter((from) => on.has(from));
  const corrected = [...new Map(made.map((each) => [each.from, each])).values()].filter((each) => !on.has(each.from) && sentencesOf(each.to).every(({ text }) => on.has(text)));
  const dropped = Object.keys(instead).filter((from) => !on.has(from) && !corrected.some((each) => each.from === from));
  return { rule: "fit_claim", cleared: left.length === 0, ...(dropped.length === 0 ? {} : { dropped }), ...(corrected.length === 0 ? {} : { corrected }), ...(left.length === 0 ? {} : { left: [{ rule: "fit_claim", sentences: left }] }) };
}

/** What stands beside the body, put right by the verdict that put the body right: the FAQ's answers, the description, which where
 *  nothing is left of it is the short answer, and the sections' names. */
function besideBody(page: CheckedPage, mended: { markdown: string; corrected?: readonly Correction[] }, right: (text: string) => string): CheckedPage {
  const answer = renderOf(answerBoxOf(mended.markdown) ?? "").trim(), said = right(page.description);
  return {
    ...page,
    description: said === page.description.trim() ? page.description : fitDescription(said === "" ? answer : said, answer),
    sections: page.sections.map((section) => ({ ...section, heading: mended.corrected?.find((each) => each.from === section.heading)?.to ?? section.heading })),
    faq: page.faq.map((entry) => ({ ...entry, answer: right(entry.answer) })).filter((entry) => entry.answer !== ""),
  };
}

/** What a market fact says of a rival beyond its words: its kind, the rival it is from or about,
 * and the plan it is true of. */
export function scopeOf(claim: PackClaim): { kind: string; product?: string; about?: string; plan?: string | null; sums?: readonly string[] } {
  return {
    kind: claim.kind,
    ...(claim.product === undefined ? {} : { product: claim.product }),
    ...(claim.about === undefined ? {} : { about: claim.about }),
    ...(claim.plan === undefined ? {} : { plan: claim.plan }),
    ...(claim.sums === undefined ? {} : { sums: claim.sums }),
  };
}

/** A market fact as the page's row keeps it: its words, page, scope and the source's own dates. */
export const storedClaim = (claim: PackClaim) => ({ passage: claim.passage, url: claim.url, title: claim.title, readAt: claim.readAt, ...scopeOf(claim), ...datesOf(claim) });
