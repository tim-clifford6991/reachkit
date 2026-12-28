// BUILD §7 — a row of `opportunities`: its columns, what a pass writes, and the row as the engine reads it.
import type {
  Acceptance, BusinessFit, Evidence, Family, Opportunity, OpportunityStatus, OpportunityType,
  PageType, PlanReason, PlanWriteAs, TopicSource, UnreadyReason, Winnability,
} from "./types";
import { isSourceHost } from "@/lib/market/rivals/domains";
import type { Dismissal, Fold } from "./cluster";
import { contentTypeOf } from "./content-type";

/** The row as `opportunities` stores it. `jsonb` members arrive parsed and
 *  with their dates still ISO strings — `readOpportunity` revives them. */
export interface OpportunityRow {
  id: string;
  site_id: string;
  scan_id: string;
  type: string;
  family: string;
  target_query: string | null;
  target_ref: string;
  proposed_slug: string | null;
  title: string | null;
  /** §10's denormalised integer for sorts; the measurement itself lives in `evidence`, which nothing derives back from it. */
  volume: number | null;
  evidence: unknown;
  acceptance: unknown;
  fit_band: string | null;
  business_fit?: number | null;
  source?: string | null;
  page_type?: string | null;
  status: string;
  cluster_key: string | null;
  absorbed_queries: string[];
  /** The customer stopped this topic: it is never proposed again. */
  stopped?: boolean;
  ready: boolean;
  unready_reason: string | null;
  rest_until?: string | null;
  /** The week the last weekly pass committed: the row's place in it (0 first), the site-local date it is planned
   *  for (none for a spare), and the type it is written as where that is not its own. */
  plan_place?: number | null;
  planned_for?: string | null;
  plan_write_as?: PlanWriteAs | null;
  /** Why the commit placed it: its points, their parts and the rule. */
  plan_reason?: PlanReason | null;
  created_at: string;
}

/** A selected row as the engine types it: a check constraint keeps `plan_write_as`, and only the commit writes `plan_reason`. */
export const storedRow = (row: Omit<OpportunityRow, "plan_write_as" | "plan_reason"> & { plan_write_as?: string | null; plan_reason?: unknown }): OpportunityRow => row as OpportunityRow;

/** What `persist` writes. Not `Opportunity`: `id`, `status` and
 *  `createdAt` are the database's to assign, and `status_changed_at` is
 *  its default. */
export interface OpportunityInsert {
  site_id: string;
  scan_id: string;
  type: OpportunityType;
  family: Family;
  target_query: string | null;
  target_ref: string;
  proposed_slug: string | null;
  title: string | null;
  volume: number | null;
  evidence: Evidence;
  acceptance: Acceptance;
  fit_band: Winnability | null;
  business_fit?: BusinessFit | null;
  source?: TopicSource | null;
  page_type?: PageType | null;
  /** Optional because the database defaults both: a row nothing has clustered carries no cluster and no absorbed sibling. */
  cluster_key?: string | null;
  absorbed_queries?: readonly string[];
}

export const COLUMNS =
  "id, site_id, scan_id, type, family, target_query, target_ref, proposed_slug, title, volume, evidence, acceptance, fit_band, business_fit, source, page_type, status, cluster_key, absorbed_queries, ready, unready_reason, rest_until, plan_place, planned_for, plan_write_as, plan_reason, created_at";

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

export function reviveDates(value: unknown): unknown {
  if (typeof value === "string") return ISO_INSTANT.test(value) ? new Date(value) : value;
  if (Array.isArray(value)) return value.map(reviveDates);
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, member] of Object.entries(value as Record<string, unknown>)) {
      out[key] = reviveDates(member);
    }
    return out;
  }
  return value;
}

export interface DismissedSearch {
  id: string;
  query: string;
  volume: number | null;
  stopped: boolean;
  fit?: number | null;
  /** The topic a pass merged it into and by which link; absent where it was not merged. */
  merged?: Pick<Dismissal, "into" | "by">;
  /** A pass dismissed it for its words alone, by a rule that then had no question of the business or of a page. */
  recorded?: true;
  /** On a stopped new page's own search: what the same-question judgement is shown of it. */
  topic?: Pick<Opportunity, "targetQuery" | "title" | "evidence">;
}

