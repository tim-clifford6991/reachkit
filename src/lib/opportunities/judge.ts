// SPEC §6 *The week's topics are one judgement*: one call sees the business, what Google and the AI engines showed, the site's
// own pages and every open topic, and puts the topics in order. It stores each one's place, who its page is for, what it adds
// and its title, and says which are not this business's or are already answered. Nothing downstream judges a topic again but
// the day's own repeat check. A call that fails or is cut off stores nothing: the week then plans from the topics judged before.
import { z } from "zod";
import { TOPIC_JUDGE } from "@/lib/config/constants";
import { withCostContext, type CostContext } from "@/lib/costs";
import { DRAFT_POLICY_VERSION } from "@/lib/generate/cost";
import { llm } from "@/lib/llm";
import { COUNTRIES, listedRegion, type Language, type Place } from "@/lib/locale/locales";
import { folded, namesPlace, REGION_CODES } from "@/lib/locale/place";
import { siteLocale } from "@/lib/locale/site";
import { tellOwner } from "@/lib/mail/ops/incident";
import { ANGLE_ASK, ANGLE_PATTERNS, ANGLE_SCHEMA, angleGates, casedTitle, namesAreReal, pickAngle, repairedAngle, type AngleContext } from "@/lib/market/questions/angle";
import { borneOut } from "@/lib/market/infer/terms";
import { brandOf } from "@/lib/market/questions/select";
import { searchKey } from "@/lib/market/questions/measured";
import { canonicalUrl } from "@/lib/measure/page-reading";
import { recordOpsEvent } from "@/lib/ops/events";
import { openingTextOf } from "@/lib/presentation/first-lines";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { queryKey, topTenRowsOf } from "./cluster";
import { isRising } from "./content-type";
import { brandsOf, productsNamed, sourceOf } from "./derive/topics";
import { measuredVolume } from "./intent";
import { pageTypeOf } from "./page-type";
import { assessReadiness } from "./readiness";
import { readOpportunity } from "./row";
import { opportunityStore } from "./store";
import { isResting, OUTSIZED, type BusinessFit, type Evidence, type Opportunity, type PageType, type TopicSource } from "./types";

export const JUDGE_CALL_SITE = "topic-judge";

const WHY_NOT = ["elsewhere", "other_business", "other_reader", "unrelated"] as const;
const SCHEMA = z.strictObject({
  order: z.array(z.number().int()),
  pages: z.array(z.strictObject({ i: z.number().int(), reader: z.string(), adds: z.string(), choosing: z.boolean(), angle: ANGLE_SCHEMA })),
  repeats: z.array(z.strictObject({ i: z.number().int(), page: z.number().int().nullable(), topic: z.number().int().nullable() })),
  not_ours: z.array(z.strictObject({ i: z.number().int(), why: z.string().meta({ enum: [...WHY_NOT] }) })),
  missing: z.array(z.string()),
});
type Answer = z.infer<typeof SCHEMA>;

