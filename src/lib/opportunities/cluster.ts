// SPEC §6 *One URL per question*: two searches are one topic where the pass's one same-question judgement pairs them, or
// where their words (`clusterKey`) or `SAME_TOPIC_SHARED_ADDRESSES` shared results hint it and it has not judged them
// apart. Pure: both are handed in, and nothing is bought or asked here.
import { EARNING, KNOWN_CONTENT, SAME_TOPIC_SHARED_ADDRESSES } from "@/lib/config/constants";
import { closestKnown, sameAlternatives } from "@/lib/known-content/match";
import type { KnownPage } from "@/lib/known-content/types";
import { PRICE_WORDS, SHAPES } from "@/lib/locale/language";
import { marketTokens, type MarketWords } from "@/lib/market/infer/terms";
import { contentTokens, GENERIC_TOKENS, ownBrandTokens, stemKey } from "@/lib/market/questions/select";
import { googleWrapper, registrableDomain, resolvedOf } from "@/lib/market/rivals/domains";
import { canonicalUrl, googleRead, readingOf } from "@/lib/measure/page-reading";
import type { StoredReport } from "@/lib/scan/report";
import type { Candidate } from "./derive/candidate";
import { fitOf } from "./rank/points";
import type { OwnLivePage } from "./refresh";
import { isOwnRefresh, qualifiesForADay, type Evidence, type Family, type Opportunity, type OpportunityType, type Winnability } from "./types";

/** How a search is looked up in a top-ten map or a judgement. */
export function queryKey(query: string): string {
  return query.trim().toLowerCase();
}

type Report = Pick<StoredReport, "questions" | "serps"> & Partial<Pick<StoredReport, "pageQuestions">>;
/** Each question the report bought a measured results page for, with that page. */
const boughtOf = (report: Report) => (report.questions?.kind !== "measured" ? [] : report.questions.value.flatMap((question, index, _, serp = report.serps?.[index]) => (serp?.kind === "measured" ? [[question, serp.value] as const] : [])));

/** The same top tens with each result's domain, address, title and local pack: what kind of business answers a search. */
export function topTenRowsOf(report: Report): Map<string, { rows: { domain: string; url: string; title: string }[]; localPack: boolean }> {
  return new Map(boughtOf(report).flatMap(([question, serp]) => {
    const rows = resolvedOf(serp.organic.slice(0, 10)).map(({ domain, url, title }) => ({ domain, url, title }));
    return rows.length === 0 ? [] : [[queryKey(question.search.keyword), { rows, localPack: (serp.localPack ?? []).length > 0 }] as const];
  }));
}

/** The top ten a report bought for each question and each page question, as canonical addresses by `queryKey`; an unmeasured SERP has none. */
export function topTensOf(report: Report): Map<string, readonly string[]> {
  const topTens = new Map<string, readonly string[]>();
  const read: [string, readonly { url: string }[]][] = [...boughtOf(report).map(([question, serp]): [string, readonly { url: string }[]] => [question.search.keyword, serp.organic]), ...(report.pageQuestions?.rows ?? []).map((row): [string, readonly { url: string }[]] => [row.question.search, row.organic ?? []])];
  for (const [search, organic] of read) {
    const urls = organic.slice(0, 10).filter((row) => googleWrapper(row.url) === null).map((row) => canonicalUrl(row.url));
    if (urls.length > 0 && !topTens.has(queryKey(search))) topTens.set(queryKey(search), urls);
  }
  return topTens;
}

/** Each live page's search to the searches Google shows it for at places 1–`EARNING.offered.max`: Search Console's with
 *  `EARNING.offered.impressions`, and any results page a pass bought (`variants`). One question with it (SPEC §6). */
export function shownFor(pages: readonly { search: string | null; reading: unknown }[]): Map<string, ReadonlySet<string>> {
  const { max, impressions } = EARNING.offered;
  return new Map(pages.flatMap(({ search, reading }, _, __, read = readingOf(reading)) => {
    const shown = [...(googleRead(read?.google)?.queries ?? []).filter((q) => q.position > 0 && q.position <= max && q.impressions >= impressions), ...(read?.variants ?? []).filter((v) => v.place > 0 && v.place <= max)];
    return search === null ? [] : [[queryKey(search), new Set(shown.map((q) => queryKey(q.query)))] as const];
  }));
}

