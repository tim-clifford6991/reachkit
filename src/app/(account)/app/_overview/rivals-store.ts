// SPEC §4 *Competitors tab* — the tab's facts for a real account, projected
// from the stored weekly report and the opportunities; it measures and buys
// nothing. A host is matched to a domain by the score's own `classifyReferences`.
import { dbAdmin } from "@/lib/db";
import { classifyReferences } from "@/lib/measure/drivers";
import type { StoredReport } from "@/lib/scan/report";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import { readFirstWeek } from "@/lib/scan/weekly/store";
import { FIRST_PAGE_PLACES, OWN_PLACE_DEPTH, RIVAL_PRESENCE } from "@/lib/config/constants";
import { isPlatformDomain, registrableDomain, resolvedRows } from "@/lib/market/rivals/domains";
import { trackedRivals } from "@/lib/market/rivals/tracked";
import { firstPageOf as searchesOnFirstPage, onFirstPage } from "@/lib/measure/results-store";
import type { State } from "@/lib/publish/types";
import { STATUS_ORDER, type RivalSearchRow, type RivalSearchStatus, type RivalsFacts, type RivalsStart } from "./rivals-model";
import { spare } from "../_session/demo";

export interface RivalsSite {
  siteId: string;
  domain: string;
}

/** Whether any of these hosts is that domain, or a subdomain of it — the
 *  score's own test, read through its one exported arm. Exported so the two
 *  rules it decides (a first-page place, a named domain) can be held by a
 *  test without a database. */
export function isTheirs(domain: string, hosts: readonly string[]): boolean {
  return classifyReferences(hosts, domain).cited;
}

export async function readRivalFacts(site: RivalsSite): Promise<RivalsFacts> {
  const [{ opportunityStore }, { measuredAnswers }] = await Promise.all([import("@/lib/opportunities/store"), import("@/lib/market/changes")]);
  const store = opportunityStore();

  const [rivals, report, statuses, last, first] = await Promise.all([
    // A failed read throws to the app's error screen: an empty answer here would be a false "not checked" or "none".
    trackedRivals(site.siteId),
    store.currentReport(site.siteId, ["questions", "serps", "ownRankedRows", "verdict"]),
    readStatuses(site.siteId),
    measuredAnswers(site.siteId),
    readFirstWeek(site.siteId).catch(spare(null)),
  ]);

  // Settings' own test: a competitor added since the last check has no figure anywhere until the next one.
  const all = rivals ?? [];
  const tracked = all.filter((domain) => last?.rivals.includes(domain) === true);
  const domains = [...tracked, site.domain];

  // ── Who is on the first page, over the twelve the pass could read.
  const serps = report?.serps ?? [];
  const firstPage = new Map<string, number>();
  let firstPageOf = 0;
  for (const serp of serps) {
    if (serp.kind === "unmeasured" || resolvedRows(serp.value.organic) === null) continue;
    firstPageOf += 1;
    for (const domain of domains) {
      if (onFirstPage(serp.value, domain)) firstPage.set(domain, (firstPage.get(domain) ?? 0) + 1);
    }
  }

  const rows = rowsOf(report, site.domain, tracked, statuses);

  return {
    rivals: tracked,
    pending: all.filter((domain) => !tracked.includes(domain)),
    ownDomain: site.domain,
    firstPage,
    firstPageOf,
    start: report === null || first === null || first.scanId === last?.scanId ? null : startOf(first.report, report, site.domain),
    firstPageHolders: holdersOf(serps, [...all, site.domain]),
    rows,
    // One date governs the whole blob (`src/lib/scan/report.ts`): the
    // verdict's own `measuredAt`.
    measuredAt: report?.verdict.measuredAt ?? null,
  };
}

/**
 * The sites that hold the most of the measured first pages and are neither
 * the customer's nor a tracked rival's (SPEC §4, 2026-10-09, issue 1365):
 * who the card names where no rival is there. A forum or a social network
 * is not a business and is never named. Most places first, then the better
 * place.
 */
export function holdersOf(
  serps: NonNullable<StoredReport["serps"]>,
  tracked: readonly string[]
): string[] {
  const tally = new Map<string, { places: number; best: number }>();
  for (const serp of serps) {
    if (serp.kind === "unmeasured") continue;
    const organic = resolvedRows(serp.value.organic);
    if (organic === null) continue;
    const here = new Map<string, number>();
    for (const row of [...(serp.value.localPack ?? []).map((local) => ({ ...local, position: 0 })), ...organic]) {
      if (row.position > FIRST_PAGE_PLACES) continue;
      const domain = registrableDomain(row.domain);
      if (domain === null || here.has(domain) || isPlatformDomain(row.domain)) continue;
      if (tracked.some((mine) => isTheirs(mine, [domain]))) continue;
      here.set(domain, row.position);
    }
    for (const [domain, position] of here) {
      const held = tally.get(domain);
      if (held === undefined) tally.set(domain, { places: 1, best: position });
      else tally.set(domain, { places: held.places + 1, best: Math.min(held.best, position) });
    }
  }
  return [...tally.entries()]
    .sort((a, b) => b[1].places - a[1].places || a[1].best - b[1].best || a[0].localeCompare(b[0]))
    .slice(0, RIVAL_PRESENCE.HOLDERS)
    .map(([domain]) => domain);
}

