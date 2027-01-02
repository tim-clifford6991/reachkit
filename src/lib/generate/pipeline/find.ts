// SPEC §7 *Strong sources*: which outside pages an article rests on. The searches ask for whoever owns each fact, and
// every result is judged on its page as read, never on its snippet. Too few: search again. Still too few: a wider
// question the same buyer asks. Each paid answer is held, so a later step or the day carries on where this one stopped.
import { z } from "zod";
import { RESEARCH, SOURCE_RULES_FROM, SOURCES } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { hostOf } from "@/lib/host";
import { llm } from "@/lib/llm";
import { listedRegion, type Locale } from "@/lib/locale/locales";
import { googleWrapper } from "@/lib/market/rivals/domains";
import { serpOrganic } from "@/lib/vendors/dataforseo";
import type { Brief } from "@/lib/market/infer/types";
import type { WritingMarket } from "../voice/market";
import { listingOnly } from "./original";
import { readPage, type ReadPage } from "./read-page";
import { researchSerps } from "./research";
import { byOwner, pressWire, sameSite } from "./source-tier";

/** A page the article may stand on: whoever the fact belongs to, or someone independent who checked it. */
export interface FoundSource {
  /** The address it was read at. */
  url: string;
  title: string;
  owner: string;
  standing: "owns" | "checked";
  /** The first address judged that carries the same work, and whether this one only carries it for whoever put it out. */
  work?: string;
  copy?: boolean;
  /** Judged when its site already filled the week, on a fact it does not own: no source. */
  capped?: true;
}

export interface FoundSources {
  /** The question the sources answer: the topic's own, or the wider one. */
  question: string;
  title?: string;
  broadened?: true;
  sources: FoundSource[];
  /** Whether owners enough answer it. */
  enough: boolean;
}

/** Still to come, so nothing is judged yet; `lost`, a call gave no answer and is out on no queue, or with none `waiting`, its
 *  question's own results page is empty and asking again today says the same. */
export type Finding = FoundSources | Unfinished;
interface Unfinished { waiting: number; lost?: true }
const LOST: Unfinished = { waiting: 1, lost: true }, EMPTY: Unfinished = { waiting: 0, lost: true };

export interface SourceAsk {
  siteId: string;
  /** What the answers are held under. */
  topic: string;
  question: string;
  title?: string | null;
  locale: Locale;
  market: Pick<WritingMarket, "category" | "market">;
  /** Who sets the trade's facts, as the brief names them: looked at first, and judged like any other. */
  industry: Brief["industry"];
  /** The business's own domain and its rivals': their own pages are read as what they are, never as an outside source. */
  own: string;
  rivals: readonly string[];
  /** Sites the week already cites enough: a source only of what they own. */
  capped: ReadonlySet<string>;
  /** How many owners must answer it; with none needed, what is found is added and nothing found is enough. */
  need: number;
  /** Whether a wider question is one this site may write: no page of its answers it and the customer refused none like it. `null`, not read. */
  free: (question: string, title: string) => Promise<boolean | null>;
  /** What the site's live and planned pages answer. */
  taken: () => Promise<readonly string[]>;
  waitMs: number;
  /** The question is a live page's own, never widened. */
  fixed?: boolean;
  /** The one competitor a comparison is with: its sources are independent word on it, and its question is never widened. */
  competitor?: Competitor | undefined;
}

interface Competitor { domain: string; name: string | null }
/** What a buyer comparing needs to know of a competitor, in place of a search naming the pair, which only the two of them write about. */
const askedOf = ({ domain, name }: Competitor): string => `What should a buyer know about ${name ?? domain}, the business at ${domain}: what it does, for whom, at what price, and how its customers rate it?`;

const PLAN = z.strictObject({ searches: z.array(z.strictObject({ fact: z.string(), owner: z.string(), search: z.string() })) });
const JUDGED = z.strictObject({ pages: z.array(z.strictObject({ page: z.number().int(), owner: z.string(), standing: z.enum(["owns", "checked", "repeats"]), answers: z.boolean(), sameAs: z.number().int().nullable(), copy: z.boolean() })) });
const WIDER = z.strictObject({ wider: z.strictObject({ question: z.string(), title: z.string() }).nullable() });