/** Whether two top tens make their searches one topic. */
export function shareATopTen(a: readonly string[], b: readonly string[]): boolean {
  const other = new Set(b);
  return new Set(a.filter((url) => other.has(url))).size >= SAME_TOPIC_SHARED_ADDRESSES;
}

/** What `sameTopic` reads of a row. */
export type TopicOf = Pick<Opportunity, "targetQuery" | "clusterKey" | "absorbedQueries"> & Judged;
type Judged = Pick<Opportunity, "targetQuery"> & { evidence?: Pick<Evidence, "apart" | "uncovered"> | null };

/** The searches a row was judged another question than: open topics' and live pages'. */
export const apartOf = (x: Judged): string[] => [...(x.evidence?.apart ?? []), ...(x.evidence?.uncovered ?? [])];

/** Whether a pass judged that no one page answers both, though their words or top tens are alike. */
function judgedApart(a: Judged, b: Judged): boolean {
  const says = (x: Judged, y: Judged) => y.targetQuery !== null && apartOf(x).includes(queryKey(y.targetQuery));
  return says(a, b) || says(b, a);
}

/** Whether two rows are one topic: one search, a search the other absorbed, any search it holds that Google shows
 *  the other's live page for (`shownFor`), or, unless judged apart, one cluster key or shared top tens. */
export function sameTopic(a: TopicOf, b: TopicOf, topTens: ReadonlyMap<string, readonly string[]>, shown?: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  const oneKey = a.clusterKey !== null && a.clusterKey === b.clusterKey;
  if (a.targetQuery === null || b.targetQuery === null) return oneKey;
  const [qa, qb] = [queryKey(a.targetQuery), queryKey(b.targetQuery)];
  if (qa === qb) return true;
  if (a.absorbedQueries.some((q) => queryKey(q) === qb) || b.absorbedQueries.some((q) => queryKey(q) === qa)) return true;
  const shownTo = (page: string, o: TopicOf) => [o.targetQuery ?? "", ...o.absorbedQueries].some((q) => shown?.get(page)?.has(queryKey(q)));
  if (shownTo(qa, b) || shownTo(qb, a)) return true;
  return !judgedApart(a, b) && (oneKey || shareATopTen(topTens.get(qa) ?? [], topTens.get(qb) ?? []));
}

/** SPEC §6: the topics each of `rows` may repeat and no pass has judged against it (`settled` where one asked and it did
 *  not say apart), a pair once and the first `max` of them: a hint to the same-question judgement. Two open topics that
 *  share a top ten, or two not both `live` that are one in the market's own words (`wordsOf`). */
export function alikeTopics(
  rows: readonly Pick<Opportunity, "targetQuery" | "evidence">[],
  topTens: ReadonlyMap<string, readonly string[]>,
  a: { max: number; live: Pick<ReadonlySet<string>, "has">; wordsOf: (query: string) => string | null; settled: (x: string, y: string) => boolean }
): Map<string, string[]> {
  const hints = new Map<string, string[]>();
  const read = rows.flatMap((row) => (row.targetQuery === null ? [] : [{ row, query: queryKey(row.targetQuery), words: a.wordsOf(row.targetQuery), live: a.live.has(queryKey(row.targetQuery)) }]));
  let left = a.max;
  for (const [i, x] of read.entries()) {
    for (const y of read.slice(i + 1)) {
      if (left <= 0) return hints;
      if (x.query === y.query || (x.live && y.live) || judgedApart(x.row, y.row) || a.settled(x.query, y.query)) continue;
      if ((x.words === null || x.words !== y.words) && (x.live || y.live || !shareATopTen(topTens.get(x.query) ?? [], topTens.get(y.query) ?? []))) continue;
      hints.set(x.query, [...(hints.get(x.query) ?? []), y.query]);
      left -= 1;
    }
  }
  return hints;
}

