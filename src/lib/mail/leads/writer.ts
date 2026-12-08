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
import { pickTitle } from "@/lib/generate/rules/title";
import { pageTitle } from "@/lib/presentation/page-title";
import { runHardRules } from "@/lib/generate/rules";
import { renderOf } from "@/lib/generate/rules/text";
import { contentTypeOf, type ContentType } from "@/lib/opportunities/content-type";
import { pageTypeOf } from "@/lib/opportunities/page-type";
import { readDomainText, type MeasuredText } from "@/lib/measure/text";
import { freePageOpportunity, proposedFreePage } from "@/lib/opportunities/free-page";
import { readStoredReport, type StoredReport } from "@/lib/scan/report";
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

export const writeLeadPage: DraftWriter = async (a) => {
  const report = await reportOf(a.scanId);
  const pick = report === null ? null : proposedFreePage(report);
  if (report === null || pick === null || report.market.kind === "unmeasured") {
    log({ leadId: a.leadId, outcome: "no_pick" });
    return FAILED;
  }
  const opportunity = freePageOpportunity(report, pick);
  // Stage 1: the page's type, read off its row.
  const decided = contentTypeOf(opportunity);
  if (decided === null) return FAILED;

  const pages = await readDomainText(report.domain, { customerOnly: true });
  const facts = factsOf(pages, (await readSiteProfile(report.domain).catch(() => null))?.inventory ?? []);
  const grounding = facts[0];
  // §8 hard rule 1 with nothing to stand on: the page cannot pass.
  if (grounding === undefined) {
    log({ leadId: a.leadId, outcome: "rules", failed: "grounding" });
    return REFUSED;
  }

  const profile = report.market.value.profile;
  const businessName = profile.brandTokens[0] ?? null;
  const rivals = report.rivals.kind === "unmeasured" ? [] : report.rivals.value.map((rival) => rival.domain);
  const site = { businessName, domain: report.domain, doNotClaim: [], rivals };

  // Stage 2: the pack. No confirmed profile: a lead has nobody who could confirm, and the crawl's reading would put words in their mouth.
  const packOf = (type: ContentType) =>
    buildPack({
      type,
      opportunity,
      site,
      category: profile.category,
      byline: businessName,
      voice: null,
      profile: null,
      facts,
      research: storedAsk(report, targetSearches(opportunity)),
      report,
      sitePages: [],
      links: [],
      now: new Date(),
    });
  // SPEC §2: a pack short of its type's template writes a Q&A, held to what the template asks, never to what a new page must add.
  // A how-to needs outside sources a lead's pack never holds (SPEC §7), so its page is the Q&A, held to every need but those sources.
  const lacks = (built: ReturnType<typeof packOf>) => (built.type === "qa" ? built.missing.filter((need) => need !== "outside_sources") : built.missing);
  const first = packOf(decided);
  const pack = lacks(first).length === 0 || decided === "qa" ? first : packOf("qa");
  if (lacks(pack).length > 0) {
    log({ leadId: a.leadId, outcome: "pack_short", type: pack.type, missing: lacks(pack).join(",") });
    return REFUSED;
  }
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
        names: [businessName ?? "", report.domain.split(".")[0] ?? "", ...rivals],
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
      return { written: true, title: laid.body.title, markdown };
    }
  );
};

function stepFailed(leadId: string, step: string): WriteResult {
  log({ leadId, outcome: "step_failed", step });
  return FAILED;
}
