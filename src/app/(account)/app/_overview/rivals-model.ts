// SPEC §4 *Competitors tab* (plate O5) — the twelve main searches, the site's
// place beside each tracked competitor's, and who is on the first page, from
// the stored weekly report. Pure: facts in, model out; `rivals-store.ts`
// reads the facts.
import { namedCount, type AiAnswers } from "@/lib/measure/results";

/** One site on the first-page count: a tracked competitor, or the customer. */
export interface PresenceRow {
  domain: string;
  count: number;
}

/** Who is on the first page over the searches the pass could read (`of`); `of === 0` is nothing read, never a zero. */
export interface PresenceCard {
  /** The tracked competitors, in the customer's own order. */
  rivals: readonly PresenceRow[];
  you: PresenceRow;
  of: number;
  /** Measured, and every tracked competitor counted zero (SPEC §4, 2026-10-09). */
  noRival: boolean;
}

/** What ReachKit is doing about a search; `live` is a page of ours live on it, or the site already on its first page with
 *  nothing planned, and `none` a topic held for it with no page on its way. */
export type RivalSearchStatus = "in_review" | "up_next" | "needs_page" | "live" | "none";

/** One of the twelve the pass read. */
export interface RivalSearchRow {
  search: string;
  /** `null` where never measured, which is not 0. */
  volume: number | null;
  /** The site's place, 1–100, or "map" for Google's map listings alone; `null` where it is not on page 1 and no place further down is held. */
  you: number | "map" | null;
  /** Each tracked competitor's place, 1–10 or "map", by domain; absent is not on page 1. */
  places: Readonly<Record<string, number | "map">>;
  status: RivalSearchStatus;
}

export interface RivalsModel {
  firstPage: PresenceCard;
  /** Where the customer began; `null` with no earlier week, or none of whose searches is still asked. */
  start: RivalsStart | null;
  /** The other sites holding the most first-page places, named where no tracked competitor holds one. */
  firstPageHolders: readonly string[];
  rows: readonly RivalSearchRow[];
  /** The tracked competitors the last check measured, in the customer's own order. */
  rivals: readonly string[];
  /** Those added since, which the next check measures first. */
  pending: readonly string[];
  measuredAt: Date | null;
}

/** The customer's first-page count in its first measured week, over the searches both that week and the latest check
 *  read, and how many of the latest check's searches that week did not read. */
export interface RivalsStart {
  k: number;
  changed: number;
}

export interface RivalsFacts {
  rivals: readonly string[];
  pending: readonly string[];
  ownDomain: string;
  /** First-page counts over the measured twelve, by domain, the customer's own included. */
  firstPage: ReadonlyMap<string, number>;
  firstPageOf: number;
  start: RivalsStart | null;
  firstPageHolders: readonly string[];
  rows: readonly RivalSearchRow[];
  measuredAt: Date | null;
}

/** The order the plan reaches them in, then the bigger search; of two rows for one search the smaller is stated. */
export const STATUS_ORDER: Readonly<Record<RivalSearchStatus, number>> = Object.freeze({
  in_review: 0,
  up_next: 1,
  needs_page: 2,
  live: 3,
  none: 4,
});

export function assembleRivals(facts: RivalsFacts): RivalsModel {
  const rows = [...facts.rows].sort(
    (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (b.volume ?? 0) - (a.volume ?? 0) || a.search.localeCompare(b.search)
  );
  const firstPage = cardOf(facts.rivals, facts.ownDomain, facts.firstPage, facts.firstPageOf);
  return {
    firstPage,
    start: facts.start,
    firstPageHolders: firstPage.noRival ? facts.firstPageHolders : [],
    rows,
    rivals: facts.rivals,
    pending: facts.pending,
    measuredAt: facts.measuredAt,
  };
}

function cardOf(rivals: readonly string[], ownDomain: string, counts: ReadonlyMap<string, number>, of: number): PresenceCard {
  const rows = rivals.map((domain) => ({ domain, count: counts.get(domain) ?? 0 }));
  return {
    rivals: rows,
    you: { domain: ownDomain, count: counts.get(ownDomain) ?? 0 },
    of,
    noRival: of > 0 && rows.length > 0 && rows.every((row) => row.count === 0),
  };
}

/** Who the tracked questions' answers mention: the customer, and each tracked competitor, over the answers read for both.
 *  Read by the Competitors tab and by Settings › Market, so both state one figure. */
export function namedOf(answers: AiAnswers | null, rivals: readonly string[]): PresenceCard {
  if (answers === null) return { rivals: [], you: { domain: "", count: 0 }, of: 0, noRival: false };
  const rows = rivals.map((domain) => ({ domain, count: namedCount(answers, domain) }));
  return { rivals: rows, you: { domain: "", count: answers.compared.k }, of: answers.compared.named.length, noRival: rows.every((row) => row.count === 0) };
}