type JoinOf = { topTens: ReadonlyMap<string, readonly string[]>; shown?: ReadonlyMap<string, ReadonlySet<string>>; market: (MarketWords & { rivals?: readonly { domain: string; name?: string }[] }) | null; brandTokens: readonly string[] };

/** B1's one-question join: `sameTopic`, or one market-aware cluster key not judged apart; given no market, only `sameTopic`. */
export function oneQuestion(a: JoinOf): (x: TopicOf, y: TopicOf) => boolean {
  const rivals = (a.market?.rivals ?? []).map((rival) => (registrableDomain(rival.domain) ?? rival.domain).split(".")[0] ?? "");
  const keys = new Map<TopicOf, string | null>();
  const keyOf = (o: TopicOf) => keys.get(o) ?? keys.set(o, a.market === null ? null : clusterKey(o.targetQuery, [...a.brandTokens, ...rivals], a.market)).get(o)!;
  return (x, y) => sameTopic(x, y, a.topTens, a.shown) || (keyOf(x) !== null && keyOf(x) === keyOf(y) && !judgedApart(x, y));
}

/** B1's join between two searches as typed: a stored row's own search and those it absorbed are one question already. */
export function sameSearch(a: JoinOf, rows: readonly Pick<Opportunity, "targetQuery" | "absorbedQueries">[]): (x: string, y: string) => boolean {
  const joined = oneQuestion(a), held = rows.map((row) => [row.targetQuery ?? [], row.absorbedQueries].flat().map(queryKey));
  const topics = new Map<string, TopicOf>();
  const topicOf = (search: string, key = queryKey(search)) => topics.get(key) ?? topics.set(key, { targetQuery: search, clusterKey: null, absorbedQueries: held.filter((each) => each.includes(key)).flat() }).get(key)!;
  return (x, y) => joined(topicOf(x), topicOf(y));
}

/** What planning's tests read of a live page; a body left out reads no answer-box question. */
export type LivePageText = Pick<OwnLivePage, "row" | "url" | "publishedAt" | "title" | "markdown">;

/** SPEC §6: a live page of ours and a row are one question by B1's join or by planning's own tests (`liveTwin`). */
export function liveQuestion(a: JoinOf): (page: LivePageText, o: Opportunity) => boolean {
  const joined = oneQuestion(a), names = (a.market?.rivals ?? []).flatMap((rival) => rival.name ?? []);
  return (page, o) => joined(page.row, o) || liveTwin(page, o, a.topTens, names);
}

const searchesOf = (o: Opportunity): string[] => [o.targetQuery ?? [], ...o.absorbedQueries].flat().map(queryKey);

/** Beside B1's join, a live page of ours answers a row's question where either holds a search of the other or, unless
 *  the row was judged apart from it, two of their searches share a top ten, they name one product (`oneHead`), or its
 *  title or answer-box question is the row's topic by its own words at `LIVE_TWIN_MIN` (the market's words make one
 *  market's titles alike). Every live page is compared. */
function liveTwin(page: LivePageText, o: Opportunity, topTens: ReadonlyMap<string, readonly string[]>, names: readonly string[]): boolean {
  const [mine, theirs] = [searchesOf(o), searchesOf(page.row)];
  if (mine.some((q) => theirs.includes(q))) return true;
  if (judgedApart(page.row, o)) return false;
  const tens = (qs: string[]) => qs.flatMap((q) => (topTens.has(q) ? [topTens.get(q)!] : []));
  if (tens(mine).some((a) => tens(theirs).some((b) => shareATopTen(a, b)))) return true;
  const question = /^##\s+(.+)$/m.exec(page.markdown ?? "")?.[1]?.trim();
  const known: KnownPage = { source: "reachkit", ref: page.row.id, url: page.url, title: page.title ?? "", headings: question === undefined ? [] : [question], live: true, publishedAt: page.publishedAt };
  // A comparison is one question only with the same products: the keys above, or the alternatives to one of the market's rivals.
  if ([o.targetQuery ?? "", page.row.targetQuery ?? "", page.title ?? ""].some((text) => SHAPES.comparison.test(text.toLowerCase()))) return sameAlternatives({ query: o.targetQuery, title: o.title, names }, known);
  if (oneHead([o.targetQuery, o.title], [page.row.targetQuery, page.title, question])) return true;
  return (closestKnown({ query: o.targetQuery, title: o.title }, [known])?.score ?? 0) >= KNOWN_CONTENT.LIVE_TWIN_MIN;
}

