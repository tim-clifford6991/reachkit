// SPEC §6: one customer's last 30 days, article by article and scan by scan, from the ledger's own rows.
//
// Every call is counted once: a draft's by the draft it names, a draft's with no draft to name as unassigned, and any
// other by its scan. So the parts add up to the site's `cost_site_day` rows for the same days, and nothing is stored.
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { mondayOf } from "@/lib/scan/weekly/week";
import { costDays, MONTH_DAYS, round, rowsOf } from "./site-day";

/** One ledger row, its payload never read. */
export interface CallRow {
  scan_id: string;
  draft_id: string | null;
  activity: string;
  source: string;
  cost_cents: number | string;
  billed_cents: number | string | null;
}

export interface DraftRow {
  id: string;
  title: string | null;
  state: string;
  scheduled_for: string | null;
  created_at: string;
  cost_cents: number | string;
  carried_cents: number | string;
  /** `meta.test`: the owner's own test write. */
  test: unknown;
  /** `meta.correction`: a link or a changed fact put into a page already live. */
  correction: unknown;
}

export interface ScanRow {
  id: string;
  tier: string;
  status: string;
  week_start: string | null;
  created_at: string;
  cost_cents: number | string;
  carried_cents: number | string;
}

/** AI at our price list; search data at what the vendor billed, or the price list where it named no charge. */
export interface Split {
  calls: number;
  aiCents: number;
  searchCents: number;
  totalCents: number;
}

export type ArticleEnd = "live" | "waiting" | "writing" | "stopped" | "failed" | "attention" | "down" | "test";
export type ScanEnd = "done" | "short" | "failed" | "running";
export type ScanKind = "weekly" | "onboarding" | "rescore" | "free_scan";

export interface ArticleLine {
  id: string;
  title: string | null;
  /** The date it was written for, or the UTC day it was written where it has none, as a stopped page gives its up. */
  day: string;
  end: ArticleEnd;
  split: Split;
  /** False where some of its cost is older than the 30 days, which keeps it out of the average. */
  whole: boolean;
}

export interface ScanLine {
  id: string;
  kind: ScanKind;
  /** The Monday of its week. */
  week: string;
  /** The UTC day it ran. */
  day: string;
  end: ScanEnd;
  split: Split;
  whole: boolean;
}

/** A mean and how many it is of; `null` where there is none to average. */
export interface Average {
  cents: number | null;
  of: number;
}

export interface Customer {
  /** Newest first. */
  articles: readonly ArticleLine[];
  scans: readonly ScanLine[];
  /** Changes to pages already live, together. */
  edits: { count: number; split: Split };
  unassigned: Split;
  total: Split;
  article: Average;
  weekly: Average;
}

const NOTHING: Split = Object.freeze({ calls: 0, aiCents: 0, searchCents: 0, totalCents: 0 });

const plus = (a: Split, b: Split): Split => ({
  calls: a.calls + b.calls,
  aiCents: round(a.aiCents + b.aiCents),
  searchCents: round(a.searchCents + b.searchCents),
  totalCents: round(a.totalCents + b.totalCents),
});

const sum = (splits: readonly Split[]): Split => splits.reduce(plus, NOTHING);

/** A call by `cost_site_day`'s own rule: only a model call's source has neither a slash nor `egress.`. */
function splitOf(row: CallRow): Split {
  const cents = Number(row.billed_cents ?? row.cost_cents);
  const ai = !row.source.includes("/") && !row.source.startsWith("egress.");
  return { calls: 1, aiCents: ai ? cents : 0, searchCents: ai ? 0 : cents, totalCents: cents };
}

const ENDS: Readonly<Record<string, ArticleEnd>> = {
  published: "live", generating: "writing", unpublished: "down",
  skipped: "stopped", failed: "failed", needs_attention: "attention",
};
const SCAN_ENDS: Readonly<Record<string, ScanEnd>> = { done: "done", degraded: "short", failed: "failed" };

function average(lines: readonly { split: Split; whole: boolean }[]): Average {
  const whole = lines.filter((line) => line.whole);
  return { cents: whole.length === 0 ? null : sum(whole.map((line) => line.split)).totalCents / whole.length, of: whole.length };
}

interface Part {
  split: Split;
  /** At the price list, the unit the stored roll-ups are kept in. */
  listCents: number;
  activities: Set<string>;
}

/** Whether these days hold all of a row's cost, by the sum the database keeps on it. */
const wholeOf = (part: Part, row: { cost_cents: number | string; carried_cents: number | string }): boolean =>
  Number(row.cost_cents) - Number(row.carried_cents) - part.listCents < 0.0001;

