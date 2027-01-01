// scripts/writing-test/research.ts — the better research: who owns each fact, their page read in full, exact quotes kept.
// Weak sources are searched for again, then the question is broadened once. Never a list of websites.
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { hostOf } from "@/lib/host";
import type { Locale } from "@/lib/locale/locales";
import { googleWrapper, registrableDomain } from "@/lib/market/rivals/domains";
import { admittedClaims, newestCredible, ownPagesFirst, squash } from "@/lib/generate/pipeline/claims";
import { readPage, type ReadPage } from "@/lib/generate/pipeline/read-page";
import type { MarketFact, MarketResearch, Wanted } from "@/lib/generate/pipeline/research";
import { beforePaying, RIVAL_PAGE_KINDS, rivalPage, rivalSite } from "@/lib/generate/pipeline/rival-pages";
import { byTier, mixOf, sameSite, tiered } from "@/lib/generate/pipeline/source-tier";
import { serpOrganic } from "@/lib/vendors/dataforseo";
import { ask } from "./model";

const SOURCE_RULE =
  "The source rule: every outside fact comes from whoever it belongs to (a company for its own product, a platform for how its system works, an authority for a rule, a study's authors for its finding), or from someone independent who checked it. A company that sells on the subject is no source for the subject, only for its own offer. ";
// The normal queue: the instant one hides a result behind a redirect, so its page cannot be opened.
const QUEUE_MS = 15 * 60_000, READ_WORDS = 3500, PAGES_A_CALL = 4, FACTS = 30;

const PLAN = z.strictObject({ facts: z.array(z.strictObject({ need: z.string(), owner: z.string(), search: z.string() })) });
const TRIAGE = z.strictObject({ read: z.array(z.number().int()), best: z.number().int() });
const QUOTES = z.strictObject({
  claims: z.array(z.strictObject({ page: z.number().int(), quote: z.string(), year: z.number().int().nullable(), about: z.enum(["price", "product", "other"]), plan: z.string().nullable(), rival: z.string().nullable(), standing: z.enum(["owner", "independent", "retold"]), answers: z.boolean() })),
  pages: z.array(z.strictObject({ page: z.number().int(), source: z.enum(["official", "publication", "study", "seller", "list", "other"]), onSubject: z.boolean() })),
});
const AGAIN = z.strictObject({ question: z.string(), searches: z.array(z.string()) });

export interface Asked { search: string; title: string; type: string; compares: "one" | "many" | null }
export interface Researched {
  question: string;
  rounds: { why: string; searches: string[]; read: string[]; strong: string[] }[];
  research: MarketResearch;
  /** The best real page for the same search. */
  best: { url: string; title: string } | null;
}
type Judged = MarketFact & { answers: boolean };
type Page = ReadPage & Wanted;

const siteOf = (url: string): string => registrableDomain(url) ?? hostOf(url);