/** The open new-page rows a just-drafted page repeats, folded in so no evening drafts the question again in other words. */
export function nearRepeatsOf(page: Opportunity, open: readonly Opportunity[], topTens: ReadonlyMap<string, readonly string[]>): Opportunity[] {
  return open.filter((row) => row.id !== page.id && row.status === "open" && (row.family === "write" || row.family === "earn") && sameTopic(page, row, topTens));
}

/** The brand tokens a cluster key drops: the customer's own and each measured rival's registrable domain's first label. */
export function brandTokensOf(report: StoredReport): readonly string[] {
  const own = report.market.kind === "unmeasured" ? [] : ownBrandTokens(report.market.value.profile);
  const rivals = report.rivals.kind === "unmeasured" ? [] : report.rivals.value.map((rival) => (registrableDomain(rival.domain) ?? rival.domain).split(".")[0] ?? "");
  return [...own, ...rivals].filter((token) => token.trim() !== "");
}

const SOLUTION_TOKENS: ReadonlySet<string> = new Set(["tool", "software", "app", "platform", "solution"].flatMap((word) => contentTokens(word)));
const LIST_TOKENS: ReadonlySet<string> = new Set(["best", "top", "compare", "comparison"].flatMap((word) => contentTokens(word)));
const HEAD_TOKENS: ReadonlySet<string> = new Set([...SOLUTION_TOKENS, ...contentTokens("checker service")]);

/** Whether two topics' texts name one kind of product with no top ten read: the words before a text's first product
 *  noun, list words aside, at least two, one side's all among the other's ("GEO solutions" is "best GEO tool"). */
export function oneHead(mine: readonly (string | null | undefined)[], theirs: readonly (string | null | undefined)[]): boolean {
  const heads = (texts: typeof mine) => texts.flatMap((text) => {
    const tokens = contentTokens(text ?? ""), head = tokens.slice(0, Math.max(0, tokens.findIndex((t) => HEAD_TOKENS.has(t)))).filter((t) => !LIST_TOKENS.has(t));
    return head.length >= 2 ? [head] : [];
  });
  return heads(mine).some((a) => heads(theirs).some((b) => (a.length <= b.length ? a.every((t) => b.includes(t)) : b.every((t) => a.includes(t)))));
}

/** The parent topic of a query, or `null` where it has none: no query, or nothing left once stop words and brands are
 *  gone. Given the site's market, its own names are one word and its buyer is no qualifier. */
export function clusterKey(query: string | null, brandTokens: readonly string[], market?: MarketWords | null): string | null {
  if (query === null) return null;
  const brands = new Set(brandTokens.flatMap((token) => stemKey(token).split(" ")).filter((t) => t !== ""));
  const tokens = market == null ? stemKey(query).split(" ") : marketTokens(query, market).tokens;
  // A price is one word however it is asked: "x pricing" and "x cost" are one topic. Given the market, "best x tools",
  // "x software" and "top x apps" are one list: the solution nouns are one word and the list words and the year none.
  const folded = (token: string): string => (market == null ? token : SOLUTION_TOKENS.has(token) ? "solution" : LIST_TOKENS.has(token) || /^(?:19|20)\d\d$/.test(token) ? "" : token);
  const all = [...new Set(tokens.map((token) => (PRICE_WORDS.has(token) ? "pricing" : folded(token))))].filter((token) => token !== "").sort();
  const words = all.filter((token) => !brands.has(token));
  if (words.length === 0) return null;
  // Where only a shape is left ("alternatives", "vs") the brand is the topic: one rival's alternatives are not another's.
  const topic = words.every((token) => GENERIC_TOKENS.has(token)) ? all : words;
  return topic.sort().join(" ");
}

