// scripts/page/run.ts — `npm run page` (SPEC §7, D43): one page, through the
// product's own five stages, from a site's production data.
//
// # What it reads
//
// `scripts/page/snapshot/<domain>.json` is the site's production rows as one
// file — this box's database key is a placeholder, so they are exported
// through the Supabase connector:
//
//   * `report`, `scan`, `siteProfile`, `site`, `market` — the stored rows;
//   * `pages` — the pages the site's scans read, the latest read of each
//     address and no sitemap: title, h1 and text through the product's
//     `visibleText`, `examples` from its `prose`;
//   * `knowledge` — `site_profiles.knowledge` and the founder's answers
//     (`business_edits.answers`), where the site has them;
//   * `written` — the pages ReachKit wrote for the site that are live
//     (`drafts` in `published`): title, address, type, question and text.
//
//   select id, tier, status, finished_at, report from scans
//     where domain = '<domain>' and report is not null
//     order by (status = 'done') desc, finished_at desc limit 1;
//   select site_name, products, claims, voice from site_profiles where domain = '<domain>';
//   select voice_text, do_not_claim, country, language, market from sites where domain = '<domain>';
//   select f.payload->>'url' as url, f.payload->>'readAt' as "readAt", f.payload->>'html' as html
//     from fetches f join scans s on s.id = f.scan_id
//     where f.source = 'egress.safeFetch' and s.domain = '<domain>' and f.payload ? 'html';
//
// # What it does
//
//   1. **Decide**: `--type` names the type; `--topic` names the question,
//      else the type's own default topic.
//   2. **Context pack**: the research step runs live (its reads, its one
//      search, at most two model calls, and for current insights the one
//      that judges its news) and the pack is built by the
//      product's `buildPack`. The research is cached under
//      `.review/page/packs/` and a rerun reuses it unless `--fresh`; the
//      pack is built from it every run. `--pack-only` stops here.
//   3–4. **Write and check**: the product's `generateDraft`, against an
//      in-memory store. Nothing reaches a database or a destination.
//
// It prints the page's path, each check's result and the cost, and writes
// the page as Markdown and its pack as JSON under `--out`.
import { DEFAULT_LOCALE, localeOf, type Language } from "@/lib/locale/locales";
import { slugify } from "@/lib/opportunities/derive/candidate";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { RESEARCH, RESEARCH_COLLECT } from "@/lib/config/constants";
import { bodyWords } from "@/lib/generate/length";
import { knownLinkTargets, siteLinkTargets } from "@/lib/generate/links/select";
import { generateDraft, targetSearches, type GenerateOutcome } from "@/lib/generate/pipeline";
import { allowedFacts, readAllFacts } from "@/lib/generate/pipeline/grounding";
import { findSources, type Finding } from "@/lib/generate/pipeline/find";
import { buildPack, type ContextPack } from "@/lib/generate/pipeline/pack";
import { newsReads, ownersNeeded, researchMarket, storedAsk, type MarketResearch } from "@/lib/generate/pipeline/research";
import { serpNews } from "@/lib/vendors/dataforseo";
import { readRecordedRules, readRecordedVerdict } from "@/lib/generate/record";
import { HARD_RULES } from "@/lib/generate/rules/types";
import { storeScope, type DraftInsert, type DraftPatch, type DraftRow, type GenerateStore } from "@/lib/generate/store";
import { TEMPLATES } from "@/lib/generate/templates";
import { readingInForce, writingMarket } from "@/lib/generate/voice/market";
import { promptProfile } from "@/lib/generate/voice/profile-block";
import { parseStoredMarket } from "@/lib/market/infer/stored";
import { measured } from "@/lib/measure/measured";
import { CONTENT_TYPES, type WrittenType } from "@/lib/opportunities/content-type";
import type { Opportunity, OpportunityType } from "@/lib/opportunities/types";
import { readStoredReport } from "@/lib/scan/report";
import { confirmedProfile } from "@/lib/site-profile/business/confirm";
import { NO_EDITS } from "@/lib/site-profile/business/types";
import { knowledgeBase, knowledgeIsEmpty } from "@/lib/site-profile/knowledge/merge";
import type { FounderAnswers, StoredKnowledge } from "@/lib/site-profile/knowledge/types";
import { derivePurpose } from "@/lib/site-profile/purpose";
import type { InventoryRow, VoiceSummary } from "@/lib/site-profile/types";
import { cents } from "../lib/money.mjs";
import { pageLedger } from "./ledger";
import { servePages } from "./measured-text";

