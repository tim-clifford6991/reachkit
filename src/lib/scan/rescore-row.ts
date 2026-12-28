// One stored scan's row scored again: its report read as stored, and whether the row moves.
import type { Measured } from "@/lib/measure/measured";
import type { Drivers, ScoreEstimate, ScoreFactorName } from "@/lib/measure/score";
import { homeOf, type StoredRead } from "./home-reads";
import { readStoredReport } from "./report";
import { rescoreScan, type Rescored, type RescoredMembers, type RescoreReport, type RescoreScan } from "./rescore";
import type { ScanRef, StoredScanRow } from "./rescore-port";

export interface Row {
  scan: StoredScanRow;
  report: RescoreReport;
  result: Rescored;
  /** The home read and rendered reads the report was scored with. */
  read: Pick<RescoreScan, "home" | "rendered">;
}

/** `scans.drivers` as stored: each quantity's date an ISO string. */
function driversOf(value: unknown): Drivers | null {
  if (value === null || typeof value !== "object") return null;
  const out: Record<string, Measured<number>> = {};
  for (const [name, m] of Object.entries(value as Record<string, Measured<number> & { at: string }>)) {
    out[name] = { ...m, at: new Date(m.at) };
  }
  return out as unknown as Drivers;
}

/** The report a re-score reads: the stored one, without what an earlier
 *  re-score kept beside it. */
function reportOf(stored: unknown): RescoreReport {
  if (stored === null || typeof stored !== "object") return readStoredReport(stored) as unknown as RescoreReport;
  const report = { ...(stored as Record<string, unknown>) };
  for (const key of ["previous", "previousColumns", "rescoredAt", "rescoredBy"]) delete report[key];
  const read = readStoredReport(report) as unknown as RescoreReport;
  valuesKept(read);
  return read;
}

/** The lists the re-score reads, each still a list where it was measured: a report that lost one is named here, not met deep in `cardsOf`. */
function valuesKept(report: RescoreReport): void {
  for (const name of ["questions", "rivalSizes"] as const) {
    const m = report[name];
    if (m.kind !== "unmeasured" && !Array.isArray(m.value)) throw new Error(`${name} is ${m.kind} but the stored report carries no list`);
  }
}

/** When the report's on-page facts were read; `null` where they were not, or
 *  the report cannot be read. */
export function onPageAtOf(stored: unknown): number | null {
  try {
    const report = reportOf(stored);
    return report.onPage.kind === "unmeasured" ? null : new Date(report.onPage.at).getTime();
  } catch {
    return null;
  }
}

/** One stored scan scored again; a report this build cannot read is listed,
 *  never guessed at. */
export function rescoreRow(
  scan: StoredScanRow,
  reads: readonly StoredRead[],
  said: Pick<RescoreScan, "siteName" | "answers" | "market" | "measured" | "answersRead"> = { siteName: null, answers: [] }
): Row | { id: string; because: string } {
  let report: RescoreReport;
  try {
    report = reportOf(scan.report);
  } catch (error) {
    return { id: scan.id, because: error instanceof Error ? error.message : String(error) };
  }
  const read = {
    home: report.onPage.kind === "unmeasured" ? null : homeOf(new Date(report.onPage.at).getTime(), reads),
    rendered: reads.filter((r) => r.source === "on_page/instant_pages").map((r) => ({ created_at: r.created_at, facts: r.facts })),
  };
  const result = rescoreScan({ id: scan.id, status: scan.status, score: scan.score, drivers: driversOf(scan.drivers), report, ...read, ...said, startedAt: scan.createdAt, freePageState: scan.freePageState ?? null });
  return { scan, report, result, read };
}

/** Whether a scan's row is rewritten: a member of its report moved, or its
 *  score or status did. */
export function moves(row: Row): boolean {
  return row.result.changes.length > 0 || row.scan.score !== row.result.score || row.scan.status !== row.result.status;
}

/** One side of a re-scored report as the guard and the summary read it. */
export interface KeptMembers {
  score: number | null;
  band: string | null;
  estimate?: ScoreEstimate;
  factors: string;
  limiting: string;
  rivals: string[] | null;
  /** Why Presence was not measured, where it was not. */
  presenceUnread: string | null;
}

/** What a run keeps of a scored scan once its report is let go. Plain data: a job step's answer is stored between invocations. */
export interface KeptRow extends ScanRef {
  /** The checksum it was read under. */
  md5: string;
  /** The domain its report names. */
  shown: string;
  tier: string;
  status: readonly [before: string, after: string];
  moves: boolean;
  stale: boolean;
  before: KeptMembers;
  after: KeptMembers;
  changed: string[];
  /** Why its market is withdrawn, where it is. */
  withdrawn: string | null;
  kept: readonly string[];
  gains: { offerings?: string[]; kind?: string; reach?: string };
  /** Which parts of the business's reading its stored profile holds; `null` where it has no profile. */
  profile: { kind: boolean; reach: boolean } | null;
}

const FACTORS: readonly ScoreFactorName[] = ["foundations", "answerability", "presence"];

function membersOf({ verdict: v, rivals }: RescoredMembers): KeptMembers {
  const [s, { presence }] = [v.scoreAndBand, v.factors];
  return {
    score: s.kind === "unmeasured" ? null : s.value.score,
    band: s.kind === "unmeasured" ? null : s.value.band,
    ...(v.estimate === undefined ? {} : { estimate: v.estimate }),
    factors: FACTORS.map((f) => v.factors[f]).map((m) => (m.kind === "unmeasured" ? "—" : String(Math.round(m.value)))).join("/"),
    limiting: v.limiting.kind === "factor" ? v.limiting.factor : v.limiting.because,
    rivals: rivals.kind === "unmeasured" ? null : rivals.value.map((r) => r.domain),
    presenceUnread: presence.kind === "unmeasured" ? (presence.because ?? null) : null,
  };
}

export function keptOf(row: Row): KeptRow {
  const { scan, report, result } = row;
  const { offerings, kind, reach } = result.reading;
  const market = result.changes.find((c) => c.path.length === 1 && c.path[0] === "market");
  const profile = report.market.kind === "unmeasured" ? null : ((report.market.value.profile ?? null) as { kind?: unknown; reach?: unknown } | null);
  return {
    id: scan.id,
    domain: scan.domain,
    createdAt: scan.createdAt,
    siteId: scan.siteId,
    isCurrent: scan.isCurrent,
    md5: scan.md5,
    shown: report.domain,
    tier: report.tier,
    status: [scan.status, result.status],
    moves: moves(row),
    stale: result.stale,
    before: membersOf(result.before),
    after: membersOf(result.after),
    changed: result.changes.map((c) => c.path.join(".")),
    withdrawn: market === undefined ? null : String((market.value as { because?: unknown } | null)?.because),
    kept: result.kept,
    gains: { ...(offerings === undefined ? {} : { offerings: offerings.map((o) => o.category) }), ...(kind === undefined ? {} : { kind }), ...(reach === undefined ? {} : { reach }) },
    profile: profile === null ? null : { kind: profile.kind !== undefined, reach: profile.reach !== undefined },
  };
}