/** SPEC §6: Improve of an owned URL, then an Earn asset, then new writing. */
const FAMILY_ORDER: Readonly<Record<Family, number>> = Object.freeze({ improve: 0, earn: 1, write: 2, fix: 3 });

/** `answer_page` > `comparison_page` > `format_page` > `keyword_page`; types outside the Write family share one place. */
const WRITE_TYPE_ORDER: Readonly<Partial<Record<OpportunityType, number>>> = Object.freeze({ answer_page: 0, comparison_page: 1, format_page: 2, keyword_page: 3 });

/** Negative where `a` goes first: family, then Write type; score and age are the ranking's to add. */
export function comparePrecedence(a: { family: Family; type: OpportunityType }, b: { family: Family; type: OpportunityType }): number {
  return FAMILY_ORDER[a.family] - FAMILY_ORDER[b.family] || (WRITE_TYPE_ORDER[a.type] ?? 0) - (WRITE_TYPE_ORDER[b.type] ?? 0);
}

/** A candidate as it is written: its cluster and the sibling searches it absorbed. */
export type ClusteredCandidate = Candidate & { clusterKey: string | null; absorbedQueries: readonly string[] };

export interface CollapsePlan {
  /** Open rows that lost their cluster; applied last, so a failed write dismisses no topic. */
  dismiss: Dismissal[];
  /** Rows that keep their place and take a cluster key or more absorbed searches. */
  update: readonly { id: string; clusterKey: string | null; absorbedQueries: readonly string[] }[];
  insert: readonly ClusteredCandidate[];
  /** Each new-page candidate not inserted: the row it folded into (an inserted candidate's search, until written) and why. */
  folded: Fold[];
}
export type Fold = { query: string; into: string; by: "key" | "words" | "top_ten" | "same_question" };
/** A held row a pass dismissed: the link or pruning predicate that did, and what absorbed its search, `null` where nothing did. */
export type Dismissal = { id: string; query: string | null; into: string | null; by: Fold["by"] | "rival_price" | "rival_brand" | "rivals_compared" | "not_a_search" | "website_left" };

type Member =
  | { kind: "row"; row: Opportunity }
  | { kind: "candidate"; candidate: Candidate };

function volumeOf(m: Member): number {
  const volume = m.kind === "row" ? m.row.volume : m.candidate.volume;
  return volume === null || volume.kind === "unmeasured" ? 0 : volume.value;
}

const shapeOf = (m: Member): { family: Family; type: OpportunityType } => (m.kind === "row" ? m.row : m.candidate);
const plansANewPage = (m: Member): boolean => shapeOf(m).family === "write" || shapeOf(m).family === "earn";
const queryOf = (m: Member): string | null => (m.kind === "row" ? m.row.targetQuery : m.candidate.targetQuery);

const rowOf = (m: Member): Opportunity | Candidate => (m.kind === "row" ? m.row : m.candidate);

const bandOf = (m: Member): Winnability | null => (m.kind === "row" ? m.row.fitBand : m.candidate.fitBand);

/** A row with a page behind it, being written or published: never dismissed, and it always survives its topic. */
function hasAPage(m: Member): boolean {
  return m.kind === "row" && (m.row.status === "queued" || m.row.status === "done");
}

/** The fit a member ranks at (`fitOf`): the higher one keeps a merged topic. */
const memberFit = (m: Member): number => fitOf(rowOf(m));

/** A held open row the committed week placed with its research met or at the margin. */
const researchedDay = (m: Member): boolean => m.kind === "row" && m.row.status === "open" && (m.row.planReason?.research?.state === "met" || m.row.planReason?.research?.state === "at_margin");

