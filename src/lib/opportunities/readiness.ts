// SPEC §7 *Readiness holds only for harm*: one stored answer per row (`ready`, `unready_reason`) that supply and next-work read.
import { TOPIC_JUDGE } from "@/lib/config/constants";
import type { StoredReport } from "@/lib/scan/report";
import { addressesOwnPage, type HostedOwnPages } from "@/lib/publish/destinations/hosted/own-page";
import { addressKey } from "@/lib/publish/take-down/standing";
import { newestStop, readsAsBefore } from "./drafted";
import { measuredMarketOf, neverMeasured } from "@/lib/market/questions/measured";
import { readOpportunity } from "./row";
import { opportunityStore } from "./store";
import { isResting, OUTSIZED, type Winnability } from "./types";
import { rightSizedBand } from "./winnability/band";
import { outcomeOf } from "@/lib/measure/partition";
import { ownSizeOf, proofOf, type Proof } from "./winnability/bars";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { queryKey } from "./cluster";
import { measuredVolume, neverSized } from "./intent";
import { SHAPED } from "./content-type";
import { freshRead, offeringTopTen, type KindOfBusiness, type TopTenRead } from "./derive/top-ten-kind";
import type { OwnLivePage } from "./refresh";
import type { Evidence, Opportunity, UnreadyReason } from "./types";

export interface ReadinessContext {
  /** The clock a topic's rest is read against. */
  now: Date;
  /** Whether the site's destination can deliver an update of the page at this address. */
  canUpdate: (url: string) => boolean;
}

/** Why this row may not fill a day, or `null` where it may. Pure. */
export function eligible(o: Opportunity, ctx: ReadinessContext): UnreadyReason | null {
  if (isResting(o, ctx.now)) return "resting";
  if (o.family === "improve") return ctx.canUpdate(o.targetRef) ? null : "destination_cannot_address";
  if (o.family === "fix") return null;
  // A page already answers it, by the week's judgement or the day's; one held before there was one waits for it.
  if (o.evidence.same !== undefined || (o.evidence.choice === undefined && o.unreadyReason === "destination_cannot_address")) return "destination_cannot_address";
  // A topic nobody has judged fills no day.
  return o.businessFit == null ? "not_assessed" : o.businessFit < TOPIC_JUDGE.gate ? "low_fit" : null;
}

/** A new page's evidence after its fresh top ten: `shape: "offering"` where it asks for a provider's own page. Pure. */
export function shapedEvidence(o: Opportunity, read: TopTenRead | null, business: KindOfBusiness | null): Evidence {
  const evidence = o.evidence;
  if (read === null || !SHAPED.has(o.type) || (evidence.family !== "write" && evidence.family !== "earn")) return evidence;
  const rest = { ...evidence };
  delete rest.shape;
  return offeringTopTen(read, business, o.targetQuery ?? "") ? { ...rest, shape: "offering" } : rest;
}

const shapeOf = (evidence: Evidence): string | undefined => ("shape" in evidence ? evidence.shape : undefined);

/** Which pages the destination can update: none the customer holds, and on a hosted one only its own live publications. */
export function canUpdateFrom(own: HostedOwnPages | null, held: readonly string[] = []): (url: string) => boolean {
  const theirs = new Set(held.map(addressKey));
  return (url) => !theirs.has(addressKey(url)) && (own === null || addressesOwnPage(url, own));
}

/** `canUpdateFrom` for a site, its holds read off its live pages so no cent is spent on an update the machine refuses;
 *  a list that cannot be read offers none. */
export async function canUpdateOf(siteId: string): Promise<(url: string) => boolean> {
  const store = opportunityStore();
  const [own, pages] = await Promise.all([store.hostedOwnPages(siteId), store.refreshPages(siteId).catch(() => null)]);
  return pages === null ? () => false : canUpdateFrom(own, pages.flatMap((page) => (page.held == null ? [] : [page.url])));
}

/** The band a new topic with this row's measurements gets. */
export function measuredBand(o: Pick<Opportunity, "volume" | "evidence">, ownRanked: number, proven: Proof): Winnability {
  const target = "target" in o.evidence ? o.evidence.target : undefined;
  const difficulty = target === undefined || target.difficulty.kind === "unmeasured" ? null : target.difficulty.value;
  return rightSizedBand({ topTen: target?.topTen, ownRanked, proven, volume: measuredVolume(o.volume), difficulty });
}

/** Today's band from stored numbers, as the site's footprint stands now: the one a new topic with them gets. */
export function rebandFor(o: Opportunity, ownRanked: number, proven: Proof): Winnability | null {
  if (o.family === "fix" || o.fitBand === null) return null;
  const target = "target" in o.evidence ? o.evidence.target : undefined;
  const today = measuredBand(o, ownRanked, proven);
  // With no top ten size stored, an update may have been banded by its place in Google, and a target with no difficulty may
  // hide a strong top ten, so only "too big" is decided again.
  const unread = target !== undefined && target.topTen === undefined && (o.family === "improve" || target.difficulty.kind === "unmeasured") && !neverSized({ volume: o.volume, target });
  return unread && (today === OUTSIZED) === (o.fitBand === OUTSIZED) ? o.fitBand : today;
}

