// Writes the page with the paid pipeline's own writer, checks, from the site's own words alone. Nothing here
// reaches the drafts table: the row lives in memory and is handed back for whoever keeps it.
import { FIRST_PAGE, KNOWLEDGE_BASE, PIPELINE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { modelInstruction } from "@/lib/locale/language";
import { siteLinkTargets, urlKey, UTILITY_RE, type LinkTarget } from "@/lib/generate/links/select";
import { pageName, titleSegments } from "@/lib/generate/links/text";
import { generateDraft, type GenerateOutcome } from "@/lib/generate/pipeline";
import type { ContextPack } from "@/lib/generate/pipeline/pack";
import type { PageParts } from "@/lib/generate/pipeline/write";
import { demoStatements } from "@/lib/generate/rules/demo";
import { renderOf } from "@/lib/generate/rules/text";
import type { RuleFailure } from "@/lib/generate/rules/types";
import { storeScope, type DraftRow, type GenerateStore } from "@/lib/generate/store";
import { chooseVoice } from "@/lib/generate/voice/register";
import { measured } from "@/lib/measure/measured";
import type { Opportunity } from "@/lib/opportunities/types";
import { derivePurpose, reachRank } from "@/lib/site-profile/purpose";
import { fold, found, type Chosen } from "./question";
import { partOf, sharesOf, type SiteRead } from "./read";
import type { FirstPage } from "./types";

/** No site exists yet: the id only names the page in the log. */
const NO_SITE = "first-page";

/** The pages the writer is handed, whole where they fit: those the answer was found on first, then the home page and where a
 *  customer finds the price, the address and the people. */
export function pagesFor(site: SiteRead, chosen: Pick<Chosen, "passages">): { url: string; text: string }[] {
  const holds = (url: string) => chosen.passages.filter((passage) => passage.url === url).map((passage) => passage.words);
  const useful = (page: SiteRead["pages"][number], index: number) => index === 0 || ["contact", "pricing", "about"].includes(derivePurpose(page));
  const answering = site.pages.filter((page) => holds(page.url).length > 0);
  const beside = site.pages.filter((page, index) => holds(page.url).length === 0 && useful(page, index));
  const lengths = (pages: SiteRead["pages"]) => pages.map((page) => page.text.length);
  const own = sharesOf(lengths(answering), Math.round(FIRST_PAGE.writeChars * (beside.length === 0 ? 1 : FIRST_PAGE.answeringShare)));
  const rest = sharesOf(lengths(beside), FIRST_PAGE.writeChars - own.reduce((sum, share) => sum + share, 0));
  return [
    ...answering.map((page, i) => ({ url: page.url, text: partOf(page.text, own[i]!, holds(page.url)) })),
    ...beside.map((page, i) => ({ url: page.url, text: partOf(page.text, rest[i]!) })),
  ].filter((page) => page.text.trim() !== "");
}

/** Everything the page is written from. Plain JSON, and the same for every retry, so the same write is never bought twice. */
export interface Brief {
  pack: ContextPack;
  links: LinkTarget[];
}

/** What a page goes by: its heading and each part of its title. */
const namesOf = (row: { title: string; h1: string }): string[] => [row.h1, ...titleSegments(row.title)].filter((name) => name.trim() !== "");

export function briefOf(site: SiteRead, chosen: Chosen, at: Date): Brief {
  const { business, question } = chosen;
  const locale = { country: business.country, language: business.language };
  const { passages, proof = [] } = chosen;
  // A page with next to nothing on it is linked only for a fact it holds, or where a customer finds the price or gets in touch.
  const worthOpening = (page: SiteRead["pages"][number]) => page.text.length >= KNOWLEDGE_BASE.PAGE_MIN_CHARS || ["contact", "pricing"].includes(derivePurpose(page)) || reachRank(page.url, "book") >= 0 || [...passages, ...proof].some((passage) => passage.url === page.url);
  const inventory = site.pages.filter(worthOpening).map((page) => ({ url: page.url, title: page.title, h1: page.h1, purpose: derivePurpose(page) }));
  const pages = pagesFor(site, chosen);
  const near = siteLinkTargets({ domain: site.domain, inventory, query: `${question} ${chosen.title}`, selfUrl: null });
  const linked = new Set(near.map((link) => urlKey(link.url)));
  // Every page the writer reads is one it may link a fact to, and so is every page those name: else what they name is linked to them.
  const owns = (name: string) => inventory.filter((row) => namesOf(row).some((other) => fold(other) === fold(name))).length === 1;
  const isNamed = (row: (typeof inventory)[number]) => row.purpose !== "legal" && !UTILITY_RE.test(new URL(row.url).pathname) && namesOf(row).some((name) => owns(name) && found({ url: "", words: name }, pages, true) !== null);
  const read = inventory.filter((row) => (pages.some((page) => page.url === row.url) || isNamed(row)) && !linked.has(urlKey(row.url)) && pageName(row) !== "");
  const links: LinkTarget[] = [...near, ...read.map((row) => ({ source: "site" as const, purpose: row.purpose, url: row.url, label: pageName(row), ...(pages.some((page) => page.url === row.url) ? {} : { why: { kind: "main" as const } }), said: [row.h1, row.title].filter((text) => text !== "") }))];
  const readAt = new Map(site.pages.map((page) => [page.url, page.readAt]));
  return {
    links,
    pack: {
      version: 1,
      type: "offering",
      first: { pages },
      builtAt: at.toISOString(),
      ...(modelInstruction(locale) === null ? {} : { locale }),
      target: { question, searches: [question], title: chosen.title },
      business: { name: business.name, domain: site.domain, category: business.category, byline: business.name, voice: business.tone, market: null, rivals: [...business.competitors] },
      profile: { job: business.category, products: business.sells, audience: [], promises: [], vocabulary: [], ...(proof.length === 0 ? {} : { knowledge: { offerings: [], differentiators: [], audience: [], problems: [], proof: proof.map(({ url, words }) => ({ text: words, from: url })), questions: [], integrations: [], places: [], byline: null } }) },
      neverClaim: [],
      facts: chosen.passages.map(({ url, words }) => ({ passage: words, url, readAt: readAt.get(url)! })),
      claims: [],
      products: [],
      pages: [],
      links: links.map((link) => ({ url: link.url, label: link.label, purpose: link.source === "site" ? link.purpose : null })),
      questions: [],
      voice: chooseVoice({ setting: null, voiceText: business.tone, category: business.category, question, type: "offering", language: business.language }),
      measurements: null,
      missing: [],
    },
  };
}

/** One page's row, in memory: the three calls the pipeline makes of the store. */
function memoryStore(onWritten: () => Promise<void>): Pick<GenerateStore, "insertDraft" | "patchDraft" | "draftById"> {
  let row: DraftRow | null = null;
  return {
    async insertDraft(given) {
      row = { meta: null, hard_rule_attempts: 0, rule_failures: null, claim_check: null, cost_cents: 0, veto_deadline: null, created_at: new Date().toISOString(), ...given, id: NO_SITE };
      // The row is made once, with the write in hand and no check run.
      await onWritten();
      return row.id;
    },
    async patchDraft(_, patch) {
      row = { ...row!, ...patch } as DraftRow;
    },
    async draftById() {
      return row;
    },
  };
}

/** Whether the claims check answered of a page that was checked. */
function judgedOf(row: DraftRow | null): boolean {
  const { checks } = (row?.meta ?? {}) as { checks?: { asked?: string[] } };
  return checks === undefined || checks.asked?.includes("fit_claim") === true;
}

export type Written = Pick<FirstPage, "title" | "description" | "bodyMarkdown" | "facts" | "missing" | "writtenAt" | "draft">;

/** The page, checked, or how its making ended. `unjudged`: the claims check never answered, so the page is not held to it. */
export async function writeFirstPage(c: CostContext, a: { scanId: string; site: SiteRead; chosen: Chosen; brief: Brief; startedAt: number; onWritten: () => Promise<void> }): Promise<{ page: Written } | { outcome: Extract<GenerateOutcome, { ok: false }> } | { unjudged: true }> {
  const { site, chosen, brief: { pack, links } } = a;
  const at = new Date(pack.builtAt);
  const volume = measured(0, at);
  const opportunity = {
    id: a.scanId, siteId: NO_SITE, scanId: a.scanId, type: "keyword_page", family: "write", targetQuery: chosen.question, targetRef: NO_SITE, title: chosen.title, volume,
    evidence: { family: "write", query: chosen.question, volume, rival: null, shape: "offering" }, acceptance: { form: "top20", query: chosen.question },
    fitBand: "winnable", status: "open", clusterKey: null, absorbedQueries: [], ready: true, unreadyReason: null, createdAt: at,
  } as unknown as Opportunity;
  const textOf = new Map(site.pages.map((page) => [page.url, page.text]));
  const store = memoryStore(a.onWritten);
  const write = (refused?: readonly RuleFailure[]) => storeScope.run(store as GenerateStore, () =>
    generateDraft(c, {
      siteId: NO_SITE,
      opportunity,
      scheduledFor: null,
      site: { businessName: pack.business.name, domain: site.domain, doNotClaim: [], rivals: pack.business.rivals },
      ...(site.openedAt === undefined ? {} : { home: site.openedAt }),
      pack,
      facts: pack.facts.map((fact) => ({ fact: { passage: fact.passage, url: fact.url, readAt: new Date(fact.readAt) }, sourceText: textOf.get(fact.url)! })),
      adds: async () => null,
      links,
      demoPhrases: demoStatements(site.examples),
      ...(refused === undefined ? {} : { refused }),
    })
  );
  const first = await write();
  // A refused page is asked for once more, with why, from what is left of its own cents.
  const again = !first.ok && first.reason === "rules" && judgedOf(await store.draftById(NO_SITE));
  // With no time left in this run, the next one finds the first draft in the ledger and asks then.
  if (again && Date.now() - a.startedAt >= PIPELINE.writeAgainBeforeMs) return { unjudged: true };
  const outcome = again ? await write(first.failed) : first;
  const row = await store.draftById(NO_SITE);
  const meta = (row?.meta ?? {}) as { description?: string; first?: PageParts["first"] } & Record<string, unknown>;
  if (!judgedOf(row)) return { unjudged: true };
  if (!outcome.ok) return { outcome };
  if (row === null) throw new Error("A page that passed has no row.");
  const body = row.body_md!;
  const shown = fold(renderOf(body));
  const facts = (meta.first?.facts ?? []).flatMap((fact) => {
    const held = shown.includes(fold(fact.says)) ? found(fact, site.pages) : null;
    return held === null ? [] : [{ text: held.words.replace(/\s+/g, " "), url: site.told === true ? null : held.url }];
  });
  return {
    page: {
      title: row.title!,
      description: meta.description ?? "",
      bodyMarkdown: body,
      facts: facts.filter((fact, i) => facts.findIndex((other) => fold(other.text) === fold(fact.text)) === i),
      missing: { show: false, texts: meta.first?.missing ?? [] },
      writtenAt: new Date().toISOString(),
      draft: { title: row.title!, body_md: body, meta, grounded_fact: row.grounded_fact, claim_check: row.claim_check, rule_failures: row.rule_failures, hard_rules_passed: row.hard_rules_passed === true },
    },
  };
}