function compareMembers(a: Member, b: Member, band: (m: Member) => Winnability | null): number {
  const first = (f: (m: Member) => boolean) => Number(f(b)) - Number(f(a));
  // The higher fit, as in the ranking; then by today's band, so a stale outsized row never wins; and a day the
  // committed week gave, its research paid for, outranks a newer twin.
  return first(hasAPage) || memberFit(b) - memberFit(a) || first((m) => qualifiesForADay(band(m))) || first(researchedDay) || comparePrecedence(shapeOf(a), shapeOf(b)) || first((m) => m.kind === "row") || volumeOf(b) - volumeOf(a);
}

/** One survivor per cluster over the site's open, queued and done non-Fix rows and this pass's candidates. The
 *  survivor absorbs every other member's search (a live page's best other member is kept as its update and absorbs
 *  instead); a losing open row is dismissed and a losing candidate is not written, while a row with a page is never
 *  dismissed. */
export function collapse(a: {
  existing: readonly Opportunity[];
  candidates: readonly Candidate[];
  brandTokens: readonly string[];
  /** A stored row's band as today's right-sizing reads it; absent, the row's own column stands. */
  today?: (row: Opportunity) => Winnability | null;
  /** The stored top ten of a search, by `queryKey`; a search with none joins nothing by overlap. */
  topTens?: ReadonlyMap<string, readonly string[]>;
  /** The pass's same-question judgement: a search, by `queryKey`, to the search it asks the same question as. */
  sameQuestion?: ReadonlyMap<string, string>;
  /** The site's concluded market, whose own words join two searches. Absent joins by the words alone. */
  market?: MarketWords | null;
  /** The rows behind the site's live pages; a `done` row reads as live too. */
  live?: Pick<ReadonlySet<string>, "has">;
}): CollapsePlan {
  const byKey = new Map<string, Member[]>();
  const insert: ClusteredCandidate[] = [];
  const keyOf = new Map<Member, string>();

  const add = (key: string | null, member: Member): boolean => {
    if (key === null) return false;
    const group = byKey.get(key) ?? [];
    group.push(member);
    byKey.set(key, group);
    keyOf.set(member, key);
    return true;
  };

  // A stored absorbed search stays a row's only while it is directly one question with the row's own search, so a list
  // an earlier chain of joins wrote heals here and binds nothing more.
  const same = new Set([...(a.sameQuestion ?? [])].flatMap(([x, y]) => [`${queryKey(x)}\n${queryKey(y)}`, `${queryKey(y)}\n${queryKey(x)}`]));
  const marketKey = (q: string) => (a.market == null ? null : clusterKey(q, a.brandTokens, a.market));
  const tens = (q: string) => a.topTens?.get(queryKey(q)) ?? [];
  const split = new Set([...a.existing, ...a.candidates].flatMap((o) => (o.targetQuery === null ? [] : apartOf(o).flatMap((q) => [`${queryKey(o.targetQuery!)}\n${q}`, `${q}\n${queryKey(o.targetQuery!)}`]))));
  const one = (x: string | null, y: string | null) => x !== null && x === y;
  const direct = (own: string, q: string) => one(clusterKey(own, a.brandTokens), clusterKey(q, a.brandTokens)) || (!split.has(`${queryKey(own)}\n${queryKey(q)}`) && (one(marketKey(own), marketKey(q)) || shareATopTen(tens(own), tens(q)))) || same.has(`${queryKey(own)}\n${queryKey(q)}`);
  const trimmed: Opportunity[] = [];
  for (const held of a.existing) {
    if (held.family === "fix" || held.status === "dismissed") continue;
    // A refresh of a page of ours is the update of that page, not a second page on its topic, so it never competes with the page's own row.
    if (isOwnRefresh(held)) continue;
    const kept = held.targetQuery === null ? held.absorbedQueries : held.absorbedQueries.filter((q) => direct(held.targetQuery!, q));
    const row = { ...held, absorbedQueries: kept }, member: Member = { kind: "row", row };
    if (kept.length !== held.absorbedQueries.length) trimmed.push(row);
    add(held.clusterKey ?? clusterKey(held.targetQuery, a.brandTokens), member);
  }
  for (const candidate of a.candidates) {
    const key = candidate.family === "fix" ? null : clusterKey(candidate.targetQuery, a.brandTokens);
    if (!add(key, { kind: "candidate", candidate })) insert.push({ ...candidate, clusterKey: null, absorbedQueries: [] });
  }

  const band = (m: Member): Winnability | null =>
    m.kind === "row" && a.today !== undefined ? a.today(m.row) ?? m.row.fitBand : bandOf(m);
  const rank = (x: Member, y: Member) => compareMembers(x, y, band);
  const why = new Map<string, Fold["by"]>();
  const groups = joinTopics(byKey, a.topTens ?? new Map(), a.sameQuestion ?? new Map(), marketKey, rank, why, split);
  const isLive = (m: Member): boolean => m.kind === "row" && (m.row.status === "done" || a.live?.has(m.row.id) === true);

  const dismiss: Dismissal[] = [], folded: Fold[] = [];
  const update: { id: string; clusterKey: string | null; absorbedQueries: string[] }[] = [];
  for (const members of groups) {
    const [first, ...others] = [...members].sort(rank);
    if (first === undefined) continue;
    // A live page keeps its searches and its best other member stays as its update, unless a page of it is being written.
    const best = !isLive(first) ? first : others.some((m) => hasAPage(m) && !isLive(m)) ? undefined : others.find((m) => !hasAPage(m));
    // Losers are dismissed after the survivor is written, so a candidate for the target an open row holds yields to that row, and a key another open or queued row holds stays its own.
    const survivor = (best?.kind === "candidate" ? members.find((m) => m.kind === "row" && m.row.status === "open" && m.row.type === best.candidate.type && m.row.targetQuery === best.candidate.targetQuery && m.row.targetRef === best.candidate.targetRef) : undefined) ?? best;
    const key = keyOf.get(survivor ?? first) as string, held = new Set(members.flatMap((m) => (m !== survivor && m.kind === "row" && m.row.status !== "done" ? [m.row.clusterKey] : [])));
    const written = !held.has(key) ? key : survivor?.kind === "row" ? survivor.row.clusterKey : null;
    const rest = members.filter((member) => member !== first && member !== survivor);
    const own = survivor === undefined ? null : (queryOf(survivor)?.trim().toLowerCase() ?? null);
    const absorbed = new Set<string>(survivor?.kind === "row" ? survivor.row.absorbedQueries : []);
    // A group joins on its lead's links, so a fold not keyed with its survivor names the link that joined it.
    const into = survivor ?? first, lead = keyOf.get(members[0]!)!, at = keyOf.get(into)!, by = (k: string) => (k === at ? "key" : (why.get(`${at}\n${k}`) ?? why.get(`${lead}\n${k}`) ?? "key"));
    const idOf = (m: Member) => (m.kind === "row" ? m.row.id : (queryOf(m) ?? ""));
    for (const member of rest) {
      if (hasAPage(member)) continue;
      if (member.kind === "row") dismiss.push({ id: member.row.id, query: member.row.targetQuery, into: survivor === undefined ? null : idOf(survivor), by: by(keyOf.get(member)!) });
      // What it had absorbed is taken on only where it is one question with the survivor itself, so no merge chains.
      for (const query of [queryOf(member), ...(member.kind === "row" ? member.row.absorbedQueries.filter((q) => own !== null && direct(own, q)) : [])]) {
        if (query !== null && query.trim().toLowerCase() !== own) absorbed.add(query);
      }
    }
    const absorbedQueries = [...absorbed].sort();
    for (const m of members) if (m !== survivor && m.kind === "candidate" && plansANewPage(m) && queryOf(m) !== null) folded.push({ query: queryOf(m)!, into: idOf(into), by: by(keyOf.get(m)!) });

    if (survivor === undefined) continue;
    if (survivor.kind === "candidate") {
      insert.push({ ...survivor.candidate, clusterKey: written, absorbedQueries });
    } else if (survivor.row.clusterKey !== written || absorbedQueries.join("\n") !== [...survivor.row.absorbedQueries].sort().join("\n")) {
      update.push({ id: survivor.row.id, clusterKey: written, absorbedQueries });
    }
  }
  for (const row of trimmed.filter((row) => !dismiss.some((d) => d.id === row.id) && !update.some((u) => u.id === row.id))) update.push({ id: row.id, clusterKey: row.clusterKey, absorbedQueries: [...row.absorbedQueries].sort() });
  return { dismiss, update, insert, folded };
}