const SEARCH_TASK =
  "An article will answer `question`. Name the three facts its answer depends on most, and for each who it belongs to: the maker for its product, the platform for how it works, the authority for its rule, the people who ran a study for its finding, or an independent body that measured or tested it. " +
  "Give each fact one Google `search`, in the language and country of `locale`, that would bring up that owner's own page: the owner's name, then plain words for the fact. Never a search that finds sellers writing about the subject. Name no document whose name may have changed.";
const INDUSTRY_TASK = " `industry` names bodies that set or publish facts of this trade, with their websites. Where one of them owns a fact the answer depends on, search for its page first; where none does, leave them out.";
const AGAIN_TASK = " `weak` lists what earlier searches found and why it was not enough. Look for other owners, or other facts that answer `question` as well.";
const COMPETITOR_SEARCH_TASK =
  " `question` is about `competitor`, whose own pages are already read. So each fact's owner is someone independent of it: a site where its customers review it, the press, whoever studied or tested it, or a public register. Name it in every search, with its trade or its place where others may share its name.";
const JUDGE_TASK =
  "An article will answer `question`. Each of `pages` is how a web page opens. For each give `owner`: who publishes it. Give `standing` for what it says on `question`: " +
  "`owns` where the fact is the publisher's own, about its own product, rule, data or study; `checked` where the publisher is independent of whoever sells the thing and measured, tested or reported it first-hand; " +
  "`repeats` for everything else: a business giving advice on a subject it sells into, a roundup, or a page that retells what others found. Give `answers`: true only where the page states something that answers `question` itself, not just its wider subject. " +
  "A page's work is the one study, report, announcement, rule or story its answer rests on. Give `sameAs`: the lowest number, in `earlier` or `pages`, of a page before it that carries the same work, be either the original, a mirror, a reprint, a syndicated copy or a summary of it; else null. Two works on one subject are not the same work. " +
  "Give `copy`: true where the page carries a work that another publisher put out, false where the work is its publisher's own.";
const COMPETITOR_JUDGE_TASK =
  " `question` is about `competitor`. `answers` is true where the page states any one of the things `question` asks, and only where its website, trade or place shows it means that very business: false for another of the same or a like name, and where the page does not show which. " +
  "A page that shows its customers' own ratings or reviews is `checked`. What the competitor says of itself, on a profile or a listing too, is `repeats`.";
const WIDER_TASK =
  "Too few strong sources answer `question`. Give `wider`: a broader question the same buyer asks, which includes `question` and which official bodies, makers, published studies or independent tests do answer, with the article's `title`. " +
  "It must still be what someone looking for `business` would search for, stay the same kind of page, be worded as they would type it, and not be answered by a page in `taken`. The title says plainly what the article answers, with no year and no name of the business. `null` where there is no such question.";

/** A search operator, which the vendor's seam refuses. */
const OPERATOR_RE = /\b(?:[a-z]+:(?=\S)|(?:site|link|cache|define|filetype|id|info|(?:all)?in(?:anchor|text|title|url)):\s*)/gi;

/** One paid answer, held for the topic so no later step buys it again under the same source rules (`works`: an answer that does not tell works apart is not reused); `null` where it did not come. */
async function once<T>(c: CostContext, key: string, ask: () => Promise<T | null>): Promise<T | null> {
  const held = await c.recordFetch<{ value: T | null }>({
    source: "generate.sources",
    cacheKey: `works:${SOURCE_RULES_FROM}:${key}`,
    freshnessDays: RESEARCH.freshnessDays,
    costCents: 0,
    unusable: (payload) => (payload as { value: unknown }).value === null,
    run: async () => ({ value: await ask() }),
  });
  return "skipped" in held ? null : held.payload.value;
}

type Judged = FoundSource | (Omit<FoundSource, "standing"> & { standing: "repeats" | "off"; reports: string[] });

