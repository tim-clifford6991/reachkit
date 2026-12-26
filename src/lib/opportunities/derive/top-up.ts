// SPEC §7 *Pages left*: a weekly pass short of WEEK_RESEARCH.rowsMax writable rows offers the site's stored, measured searches,
// right-sized first, to the pass's one fit call, so a short week fills from evidence and a dry one says which sources it tried.
import { WEEK_RESEARCH } from "@/lib/config/constants";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { classifyIntent } from "@/lib/market/questions/select";
import { malformedSearch } from "@/lib/market/questions/well-formed";
import type { StoredReport } from "@/lib/scan/report";
import { brandTokensOf, clusterKey, queryKey, sameTopic, type TopicOf } from "../cluster";
import { searchBand } from "../winnability/band";
import { proofOf } from "../winnability/bars";
import { OUTSIZED, type Winnability } from "../types";
import { namesOwnOnly, rivalBrandOnly, sourceOf, thingsOf, type AskedTopic, type ProposedTopic } from "./topics";

/** 1: a stored keyword row; 3: a question asked or written that a stored row prices. */
export type TopUpSource = 1 | 3;
export type TopUpTopic = ProposedTopic & { topUp: TopUpSource; band: Winnability };
const REASONS = ["not_a_topic", "unmeasured", "dismissed", "not_needed"] as const;
export type TopUpReason = (typeof REASONS)[number];
/** What became of an offer that added no row, as a dismissed search is never offered; with `added` these sum to `offered`. */
const LOST = ["low_fit", "not_needed", "no_candidate", "folded"] as const;

/** Whether it fired, the writable rows before it, and each source's offers, additions and rejections. */
export interface TopUpRecord { fired: boolean; have: number; sources: Record<TopUpSource, { offered: number; added: number }>; rejected: Record<TopUpReason, number>; lost: Record<(typeof LOST)[number], number> }

export function topUpRecord(have: number): TopUpRecord {
  return {
    fired: have < WEEK_RESEARCH.rowsMax,
    have,
    sources: { 1: { offered: 0, added: 0 }, 3: { offered: 0, added: 0 } },
    rejected: Object.fromEntries(REASONS.map((reason) => [reason, 0])) as Record<TopUpReason, number>,
    lost: Object.fromEntries(LOST.map((reason) => [reason, 0])) as TopUpRecord["lost"],
  };
}

type TopUpArgs = {
  record: TopUpRecord;
  report: StoredReport;
  market: MarketConclusion | null;
  ownRanked: number;
  own: readonly string[];
  rivals: readonly string[];
  written: readonly string[];
  asked: readonly AskedTopic[];
  taken: readonly string[];
  /** The pass's held rows and stored top tens, read as the collapse reads them. */
  held: readonly TopicOf[]; topTens: ReadonlyMap<string, readonly string[]>;
  max: number;
  dismissed?: (query: string, volume: number) => boolean;
};

/** Three offers a missing row, as the fit call refuses some, inside the room the call has left. */
const wanted = (a: Pick<TopUpArgs, "max" | "record">) => Math.max(0, Math.min(a.max, 3 * (WEEK_RESEARCH.rowsMax - a.record.have)));

/** Pure. The searches a short site's top-up offers: written and asked questions first, then stored rows; in each,
 *  winnable before reach before outsized, then by volume. */
