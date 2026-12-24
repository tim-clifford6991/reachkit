import type { ScanWrite } from "./rescore-port";
import type { Row } from "./rescore-row";
import { holdsRawRules } from "./sections";

/** One re-scored row as the guarded write takes it, under the checksum it was read with. */
export function scanWriteOf(row: Row, at: string, by: string): ScanWrite {
  const { result } = row;
  return { id: row.scan.id, md5: row.scan.md5, rawRules: holdsRawRules(row.scan.report), changes: result.changes, score: result.score, status: result.status, drivers: result.drivers, at, by };
}