/** A domain's first-page place, decided by `onFirstPage`: its best organic place 1–10, else "map" for the local pack alone.
 *  Competitors are read no deeper: the pass buys ten (`VENDOR.serpDepth`). */
function placeIn(serp: SerpResult, organic: readonly { domain: string; position: number }[], domain: string): number | "map" | null {
  if (!onFirstPage(serp, domain)) return null;
  const places = organic.filter((row) => row.position <= FIRST_PAGE_PLACES && isTheirs(domain, [row.domain])).map((row) => row.position);
  return places.length === 0 ? "map" : Math.min(...places);
}

/** One row per search of the twelve whose top ten was read; a search not read is left out, never shown as an absence. */
export function rowsOf(
  report: Pick<StoredReport, "questions" | "serps" | "ownRankedRows"> | null,
  ownDomain: string,
  tracked: readonly string[],
  statuses: ReadonlyMap<string, RivalSearchStatus>
): RivalSearchRow[] {
  const questions = report?.questions;
  if (report === null || questions === undefined || questions.kind === "unmeasured") return [];
  // The site's place below the first page comes from its own ranked rows, which reach 100.
  const ranked = new Map<string, number>();
  for (const row of report.ownRankedRows) {
    const key = row.keyword.trim().toLowerCase();
    if (row.position <= OWN_PLACE_DEPTH && row.position < (ranked.get(key) ?? Infinity)) ranked.set(key, row.position);
  }
  const rows: RivalSearchRow[] = [];
  questions.value.forEach((question, i) => {
    const serp = report.serps[i];
    if (serp === undefined || serp.kind === "unmeasured") return;
    const organic = resolvedRows(serp.value.organic);
    if (organic === null) return;
    const key = question.search.keyword.trim().toLowerCase();
    const you = placeIn(serp.value, organic, ownDomain) ?? ranked.get(key) ?? null;
    const places: Record<string, number | "map"> = {};
    for (const rival of tracked) {
      const place = placeIn(serp.value, organic, rival);
      if (place !== null) places[rival] = place;
    }
    const held = statuses.get(key) ?? "needs_page";
    const onFirst = you !== null && (you === "map" || you <= FIRST_PAGE_PLACES);
    const status = onFirst && (held === "needs_page" || held === "none") ? "live" : held;
    // The keyword source gives no volume as 0, so a 0 is a search nobody measured.
    rows.push({ search: question.search.keyword, volume: question.search.volume || null, you, places, status });
  });
  return rows;
}

/** Where the customer began: the first measured week against the latest check, over the searches both read. */
export function startOf(first: Twelve, latest: Twelve, own: string): RivalsStart | null {
  const [was, is] = [first, latest].map((read) => new Map([...(searchesOnFirstPage(read.questions, read.serps, own) ?? [])].filter(([, on]) => on !== null)));
  const both = [...is!.keys()].filter((search) => was!.has(search));
  return both.length === 0 ? null : { k: both.filter((search) => was!.get(search) === true).length, changed: is!.size - both.length };
}

type Twelve = Pick<StoredReport, "questions" | "serps">;

/** The states of a page still on its way to its day. */
const ON_ITS_WAY: ReadonlySet<string> = new Set<State>(["planned", "generating", "in_review", "approved", "publishing"]);

/** What ReachKit is doing about one row's search: its page's own state once one is written, else whether the plan may take it. */
export function statusOf(row: { status: string; ready: boolean | null; drafts: readonly { state: string }[] }): RivalSearchStatus {
  if (row.status === "open") return row.ready === true ? "up_next" : "none";
  if (row.status !== "dismissed" && row.drafts.some((draft) => ON_ITS_WAY.has(draft.state))) return "in_review";
  return row.drafts.some((draft) => draft.state === "published") ? "live" : "none";
}

/** What ReachKit is doing about each search it holds a row for; a search with none is the caller's to word. */
async function readStatuses(siteId: string): Promise<ReadonlyMap<string, RivalSearchStatus>> {
  const { data, error } = await dbAdmin()
    .from("opportunities")
    .select("target_query, status, ready, drafts(state)")
    .eq("site_id", siteId)
    .neq("family", "fix");
  if (error !== null || data === null) throw new Error(`rivals: opportunities — ${error?.message ?? "no rows"}`);

  const statuses = new Map<string, RivalSearchStatus>();
  for (const row of data) {
    if (row.target_query === null) continue;
    const key = row.target_query.trim().toLowerCase();
    const status = statusOf(row);
    const held = statuses.get(key);
    if (held === undefined || STATUS_ORDER[status] < STATUS_ORDER[held]) statuses.set(key, status);
  }
  return statuses;
}