export function topUpTopics(a: TopUpArgs): TopUpTopic[] {
  if (!a.record.fired) return [];
  const brands = [...a.own, ...a.rivals];
  const profile = a.report.market.kind === "unmeasured" ? null : a.report.market.value.profile;
  const stored = new Map<string, { volume: number; difficulty: number | null }>();
  const keep = (query: string, volume: number, difficulty: number | null = null) => volume > 0 && !stored.has(queryKey(query)) && stored.set(queryKey(query), { volume, difficulty });
  for (const row of a.report.market.kind === "unmeasured" ? [] : a.report.market.value.suggestions) keep(row.keyword, row.volume, row.difficulty ?? null);
  for (const term of a.market?.terms ?? []) if (term.polluted !== true) keep(term.term, term.volume);
  for (const [search, volume] of Object.entries(a.market?.demand?.searches ?? {})) keep(search, volume);
  const offers: { query: string; topUp: TopUpSource; asked?: AskedTopic }[] = [
    ...a.written.map((query) => ({ query, topUp: 3 as const })),
    ...a.asked.map((topic) => ({ query: topic.query, topUp: 3 as const, asked: topic })),
    ...[...stored.keys()].map((query) => ({ query, topUp: 1 as const })),
  ];

  const seen = new Set(a.taken.map(queryKey));
  const things = thingsOf(a);
  const out: TopUpTopic[] = [];
  const reasonOf = (key: string, read: { volume: number; difficulty: number | null } | undefined): "not_a_topic" | "unmeasured" | Winnability => {
    const named = { market: a.market, own: a.own, rivals: a.rivals };
    if (malformedSearch(key, a.market?.rivals, things) !== null || rivalBrandOnly(key, named) || namesOwnOnly(key, named) || (profile !== null && classifyIntent(key, profile) === "own_brand")) return "not_a_topic";
    if (read === undefined) return "unmeasured";
    // One too hard or too big for the site ranks last; none is dropped.
    return searchBand({ ...read, ownRanked: a.ownRanked, proven: proofOf(a.report) });
  };
  for (const offer of offers) {
    const key = queryKey(offer.query);
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    const read = stored.get(key);
    const band = reasonOf(key, read);
    if (band === "not_a_topic" || band === "unmeasured") a.record.rejected[band] += 1;
    else if (a.dismissed?.(key, read!.volume) === true) a.record.rejected.dismissed += 1;
    else out.push({ query: key, source: sourceOf(key, { brands }), volume: read!.volume, difficulty: read!.difficulty, rival: null, topUp: offer.topUp, band, ...(offer.asked === undefined ? {} : { asked: { term: offer.asked.term, serpAt: offer.asked.serpAt } }) });
  }
  const order = (topic: TopUpTopic) => Number(topic.topUp === 1) * 10 + ["winnable", "reach", OUTSIZED].indexOf(topic.band);
  const ranked = out.sort((x, y) => order(x) - order(y) || (y.volume ?? 0) - (x.volume ?? 0));
  // An offer the collapse would fold into a held, taken or better offer goes after every distinct one, so the fit call's room holds topics.
  const brandTokens = brandTokensOf(a.report), topicOf = (query: string | null): TopicOf => ({ targetQuery: query, clusterKey: clusterKey(query, brandTokens, a.market), absorbedQueries: [] });
  const joined = [...a.held.map((row) => ({ ...row, clusterKey: topicOf(row.targetQuery).clusterKey })), ...a.taken.map(topicOf)];
  const distinct = ranked.filter((offer) => !joined.some((other) => sameTopic(topicOf(offer.query), other, a.topTens)) && joined.push(topicOf(offer.query)) > 0);
  const offered = [...distinct, ...ranked.filter((offer) => !distinct.includes(offer))].slice(0, wanted(a));
  a.record.rejected.not_needed += ranked.length - offered.length;
  for (const topic of offered) a.record.sources[topic.topUp].offered += 1;
  return offered;
}

/** Each source's additions are the rows the collapse wrote; an added offer it folded into another row is lost as `folded`. */
export function keptAfterCollapse(record: TopUpRecord, added: ReadonlyMap<string, TopUpSource>, inserted: readonly { targetQuery: string | null }[]): void {
  const written = new Set(inserted.map((row) => queryKey(row.targetQuery ?? "")));
  for (const [key, source] of added) if (written.has(key)) record.sources[source].added += 1; else record.lost.folded += 1;
}