const taskIn = (language: Language, placed: boolean): string => [
  "You plan what this business publishes. `topics` are searches it could write a page for; `pages` are the pages its website already has and the topics the customer refused. Decide which topics deserve a page, and in which order.",
  "Put every topic in exactly one of `order`, `repeats` and `not_ours`.",
  "`not_ours`: the searcher is not this business's buyer, `market.buyer`. `elsewhere`: another town, area or country than the one it serves. `other_business`: the search looks for a named shop, chain or provider, or for a market in `notOurMarket`. `other_reader`: mostly students, job seekers or another trade, or words no person would type, such as a vendor's own label. `unrelated`: nothing to do with what it sells or works with. An early, practical or small question the buyer asks about what the business works with is ours.",
  ...(placed ? ["`place` is the one town the business serves. A town of the same name in another region or country is `elsewhere`, and so is any other town. An entry's `after` is what follows the town's name in the search, a region's short form written out: where it is a region or country, that is where the town in the search is."] : []),
  "`repeats`: one page would fully answer both searches and leave the reader nothing to look up. Name the `p` of the page, or the `i` of the topic that is worded better and stays in `order`; the other of the two is null. Different words, word order, an abbreviation or the same two things compared the other way round are one question; so are a list of tools, a page of software and a 'best' page for one category. Being about the same thing is not enough: why it fails, how to do it, what it is, what it costs and whom to hire are different questions, and so is the same question for a narrower group or kind of thing. A topic that asks what a `refused` page asks repeats it.",
  "`order`: best first, by what the page is worth to this business: how close the searcher is to needing what it sells, how many search (`searches` a month; absent, none were measured), whether the search is `rising` or was seen `asked_beside` another, whether AI answers name a rival in the business's place (`ai_names`), where Google already shows the site for it (`we_rank`; in the first places a page of its own answers it), and whether the business knows something of its own to say. One marked `too_big` is held by far stronger sites and goes below one it can win. Learn from `pages`: more of what is `working`, less of what is `not_working`. Spread the first ten over different problems of the buyer. Guides that help the buyer understand, compare and decide come before pages about the business. A comparison of named products goes high only where buyers of this market choose between providers by name. In Google's AI answers a company's own 'best' list is quoted about half as often as its explainer, so of two equal topics the explainer goes first. A topic with `news` goes high where the event changes what the buyer does, and low where it does not. A topic marked `shown` was promised to the customer: move it down only for one that is clearly better.",
  `\`pages\`: for each of the first ${TOPIC_JUDGE.detailed} of \`order\`, in that order: \`reader\`, one sentence starting with "For" that says who the page is for and what they are trying to do; \`adds\`, one sentence on what it gives them that the top results in \`ranks\` and the site's own pages do not; \`choosing\`, whether the searcher is choosing or buying what this business sells; and \`angle\`. Both sentences are read by the business's owner: plain English whatever the site's language, at most 20 words each, no figure, no jargon, and no claim the input does not support.`,
  `\`angle\` is ${ANGLE_ASK.pages}`,
  ANGLE_ASK.title(language),
  "The title of a topic with `news` leads with `news.event` and a figure `news.claims` state, then the reader's outcome, and never this business's product.",
  `\`missing\`: up to ${TOPIC_JUDGE.missing} searches this buyer types, in the site's language, on problems and decisions no topic and no page covers, each at most ten words.`,
].join(" ");

/** What a search says after the place's name, a region's short form written out, as the model drops one it takes for a slip:
 *  "alabama" in "boiler repair sheffield al". A short form that is also the business's own country's ("berlin de") stands. */
function afterPlace(search: string, place: Place, country: string): string {
  const words = folded(search).split(" ");
  const end = words.findIndex((_, i) => namesPlace(words.slice(0, i + 1).join(" "), place));
  const after = end === -1 ? "" : words.slice(end + 1).join(" ");
  return after === country.toLowerCase() ? after : (REGION_CODES[after] ?? after);
}

/** A page a topic may repeat: one of ours, one of the customer's own, or a topic the customer refused. `ref` is what the topic stores. */
interface Taken { ref: string; title: string; search?: string; opens?: string; doing?: "working" | "not_working"; refused?: true }

/** Whether a topic's answer still stands, so the call is not asked of it: not this business's, or a repeat of what is still there. */
const settled = (o: Opportunity, adoptedAt: string | null | undefined, stands: (ref: string) => boolean): boolean =>
  (adoptedAt == null || (o.evidence.choice?.at ?? o.createdAt) >= new Date(adoptedAt)) && (o.evidence.same === undefined ? o.businessFit === 0 : stands(o.evidence.same));

/** Topics no call has judged first, then the best of the earlier ones, so `TOPIC_JUDGE.shown` cuts the worst. */
function byNeed(a: Opportunity, b: Opportunity): number {
  const key = (o: Opportunity) => [Number(o.planReason != null), Number(o.evidence.choice === undefined), o.evidence.choice?.at.getTime() ?? 0, -(o.evidence.choice?.rank ?? 0), measuredVolume(o.volume) ?? 0];
  const [x, y] = [key(a), key(b)], n = x.findIndex((value, i) => value !== y[i]);
  return n < 0 ? 0 : y[n]! - x[n]!;
}