export interface Options {
  root: string;
  site: string;
  type: string;
  topic: string | null;
  fresh: boolean;
  /** Stop after stage 2: build the pack and print it, with no write call. */
  packOnly: boolean;
  outDir: string;
  capCents: number;
}

/** A site's production rows, as `npm run page` reads them. */
interface PageSnapshot {
  domain: string;
  /** The scan whose report this is. */
  scan: { id: string; tier: string; status: string; finishedAt: string };
  report: unknown;
  siteProfile: { siteName: string | null; products: string[]; claims: string[]; voice: VoiceSummary | null } | null;
  /** An absent `country` and `language` is the United States in English. */
  site: { voiceText: string | null; doNotClaim: string[]; country?: string | null; language?: string | null } | null;
  /** `sites.market`: the market the site holds now, which the report's own reading may be older than. */
  market?: unknown;
  pages: { url: string; readAt: string; title: string; h1: string; text: string; examples?: string[] }[];
  knowledge?: { stored: StoredKnowledge; answers: FounderAnswers };
  written?: { title: string; url: string; type: OpportunityType; question: string | null; markdown: string }[];
}

/** The crawl's inventory, as the link selector reads it. */
function inventoryOf(snapshot: PageSnapshot): InventoryRow[] {
  return snapshot.pages.map(({ url, title, h1 }) => ({ url, title, h1, purpose: derivePurpose({ url, title, h1 }) }));
}

interface CachedResearch {
  research: MarketResearch;
  researchCents: number;
}

/** A cached claim's read date, as a date again. */
function reviveResearch(cached: CachedResearch): CachedResearch {
  return { ...cached, research: { ...cached.research, facts: cached.research.facts.map((fact) => ({ ...fact, readAt: new Date(fact.readAt) })) } };
}

const COLLECT_MS = RESEARCH_COLLECT.rounds * RESEARCH_COLLECT.stepMs;
const SITE_ID = "00000000-0000-4000-8000-000000000001";
const slugOf = (text: string): string => slugify(text).slice(0, 60);

/** Each type's topic where `--topic` names none, in the site's language. */
const DEFAULT_TOPIC: Readonly<Record<Language, (category: string) => Record<WrittenType, string>>> = {
  en: (category) => ({ listicle: `best ${category} tools`, how_to: `how to choose ${category}`, documentation: `what is ${category}`, research: `${category} statistics`, qa: `${category} questions`, insights: `${category} news`, offering: `${category} prices` }),
  de: (category) => ({ listicle: `beste ${category}`, how_to: `wie finde ich ${category}`, documentation: `was ist ${category}`, research: `${category} statistik`, qa: `${category} fragen`, insights: `${category} neuigkeiten`, offering: `${category} preise` }),
};

/** The opportunity type a tested page is written as: a new page for its question. */
const OPPORTUNITY_TYPE: Readonly<Record<WrittenType, OpportunityType>> = {
  listicle: "listed_page",
  how_to: "keyword_page",
  documentation: "keyword_page",
  research: "keyword_page",
  qa: "answer_page",
  insights: "keyword_page",
  offering: "keyword_page",
};