const MERGED: ReadonlySet<Dismissal["by"]> = new Set<Dismissal["by"]>(["key", "words", "top_ten", "same_question"]);

/** The dismissed rows' searches as the passes' ledgers explain them: a row's own, and with a stopped topic's every one
 *  it absorbed or a pass judged one question with it. Folds by shared results or the market's words may be other topics. */
export function dismissedSearchesOf(rows: readonly Pick<OpportunityRow, "id" | "target_query" | "volume" | "stopped" | "absorbed_queries" | "business_fit" | "family" | "title" | "evidence">[], passes: readonly { dismissed?: readonly Dismissal[]; folded?: readonly Fold[] }[]): DismissedSearch[] {
  const lost = new Map(passes.flatMap((pass) => pass.dismissed ?? []).map((one) => [one.id, one] as const));
  const folds = passes.flatMap((pass) => pass.folded ?? []);
  return rows.flatMap((row) => {
    const stopped = row.stopped === true, dismissal = lost.get(row.id);
    const queries = [row.target_query, ...(stopped ? [...(row.absorbed_queries ?? []), ...folds.flatMap((fold) => (fold.into === row.id && fold.by === "same_question" ? [fold.query] : []))] : [])];
    const topic = stopped && (row.family === "write" || row.family === "earn") ? { targetQuery: row.target_query, title: row.title, evidence: row.evidence as Evidence } : undefined;
    return queries.flatMap((query, at) => (query === null ? [] : [{ id: row.id, query, volume: row.volume, stopped, fit: row.business_fit ?? null, ...(at === 0 && topic !== undefined ? { topic } : {}), ...(dismissal === undefined ? {} : MERGED.has(dismissal.by) ? { merged: dismissal } : { recorded: true as const }) }]));
  });
}

/** The row as the engine reads it: the schema's check constraints keep each cast's closed set, and dates in `evidence`
 *  and `volume` are revived, so an explanation reads back with the dates it was measured on. */
export function readOpportunity(row: OpportunityRow): Opportunity {
  const stored = reviveDates(row.evidence) as Evidence;
  // A row stored before rivals left sources out can still name one as its holder.
  const evidence = stored.family === "write" && stored.rival != null && isSourceHost(stored.rival.domain) ? { ...stored, rival: null } : stored;
  const type = row.type as OpportunityType, source = (row.source ?? null) as TopicSource | null, pageType = (row.page_type ?? null) as PageType | null;
  // Documentation reads no public page, so one stored on a topic of another type would be written unresearched: the topic's own type stands.
  const writeAs = row.plan_write_as === "documentation" && contentTypeOf({ type, targetQuery: row.target_query, evidence, source, pageType }) !== "documentation" ? null : row.plan_write_as;
  return {
    id: row.id,
    siteId: row.site_id,
    scanId: row.scan_id,
    type,
    family: row.family as Family,
    targetQuery: row.target_query,
    targetRef: row.target_ref,
    title: row.title,
    volume: evidence.family === "fix" ? null : evidence.volume,
    evidence,
    acceptance: reviveDates(row.acceptance) as Acceptance,
    fitBand: row.fit_band as Winnability | null,
    businessFit: (row.business_fit ?? null) as BusinessFit | null,
    source,
    pageType,
    status: row.status as OpportunityStatus,
    clusterKey: row.cluster_key,
    absorbedQueries: row.absorbed_queries ?? [],
    ready: row.ready,
    unreadyReason: row.unready_reason as UnreadyReason | null,
    restUntil: typeof row.rest_until === "string" ? new Date(row.rest_until) : null,
    createdAt: new Date(row.created_at),
    ...(writeAs == null ? {} : { writeAs }),
    ...(row.plan_reason == null ? {} : { planReason: row.plan_reason }),
  };
}
