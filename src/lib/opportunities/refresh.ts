// SPEC §7 *A live page changes in these ways only*: ReachKit's own live pages, and the refresh of one. A page is ReachKit's
// own where a publication's row planned a new page; its refresh is a `refresh_page` at the same address for the same
// search, carrying that row's volume, band, fit and acceptance test. Causes:
//   link    another live page is near and not linked (`generate/link-plan.ts`);
//   edited  the customer saved changed words for it (`generate/edit-live.ts`).
import { REPLACED } from "@/lib/publish/destinations/hosted/moved";
import { addressKey, holdsOf, type Hold } from "@/lib/publish/take-down/standing";
import { measured } from "@/lib/measure/measured";
import { googleRead, readingOf, type PageReading } from "@/lib/measure/page-reading";
import type { Candidate } from "./derive/candidate";
import { dbAdmin } from "@/lib/db";
import { measuredLocale, type Language } from "@/lib/locale/locales";
import { everyRow } from "@/lib/db/rows";
import { COLUMNS, readOpportunity, type OpportunityRow } from "./row";
import { FAMILY_OF, isRetarget, type Evidence, type Opportunity, type RefreshCause } from "./types";
export { addressKey };

/** One live page ReachKit wrote, as its current version stands. */
export interface OwnLivePage {
  /** The topic that made the page ours, and when the research it stands on was done; "" where that is not stored. */
  topicId?: string;
  researchedAt?: string;
  /** How many independent sources that research holds; absent where it stores no count. */
  sources?: number;
  /** The address a refresh is published to. */
  url: string;
  /** When the current version went live. */
  publishedAt: Date;
  /** The row the page was written for. */
  row: Opportunity;
  /** What a link is chosen from: the title and the live body. Absent reads as an untitled, empty page. */
  title?: string;
  markdown?: string;
  /** The language it was written in; absent reads as English. */
  language?: Language;
  /** The customer's hold on this page, the one answer every planner and readiness read; absent reads as none. */
  held?: Hold | null;
  /** The first and best place its stored search reading holds, and the weeks Google kept it out of the index. */
  reading?: Pick<PageReading, "first" | "best"> & Partial<Pick<PageReading, "place" | "unindexedWeeks" | "variants" | "prev" | "google">>;
  /** On a hosted page, Search Console's 28 days. */
  shown?: { impressions: number; clicks: number; indexed?: boolean | null };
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

/** Whether a version makes the page at its address ours: a new page, or a retarget, which moved one of ours to an address of its own. */
const isOurs = (o: { family: string; evidence: unknown }): boolean => o.family === "write" || o.family === "earn" || isRetarget({ evidence: o.evidence as Evidence | null });

/** The site's live pages that ReachKit wrote, each at its current version. */
export async function ownLivePages(siteId: string): Promise<OwnLivePage[]> {
  const { data, error } = await everyRow(() =>
    dbAdmin()
      .from("publications")
      .select(`live_url, published_at, destination, search_reading, drafts(title, body_md, meta, transitions, opportunities(${COLUMNS}))`)
      .eq("site_id", siteId)
      .not("published_at", "is", null)
      .not("live_url", "is", null)
      .is("unpublished_at", null)
      .order("published_at", { ascending: false })
      .order("id", { ascending: false })
  );
  if (error) throw new Error(`refresh: reading publications for ${siteId}: ${error.message}`);
  const live = data as PublicationRow[];

  const holdAt = await holdsOf(siteId);
  const pages = new Map<string, OwnLivePage>();
  const ours = new Map<string, string>();
  // Oldest first, so an address ends on its newest version.
  for (const publication of live.reverse()) {
    const opportunity = publication.drafts?.opportunities ?? null;
    if (publication.live_url === null || publication.published_at === null || opportunity === null) continue;
    if (typeof opportunity.family !== "string" || typeof opportunity.id !== "string") continue;
    const url = publication.live_url;
    if (isOurs(opportunity)) ours.set(url, opportunity.id);
    // A fix of a page's metadata is not a version of its content.
    if (opportunity.family === "fix") continue;
    const meta = publication.drafts?.meta ?? {};
    const reading = readingOf(publication.search_reading);
    const shown = publication.destination === "hosted" ? googleRead(reading?.google) : null;
    // A version that says nothing new is dated as the one it replaced, so it does not look newer than its words.
    const dated = typeof meta.datedAs === "string" ? new Date(meta.datedAs) : null;
    const pack = meta.pack as { builtAt?: unknown; mix?: { independent?: unknown } | null } | null | undefined, sources = pack?.mix?.independent;
    pages.set(url, {
      url,
      researchedAt: typeof pack?.builtAt === "string" ? pack.builtAt : "",
      ...(typeof sources === "number" ? { sources } : {}),
      publishedAt: dated !== null && !Number.isNaN(dated.getTime()) ? dated : new Date(publication.published_at),
      row: readOpportunity(opportunity),
      title: (publication.drafts?.title ?? "").trim(),
      markdown: publication.drafts?.body_md ?? "",
      language: measuredLocale(meta.pack ?? {}).language,
      held: holdAt({ meta, transitions: publication.drafts?.transitions, url }),
      ...(reading === null ? {} : { reading }),
      ...(shown === null ? {} : { shown: { impressions: shown.impressions, clicks: shown.clicks, indexed: shown.indexed } }),
    });
  }
  // An update's own row does not say whose page it updates: the versions it replaced do, read without their large bodies.
  const replaced = await everyRow(
    (urls) =>
      dbAdmin()
        .from("publications")
        .select("id, live_url, drafts(opportunities(id, family, evidence))")
        .eq("site_id", siteId)
        .eq("unpublish_outcome", REPLACED)
        .in("live_url", [...urls])
        .order("id"),
    [...pages.keys()].filter((url) => !ours.has(url))
  );
  if (replaced.error) throw new Error(`refresh: reading replaced versions for ${siteId}: ${replaced.error.message}`);
  for (const { live_url: url, drafts } of replaced.data) if (url !== null && drafts?.opportunities != null && isOurs(drafts.opportunities)) ours.set(url, drafts.opportunities.id);
  return [...pages.values()].flatMap((page) => (ours.has(page.url) ? [{ ...page, topicId: ours.get(page.url)! }] : []));
}