/** Everything the call is shown, read from stored rows alone. */
async function gather(siteId: string, now: Date) {
  const store = opportunityStore();
  const [report, sited, locale, open, held, live, theirs, versions, dismissed] = await Promise.all([
    store.currentReport(siteId),
    store.marketFor(siteId, { quoted: true }),
    siteLocale(siteId),
    store.openRankable(siteId),
    store.clusterable(siteId),
    store.refreshPages(siteId),
    store.freePageLive?.(siteId).catch(() => null) ?? null,
    // Verdicts that cannot be read teach nothing.
    store.judgedVersions(siteId).catch(() => []),
    store.dismissedSearches(siteId),
  ]);
  if (report === null) return null;
  const inventory = await store.inventoryFor(report.domain);
  const doing = new Map(versions.flatMap((version) => (version.latest === null || version.latest.verdict === "too_early" ? [] : [[canonicalUrl(version.url), version.latest.verdict === "working" && version.fell !== true ? "working" : "not_working"] as const])));
  const ours = [...live, ...(theirs == null ? [] : [theirs])], oursAt = new Set(ours.map((page) => canonicalUrl(page.url)));
  // A refused topic's own search comes before those it absorbed.
  const stopped = dismissed.filter((row, n) => row.stopped && dismissed.findIndex((each) => each.id === row.id) === n);
  const taken: Taken[] = [
    ...ours.slice(-TOPIC_JUDGE.live).map((page) => {
      const verdict = doing.get(canonicalUrl(page.url)), opens = openingTextOf(page.markdown ?? "").slice(0, TOPIC_JUDGE.opening).trim();
      return { ref: page.url || page.row.id, title: page.title || (page.row.title ?? ""), ...(page.row.targetQuery === null ? {} : { search: page.row.targetQuery }), ...(opens === "" ? {} : { opens }), ...(verdict === undefined ? {} : { doing: verdict }) };
    }),
    ...inventory.filter((page) => page.title.trim() !== "" && !oursAt.has(canonicalUrl(page.url))).slice(0, TOPIC_JUDGE.own).map((page) => ({ ref: page.url, title: page.title })),
    ...stopped.map((row) => ({ ref: row.id, title: row.title ?? row.query, search: row.query, refused: true as const })),
  ];
  const standing = new Set([...taken.map((page) => page.ref), ...ours.map((page) => page.url), ...inventory.map((page) => page.url), ...stopped.map((row) => row.id), ...held.map((row) => row.id)]);
  const topics = open.map(readOpportunity).filter((o) => o.targetQuery !== null && !isResting(o, now) && !settled(o, sited.adoptedAt, (ref) => standing.has(ref))).sort(byNeed).slice(0, TOPIC_JUDGE.shown);
  const topTens = await store.topTenRows([...new Set(topics.map((o) => o.scanId))]).catch(() => new Map<string, { rows: { title?: string }[] }>());
  return { report, market: sited.market, name: sited.name ?? null, knowledge: sited.knowledge ?? null, locale, taken, topics, ranks: new Map([...topTens, ...topTenRowsOf(report)].map(([search, read]) => [search, read.rows.slice(0, 5).flatMap((row) => (row.title ? [row.title] : []))] as const)) };
}
type Gathered = NonNullable<Awaited<ReturnType<typeof gather>>>;

const newsOf = (o: Opportunity) => (o.evidence.family === "write" ? o.evidence.hot : undefined);

/** Who buys and for what, as a title may say it: nothing where neither the site nor the customer does. */
function readerOf({ market, report }: Gathered): { buyer: string; job: string } {
  if (market !== null) return { buyer: borneOut(market, "buyer"), job: borneOut(market, "job") };
  return report.market.kind === "unmeasured" ? { buyer: "", job: "" } : { buyer: report.market.value.profile.audienceTerms.join(", "), job: report.market.value.profile.job };
}