export function memoryStore(snapshot: PageSnapshot, report: ReturnType<typeof readStoredReport>): GenerateStore {
  const rows = new Map<string, DraftRow>();
  let next = 0;
  return {
    async siteFacts() {
      return null;
    },
    async latestReport() {
      return report;
    },
    async insertDraft(row: DraftInsert) {
      next += 1;
      const id = `${snapshot.domain}-${next}`;
      rows.set(id, {
        id,
        site_id: row.site_id,
        opportunity_id: row.opportunity_id,
        state: row.state,
        title: row.title,
        body_md: row.body_md,
        meta: row.meta ?? null,
        grounded_fact: row.grounded_fact,
        attribution: row.attribution,
        hard_rule_attempts: 0,
        rule_failures: null,
        claim_check: null,
        cost_cents: 0,
        scheduled_for: row.scheduled_for,
        veto_deadline: null,
        created_at: new Date().toISOString(),
      });
      return id;
    },
    async patchDraft(draftId: string, patch: DraftPatch) {
      const existing = rows.get(draftId);
      if (existing !== undefined) rows.set(draftId, { ...existing, ...patch } as DraftRow);
    },
    async draftById(draftId: string) {
      return rows.get(draftId) ?? null;
    },
    async siteInventory() {
      return inventoryOf(snapshot);
    },
    async knownPages() {
      return [];
    },
    async clusterPages() {
      return [];
    },
    async draftOnDate() {
      return false;
    },
    async leftPages() {
      return [];
    },
    async writingVoice() {
      return null;
    },
    async liveVersionAt() {
      return null;
    },
    async livePages() {
      return [];
    },
    async lastMetaOfType() {
      return null;
    },
  };
}

function describe(outcome: GenerateOutcome): string {
  if (outcome.ok) return "passed";
  if (outcome.reason === "rules") return `stopped by: ${outcome.failed.map((failure) => failure.rule).join(", ")}`;
  return `step failed: ${outcome.step}`;
}

