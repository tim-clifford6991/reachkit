// What one pass's new-page supply came from, so a thin pass and a source that ran dry read differently.
import { PLAN_DEPTH, TOPIC_JUDGE } from "@/lib/config/constants";
import type { Opportunity, TopicSource } from "../types";

export const LEDGER_SOURCES = ["product", "problem", "category", "best_x", "ai_gap", "asked", "cited", "written", "earned"] as const;
export type LedgerSource = (typeof LEDGER_SOURCES)[number];

/** An open topic a pass dismissed, and why. */
export interface Dismissal { id: string; query: string | null; by: "rival_price" | "rival_brand" | "rivals_compared" | "not_a_search" | "off_market" | "website_left" }

export interface SupplyLedger {
  /** How many topics each source offered, and how many became rows. */
  sources: Record<LedgerSource, { offered: number; added: number }>;
  /** Open new-page rows after the pass that a day may be written from, those the week's judgement has still to rank included. */
  have: number;
  short: number;
  /** The sources that added no row. */
  dry: LedgerSource[];
  dismissed?: Dismissal[];
  /** How many searches the pass asked the keyword vendor about; `unmeasured` where the call did not answer. */
  priced?: number | "unmeasured";
}

/** The ledger's class of a topic: an answer that gave a rival and not the site, where buyers were seen asking it, the rival page an answer cited, a search the judgement asked for, one Google already shows the website for, else its own source. */
export function ledgerSourceOf(topic: { source?: TopicSource | null; asked?: unknown; cited?: unknown; written?: boolean; shown?: unknown }): LedgerSource {
  if (topic.source === "ai_gap") return "ai_gap";
  if (topic.cited !== undefined) return "cited";
  if (topic.asked !== undefined) return "asked";
  if (topic.written === true) return "written";
  if (topic.shown !== undefined) return "earned";
  return topic.source ?? "category";
}

/** A row a day may be written from, or may be once judged: an open Write or Earn that readiness, once it has run, does not hold. */
export function writable(row: Pick<Opportunity, "family" | "status" | "businessFit"> & Partial<Pick<Opportunity, "ready" | "unreadyReason">>): boolean {
  const held = row.ready === false && row.unreadyReason !== "not_assessed";
  return (row.family === "write" || row.family === "earn") && row.status === "open" && (row.businessFit ?? TOPIC_JUDGE.gate) >= TOPIC_JUDGE.gate && !held;
}

/** The ledger with `have` and `short` read again from rows readiness has just assessed. */
export function afterReadiness(ledger: SupplyLedger, rows: readonly Parameters<typeof writable>[0][]): SupplyLedger {
  const have = rows.filter(writable).length;
  return { ...ledger, have, short: Math.max(0, PLAN_DEPTH - have) };
}

/** Pure. `offered` and `added` list each topic's class; `rows` is what the site holds after the pass. */
export function supplyLedger(a: { offered: readonly LedgerSource[]; added: readonly LedgerSource[]; rows: readonly Parameters<typeof writable>[0][] } & Pick<SupplyLedger, "dismissed" | "priced">): SupplyLedger {
  const count = (list: readonly LedgerSource[], source: LedgerSource) => list.filter((one) => one === source).length;
  const sources = Object.fromEntries(LEDGER_SOURCES.map((source) => [source, { offered: count(a.offered, source), added: count(a.added, source) }])) as SupplyLedger["sources"];
  return afterReadiness({ sources, have: 0, short: 0, dry: LEDGER_SOURCES.filter((source) => sources[source].added === 0), ...(a.dismissed === undefined ? {} : { dismissed: a.dismissed }), ...(a.priced === undefined ? {} : { priced: a.priced }) }, a.rows);
}

/** Pure. A short week's sources for the digest: per source, what was offered, then its rows placed and held by each reason. */
export function shortfallOf(sources: SupplyLedger["sources"], rows: readonly Opportunity[]): string {
  const counts = new Map<LedgerSource, Record<string, number>>();
  for (const row of rows.filter((one) => one.family === "write" || one.family === "earn")) {
    const reason = writable(row) ? "placed" : (row.unreadyReason ?? "not_assessed"), source = ledgerSourceOf(row), of = counts.get(source) ?? {};
    counts.set(source, { ...of, [reason]: (of[reason] ?? 0) + 1 });
  }
  const line = (source: LedgerSource) => [`offered ${sources[source].offered}`, ...Object.entries(counts.get(source) ?? {}).map(([reason, n]) => `${reason} ${n}`)].join(", ");
  return LEDGER_SOURCES.filter((source) => sources[source].offered > 0 || counts.has(source)).map((source) => `${source}: ${line(source)}`).join("; ") || "none";
}