function inputOf(g: Gathered): Record<string, unknown> & { task: string } {
  const { market, locale, report } = g, profile = report.market.kind === "unmeasured" ? null : report.market.value.profile, place = locale.place;
  const said = Object.fromEntries(Object.entries(readerOf(g)).filter(([, text]) => text !== ""));
  const region = place && listedRegion(place), at = new Map(report.ownRankedRows.map((row) => [queryKey(row.keyword), row.position] as const));
  return {
    task: taskIn(locale.language, place !== undefined),
    product: { domain: report.domain, offering: profile?.offeringType ?? null, ...(g.knowledge === null ? {} : { knowledge: g.knowledge.map((passage, i) => ({ i, about: passage.about, text: passage.text })) }) },
    market: market === null
      ? { category: profile?.category, ...said }
      : { ...said, category: market.category, synonyms: market.synonyms, differentiators: market.differentiators, notOurMarket: market.notOurMarket, rivals: market.rivals.map((rival) => rival.name || rival.domain) },
    ...(place === undefined ? {} : { place: { name: place.name, ...(region === undefined ? {} : { region }), country: COUNTRIES[locale.country].location } }),
    pages: g.taken.map(({ title, search, opens, doing, refused }, p) => ({ p, title, search, opens, doing, refused })),
    topics: g.topics.map((o, i) => {
      const evidence = o.evidence, search = o.targetQuery!, volume = measuredVolume(o.volume) ?? 0, news = newsOf(o), ranks = (g.ranks.get(queryKey(search)) ?? []).slice(0, 3), write = evidence.family === "write" ? evidence : null, we = at.get(queryKey(search)) ?? (write?.shown === undefined ? undefined : Math.round(write.shown.place));
      const after = place === undefined ? "" : afterPlace(search, place, locale.country);
      return {
        i, search,
        ...(volume > 0 ? { searches: volume } : {}),
        ...(isRising(evidence) ? { rising: true } : {}),
        ...(write?.askedBeside === undefined ? {} : { asked_beside: write.askedBeside.term }),
        ...(o.source === "ai_gap" ? { ai_names: write?.win?.competitor ?? write?.rival?.domain ?? "a rival" } : {}),
        ...(o.fitBand === OUTSIZED ? { too_big: true } : {}),
        ...(we === undefined ? {} : { we_rank: we }),
        ...(after === "" ? {} : { after }),
        ...(ranks.length === 0 ? {} : { ranks }),
        ...(news?.reason?.event ? { news: { event: news.reason.names ?? news.reason.event, claims: news.claims.map((claim) => claim.quote), changes_what_buyers_do: news.changes !== false } } : {}),
        ...(o.planReason == null ? {} : { shown: true }),
      };
    }),
  };
}

/** What a topic's title and sentences may name, and what its title must do, by the topic. */
function contextsOf(g: Gathered): (o: Opportunity) => AngleContext {
  const { buyer, job } = readerOf(g);
  const { market, report, knowledge, locale } = g, profile = report.market.kind === "unmeasured" ? null : report.market.value.profile, texts = (knowledge ?? []).map((passage) => passage.text);
  const rivals = market?.rivals.flatMap((rival) => [rival.name, rival.domain]) ?? [];
  const says = [profile?.offeringType ?? "", ...(profile?.offerings ?? []).map((line) => line.name), ...(market?.differentiators ?? []), ...(knowledge ?? []).filter((passage) => passage.about === "offering" || passage.about === "differentiator").map((passage) => passage.text)];
  // The name the page's own text uses (`siteRulesOf`): the customer's, else the one read off its site.
  const name = g.name ?? profile?.brandTokens[0] ?? null;
  const offering = { brand: brandOf(report.domain), says, common: [job], audience: [buyer, ...texts] };
  return (o) => {
    const news = newsOf(o), event = news?.reason?.event ? { event: news.reason.names ?? news.reason.event, claims: news.claims.map((claim) => claim.quote) } : undefined;
    return { search: o.targetQuery ?? "", sources: [...texts, report.domain, ...rivals, ...(event === undefined ? [] : [event.event, ...event.claims])], ranks: g.ranks.get(queryKey(o.targetQuery ?? "")) ?? [], name, rivals, offering, language: locale.language, ...(event === undefined ? {} : { hot: event }), ...(knowledge === null ? {} : { passages: knowledge.length }) };
  };
}

/** A topic's title: one the customer may have seen stands while it passes the checks; else the judged angle's, its small faults
 *  repaired; else its own words in Title Case. */
function titled(o: Opportunity, angle: Answer["pages"][number]["angle"] | undefined, a: AngleContext): { title: string; angle?: NonNullable<ReturnType<typeof pickAngle>> } {
  const stored = o.title?.trim() ?? "";
  if (stored !== "" && angleGates({ pattern: "P2", title: stored, promise: "", fact: null }, a).length === 0) return { title: casedTitle(stored, a) };
  const given = angle === undefined || !ANGLE_PATTERNS.includes(angle.pattern) ? [] : [angle], first = pickAngle(given, a), kept = first?.faults.length === 0 ? first : repairedAngle(given, a);
  return kept === null ? { title: casedTitle(stored || a.search, a) } : { title: kept.title, angle: kept };
}

interface Placed { o: Opportunity; fit: BusinessFit; evidence: Evidence; title?: string; absorbs: string[] }

/** Every topic shown, with what its row stores: one the answer leaves out, or pairs with nothing it can repeat, goes last in the
 *  order. None where the answer names no topic shown. Pure. */