export async function main(opts: Options): Promise<number> {
  // The types as the spec spells them are read too: `how-to`, `current-insights`.
  const asked = opts.type.replace(/-/g, "_").replace(/^current_/, "");
  const type = CONTENT_TYPES.find((known) => known === asked);
  if (type === undefined) throw new Error(`--type must be one of ${CONTENT_TYPES.join(", ")}.`);
  const file = path.join(opts.root, "scripts/page/snapshot", `${opts.site}.json`);
  if (!existsSync(file)) throw new Error(`No production export for ${opts.site} at ${file}. scripts/page/run.ts says how one is taken.`);
  const snapshot = JSON.parse(readFileSync(file, "utf8")) as PageSnapshot;
  const report = readStoredReport(snapshot.report);
  if (report.market.kind === "unmeasured") throw new Error(`${opts.site}: its report holds no market reading.`);

  if (snapshot.knowledge === undefined || knowledgeIsEmpty(knowledgeBase(snapshot.knowledge))) {
    console.warn(`${opts.site} has no stored knowledge: this page is written without the offerings, prices and opening hours a customer's page would hold. Do not judge it on what it leaves out.`);
  }

  const template = TEMPLATES[type];
  const profile = report.market.value.profile;
  // The market in force (`sites.market`, issue 1248), as the product reads it.
  const writingFor = writingMarket({
    site:
      snapshot.market === undefined
        ? null
        : {
            category: (snapshot.site as { category?: string | null } | null)?.category ?? null,
            competitors: (snapshot.site as { competitors?: string[] } | null)?.competitors ?? [],
            stored: parseStoredMarket(snapshot.market),
          },
    reportCategory: profile.category,
    founderBuyer: snapshot.knowledge?.answers.buyers ?? null,
  });
  const category = writingFor.category;
  const rivals =
    writingFor.market?.rivals.map((rival) => rival.domain) ??
    (report.rivals.kind === "unmeasured" ? [] : report.rivals.value.map((rival) => rival.domain));
  const businessName = profile.brandTokens[0] ?? snapshot.siteProfile?.siteName ?? opts.site;

  // D66: the site's own country and language, as the export carried them.
  const locale = localeOf(snapshot.site?.country, snapshot.site?.language) ?? DEFAULT_LOCALE;

  // 1. Decide.
  const topic =
    opts.topic ??
    DEFAULT_TOPIC[locale.language](category)[type];
  const at = report.verdict.measuredAt;
  const opportunityType = OPPORTUNITY_TYPE[type];
  const volume = measured(0, at);
  const opportunity = {
    id: `${report.scanId}:page:${type}`,
    siteId: SITE_ID,
    scanId: report.scanId,
    type: opportunityType,
    family: type === "listicle" ? "earn" : "write",
    targetQuery: topic,
    targetRef: slugOf(topic),
    title: topic,
    volume,
    evidence: { family: "write", query: topic, volume, ...(type === "offering" ? { shape: "offering" } : {}) },
    acceptance: { form: "top20", query: topic },
    fitBand: "winnable",
    status: "open",
    clusterKey: null,
    absorbedQueries: [],
    ready: true,
    unreadyReason: null,
    createdAt: at,
  } as unknown as Opportunity;

  const inventory = inventoryOf(snapshot);
  const pages = snapshot.pages.map((page) => ({ url: page.url, text: page.text, measuredAt: new Date(page.readAt) }));
  const site = { businessName, domain: opts.site, doNotClaim: snapshot.site?.doNotClaim ?? [], rivals };
  const store = memoryStore(snapshot, report);
  storeScope.enterWith(store);
  servePages({ siteId: SITE_ID, domain: opts.site, pages, country: locale.country, language: locale.language });

  // The run is refused past `--cap-cents`; the product's own `CAPS.DRAFT_C` still bounds the page.
  const ledger = pageLedger(opts.capCents);
  const { cost } = ledger;
  const started = Date.now();
  try {
    const facts = allowedFacts(await readAllFacts({ siteId: SITE_ID, target: topic }), []);
    const chosen = siteLinkTargets({ domain: opts.site, inventory, query: topic, selfUrl: null });
    const known = (snapshot.written ?? []).map((page) => ({ source: "reachkit" as const, ref: page.url, url: page.url, title: page.title, headings: [], live: true, publishedAt: null }));
    const links = [...chosen, ...knownLinkTargets(known, { domain: opts.site, query: topic, already: chosen })];

    // 2. The context pack.
    const packOf = (research: MarketResearch): ContextPack =>
      buildPack({
        type,
        opportunity,
        site,
        category,
        market: writingFor.market === null ? { from: "report", category } : { from: "site", ...writingFor.market },
        writingFor,
        byline: snapshot.knowledge?.answers.byline ?? businessName,
        voice: snapshot.site?.voiceText ?? null,
        profile: promptProfile(
          confirmedProfile({
            profile:
              snapshot.siteProfile === null
                ? null
                : {
                    domain: opts.site,
                    siteName: snapshot.siteProfile.siteName,
                    products: snapshot.siteProfile.products,
                    claims: snapshot.siteProfile.claims,
                    voice: snapshot.siteProfile.voice,
                    inventory,
                    pagesRead: inventory.length,
                    refreshedAt: new Date(snapshot.scan.finishedAt),
                  },
            market: readingInForce(profile, snapshot.market === undefined ? null : parseStoredMarket(snapshot.market).current, snapshot.knowledge?.answers.buyers ?? null),
            edits: NO_EDITS,
          }),
          snapshot.knowledge === undefined ? null : knowledgeBase(snapshot.knowledge)
        ),
        facts,
        research,
        report,
        sitePages: (snapshot.written ?? [])
          .map((page) => ({ title: page.title, question: page.question, url: page.url, kind: null, status: "published" as const })),
        links,
        now: new Date(),
        locale,
      });
    const packFile = path.join(opts.root, ".review/page/packs", `${opts.site}.${type}.${slugOf(topic)}.json`);
    // The research is what is cached: its reads and its model calls are what
    // a pack costs. The pack is built from it on every run, so a change to
    // how code reads a pack is tested without buying the research again.
    let cached: CachedResearch | null = !opts.fresh && existsSync(packFile) ? reviveResearch(JSON.parse(readFileSync(packFile, "utf8")) as CachedResearch) : null;
    if (cached === null) {
      // Research reads the news from the cache only, so this run buys it first, as the day's asking step does.
      if (template.research && type === "insights") await Promise.all(newsReads({ siteId: SITE_ID, locale, recent: { searches: [category, ...writingFor.synonyms] } }).map((read) => serpNews(cost, read)));
      // The sources are found first, as the day's asking steps do: a search still on the queue is asked for again.
      let found: Finding = { waiting: 1 };
      for (let round = 0; template.research && "waiting" in found && round < RESEARCH_COLLECT.rounds; round++) {
        found = await findSources(cost, {
          siteId: SITE_ID, topic: slugOf(topic), question: topic, locale, market: writingFor, industry: parseStoredMarket(snapshot.market).brief?.industry ?? [], own: opts.site, rivals, capped: new Set(), waitMs: COLLECT_MS,
          need: ownersNeeded({ target: topic, options: type === "listicle" }),
          taken: async () => (snapshot.written ?? []).map((page) => page.title), free: async () => true,
        });
      }
      if (template.research && "waiting" in found) throw new Error(`Its sources were not found in time: nothing was written. ${cents(ledger.spentCents())} spent.`);
      const research = !template.research
        ? storedAsk(report, targetSearches(opportunity))
        : await researchMarket(cost, {
            siteId: SITE_ID,
            locale,
            domain: opts.site,
            searches: targetSearches(opportunity),
            report,
            rivals,
            today: new Date(),
            found: "waiting" in found ? { sources: [] } : found, howTo: type === "how_to",
            ...(type === "insights" ? { recent: { searches: [category, ...writingFor.synonyms], days: RESEARCH.recentDays, market: writingFor } } : {}),
          });
      if (research.pending === true) throw new Error(`Its searches are still on the queue: nothing was written. ${cents(ledger.spentCents())} spent.`);
      cached = { research, researchCents: ledger.spentCents() };
      mkdirSync(path.dirname(packFile), { recursive: true });
      writeFileSync(packFile, `${JSON.stringify(cached, null, 1)}\n`);
    }
    const research = cached.research;
    const pack = packOf(research);
    if (opts.packOnly) {
      mkdirSync(opts.outDir, { recursive: true });
      writeFileSync(path.join(opts.outDir, `${type}.pack.json`), `${JSON.stringify(pack, null, 1)}\n`);
      console.log(`\n# ${opts.site} · ${type} · “${topic}” — the pack only, nothing written\n`);
      console.log(`pack    ${pack.facts.length} business facts, ${pack.claims.length} market claims, ${pack.products.length} rivals read`);
      console.log(`short   ${pack.missing.length === 0 ? "of nothing" : `of ${pack.missing.join(", ")}`}`);
      if (pack.questions.length > 0) console.log(`\nquestions\n${pack.questions.map((text) => `  ${text}`).join("\n")}`);
      console.log(`\ncost    ${cents(ledger.spentCents())} this run`);
      return 0;
    }

    // 3–4. Write and check.
    const outcome = await generateDraft(cost, {
      siteId: SITE_ID,
      opportunity,
      scheduledFor: new Date().toISOString().slice(0, 10),
      site,
      pack,
      facts,
      adds: async () => null,
      links,
      demoPhrases: snapshot.pages.flatMap((page) => page.examples ?? []),
    });
    const row = outcome.draftId === null ? null : await store.draftById(outcome.draftId);

    mkdirSync(opts.outDir, { recursive: true });
    const pageFile = path.join(opts.outDir, `${type}.md`);
    const meta = (row?.meta ?? {}) as { faq?: { question: string; answer: string }[]; description?: string; heading?: string; length?: { words: number }; repairs?: unknown[] };
    const calls = ledger.rows.filter((call) => call.costCents > 0).map((call) => `${call.source} ${cents(call.costCents)}`).join(" · ");
    const spent = ledger.spentCents();
    if (row !== null && row.body_md !== null) {
      const faq = meta.faq ?? [];
      writeFileSync(
        pageFile,
        [
          `# ${meta.heading ?? row.title ?? topic}`,
          "",
          // D51: the `<title>` and the meta description, which the page's head carries.
          `*Title: ${row.title ?? ""} · Description: ${meta.description ?? ""}*`,
          "",
          `*${pack.business.byline ?? businessName}*`,
          "",
          row.body_md.trim(),
          ...(faq.length === 0
            ? []
            : ["", "---", "", "*Buyer questions, stored with the page (`drafts.meta.faq`):*", "", ...faq.flatMap((entry) => [`**${entry.question}**`, "", entry.answer, ""])]),
        ]
          .join("\n")
          .trimEnd() + "\n"
      );
    }
    writeFileSync(path.join(opts.outDir, `${type}.pack.json`), `${JSON.stringify(pack, null, 1)}\n`);

    const failures = readRecordedRules(row?.rule_failures ?? null);
    const claim = readRecordedVerdict(row?.claim_check ?? null);
    const failed = new Set((failures ?? []).map((failure) => failure.rule));
    console.log(`\n# ${opts.site} · ${type} · “${topic}”\n`);
    console.log(`page    ${row?.body_md == null ? "(not written)" : path.relative(opts.root, pageFile)}`);
    console.log(`pack    ${path.relative(opts.root, path.join(opts.outDir, `${type}.pack.json`))} — ${pack.facts.length} business facts, ${pack.claims.length} market claims, ${pack.products.length} rivals read${cached.researchCents === ledger.spentCents() && ledger.rows.length === 0 ? " (cached)" : ""}`);
    console.log(`outcome ${describe(outcome)}`);
    if (row?.body_md != null) {
      console.log(`title   ${row.title ?? ""} (${[...(row.title ?? "")].length} characters)`);
      console.log(`h1      ${meta.heading ?? row.title ?? ""}`);
      console.log(`descr.  ${meta.description ?? ""} (${[...(meta.description ?? "")].length} characters)`);
    }
    if (row?.body_md != null) console.log(`words   ${bodyWords(row.body_md)} (template: ${template.length.floor}–${template.length.ceiling})`);
    console.log("\nchecks");
    for (const rule of HARD_RULES) {
      const state =
        failures === null
          ? "not run"
          : rule === "do_not_claim"
            ? claim === null
              ? "not run"
              : claim.state
            : rule === "fit_claim" && type !== "listicle"
              ? "skipped (D44: listicle only)"
              : failed.has(rule)
                ? `FAILED ${JSON.stringify((failures ?? []).find((failure) => failure.rule === rule)?.detail ?? {})}`
                : "passed";
      console.log(`  ${rule.padEnd(26)} ${state}`);
    }
    if ((meta.repairs ?? []).length > 0) console.log(`\nrepairs ${JSON.stringify(meta.repairs)}`);
    const whole = spent + (ledger.rows.some((call) => call.source === "generate.research") ? 0 : cached.researchCents);
    console.log(`\ncost    ${cents(spent)} this run; ${cents(whole)} with its pack's research; the run's cap is ${cents(opts.capCents)}`);
    console.log(`calls   ${calls === "" ? "none" : calls}`);
    console.log(`time    ${Math.round((Date.now() - started) / 1000)}s`);
    const state = { type, topic, outcome: describe(outcome), cents: spent, words: row?.body_md == null ? 0 : bodyWords(row.body_md), calls: ledger.rows.length, at: new Date().toISOString() };
    writeFileSync(path.join(opts.outDir, `${type}.run.json`), `${JSON.stringify(state, null, 1)}\n`);
    return outcome.ok ? 0 : 2;
  } finally {
    servePages(null);
  }
}