export async function betterResearch(c: CostContext, t: Asked, site: { id: string; domain: string; name: string; what: string; locale: Locale; livePages: string[]; rivals: { domain: string; name: string | null }[] }): Promise<Researched> {
  const today = new Date(), about = { search: t.search, kind: t.type, business: { name: site.name, domain: site.domain, what: site.what }, today: today.toISOString().slice(0, 10) };
  const ours = (url: string): boolean => sameSite(hostOf(url), site.domain), rivals = site.rivals.map((rival) => rival.domain);
  const read = new Map<string, Page>(), facts: Judged[] = [], rounds: Researched["rounds"] = [];
  let best: Researched["best"] = null, asked: string[] = [], topResults: { url: string; headings?: string[] }[] = [], question = t.search;

  const rivalPages = async (domain: string): Promise<Page[]> => {
    const [home, sitemap] = await rivalSite(domain), wanted = RIVAL_PAGE_KINDS.map((kind) => ({ kind, url: rivalPage(kind, domain, home, sitemap) }));
    const more = t.compares === "one" ? beforePaying(domain, home, sitemap).map((url) => ({ kind: "rival_features" as const, url })) : [];
    const rows = await Promise.all([...wanted, ...more].filter((page, at, all) => page.url !== null && all.findIndex((other) => other.url === page.url) === at).map(async (page) => ({ kind: page.kind, page: await readPage(c, page.url!) })));
    return rows.flatMap((row) => (row.page === null ? [] : [{ ...row.page, kind: row.kind, product: domain }]));
  };

  /** Exact quotes off the whole of each page, each judged by the source rule. A quote its page does not hold is not kept. */
  const quote = async (pages: Page[]): Promise<void> => {
    const batches = Array.from({ length: Math.ceil(pages.length / PAGES_A_CALL) }, (_, at) => pages.slice(at * PAGES_A_CALL, (at + 1) * PAGES_A_CALL));
    await Promise.all(batches.map(async (batch) => {
      const whole = batch.map((page) => ({ ...page, text: [page.text, page.rest ?? ""].join(" ").split(" ").slice(0, READ_WORDS).join(" ").trim() }));
      const got = await ask(c, {
        step: "quotes", tier: "research", most: 5000, schema: QUOTES,
        task:
          `Read each page whole and copy out what an article answering \`question\` could cite: at most 5 quotes a page, the ones the reader needs most, each one or two sentences, at most 40 words, copied character for character and never joined from two places. ${SOURCE_RULE}` +
          "Copy the condition with the fact: its \"up to\", whom it covers, its date, its plan. Give each quote's `standing`: `owner` where the page's publisher is who the fact belongs to; `independent` where the publisher does not sell on the subject and says how it checked or measured it; `retold` for everything else, a seller's figure or advice about the subject and another party's finding repeated included. " +
          "`answers`: true only where the quote by itself answers the main point of `question`, not a side point. `year`: the year a statistic's data is from, else null. `about`: `price` or `product` where it states what the page's own product costs or does (its trial and terms included), else `other`. `plan`: the plan it is true of, as the page writes it, else null. On a pricing page copy each plan's name, price and allowance in one quote. `rival`: the one of `rivals` it is about, else null. " +
          "`pages`: for every page its `source` (`official`: an authority's page or a maker's own documentation; `publication`: independent reporting; `study`: a dated study with its own method; `seller`; `list`: a roundup; `other`) and whether it is `onSubject`.",
        input: { question, rivals, today: about.today, pages: whole.map((page, at) => ({ page: at + 1, url: page.url, title: page.title, publishedAt: page.publishedAt ?? null, text: page.text })) },
      });
      if (got === null) { console.warn(`quotes lost for ${batch.map((page) => page.url).join(" ")}`); return; }
      const judged = new Map(got.claims.map((claim) => [squash(claim.quote), claim]));
      for (const fact of admittedClaims(got.claims.map((claim) => ({ ...claim, ownFinding: claim.standing !== "retold" })), whole, today, rivals, got.pages)) facts.push({ ...fact, answers: judged.get(fact.passage)?.answers === true });
    }));
  };
  const first = (): Judged[] => facts.filter((fact) => fact.judged?.ownFinding !== false && fact.judged?.onSubject !== false);
  const strong = (): string[] => [...new Set(first().filter((fact) => fact.answers || (t.compares !== null && fact.kind === "rival_pricing")).map((fact) => siteOf(fact.url)))];
  // This business owns the facts about itself, so a comparison with one competitor needs the competitor's own word beside it.
  const enough = (): boolean => strong().length >= (t.compares === "one" ? 1 : 2);

  const round = async (why: string, searches: string[], most: number, own: Page[] = []): Promise<void> => {
    const serps = await Promise.all(searches.map((query) => serpOrganic(c, { query, mode: "std", untilMs: Date.now() + QUEUE_MS, loadAsyncAiOverview: false, locale: site.locale, scope: { site: site.id }, freshnessDays: 1 })));
    const rows = serps.flatMap((serp, at) => (serp.kind === "unmeasured" ? [] : serp.value.organic.slice(0, at === 0 && rounds.length === 0 ? 10 : 5).map((row) => ({ ...row, search: searches[at]! })))).filter((row) => row.url !== "" && googleWrapper(row.url) === null && !ours(row.url) && !read.has(row.url));
    if (rounds.length === 0 && serps[0]?.kind === "measured") asked = [...(serps[0].value.peopleAlsoAsk ?? [])];
    // Every result is opened, at 0¢: who owns a fact is judged from the page, never from its title and snippet.
    const opened = (await Promise.all([...new Map(rows.map((row) => [row.url, row])).values()].map(async (row) => ({ row, page: await readPage(c, row.url, row.publishedAt) })))).filter((each): each is { row: (typeof rows)[number]; page: ReadPage } => each.page !== null);
    const picked = opened.length === 0 ? null : await ask(c, {
      step: "triage", tier: "research", most: 2500, schema: TRIAGE,
      task: `Each of \`pages\` was opened for an article answering \`question\`. ${SOURCE_RULE}Give \`read\`: the numbers of at most ${most} pages to read whole, best first, that by the source rule can carry a fact the article needs. Leave out a page that only retells, sells on the subject, or is about something else, even where fewer are left. ` +
        "Give `best`: of the pages whose `searched` is exactly `search`, the one article that serves the person who typed it best, whoever publishes it: the real page a new one has to beat. 0 where none is an article.",
      input: { ...about, question, pages: opened.map(({ row, page }, at) => ({ number: at + 1, searched: row.search, url: page.url, title: page.title, publishedAt: page.publishedAt ?? null, headings: (page.headings ?? []).slice(0, 8), opens: page.text.split(" ").slice(0, 110).join(" ") })) },
    });
    const chosen = [...new Set(picked?.read ?? [])].flatMap((at) => opened[at - 1] ?? []).slice(0, most);
    if (rounds.length === 0) {
      const top = opened[(picked?.best ?? 0) - 1] ?? opened.find((each) => each.row.search === t.search);
      topResults = opened.filter((each) => each.row.search === t.search).slice(0, 3).map(({ page }) => ({ url: page.url, ...(page.headings === undefined ? {} : { headings: page.headings }) }));
      best = top === undefined ? null : { url: top.page.url, title: top.page.title };
    }
    const pages = [...own, ...chosen.map(({ page }): Page => { const rival = rivals.find((domain) => sameSite(hostOf(page.url), domain)); return { ...page, kind: rival === undefined ? "study" : "rival_features", ...(rival === undefined ? {} : { product: rival }) }; })].filter((page) => !read.has(page.url));
    for (const page of pages) read.set(page.url, page);
    await quote(pages);
    rounds.push({ why, searches, read: pages.map((page) => page.url), strong: strong() });
  };

  const plan = await ask(c, {
    step: "plan", tier: "research", most: 1200, schema: PLAN,
    task: `Plan the research for one article answering \`search\`. ${SOURCE_RULE}Name the three or four facts the article cannot be right or useful without. For each: \`need\`, the fact in one line; \`owner\`, who it belongs to; \`search\`, a short web search that finds that owner's own page stating it. Never search for the article's own phrase, which is searched anyway, nor for a fact of \`business\` itself.`,
    input: about,
  });
  const own = t.compares === null ? [] : (await Promise.all(site.rivals.map((rival) => rivalPages(rival.domain)))).flat();
  await round("first", [t.search, ...(plan?.facts ?? []).slice(0, 4).map((fact) => fact.search)], t.compares === null ? 8 : 4, own);

  for (const why of ["again", "broader"]) {
    if (enough()) break;
    const more = await ask(c, {
      step: "again", tier: "research", most: 1500, schema: AGAIN,
      task: `The sources held for an article answering \`question\` are weak: its main point needs two owners or independent checkers. ${SOURCE_RULE}` +
        (why === "again" ? "Keep `question` as it is, and give up to three new searches, unlike those `searched`, that would find who owns the missing fact." : "Give a wider `question` the same buyer asks, that strong sources do answer and `business` still belongs in, and up to three searches for its owners. It must not be one of `livePages`."),
      input: { ...about, question, livePages: site.livePages, searched: rounds.flatMap((each) => each.searches), held: first().map((fact) => ({ url: fact.url, quote: fact.passage, answers: fact.answers })) },
    });
    if (more === null || more.searches.length === 0) break;
    if (why === "broader") question = more.question;
    await round(why, more.searches.slice(0, 3), 4);
  }

  // Only what stands by the source rule reaches a writer, the main point's own sources first.
  const pages = [...read.values()], tiers = { rivals, products: rivals, pages, capped: new Set<string>() };
  const kept = newestCredible(byTier(tiered(ownPagesFirst(first()), tiers)), today) as Judged[];
  const ordered = [...kept.filter((fact) => fact.answers), ...kept.filter((fact) => !fact.answers)].slice(0, FACTS);
  const products = rivals.map((domain) => ({ domain, pages: [...new Set(ordered.filter((fact) => fact.product === domain).map((fact) => fact.url))], ...((name) => (name == null ? {} : { name }))(site.rivals.find((rival) => rival.domain === domain)?.name) })).filter((product) => product.pages.length > 0);
  return { question, rounds, best, research: { facts: ordered, products, asked: { peopleAlsoAsk: asked, related: [] }, topResults, mix: mixOf(ordered, { siteId: site.id, cappedSkipped: 0, minimum: 2 }) } };
}