export function placed(answer: Answer, g: Gathered, now: Date): Placed[] {
  const { topics, taken } = g, brands = brandsOf(g), contextOf = contextsOf(g), products = (query: string | null | undefined) => productsNamed(query ?? "", { market: g.market, rivals: brands.rivals });
  if (![...answer.order, ...[...answer.repeats, ...answer.not_ours].map(({ i }) => i)].some((i) => topics[i] !== undefined)) return [];
  const not = new Set(answer.not_ours.map(({ i }) => i)), pairs = new Map<number, { ref: string; topic?: number }>();
  for (const { i, page, topic } of answer.repeats) {
    const o = topics[i], to = page === null ? undefined : taken[page], other = topic === null ? undefined : topics[topic];
    // Two searches that name different products are never one question, whatever the answer says.
    if (o === undefined || pairs.has(i)) continue;
    if (to !== undefined && (to.search === undefined || products(o.targetQuery) === products(to.search))) pairs.set(i, { ref: to.ref });
    else if (other !== undefined && !not.has(topic!) && products(o.targetQuery) === products(other.targetQuery)) pairs.set(i, { ref: other.id, topic: topic! });
  }
  // Topics that repeat each other in a circle leave none standing, so each keeps its place in the order.
  const circles = [...pairs.keys()].filter((i) => {
    let at = pairs.get(i)!.topic;
    for (let n = 0; at !== undefined && at !== i && n < pairs.size; n++) at = pairs.get(at)?.topic;
    return at === i;
  });
  for (const i of circles) pairs.delete(i);
  // A repeat of a repeat follows to what stands.
  const standing = (to: { ref: string; topic?: number }): { ref: string; topic?: number } => (to.topic === undefined || !pairs.has(to.topic) ? to : standing(pairs.get(to.topic)!));
  const same = new Map([...pairs].map(([i, to]) => [i, standing(to)] as const));
  const order = [...new Set([...answer.order, ...topics.keys()])].filter((i) => topics[i] !== undefined && !same.has(i) && !not.has(i));
  const pages = new Map(answer.pages.map((page) => [page.i, page] as const));
  return topics.flatMap((o, i): Placed[] => {
    const kept: Evidence = { ...o.evidence, same: undefined }, at = order.indexOf(i), choice = { at: now, rank: at < 0 ? topics.length : at }, held = same.get(i);
    if (held !== undefined) return [{ o, fit: o.businessFit ?? 2, evidence: { ...kept, choice, same: held.ref } as Evidence, absorbs: [] }];
    if (not.has(i)) return [{ o, fit: 0 as const, evidence: { ...kept, choice } as Evidence, absorbs: [] }];
    const page = pages.get(i), context = contextOf(o), fact = g.knowledge?.[page?.angle.fact ?? -1];
    // A sentence naming what no source holds is left out, as a title is.
    const said = (text: string | undefined) => (text !== undefined && text.trim() !== "" && namesAreReal(text, context) ? text.trim() : undefined);
    const reader = said(page?.reader), adds = said(page?.adds), { title, angle } = titled(o, page?.angle, context);
    const evidence = { ...kept, choice: { ...choice, ...(reader === undefined ? {} : { reader }), ...(adds === undefined ? {} : { adds }) }, ...(angle === undefined ? {} : { angle: { pattern: angle.pattern, promise: angle.promise, gap: angle.gap } }), ...(page === undefined ? {} : { fitFact: fact === undefined || fact.about === "offering" || fact.unquoted ? null : { text: fact.text, source: fact.source } }) } as Evidence;
    return [{ o, fit: page?.choosing === true ? (3 as const) : (2 as const), evidence, title, absorbs: [...same].flatMap(([other, to]) => (to.topic === i ? [topics[other]!.targetQuery!, ...topics[other]!.absorbedQueries] : [])) }];
  });
}

/** The judgement as one step hands it to the next: what each topic's row is to hold. Plain data, so a step's store may turn its dates to text. */
export interface Judged {
  siteId: string;
  scanId: string;
  rows: { id: string; evidence: Evidence; title?: string; fit: BusinessFit; source: TopicSource; pageType: PageType | null; cluster?: { key: string | null; absorbed: string[] } }[];
  missing: string[];
}

