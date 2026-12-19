// SPEC §7 *A live page changes three ways only*: ReachKit's own live pages, and the one refresh planned of them. A page
// is ReachKit's own where a publication's row planned a new page; its refresh is a `refresh_page` at the same address
// for the same search, carrying that row's volume, band, fit and acceptance test. Causes:
//   link    a newer live page is near and not linked: the one or two nearest older pages add one sentence linking it;
//   edited  the customer saved changed words for it (`generate/edit-live.ts`).
// §6's floor (`pastRefreshFloor`) stands for a link. A page the customer holds (`held`) is theirs: no row is written for
// it (`unheld`). Nothing is bought and no model is asked; the partial unique index keeps one open or queued refresh a page.
import { CROSS_LINKS, EFFORT_BY_TYPE } from "@/lib/config/constants";
import { linkWords, sameWord } from "@/lib/generate/links/text";
import { addressKey, holdsOf, type Hold } from "@/lib/publish/take-down/standing";
import { measured } from "@/lib/measure/measured";
import { googleRead, readingOf, type PageReading } from "@/lib/measure/page-reading";
import type { Candidate } from "./derive/candidate";
import { pastRefreshFloor } from "./derive/known";
import { persist } from "./derive/persist";
import { assessReadiness } from "./readiness";
import { COLUMNS, opportunityStore, readOpportunity, untyped, type OpportunityRow } from "./store";
import { FAMILY_OF, isOwnRefresh, isRetarget, type Evidence, type Opportunity, type RefreshCause } from "./types";
export { addressKey };

/** One live page ReachKit wrote, as its current version stands. */
export interface OwnLivePage {
  /** The address a refresh is published to. */
  url: string;
  /** When the current version went live. */
  publishedAt: Date;
  /** The row the page was written for. */
  row: Opportunity;
  /** What a link back is chosen from: the title and the live body. Absent reads as an untitled, empty page. */
  title?: string;
  markdown?: string;
  /** The customer's hold on this page, the one answer every planner and readiness read; absent reads as none. */
  held?: Hold | null;
  /** The first and best place its stored search reading holds, and the weeks Google kept it out of the index. */
  reading?: Pick<PageReading, "first" | "best"> & Partial<Pick<PageReading, "place" | "unindexedWeeks" | "variants" | "prev" | "google">>;
  /** On a hosted page, Search Console's 28 days. */
  shown?: { impressions: number; clicks: number; indexed?: boolean | null };
}

/** The older live pages that gain a link to the page at `freshUrl`, nearest first, at most `CROSS_LINKS.BACK_PAGES_MAX`.
 *  Nearest weighs each shared title or search word by how few pages carry it, so the common subject counts most and
 *  "best" little; the same cluster comes first, and no shared word of four letters is not near. Pure. */
export function linkBackCandidates(pages: readonly OwnLivePage[], freshUrl: string, at: Date): Candidate[] {
  const fresh = pages.find((page) => addressKey(page.url) === addressKey(freshUrl));
  // A page going live for the first time: a refresh of an old page is not news its neighbours owe a link to.
  if (fresh === undefined || (fresh.row.family !== "write" && fresh.row.family !== "earn")) return [];
  const freshTitle = (fresh.title ?? "").trim() || (fresh.row.targetQuery ?? "");
  if (freshTitle === "") return [];
  const wordsOf = (page: OwnLivePage): string[] => [...new Set(linkWords(`${page.title ?? ""} ${page.row.targetQuery ?? ""}`))];
  const held = new Map(pages.map((page) => [page, wordsOf(page)]));
  const carriers = (word: string): number =>
    pages.filter((page) => (held.get(page) ?? []).some((other) => sameWord(other, word))).length;
  const wanted = wordsOf(fresh)
    .filter((word) => word.length >= 4)
    .map((word) => ({ word, weight: Math.log((pages.length + 1) / Math.max(1, carriers(word))) }));
  const near = (page: OwnLivePage): number => {
    const shared = wanted.filter((want) => (held.get(page) ?? []).some((word) => sameWord(word, want.word)));
    if (shared.length === 0) return 0;
    const cluster = fresh.row.clusterKey !== null && fresh.row.clusterKey !== undefined && fresh.row.clusterKey === page.row.clusterKey;
    return shared.reduce((sum, want) => sum + want.weight, 0) + (cluster ? 1_000 : 0);
  };

  return pages
    .filter(
      (page) =>
        page !== fresh &&
        page.row.targetQuery !== null &&
        page.publishedAt.getTime() < fresh.publishedAt.getTime() &&
        pastRefreshFloor(page.publishedAt, at) &&
        page.held == null &&
        !(page.markdown ?? "").toLowerCase().includes(addressKey(fresh.url))
    )
    .map((page) => ({ page, score: near(page) }))
    .filter((each) => each.score > 0)
    .sort((x, y) => y.score - x.score || y.page.publishedAt.getTime() - x.page.publishedAt.getTime())
    .slice(0, CROSS_LINKS.BACK_PAGES_MAX)
    .map(({ page }) => refreshOfPage(page, "link", at, { url: fresh.url, title: freshTitle }));
}

