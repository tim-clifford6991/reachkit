import { REPORT_VERSION } from "./report";
import type { ReportChange } from "./rescore";
import type { ScanWrite } from "./rescore-port";
import type { Row } from "./rescore-row";
import { holdsRawRules, withoutRawRules } from "./sections";

/** Whether the stored blob is of an older version: an apply writes it at this
 *  build's even where its reading stands, so no reader has to lift it. */
export function behind(row: Row): boolean {
  return (row.scan.report as { version?: unknown } | null)?.version !== REPORT_VERSION;
}

/** The changes as `rescore_scan` takes them. They were found on the upgraded
 *  copy, so a stored blob of an older version, which may lack their parents,
 *  takes the whole upgraded report instead (the empty path). */
export function changesToWrite(row: Row): readonly ReportChange[] {
  if (!behind(row)) return row.result.changes;
  const whole = withoutRawRules(JSON.parse(JSON.stringify(row.report)) as Record<string, unknown>);
  for (const change of row.result.changes) {
    let at = whole as Record<string | number, unknown>;
    for (const key of change.path.slice(0, -1)) at = at[key] as Record<string | number, unknown>;
    at[change.path[change.path.length - 1]!] = JSON.parse(JSON.stringify(change.value));
  }
  return [{ path: [], value: whole }];
}

/** One re-scored row as the guarded write takes it, under the checksum it was read with. */
export function scanWriteOf(row: Row, at: string, by: string): ScanWrite {
  const { result } = row;
  return { id: row.scan.id, md5: row.scan.md5, rawRules: holdsRawRules(row.scan.report), changes: changesToWrite(row), score: result.score, status: result.status, drivers: result.drivers, at, by };
}