/** Judges the site's open topics together and stores nothing; `null` where no answer came. Every spend is the week's. */
export async function askTopics(a: { siteId: string; scanId: string; now: Date }): Promise<Judged | null> {
  const g = await gather(a.siteId, a.now);
  // The test customer's topics are stored judged, and it buys nothing.
  if (g === null || g.topics.length === 0 || isTestCustomer(g.report.domain)) return null;
  // An answer that names no topic is none, so the week's spend never serves it back.
  const schema = SCHEMA.refine((answer) => placed(answer, g, a.now).length > 0);
  const ask = (c: CostContext) => llm<Answer>(c, { site: JUDGE_CALL_SITE, tier: "sonnet", locale: g.locale, schema, input: inputOf(g) });
  const answer = await withCostContext({ scanId: a.scanId, cap: "WEEK", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", activity: "weekly" }, async (c) => {
    const first = await ask(c);
    return first.kind === "unmeasured" && first.reason !== "not_attempted" && first.because !== "cut_off" ? ask(c) : first;
  });
  if (answer.kind === "unmeasured") {
    const because = answer.because ?? answer.reason;
    console.warn(JSON.stringify({ event: "topics_unjudged", siteId: a.siteId, topics: g.topics.length, because }));
    await tellOwner("topics-unjudged", [`${because} ${g.report.domain}`]);
    return null;
  }
  const brands = brandsOf(g), names = [...brands.own, ...brands.rivals], not = new Map(answer.value.not_ours.map(({ i, why }) => [g.topics[i]?.id, why] as const));
  const known = new Set([...g.topics.map((o) => searchKey(o.targetQuery!)), ...g.taken.flatMap((page) => (page.search === undefined ? [] : [searchKey(page.search)]))]);
  const missing = [...new Set(answer.value.missing.map(searchKey))].filter((search) => search !== "" && !known.has(search)).slice(0, TOPIC_JUDGE.missing);
  const rows = placed(answer.value, g, a.now).map(({ o, fit, evidence, title, absorbs }): Judged["rows"][number] => {
    const source = o.source ?? sourceOf(o.targetQuery ?? "", { brands: names, products: Object.keys(g.market?.demand?.brands ?? {}) }), absorbed = [...new Set([...o.absorbedQueries, ...absorbs])].sort();
    return { id: o.id, evidence, ...(title === undefined ? {} : { title }), fit, source, pageType: pageTypeOf({ ...o, source }), ...(absorbed.length > o.absorbedQueries.length ? { cluster: { key: o.clusterKey, absorbed } } : {}) };
  });
  console.log(JSON.stringify({ event: "topics_judged", siteId: a.siteId, shown: g.topics.length, answered: rows.length, missing, topics: rows.map(({ id, fit, evidence, title }) => ({ id, search: evidence.family === "write" ? evidence.query : null, rank: evidence.choice!.rank, fit, ...(not.has(id) ? { not: not.get(id) } : {}), ...(evidence.same === undefined ? {} : { same: evidence.same }), ...(title === undefined ? {} : { title }) })) }));
  return { siteId: a.siteId, scanId: a.scanId, rows, missing };
}

/** Stores a judgement. A step of its own after the paid one, and the same rows every time, so a retry asks nothing again. */
export async function storeTopics({ siteId, scanId, rows, missing }: Judged): Promise<void> {
  const store = opportunityStore();
  for (const { id, evidence, title, fit, source, pageType, cluster } of rows) {
    await store.setEvidence(id, evidence, title);
    await store.setBusinessFit(id, fit, source, pageType);
    if (cluster !== undefined) await store.setCluster(id, cluster.key, cluster.absorbed);
  }
  await recordOpsEvent("topics_missing", { searches: missing }, scanId, siteId);
}

/** Judges the topics on a day no judged topic is left to write, and checks them for that day, from the site's latest paid pass: a first week whose call failed, or one all used up. */
export async function judgeWhereNone(siteId: string, now: Date, step: <T>(name: string, body: () => Promise<T>) => Promise<T>): Promise<void> {
  const judged = await step("topics", async () => {
    const open = (await opportunityStore().openRankable(siteId)).map(readOpportunity);
    if (!open.some((o) => o.businessFit == null) || open.some((o) => o.ready)) return null;
    const report = await opportunityStore().currentReport(siteId);
    return report === null ? null : askTopics({ siteId, scanId: report.scanId, now });
  });
  if (judged === null) return;
  await step("topics-store", async () => {
    await storeTopics(judged);
    await assessReadiness(siteId, { at: now, now, only: new Set(judged.rows.map((row) => row.id)) });
  });
}
