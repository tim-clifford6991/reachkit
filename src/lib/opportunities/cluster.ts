// What makes two searches the same words: the key the database keeps one open topic for, and the join the tracked prompts are
// asked by. Whether two topics ask one question is the week's judgement's to say (`judge.ts`), and the day's. Pure.
import { SAME_TOPIC_SHARED_ADDRESSES } from "@/lib/config/constants";
import { PRICE_WORDS } from "@/lib/locale/language";
import { marketTokens, type MarketWords } from "@/lib/market/infer/terms";
import { contentTokens, GENERIC_TOKENS, ownBrandTokens, stemKey } from "@/lib/market/questions/select";
import { googleWrapper, registrableDomain, resolvedOf } from "@/lib/market/rivals/domains";
import { canonicalUrl } from "@/lib/measure/page-reading";
import type { StoredReport } from "@/lib/scan/report";
import type { Family, Opportunity, OpportunityType } from "./types";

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

type TopicOf = Pick<Opportunity, "targetQuery" | "clusterKey" | "absorbedQueries">;

/** Whether two rows hold one search: the same words, or one the other absorbed. */
export function sameTopic(a: TopicOf, b: TopicOf): boolean {
  if (a.clusterKey !== null && a.clusterKey === b.clusterKey) return true;
  const searches = (o: TopicOf) => [o.targetQuery ?? [], o.absorbedQueries].flat().map(queryKey), theirs = searches(b);
  return [a.targetQuery ?? []].flat().some((q) => theirs.includes(queryKey(q))) || (b.targetQuery !== null && searches(a).includes(queryKey(b.targetQuery)));
}

/** Whether two searches are asked as one tracked prompt: the same words in the market's own, one a stored row took in with the other, or a shared top ten. */
export function sameSearch(a: { topTens: ReadonlyMap<string, readonly string[]>; market: (MarketWords & { rivals?: readonly { domain: string }[] }) | null; brandTokens: readonly string[] }, rows: readonly Pick<Opportunity, "targetQuery" | "absorbedQueries">[]): (x: string, y: string) => boolean {
  const brands = [...a.brandTokens, ...(a.market?.rivals ?? []).map((rival) => (registrableDomain(rival.domain) ?? rival.domain).split(".")[0] ?? "")];
  const held = rows.map((row) => [row.targetQuery ?? [], row.absorbedQueries].flat().map(queryKey)), keys = new Map<string, string | null>();
  const keyOf = (q: string) => keys.get(q) ?? keys.set(q, a.market === null ? null : clusterKey(q, brands, a.market)).get(q)!;
  return (one, other) => {
    const [x, y] = [queryKey(one), queryKey(other)], theirs = new Set(a.topTens.get(y) ?? []);
    return x === y || held.some((row) => row.includes(x) && row.includes(y)) || (keyOf(x) !== null && keyOf(x) === keyOf(y)) || new Set((a.topTens.get(x) ?? []).filter((url) => theirs.has(url))).size >= SAME_TOPIC_SHARED_ADDRESSES;
  };
}

/** The brand tokens a cluster key drops: the customer's own and each measured rival's registrable domain's first label. */
export function brandTokensOf(report: StoredReport): readonly string[] {
  const own = report.market.kind === "unmeasured" ? [] : ownBrandTokens(report.market.value.profile);
  const rivals = report.rivals.kind === "unmeasured" ? [] : report.rivals.value.map((rival) => (registrableDomain(rival.domain) ?? rival.domain).split(".")[0] ?? "");
  return [...own, ...rivals].filter((token) => token.trim() !== "");
}

const SOLUTION_TOKENS: ReadonlySet<string> = new Set(["tool", "software", "app", "platform", "solution"].flatMap((word) => contentTokens(word)));
const LIST_TOKENS: ReadonlySet<string> = new Set(["best", "top", "compare", "comparison"].flatMap((word) => contentTokens(word)));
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
