// SPEC §7 *Readiness holds only for harm* and §0 *Footprint*: a site's market footprint; while it is closed, a new comparison or
// listicle ranks with the `no_footprint` points part, and its biggest search sizes demand. Every stored row that places a page of the site is read; the gate opens on one at 20
// or better whose search carries no own brand token and passes the test a search passes before it joins the twelve
// (`selectTwelve`: `neverMeasured` against the market in force, then `passesRelevanceGuard`); a live page's own search
// needs no test. Pure; nothing is bought.
import { TRACKED_DEPTH } from "@/lib/config/constants";
import { withoutPlace } from "@/lib/locale/place";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { measuredMarketOf, neverMeasured, searchKey } from "@/lib/market/questions/measured";
import { classifyIntent, passesRelevanceGuard } from "@/lib/market/questions/select";
import { ownOf } from "@/lib/host";
import { isOwnDomain, registrableDomain } from "@/lib/market/rivals/domains";
import { googleRead, type PageReading } from "@/lib/measure/page-reading";
import { measured as measuredAs, unmeasured } from "@/lib/measure/measured";
import type { Profile } from "@/lib/market/questions/profile";
import type { StoredReport } from "@/lib/scan/report";
import type { RankedRow } from "@/lib/vendors/dataforseo/types";
import type { Proof } from "@/lib/opportunities/winnability/bars";

/** One stored row that places a page of the site: where it was read, the search, its stored monthly volume, and the place. */
export interface FootprintRow {
  from: "serp" | "local_pack" | "ranked" | "reading" | "console";
  search: string;
  place: number;
  branded: boolean;
  onMarket: boolean;
  volume: number | null;
}

/** What the site has proven (§0 *Footprint*): how many searches open the gate, and the biggest of them, at its best place. */
export type Proven = Proof & Partial<Pick<FootprintRow, "search" | "place" | "from">>;

type Reading = { place?: PageReading["place"]; google?: PageReading["google"] } | null | undefined;

/** A row that opens the gate. */
export const opensGate = (row: FootprintRow): boolean => row.place <= TRACKED_DEPTH && !row.branded && row.onMarket;

/** The current report's twelve and page questions' organic results and local packs, its ranked rows, each live page's place
 *  on its own search, and its Search Console searches, where they hold the site. No report, or a market nobody read, puts nothing
 *  on its market; a market read and found empty still has the profile that places a search. */
export function footprintRows(a: {
  report: Pick<StoredReport, "domain" | "answersAt" | "market" | "questions" | "serps" | "ownRankedRows" | "pageQuestions"> | null;
  market: MarketConclusion | null;
  readings: readonly Reading[];
}): FootprintRow[] {
  const report = a.report;
  if (report === null) return [];
  const profile = report.market.kind === "unmeasured" ? null : report.market.value.profile;
  const place = a.market?.serves ?? undefined;
  const measured = measuredMarketOf(a.market, place);
  const terms = new Set((measured?.terms ?? []).map((term) => searchKey(term.term)));
  const marketWords = [a.market?.category ?? "", ...(a.market?.synonyms ?? [])].filter((word) => word.trim() !== "").join(" ") || undefined;
  const volumes = volumesOf(report, measured?.terms ?? []);
  const row = (from: FootprintRow["from"], search: string, at: number): FootprintRow => ({
    from,
    search,
    place: at,
    volume: volumes.get(searchKey(search)) ?? null,
    branded: profile !== null && classifyIntent(search, profile) === "own_brand",
    // A live page of ours was written only once its search passed the fit gate, so its own search is the market's.
    onMarket:
      profile !== null &&
      (from === "reading" ||
        terms.has(searchKey(search)) ||
        ((measured === undefined || neverMeasured(search, measured) === null) && passesRelevanceGuard(place === undefined ? search : withoutPlace(search, place), profile, marketWords))),
  });
  const own = (domain: string) => domain !== "" && isOwnDomain(domain, ownOf(report));
  const questions = report.questions.kind === "measured" ? report.questions.value : [];
  const rows = questions.flatMap((question, n) => {
    const serp = report.serps[n];
    if (serp?.kind !== "measured") return [];
    const search = question.search.keyword;
    return [
      ...serp.value.organic.filter((hit) => hit.unresolved !== true && own(hit.domain)).map((hit) => row("serp", search, hit.position)),
      ...(serp.value.localPack ?? []).flatMap((hit, at) => (hit.unresolved !== true && own(hit.domain) ? [row("local_pack", search, at + 1)] : [])),
    ];
  });
  for (const asked of report.pageQuestions?.rows ?? []) {
    const hit = (asked.organic ?? []).find((hit) => own(registrableDomain(hit.url) ?? ""));
    if (hit !== undefined) rows.push(row("serp", asked.question.search, hit.position));
  }
  rows.push(...report.ownRankedRows.map((ranked) => row("ranked", ranked.keyword, ranked.position)));
  for (const reading of a.readings) {
    if (reading?.place != null) rows.push(row("reading", reading.place.query, reading.place.value));
    for (const query of googleRead(reading?.google)?.queries ?? []) if (query.position > 0) rows.push(row("console", query.query, query.position));
  }
  return rows;
}

/** Each search's largest stored monthly volume: the twelve, the bought suggestions and pooled ranked rows, the site's ranked
 *  rows, and the market's searched terms. Nothing is bought; a search with none has none. */