/** The site's own size, or `null` where the read failed, which leaves every stored band alone. */
function ownRankedOf(report: StoredReport | null): number | null {
  const own = report?.ownRanked;
  return own === undefined || !outcomeOf(own).read ? null : ownSizeOf(own, proofOf(report));
}

/** The site's live pages of ours, or `null` where they cannot be read, which is logged. */
export async function livePagesOf(siteId: string): Promise<readonly OwnLivePage[] | null> {
  return opportunityStore().refreshPages(siteId).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "live_pages_unread", siteId, because: error instanceof Error ? error.message : String(error) }));
    return null;
  });
}

/** Whether a new page's search is none this market is measured by: another place's, another seller's or a polluted word's. What belongs to another market is the judgement's to say, never a word list's. */
export function offMarketOf(market: MarketConclusion | null): (o: Pick<Opportunity, "family" | "targetQuery">) => boolean {
  const inForce = measuredMarketOf(market), measured = inForce && { ...inForce, notOurMarket: [] };
  return (o) => (o.family === "write" || o.family === "earn") && measured !== undefined && o.targetQuery !== null && neverMeasured(o.targetQuery, measured) !== null;
}

/** Records readiness on a site's open rows, or the ones `only` names, writing only the answers that changed. */
export async function assessReadiness(
  siteId: string,
  a: {
    at: Date;
    /** The clock a topic's rest is read against. `at` is the report's own moment on the evening run, which can be a week old. */
    now?: Date;
    /** Only these rows — a pass's new ones, or the evening's committed week. Absent: every open row. */
    only?: ReadonlySet<string>;
  }
): Promise<{ ready: number; unready: number }> {
  const now = a.now ?? new Date();
  const store = opportunityStore();
  const open = await store.openRankable(siteId);
  const rows = a.only === undefined ? open : open.filter((row) => a.only!.has(row.id));
  if (rows.length === 0) return { ready: 0, unready: 0 };

  const [report, sited, topTens, drafts] = await Promise.all([
    store.currentReport(siteId),
    store.marketFor(siteId).catch(() => null),
    store.topTenRows([...new Set(rows.map((row) => row.scan_id))]),
    // Drafts that cannot be read hold nothing: what cannot be read has changed.
    store.draftsOnTopics?.(siteId).catch(() => []) ?? [],
  ]);
  const market = sited?.market ?? null;
  // Q8: while the newest draft on a topic is one the checks stopped, it waits for what that draft read to change. The
  // newest stored top ten of each search wins; one that cannot be read reads none.
  const scans = [...new Set([...drafts.filter((d) => d.stopped).map((d) => d.row.scanId), ...(report === null ? [] : [report.scanId])])];
  const stopTens = scans.length === 0 ? new Map<string, readonly string[]>() : await store.topTens(scans).catch(() => new Map<string, readonly string[]>());
  const stillStopped = (o: Opportunity) => {
    const stop = newestStop(o, drafts);
    return stop !== null && readsAsBefore(stop.read, stopTens, sited?.competitors ?? null);
  };
  const offMarket = offMarketOf(market);
  const canUpdate = rows.some((row) => row.family === "improve") ? await canUpdateOf(siteId) : () => true;
  const readOf = (o: Opportunity) => (o.targetQuery === null ? null : (topTens.get(queryKey(o.targetQuery)) ?? null));
  const ctx: ReadinessContext = { now, canUpdate };
  const business: KindOfBusiness | null =
    market === null ? null : { kind: market.kind ?? null, serves: market.serves ?? null, words: [market.category, ...market.synonyms].join(" ") };

  const fresh = (o: Opportunity) => freshRead(readOf(o), now);

  // The row's band is brought up to today's law before its readiness is decided, so a row banded
  // under an older one is corrected by the next pass rather than competing as if it still
  // qualified.
  const ownRanked = ownRankedOf(report);

  let ready = 0;
  for (const row of rows) {
    const read = readOpportunity(row);
    if (offMarket(read)) {
      await store.markDismissed(read.id);
      continue;
    }
    // A row committed to a date is reshaped only by the week's full pass, so the evening check never makes more of a chosen week offering pages.
    const evidence = a.only === undefined || row.planned_for == null ? shapedEvidence(read, fresh(read), business) : read.evidence;
    const reshaped = shapeOf(evidence) !== shapeOf(read.evidence);
    if (reshaped) await store.setEvidence(read.id, evidence);
    const stored = reshaped ? { ...read, evidence } : read;
    const band = ownRanked === null ? null : rebandFor(stored, ownRanked, proofOf(report));
    if (band !== null && band !== stored.fitBand) await store.setFitBand(stored.id, band);
    const opportunity: Opportunity = band === null ? stored : { ...stored, fitBand: band };
    const reason = stillStopped(opportunity) ? "resting" : eligible(opportunity, ctx);
    if (reason === null) ready += 1;
    if (stored.ready !== (reason === null) || stored.unreadyReason !== reason) {
      await store.setReadiness(opportunity.id, reason);
    }
  }
  return { ready, unready: rows.length - ready };
}