/** The word-key groups, the best one taking each group joined to it directly: a chain of joins is not one question. Only
 *  a member that plans a new page joins: an Improve is already the update of a page, and folding it in would drop that page's refresh. */
function joinTopics(
  byKey: ReadonlyMap<string, Member[]>,
  topTens: ReadonlyMap<string, readonly string[]>,
  sameQuestion: ReadonlyMap<string, string>,
  marketKey: (query: string) => string | null,
  rank: (x: Member, y: Member) => number,
  why: Map<string, Fold["by"]>,
  split: ReadonlySet<string>
): Member[][] {
  const linked = new Map<string, Set<string>>();
  const link = (from: string, to: string, by: Fold["by"]) => (why.has(`${from}\n${to}`) || why.set(`${from}\n${to}`, by), linked.set(from, (linked.get(from) ?? new Set()).add(to)));
  const join = (x: string, y: string, by: Fold["by"]) => link(x, y, by) && link(y, x, by);

  const keyOfQuery = new Map<string, string>();
  const keyOfMarket = new Map<string, { key: string; query: string }[]>();
  const tops: { key: string; query: string; urls: readonly string[] }[] = [];
  const alike = (x: { key: string; query: string }, y: { key: string; query: string }, by: Fold["by"]) => x.key !== y.key && !split.has(`${queryKey(x.query)}\n${queryKey(y.query)}`) && join(x.key, y.key, by);
  for (const [key, members] of byKey) {
    for (const member of members) {
      const query = queryOf(member);
      if (query === null || !plansANewPage(member)) continue;
      keyOfQuery.set(queryKey(query), key);
      // One search in the market's own words is one topic until it is judged apart.
      const shared = marketKey(query), twins = shared === null ? [] : (keyOfMarket.get(shared) ?? []);
      for (const other of twins) alike(other, { key, query }, "words");
      if (shared !== null) keyOfMarket.set(shared, [...twins, { key, query }]);
      const urls = topTens.get(queryKey(query));
      if (urls !== undefined) tops.push({ key, query, urls });
    }
  }
  for (let i = 0; i < tops.length; i++) {
    for (let j = i + 1; j < tops.length; j++) {
      if (shareATopTen(tops[i]!.urls, tops[j]!.urls)) alike(tops[i]!, tops[j]!, "top_ten");
    }
  }
  for (const [search, sameAs] of sameQuestion) {
    const [x, y] = [keyOfQuery.get(queryKey(search)), keyOfQuery.get(queryKey(sameAs))];
    if (x !== undefined && y !== undefined) join(x, y, "same_question");
  }
  // A search a held row already absorbed is that row's topic when a later pass derives it again.
  for (const [key, members] of byKey) {
    for (const member of members) {
      if (member.kind !== "row" || !plansANewPage(member)) continue;
      for (const query of member.row.absorbedQueries) {
        const other = keyOfQuery.get(queryKey(query));
        if (other !== undefined) join(key, other, "key");
      }
    }
  }

  const best = new Map([...byKey].map(([key, members]) => [key, [...members].sort(rank)[0]!]));
  const left = new Set(byKey.keys());
  return [...left].sort((x, y) => rank(best.get(x)!, best.get(y)!)).flatMap((key) => {
    if (!left.has(key)) return [];
    const topic = [...new Set([key, ...linked.get(key) ?? []])].filter((other) => left.has(other));
    for (const taken of topic) left.delete(taken);
    return [topic.flatMap((taken) => byKey.get(taken)!)];
  });
}