/** Each page's standing on `question` and the work it carries, told from the pages judged `earlier`, from how it opens; `null` where the call did not answer. */
export async function judgePages(c: CostContext, a: { locale: Locale; question: string; pages: readonly { url: string; read: Pick<ReadPage, "title" | "text" | "reports"> }[]; earlier?: readonly Judged[]; competitor?: object | undefined }): Promise<Judged[] | null> {
  const earlier = a.earlier ?? [], works = earlier.map((page) => page.work ?? page.url);
  const firstHand = new Set(works.filter((_, at) => earlier[at]!.copy === false));
  const answer = await llm(c, {
    site: "generate.source_judge",
    tier: "sonnet",
    locale: a.locale,
    schema: JUDGED,
    input: { task: JUDGE_TASK + (a.competitor === undefined ? "" : COMPETITOR_JUDGE_TASK), question: a.question, ...(a.competitor === undefined ? {} : { competitor: a.competitor }), ...(earlier.length > 0 ? { earlier: earlier.map(({ url, title, owner }, at) => ({ page: at + 1, site: hostOf(url), title, owner })) } : {}), pages: a.pages.map(({ url, read }, at) => ({ page: earlier.length + at + 1, site: hostOf(url), title: read.title, opens: read.text.split(" ").slice(0, SOURCES.judgeWords).join(" ") })) },
  });
  if (answer.kind === "unmeasured") return null;
  return answer.value.pages.sort((x, y) => x.page - y.page).flatMap(({ page: at, owner, standing, answers, sameAs, copy }): Judged[] => {
    const page = a.pages[at - earlier.length - 1];
    if (page === undefined) return [];
    const same = sameAs !== null && sameAs < at ? works[sameAs - 1] : undefined;
    // Two publishers' own works are two, though one roundup retells both.
    const work = same === undefined || (!copy && firstHand.has(same)) ? page.url : same;
    works[at - 1] = work;
    if (!copy) firstHand.add(work);
    const held = { url: page.url, title: page.read.title, owner, work, copy };
    return [answers && standing !== "repeats" ? { ...held, standing } : { ...held, standing: standing === "repeats" ? "repeats" : "off", reports: (page.read.reports ?? []).map((report) => (typeof report === "string" ? report : report.url)) }];
  });
}