/** The customer's lines, from the rows. Pure. */
export function customerOf(a: { calls: readonly CallRow[]; drafts: readonly DraftRow[]; scans: readonly ScanRow[] }): Customer {
  const drafts = new Map<string, Part>(), scans = new Map<string, Part>();
  let unassigned = NOTHING;
  for (const row of a.calls) {
    const split = splitOf(row);
    if (row.draft_id === null && row.activity === "draft") {
      unassigned = plus(unassigned, split);
      continue;
    }
    const [into, id] = row.draft_id === null ? [scans, row.scan_id] : [drafts, row.draft_id];
    const part = into.get(id) ?? { split: NOTHING, listCents: 0, activities: new Set<string>() };
    into.set(id, { split: plus(part.split, split), listCents: round(part.listCents + Number(row.cost_cents)), activities: part.activities.add(row.activity) });
  }
  const pages = a.drafts.flatMap((row) => {
    const part = drafts.get(row.id);
    if (part === undefined) return [];
    const end: ArticleEnd = row.test === true ? "test" : (ENDS[row.state] ?? "waiting");
    return [{ edit: row.correction != null, line: { id: row.id, title: row.title, day: row.scheduled_for ?? row.created_at.slice(0, 10), end, split: part.split, whole: wholeOf(part, row) } }];
  });
  const articles = pages.flatMap((page) => (page.edit ? [] : [page.line])).sort((x, y) => y.day.localeCompare(x.day));
  const edits = pages.flatMap((page) => (page.edit ? [page.line.split] : []));
  const scanLines: ScanLine[] = [...a.scans]
    .sort((x, y) => y.created_at.localeCompare(x.created_at))
    .flatMap((row) => {
      const part = scans.get(row.id);
      if (part === undefined) return [];
      const kind: ScanKind = row.tier === "weekly" ? "weekly" : row.tier === "free" ? "free_scan" : part.activities.has("rescore") ? "rescore" : "onboarding";
      return [{ id: row.id, kind, week: row.week_start ?? mondayOf(row.created_at.slice(0, 10)), day: row.created_at.slice(0, 10), end: SCAN_ENDS[row.status] ?? "running", split: part.split, whole: wholeOf(part, row) }];
    });
  return {
    articles,
    scans: scanLines,
    edits: { count: edits.length, split: sum(edits) },
    unassigned,
    // Of the lines, not of the calls, so a line gone missing shows against the ledger's own total.
    total: sum([...articles.map((line) => line.split), ...edits, ...scanLines.map((line) => line.split), unassigned]),
    article: average(articles.filter((line) => line.end !== "test" && line.end !== "writing")),
    weekly: average(scanLines.filter((line) => line.kind === "weekly" && line.end !== "running")),
  };
}

/** One site's calls of the 30 UTC days ending `now`, then the drafts and scans they name. `fromScan` is the free scan the
 *  site came from, whose calls name no site. Throws where a store cannot be read. */
export async function readCustomer(a: { siteId: string; fromScan: string | undefined; now: Date }): Promise<Customer> {
  const db = dbAdmin();
  const since = `${costDays(a.now, MONTH_DAYS).at(-1)!}T00:00:00Z`;
  // A call that cost nothing changes no figure, and a scan makes hundreds.
  const calls = () =>
    db.from("fetches").select("id, scan_id, draft_id, activity, source, cost_cents, billed_cents")
      .gte("created_at", since).or("cost_cents.neq.0,billed_cents.neq.0").order("created_at").order("id");
  const reads = await Promise.all([
    everyRow(() => calls().eq("site_id", a.siteId)),
    ...(a.fromScan === undefined ? [] : [everyRow(() => calls().is("site_id", null).eq("scan_id", a.fromScan!))]),
  ]);
  const rows = reads.flatMap((read) => rowsOf(read, "the site's calls"));
  const named = (key: "draft_id" | "scan_id") => [...new Set(rows.flatMap((row) => row[key] ?? []))];
  const [drafts, scans] = await Promise.all([
    everyRow(
      (ids) => db.from("drafts").select("id, title, state, scheduled_for, created_at, cost_cents, carried_cents, test:meta->test, correction:meta->correction").in("id", [...ids]).order("id"),
      named("draft_id")
    ),
    everyRow((ids) => db.from("scans").select("id, tier, status, week_start, created_at, cost_cents, carried_cents").in("id", [...ids]).order("id"), named("scan_id")),
  ]);
  return customerOf({ calls: rows, drafts: rowsOf(drafts, "the site's articles") as unknown as DraftRow[], scans: rowsOf(scans, "the site's scans") });
}