/** The refresh of one page, for one cause. */
export function refreshOfPage(
  page: Pick<OwnLivePage, "url" | "publishedAt" | "row">,
  cause: Extract<RefreshCause, "link" | "edited">,
  at: Date,
  link?: { url: string; title: string }
): Candidate {
  const { row } = page;
  const query = row.targetQuery ?? "";
  const evidence: Evidence = {
    family: "improve",
    query,
    volume: row.volume ?? measured(0, at),
    pageUrl: page.url,
    shortfall: {
      kind: "due",
      cause,
      since: measured(page.publishedAt, at),
      ...(link === undefined ? {} : { link }),
    },
    ...("target" in row.evidence && row.evidence.target !== undefined ? { target: row.evidence.target } : {}),
  };
  return {
    siteId: row.siteId,
    scanId: row.scanId,
    type: "refresh_page",
    family: FAMILY_OF.refresh_page,
    targetQuery: query,
    targetRef: page.url,
    // The page exists and has its own title.
    title: null,
    volume: row.volume,
    evidence,
    acceptance: row.acceptance,
    fitBand: row.fitBand,
    businessFit: row.businessFit ?? null,
    source: row.source ?? null,
    effort: EFFORT_BY_TYPE.refresh_page,
  };
}

// ── Reading what is stored ──────────────────────────────────────────────

interface PublicationRow {
  live_url: string | null;
  published_at: string | null;
  destination?: string;
  search_reading?: unknown;
  drafts: {
    title?: string | null;
    body_md?: string | null;
    meta: Record<string, unknown> | null;
    transitions?: unknown;
    opportunities: OpportunityRow | null;
  } | null;
}

/** The site's live pages that ReachKit wrote, each at its current version. */
export async function ownLivePages(siteId: string): Promise<OwnLivePage[]> {
  const live = await untyped()
    .from<PublicationRow>("publications")
    .select(`live_url, published_at, destination, search_reading, drafts(title, body_md, meta, transitions, opportunities(${COLUMNS}))`)
    .eq("site_id", siteId)
    .not("published_at", "is", null)
    .not("live_url", "is", null)
    .is("unpublished_at", null)
    .order("published_at", { ascending: true });
  if (live.error) throw new Error(`refresh: reading publications for ${siteId}: ${live.error.message}`);

  // The address each page answers at now (SPEC §7, 2026-09-18).
  const { storedAddressesNow } = await import("@/lib/publish/destinations/hosted/store");
  const [now, holdAt] = await Promise.all([storedAddressesNow(siteId), holdsOf(siteId)]);
  const pages = new Map<string, OwnLivePage>();
  const ours = new Set<string>();
  for (const publication of live.data ?? []) {
    const opportunity = publication.drafts?.opportunities ?? null;
    if (publication.live_url === null || publication.published_at === null || opportunity === null) continue;
    if (typeof opportunity.family !== "string" || typeof opportunity.id !== "string") continue;
    const url = now(publication.live_url);
    // A retarget of one of ours moved it to an address of its own: the page there is still ours.
    if (opportunity.family === "write" || opportunity.family === "earn" || isRetarget(readOpportunity(opportunity))) ours.add(url);
    // A fix of a page's metadata is not a version of its content.
    if (opportunity.family === "fix") continue;
    const meta = publication.drafts?.meta ?? {};
    const reading = readingOf(publication.search_reading);
    const shown = publication.destination === "hosted" ? googleRead(reading?.google) : null;
    // A version that says nothing new is dated as the one it replaced, so it does not look newer than its words.
    const dated = typeof meta.datedAs === "string" ? new Date(meta.datedAs) : null;
    pages.set(url, {
      url,
      publishedAt: dated !== null && !Number.isNaN(dated.getTime()) ? dated : new Date(publication.published_at),
      row: readOpportunity(opportunity),
      title: (publication.drafts?.title ?? "").trim(),
      markdown: publication.drafts?.body_md ?? "",
      held: holdAt({ meta, transitions: publication.drafts?.transitions, url }),
      ...(reading === null ? {} : { reading }),
      ...(shown === null ? {} : { shown: { impressions: shown.impressions, clicks: shown.clicks, indexed: shown.indexed } }),
    });
  }
  return [...pages.values()].filter((page) => ours.has(page.url));
}

/** The candidates of pages ReachKit may change: none of a page the customer holds, whatever its cause (SPEC §7). Pure. */
export function unheld(pages: readonly OwnLivePage[], candidates: readonly Candidate[]): Candidate[] {
  const theirs = new Set(pages.flatMap((page) => (page.held == null ? [] : [addressKey(page.url)])));
  return candidates.filter((candidate) => !theirs.has(addressKey(candidate.targetRef ?? "")));
}

/** Writes rows planned between Mondays and assesses them at once, so their own week can see them; a failed read leaves them `not_assessed` for Monday. */
export async function persistAssessed(siteId: string, candidates: readonly Candidate[], at: Date): Promise<number> {
  const { created } = await persist({ candidates });
  if (created.length > 0) await assessReadiness(siteId, { at, now: at, only: new Set(created.map((row) => row.id)) }).catch((error: unknown) => console.error(JSON.stringify({ event: "refresh_assess_failed", siteId, message: String(error) })));
  return created.length;
}

/** When the page at `url` goes live, the nearest older live pages are each planned a refresh linking it; returns the
 *  rows added. It never throws: a page that went live is live whether or not its neighbours could be read. */
export async function planLinkBacks(a: { siteId: string; url: string; at: Date }): Promise<number> {
  try {
    const store = opportunityStore();
    const pages = await store.refreshPages(a.siteId);
    // A refresh whose version is live is finished; a queued one would hold the page's one open place forever.
    for (const { row } of pages) if (row.status === "queued" && isOwnRefresh(row)) await store.markDone(row.id);
    if (pages.length < 2) return 0;
    return await persistAssessed(a.siteId, unheld(pages, linkBackCandidates(pages, a.url, a.at)), a.at);
  } catch (error) {
    console.error(JSON.stringify({ event: "link_back_plan_failed", siteId: a.siteId, message: String(error) }));
    return 0;
  }
}