export async function findSources(c: CostContext, a: SourceAsk): Promise<Finding> {
  const startedAt = Date.now();
  // A step's reads and judgement need the time a long wait for the queue has used.
  const late = (): boolean => Date.now() - startedAt > SOURCES.roundMs;
  // A review site lists businesses, and on a competitor is where its customers speak.
  const foreign = (url: string): boolean => hostOf(url) !== "" && googleWrapper(url) === null && !pressWire(url) && (a.competitor !== undefined || !listingOnly(url)) && ![a.own, ...a.rivals, ...(a.competitor === undefined ? [] : [a.competitor.domain])].some((site) => sameSite(hostOf(url), site));

  const competitor = a.competitor === undefined ? undefined : { ...a.competitor, trade: a.market.category, place: a.locale.place === undefined ? null : [a.locale.place.name, listedRegion(a.locale.place)].filter(Boolean).join(", ") };
  // Held with the verdict, so a site that fills the week later never makes a topic already judged search again.
  const limited = (page: Judged): Judged => ((page.standing === "checked" || page.copy === true) && [...a.capped].some((site) => sameSite(hostOf(page.url), site)) ? { ...page, capped: true } : page);

  /** One question asked twice at most, beside the results of its own `target` search; its strong sources, or what is still to come. */
  const ask = async (question: string, target = question): Promise<FoundSource[] | Unfinished> => {
    const judged: Judged[] = [];
    const strong = (): FoundSource[] => byOwner(judged.filter((page): page is FoundSource => (page.standing === "owns" || page.standing === "checked") && page.capped !== true));
    for (let round = 1; round <= SOURCES.rounds; round++) {
      const key = `${a.siteId}:${a.topic}:${question}:${round}`;
      const weak = judged.map(({ owner, standing }) => ({ owner, standing }));
      const plan = await once(c, `search:${key}`, async () => {
        const answer = await llm(c, { site: "generate.source_search", tier: "sonnet", locale: a.locale, schema: PLAN, input: { task: SEARCH_TASK + (a.industry.length > 0 ? INDUSTRY_TASK : "") + (competitor === undefined ? "" : COMPETITOR_SEARCH_TASK) + (round > 1 ? AGAIN_TASK : ""), question, ...(competitor === undefined ? {} : { competitor }), ...(a.industry.length > 0 ? { industry: a.industry } : {}), ...(round > 1 ? { weak } : {}) } });
        return answer.kind === "unmeasured" ? null : answer.value.searches.map((each) => each.search.replace(OPERATOR_RE, "").trim()).filter((search) => search !== "").slice(0, SOURCES.searches);
      });
      if (plan === null) return LOST;
      let queued = 0;
      const reads = researchSerps({ siteId: a.siteId, locale: a.locale, target, look: plan }, Math.max(0, a.waitMs - (Date.now() - startedAt)));
      const serps = await Promise.all(reads.map((read) => serpOrganic(c, { ...read, onFailure: (failed: { taskId?: string }) => void (queued += failed.taskId === undefined ? 0 : 1) })));
      if (serps[0]!.kind === "zero") return a.need === 0 ? strong() : EMPTY;
      // A search not read says nothing of what it would have found, so no round is judged without it.
      const unread = serps.filter((serp) => serp.kind === "unmeasured").length;
      if (unread > 0) return { waiting: unread, ...(unread > queued ? { lost: true as const } : {}) };
      if (late()) return { waiting: 1 };
      // What a page only repeats is looked for where it says it comes from.
      const linked = judged.flatMap((page) => ("reports" in page ? page.reports : []));
      const results = serps.flatMap((serp) => (serp.kind === "unmeasured" ? [] : serp.value.organic)).sort((x, y) => x.position - y.position).map((row) => row.url);
      const fresh = [...new Set([...linked, ...results])].filter((url) => foreign(url) && !judged.some((page) => page.url === url)).slice(0, SOURCES.read);
      const pages = (await Promise.all(fresh.map(async (url) => ({ url, read: await readPage(c, url) })))).filter((page): page is { url: string; read: ReadPage } => page.read !== null).slice(0, SOURCES.judged);
      if (pages.length === 0) continue;
      const verdicts = await once(c, `judge:${key}`, async () => (await judgePages(c, { locale: a.locale, question, pages, earlier: judged, competitor }))?.map(limited) ?? null);
      if (verdicts === null) return LOST;
      judged.push(...verdicts);
      if (strong().length >= a.need) break;
      if (late()) return { waiting: 1 };
    }
    return strong();
  };

  const own = await (a.competitor === undefined ? ask(a.question) : ask(askedOf(a.competitor), a.question));
  if ("waiting" in own) return own;
  const kept = { question: a.question, sources: own.slice(0, SOURCES.kept), enough: own.length >= a.need };
  if (kept.enough || a.fixed === true || a.competitor !== undefined) return logged(a, kept);
  const wider = await once(c, `wider:${a.siteId}:${a.topic}:${a.question}`, async () => {
    const answer = await llm(c, {
      site: "generate.source_wider",
      tier: "sonnet",
      locale: a.locale,
      schema: WIDER,
      input: { task: WIDER_TASK, question: a.question, ...(a.title ? { title: a.title } : {}), business: { category: a.market.category, buyer: a.market.market?.buyer ?? null, job: a.market.market?.job ?? null }, taken: (await a.taken()).slice(0, SOURCES.taken) },
    });
    if (answer.kind === "unmeasured") return null;
    const next = answer.value.wider;
    if (next === null || next.question.trim() === "" || next.title.trim() === "") return { next: null };
    const free = await a.free(next.question.trim(), next.title.trim());
    return free === null ? null : { next: free ? { question: next.question.trim(), title: next.title.trim() } : null };
  });
  if (wider === null) return LOST;
  if (wider.next === null) return logged(a, kept);
  if (late()) return { waiting: 1 };
  const found = await ask(wider.next.question);
  if ("waiting" in found) return found;
  return logged(a, found.length < a.need ? kept : { ...wider.next, broadened: true, sources: found.slice(0, SOURCES.kept), enough: true });
}

function logged(a: Pick<SourceAsk, "siteId" | "question" | "need" | "competitor">, found: FoundSources): FoundSources {
  console.log(JSON.stringify({ event: "draft_sources_found", siteId: a.siteId, question: a.question, competitor: a.competitor?.domain ?? null, need: a.need, enough: found.enough, broadened: found.broadened === true ? found.question : null, sources: found.sources.map((source) => source.url) }));
  return found;
}
