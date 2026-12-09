// SPEC §2 · §8 — the lead's first page. A lead has no site, so `generateDraft` cannot run; this runs §7's stages with no rule of its own.
// The pack is the domain's own passages and stored report: no knowledge base, answers or research. One write call under `CAPS.FREE_C`,
// ledgered against the scan, with no fix call. Nothing is stored here: `deliverFirstPage` stores the page on the scan.
import { BATTERY, PACK } from "@/lib/config/constants";
import { withCostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { bodyWords, lengthRangeFor } from "@/lib/generate/length";
import { packStatements, targetSearches } from "@/lib/generate/pipeline";
import { layoutPage, withClosing } from "@/lib/generate/pipeline/compose";
import { sitePassages, type SourcedFact } from "@/lib/generate/pipeline/grounding";
import { buildPack } from "@/lib/generate/pipeline/pack";
import { fittedTemplate } from "@/lib/generate/standard";
import { storedAsk } from "@/lib/generate/pipeline/research";
import { completeTables } from "@/lib/generate/pipeline/sources";
import { titleRuleFor } from "@/lib/generate/pipeline/title";
import { writePage } from "@/lib/generate/pipeline/write";
import { urlKey } from "@/lib/generate/links/select";
import { inlineText, parseMarkdown } from "@/lib/publish/render/markdown";
import { pickTitle } from "@/lib/generate/rules/title";
import { pageTitle } from "@/lib/presentation/page-title";
import { runHardRules } from "@/lib/generate/rules";
import { renderOf } from "@/lib/generate/rules/text";
import { contentTypeOf } from "@/lib/opportunities/content-type";
import { pageTypeOf } from "@/lib/opportunities/page-type";
import { readDomainText, type MeasuredText } from "@/lib/measure/text";
import { freePageOf, freePageOpportunity, freePagePicks } from "@/lib/opportunities/free-page";
import { askedOf, readStoredReport, type StoredReport } from "@/lib/scan/report";
import { readSiteProfile } from "@/lib/site-profile/store";
import type { DraftWriter } from "./ports";
import { leadStore } from "./store";

type WriteResult = Awaited<ReturnType<DraftWriter>>;

const FAILED: WriteResult = { written: false, refused: false };
const REFUSED: WriteResult = { written: false, refused: true };

function log(a: Record<string, string | number | boolean>): void {
  // Outcome and step only — never the page, a passage or an address.
  console.log(JSON.stringify({ event: "lead_page_written", ...a }));
}

async function reportOf(scanId: string): Promise<StoredReport | null> {
  const read = await leadStore().scanReport(scanId);
  if (!read.ok || read.report === null) return null;
  try {
    return readStoredReport(read.report);
  } catch {
    return null;
  }
}

/** The domain's own passages in the crawl's read order, the home page's links first; a page the
 *  inventory does not list follows, freshest first. */
function factsOf(pages: readonly MeasuredText[], inventory: readonly { url: string }[]): SourcedFact[] {
  const address = (url: string) => url.replace(/\/+$/, "");
  const order = new Map(inventory.map((row, i) => [address(row.url), i]));
  const at = (page: MeasuredText) => order.get(address(page.url)) ?? order.size;
  const out: SourcedFact[] = [];
  const seen = new Set<string>();
  for (const { page, passages } of sitePassages([...pages].reverse().sort((x, y) => at(x) - at(y)))) {
    for (const passage of passages) {
      if (seen.has(passage)) continue;
      seen.add(passage);
      out.push({ fact: { url: page.url, readAt: page.measuredAt, passage }, sourceText: page.text });
      if (out.length >= PACK.facts) return out;
    }
  }
  return out;
}

/** The free page a lead is offered and the pack it is written from: the first pick whose own site's facts hold a pack, trying
 *  its decided type, then offering, then documentation. The report's card, the mail and the writer read this one. 0¢: `buildPack` is pure. */
export async function offeredPage(report: StoredReport) {
  const picks = freePagePicks(report);
  if (picks.length === 0 || report.market.kind === "unmeasured") return null;
  const pages = await readDomainText(report.domain, { customerOnly: true });
  const facts = factsOf(pages, (await readSiteProfile(report.domain).catch(() => null))?.inventory ?? []);
  const profile = report.market.value.profile;
  const rivals = report.rivals.kind === "unmeasured" ? [] : report.rivals.value.map((rival) => rival.domain);
  const site = { businessName: profile.brandTokens[0] ?? null, domain: report.domain, doNotClaim: [], rivals };
  // §8 hard rule 1: with no fact to stand on, no page can pass.
  for (const pick of facts.length === 0 ? [] : picks) {
    const opportunity = freePageOpportunity(report, pick);
    const decided = contentTypeOf(opportunity);
    for (const type of decided === null ? [] : new Set([decided, "offering", "documentation"] as const)) {
      // No confirmed profile: a lead has nobody who could confirm, and the crawl's reading would put words in their mouth.
      const pack = buildPack({ type, opportunity, site, category: profile.category, byline: site.businessName, voice: null, profile: null, facts, research: storedAsk(report, targetSearches(opportunity)), report, sitePages: [], links: [], now: new Date() });
      if (pack.missing.length === 0) return { card: freePageOf(report, pick), opportunity, pack, pages, grounding: facts[0]!, site };
    }
  }
  return null;
}

/** The only pick of a free-page card, once per pass so a report view walks nothing: an unmeasured report keeps its card, a walk that cannot read the text the ranked one. */
export async function offeredCard(report: StoredReport): Promise<StoredReport["freePage"]> {
  if (report.questions.kind === "unmeasured" || report.market.kind === "unmeasured") return report.freePage;
  // Only a free pass has just stored the free-scan text a lead's page is written from; any other pass keeps the ranked card, as before.
  if (report.tier !== "free") return freePageOf(report);
  try {
    return (await offeredPage(report))?.card ?? null;
  } catch (error) {
    console.log(JSON.stringify({ event: "free_page_offer", scanId: report.scanId, outcome: "unread", error: String(error).slice(0, 200) }));
    return freePageOf(report);
  }
}

export const writeLeadPage: DraftWriter = async (a) => {
  const report = await reportOf(a.scanId);
  const offered = report === null ? null : await offeredPage(report);
  if (report === null || offered === null) {
    log({ leadId: a.leadId, outcome: "no_pick" });
    return report === null ? FAILED : REFUSED;
  }
  const { card, opportunity, pack, pages, grounding, site } = offered;
  const type = pack.type;
  // The free page keeps its type's former maximum: its one call is sized to `CAPS.FREE_C`.
  const template = fittedTemplate(pack, true);
  // It is told no floor, only the share of that maximum its sections fill.
  const rangeOf = (fitted: boolean) => lengthRangeFor(template, { questions: pack.questions.length, kept: true, fitted });
  const [told, whole] = [rangeOf(true), rangeOf(false)];
  const length = told === null || whole === null ? null : { ...told, ceiling: whole.ceiling };
  const pageType = pageTypeOf(opportunity);

  return withCostContext(
    { scanId: a.scanId, cap: "FREE", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none" },
    async (cost): Promise<WriteResult> => {
      // Stage 3: one call.
      const written = await writePage(cost, {
        template,
        pack,
        pageType,
        length: length ?? { floor: 0, target: 0, ceiling: Number.MAX_SAFE_INTEGER },
        free: true,
        // Sonnet 5: Opus 5.5 was never measured on a 3 072-token free page, and two attempts at its price pass `FREE_C`.
        tier: "sonnet",
      });
      if (written.kind === "unmeasured") return stepFailed(a.leadId, "write");

      const passages = [...pack.facts.map((fact) => fact.passage), ...packStatements(pack)];
      const laid = layoutPage(written.value, template, {
        facts: passages,
        promises: [],
        queries: targetSearches(opportunity),
        names: [site.businessName ?? "", report.domain.split(".")[0] ?? "", ...site.rivals],
        pickTitle: (proposed, on) => pickTitle(proposed.map((title) => pageTitle(title, pack.locale?.language)), titleRuleFor(pack, on)).chosen,
      });
      const markdown = withClosing(completeTables(laid.body.bodyMarkdown), laid.closing, `https://${report.domain}/`);

      // Stage 4: the checks, no fix call. The type's honesty rule applies as on a paid site (SPEC §7); with no knowledge base, fit decides nothing.
      const outcome = await runHardRules(cost, {
        markdown,
        title: laid.body.title,
        rendered: renderOf(markdown),
        pageType,
        site,
        // A lead has no published pages; its own measured pages are the set not to duplicate.
        comparison: {
          published: [],
          queued: [],
          measured: pages
            .slice(0, BATTERY.MEASURED_PAGES_MAX)
            .map((page) => ({ ref: page.url, title: page.url, rendered: page.text })),
        },
        grounded: grounding.fact,
        sourceText: grounding.sourceText,
        brief: { facts: passages, queries: targetSearches(opportunity) },
        blocks: { template, sections: laid.sections, length, faq: laid.faq, domain: report.domain },
        demoPhrases: pages.flatMap((page) => [...(page.examples ?? [])]),
      });

      if (!outcome.passed) {
        log({ leadId: a.leadId, outcome: "rules", failed: outcome.failed.map((f) => f.rule).join(",") });
        return REFUSED;
      }
      log({ leadId: a.leadId, outcome: "passed", type, words: bodyWords(markdown), warned: outcome.failed.map((f) => f.rule).join(","), costCents: Math.round(cost.spentCents()) });
      return { written: true, title: laid.body.title, markdown, card: card === null ? null : { ...card, ...builtOf(markdown, laid.sections, pack.facts), counts: countsOf(report, pages, pack) } };
    }
  );
};

/** Each H2 as the stored page prints it, with the urls of the pack's facts its section named; a url the pack does not hold is
 *  dropped. Where the H2s and the laid sections do not pair one to one, no notes, never a guess. */
function builtOf(markdown: string, sections: readonly { from?: readonly string[] }[], facts: readonly { url: string }[]) {
  const own = new Map(facts.map((fact) => [urlKey(fact.url) ?? "", fact.url] as const).filter(([key]) => key !== ""));
  const headings = parseMarkdown(markdown).flatMap((block) => (block.kind === "heading" && block.level === 2 ? [inlineText(block.children)] : []));
  if (headings.length !== sections.length) return {};
  return { built: sections.map((section, i) => ({ heading: headings[i]!, from: [...new Set((section.from ?? []).flatMap((url) => own.get(urlKey(url) ?? "") ?? []))] })) };
}

/** What the page was written from, for its mail: the site's pages read, the searches the scan checked, and the passages of the site
 *  handed to the writer (`pack.facts` holds only those). */
function countsOf(report: StoredReport, pages: readonly unknown[], pack: { facts: readonly unknown[] }) {
  return { pagesRead: pages.length, searchesChecked: askedOf(report).searches, factsUsed: pack.facts.length };
}

function stepFailed(leadId: string, step: string): WriteResult {
  log({ leadId, outcome: "step_failed", step });
  return FAILED;
}
