// SPEC §4 *Overview's four tiles* — the reads the tiles and the Monday mail's results count over: the
// weekly passes of the last nine weeks and every page ever published, and the site's Search Console property.
import { failingChecks, parseHealth } from "@/lib/scan/health";
import { resolvedRows } from "@/lib/market/rivals/domains";
import { classifyReferences } from "@/lib/measure/drivers";
import { onGoogleSince } from "@/lib/measure/ladder";
import { FIRST_PAGE_PLACES, pageSearchOf, readingOf, type PlaceReport } from "@/lib/measure/page-reading";
import { readPublications } from "@/lib/measure/publications";
import { listedName } from "@/lib/measure/published";
import { readLiveDestinations } from "@/lib/publish/destinations/store";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import type { PromptsSection } from "@/lib/scan/report";
import { readWeekScans } from "@/lib/scan/weekly/store";
import { weeksEndingAt } from "@/lib/scan/weekly/movement";
import { AI_WINDOW_WEEKS, TILE_WEEKS, type GoogleConsole, type TilePage, type TilePass } from "./results";

interface TileReads {
  questions: PlaceReport["questions"] | null;
  serps: { kind: string; value?: SerpResult }[] | null;
  pageQuestions: PlaceReport["pageQuestions"];
  ownRankedRows: PlaceReport["ownRankedRows"] | null;
  ownRanked: PlaceReport["ownRanked"] | null;
  prompts: PromptsSection | null;
  aiAnswers: { rows?: readonly { question: { search: string }; cell: unknown }[] } | null;
}

type PassRow = { id: string; week_start: string; created_at: string; health: unknown } & TileReads;

const NOT_READ = { kind: "unmeasured", reason: "not_attempted" } as const;

/** Whether a domain holds a first-page place on one measured search: one of the ten, or the local pack above them (SPEC §6, D67). */
export function onFirstPage(serp: SerpResult, domain: string): boolean {
  const theirs = (host: string): boolean => classifyReferences([host], domain).cited;
  return (resolvedRows(serp.organic) ?? []).some((row) => row.position <= FIRST_PAGE_PLACES && theirs(row.domain)) || (serp.localPack ?? []).some((row) => theirs(row.domain));
}

/** The passes from `since` on, out of Overview's own twelve-week window read (the tiles' ten weeks fit inside it), so a request
 *  that draws both reads the scans once. */
async function readPasses(siteId: string, week: string, since: string): Promise<PassRow[]> {
  const scans = await readWeekScans({ siteId, weekStarts: weeksEndingAt(week) });
  return [...scans.entries()].flatMap(([weekStart, scan]) => {
    const reads = scan.tileReads;
    if (weekStart < since || reads === null || (reads.version ?? null) === null) return [];
    const stored = reads as Partial<TileReads>;
    return [{
      id: scan.scanId,
      week_start: weekStart,
      created_at: scan.createdAt,
      health: scan.health,
      questions: stored.questions ?? null,
      serps: stored.serps ?? null,
      pageQuestions: stored.pageQuestions ?? null,
      ownRankedRows: stored.ownRankedRows ?? null,
      ownRanked: stored.ownRanked ?? null,
      prompts: stored.prompts ?? null,
      aiAnswers: stored.aiAnswers ?? null,
    }];
  });
}

/** Each main search a pass asked: whether it put `domain` on the first page, `null` where its top ten was not read; `null` where it read none. */
function firstPageOf(questions: PassRow["questions"], serps: PassRow["serps"], domain: string): Map<string, boolean | null> | null {
  const out = new Map<string, boolean | null>();
  (questions == null || questions.kind === "unmeasured" ? [] : questions.value).forEach((question, i) => {
    const serp = serps?.[i];
    const read = serp !== undefined && serp.kind !== "unmeasured" && serp.value !== undefined && resolvedRows(serp.value.organic) !== null;
    out.set(question.search.keyword.trim().toLowerCase(), read ? onFirstPage(serp.value!, domain) : null);
  });
  return [...out.values()].some((on) => on !== null) ? out : null;
}

export async function readTileRows(a: { siteId: string; domain: string; week: string }): Promise<{ passes: TilePass[]; pages: TilePage[]; gsc: GoogleConsole | null; hosted: boolean }> {
  const since = new Date(Date.parse(`${a.week}T12:00:00Z`) - (TILE_WEEKS + AI_WINDOW_WEEKS) * 7 * 86_400_000).toISOString().slice(0, 10);
  const [passes, pages, live] = await Promise.all([
    readPasses(a.siteId, a.week, since),
    readPublications(a.siteId),
    readLiveDestinations(a.siteId),
  ]);
  if (pages.error !== null || pages.data === null) throw new Error(`tiles: could not read the pages: ${pages.error?.message}`);
  if (live.error !== null || live.data === null) throw new Error(`tiles: could not read the destination: ${live.error?.message}`);
  const hosted = live.data.find((row) => row.kind === "hosted");
  const google = hosted?.search_verification?.google;
  const sitemapAt = google?.sitemapAt;
  return {
    passes: passes.map((row) => ({
      weekStart: row.week_start,
      at: row.created_at,
      healthy: failingChecks(parseHealth(row.health)).length === 0,
      firstPage: firstPageOf(row.questions, row.serps, a.domain),
      prompts: row.prompts,
      overview: row.aiAnswers?.rows?.map((r) => ({ search: r.question.search, cell: r.cell })) ?? null,
      report: {
        questions: row.questions ?? NOT_READ,
        serps: (row.serps ?? []) as unknown as PlaceReport["serps"],
        ownRanked: row.ownRanked ?? NOT_READ,
        ownRankedRows: row.ownRankedRows ?? [],
        pageQuestions: row.pageQuestions ?? null,
        verdict: { measuredAt: new Date(row.created_at) },
      } as PlaceReport,
    })),
    // The rows the live list can name, so a week before counts what the list counts now.
    pages: pages.data.filter((row) => listedName(row.drafts?.title, row.live_url) !== "").map((row) => ({
      id: row.id,
      liveUrl: row.live_url,
      publishedAt: row.published_at,
      unpublishedAt: row.unpublished_at,
      search: pageSearchOf(row.acceptance ?? row.drafts?.opportunities?.acceptance, row.drafts?.opportunities?.target_query),
      volume: row.drafts?.opportunities?.volume ?? null,
      onGoogle: onGoogleSince(readingOf(row.search_reading)),
    })),
    gsc: google === undefined ? null : { sitemapAt: typeof sitemapAt === "string" ? sitemapAt : null },
    // No hosted destination: the pages are on WordPress, whose visits no request of ours sees.
    hosted: hosted !== undefined,
  };
}