function volumesOf(report: Pick<StoredReport, "market" | "questions" | "ownRankedRows">, terms: readonly { term: string; volume: number }[]): Map<string, number> {
  const set = report.market.kind === "unmeasured" ? null : report.market.value;
  const out = new Map<string, number>();
  const add = (search: string, volume: number) => volume > 0 && out.set(searchKey(search), Math.max(volume, out.get(searchKey(search)) ?? 0));
  for (const question of report.questions.kind === "measured" ? report.questions.value : []) add(question.search.keyword, question.search.volume);
  for (const row of [...(set?.suggestions ?? []), ...(set?.pool ?? [])]) add(row.keyword, row.volume);
  for (const row of report.ownRankedRows) add(row.keyword, row.searchVolume);
  for (const term of terms) add(term.term, term.volume);
  return out;
}

/** The rows that open the gate, counted by search, and the biggest volume among them at its best place; never below the earlier proof. */
export function provenOf(rows: readonly FootprintRow[], earlier: Proven | null | undefined): Proven {
  const opening = rows.filter(opensGate);
  const count = Math.max(new Set(opening.map((row) => searchKey(row.search))).size, earlier?.count ?? 0);
  let best: Proven = { ...earlier, volume: earlier?.volume ?? 0, count };
  for (const row of opening) {
    if (row.volume === null) continue;
    if (row.volume > best.volume || (row.search === best.search && row.volume === best.volume && row.place < (best.place ?? Infinity))) best = { volume: row.volume, count, search: row.search, place: row.place, from: row.from };
  }
  return best;
}

/** What the proof reads besides the report: the site's live pages and its newest stored proof. */
export interface ProofStore {
  refreshPages(siteId: string): Promise<readonly { reading?: Reading }[]>;
  storedProven(siteId: string): Promise<Proven | null>;
}

/** The newest proof among the site's stored reports. A report stored without one is passed over, so a pass that could not read
 *  the proof never lowers it. Throws where unreadable. */
async function storedProven(siteId: string): Promise<Proven | null> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await dbAdmin().from("scans").select("proven:report->proven").eq("site_id", siteId).not("report->proven", "is", null).order("created_at", { ascending: false }).limit(1);
  if (error) throw new Error(`footprint.storedProven: ${error.message}`);
  return (data?.[0]?.proven ?? null) as Proven | null;
}

export const proofStore = async (): Promise<ProofStore> => {
  const store = (await import("@/lib/opportunities/store")).opportunityStore();
  return { refreshPages: (siteId) => store.refreshPages(siteId), storedProven };
};

/** This pass's proof over its report and the site's live pages, never below the site's stored proof; logged. A free scan has no
 *  site, so its report's rows decide alone. `undefined` where the stored proof could not be read: nothing lower is stored over it. */
export async function provenForPass(store: ProofStore, a: { siteId?: string; report: StoredReport; market: MarketConclusion | null }): Promise<Proven | undefined> {
  const siteId = a.siteId;
  const earlier = siteId === undefined ? null : await store.storedProven(siteId).catch(() => undefined);
  if (earlier === undefined) return undefined;
  // Unreadable pages leave the report's rows to decide.
  const pages = siteId === undefined ? [] : await store.refreshPages(siteId).catch(() => []);
  const proven = provenOf(footprintRows({ report: a.report, market: a.market, readings: pages.map((page) => page.reading) }), earlier);
  console.log(JSON.stringify({ event: "proven_demand", siteId: siteId ?? null, ...proven }));
  return proven;
}

/** What a purchase reads before the market is bought: the site's stored proof, raised by this pass's ranked rows. */
export async function provenBeforeBuying(a: { siteId?: string; domain: StoredReport["domain"]; profile: Profile; market: MarketConclusion | null; ranked: readonly RankedRow[]; at: Date }): Promise<Proof> {
  const earlier = a.siteId === undefined ? null : await storedProven(a.siteId).catch(() => null);
  const report = { domain: a.domain, market: measuredAs({ profile: a.profile, suggestions: [], totalVolume: 0 }, a.at), questions: unmeasured<never[]>("not_attempted", a.at), serps: [], ownRankedRows: a.ranked, pageQuestions: null };
  const { volume, count } = provenOf(footprintRows({ report, market: a.market, readings: [] }), earlier);
  return { volume, count };
}

/** What `footprintOpen` reads and writes: the opportunity store's members. */
interface FootprintStore {
  footprintOpened?(siteId: string): Promise<boolean>;
  openFootprint?(siteId: string, row: FootprintRow): Promise<void>;
  refreshPages(siteId: string): Promise<readonly { reading?: Reading }[]>;
}

/** Whether the site's market footprint is open: recorded once, else read from its stored rows, which are logged.
 *  `record` (the Monday pass) records the first opening, so the gate never closes again. */
export async function footprintOpen(store: FootprintStore, siteId: string, a: { report: StoredReport | null; market: MarketConclusion | null; record: boolean }): Promise<boolean> {
  if ((await store.footprintOpened?.(siteId)) === true) return true;
  // Unreadable pages leave the report's rows to decide.
  const pages = await store.refreshPages(siteId).catch(() => []);
  const rows = footprintRows({ ...a, readings: pages.map((page) => page.reading) });
  const opening = rows.find(opensGate), open = opening !== undefined;
  console.log(JSON.stringify({ event: "market_footprint", siteId, open, rows }));
  if (opening !== undefined && a.record) await store.openFootprint?.(siteId, opening);
  return open;
}
